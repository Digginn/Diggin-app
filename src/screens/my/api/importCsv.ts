import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import type { DocumentPickerAsset } from "expo-document-picker";
import { File } from "expo-file-system";

import { trackEvent } from "@/lib/analytics";
import { supabase } from "@/lib/supabase";
import type { Json } from "@/types/database.types";

import { isKrwCsvSource } from "../domain/isKrwCsvSource";
import { MAX_CSV_BYTES, prepareCsvImport } from "../domain/prepareCsvImport";
import type {
  CsvExcludedProduct,
  CsvFolderFailure,
  CsvImportFailure,
  CsvImportProgress,
  CsvImportResult,
} from "../types/csvImport";

import { streamCsvImport } from "./streamCsvImport";

const REGISTERED_AT_UTC_OFFSET_MINUTES = 540;
const FAILURE_MESSAGES: Record<string, string> = {
  EMPTY_PRODUCT_NAME: "아이템 이름이 없습니다.",
  EMPTY_PRODUCT_URL: "아이템 링크가 없습니다.",
  INVALID_PRODUCT_URL: "아이템 링크가 올바르지 않습니다.",
  CSV_ROW_PARSE_ERROR: "CSV 행을 읽을 수 없습니다.",
  INVALID_PRODUCT_DATA: "아이템 정보를 확인할 수 없습니다.",
  RESTRICTED_PRODUCT: "이용정책에 따라 저장할 수 없는 상품입니다.",
  DUPLICATE: "이미 저장된 아이템입니다.",
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readResult(value: unknown): CsvImportResult {
  if (
    !isObject(value) ||
    typeof value.importedCount !== "number" ||
    !Number.isInteger(value.importedCount) ||
    value.importedCount < 0 ||
    !Array.isArray(value.excludedProducts) ||
    !Array.isArray(value.folderFailures)
  )
    throw new Error("잘못된 불러오기 응답입니다.");
  const excludedProducts = value.excludedProducts.map<CsvExcludedProduct>((entry, index) => {
    if (
      !isObject(entry) ||
      typeof entry.productName !== "string" ||
      typeof entry.reason !== "string" ||
      (entry.kind !== "failed" && entry.kind !== "duplicate")
    )
      throw new Error("잘못된 제외 목록입니다.");
    return {
      id: `${entry.kind}-${index}`,
      productName: entry.productName || "이름 없는 아이템",
      reason: FAILURE_MESSAGES[entry.reason] ?? FAILURE_MESSAGES.INVALID_PRODUCT_DATA,
      kind: entry.kind,
    };
  });
  const folderFailures = value.folderFailures.map<CsvFolderFailure>((entry) => {
    if (
      !isObject(entry) ||
      typeof entry.rowNumber !== "number" ||
      typeof entry.productName !== "string" ||
      typeof entry.sourceFolderName !== "string" ||
      (entry.reason !== "FOLDER_LIMIT_EXCEEDED" && entry.reason !== "FOLDER_SAVE_FAILED")
    ) {
      throw new Error("잘못된 폴더 결과입니다.");
    }
    return {
      rowNumber: entry.rowNumber,
      productName: entry.productName,
      sourceFolderName: entry.sourceFolderName,
      reason: entry.reason,
    };
  });
  return { importedCount: value.importedCount, excludedProducts, folderFailures };
}

export type CsvImportStage =
  | "auth"
  | "read"
  | "validate"
  | "hash"
  | "storage"
  | "folders"
  | "plan"
  | "save"
  | "result"
  | "refresh";

/** 응답 유실 시 동일 요청을 재사용한다. 폴더 한도 안내를 취소하면 저장 없이 null을 반환한다. */
export async function importCsv(
  asset: DocumentPickerAsset,
  onProgress: (progress: CsvImportProgress) => void,
  confirmFolderLimit?: () => Promise<boolean>,
  onStage?: (stage: CsvImportStage) => void,
): Promise<CsvImportResult | CsvImportFailure | null> {
  onStage?.("auth");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (!auth.user) {
    if (authError && authError.status !== 401 && authError.name !== "AuthSessionMissingError")
      throw authError;
    return { error: "login-required" };
  }
  // ISS-146 가져오기를 시작하기 전 용량·형식 검증에서 막힌 경우만 보낸다.
  const rejectFile = (reason: "size" | "schema", error: CsvImportFailure["error"]) => {
    trackEvent("csv_validate_fail", { reason });
    return { error };
  };
  onStage?.("read");
  const file = asset.file ?? new File(asset.uri);
  if (file.size > MAX_CSV_BYTES) return rejectFile("size", "file-too-large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_CSV_BYTES) return rejectFile("size", "file-too-large");

  const options = {
    isKrw: isKrwCsvSource,
    importedAt: new Date().toISOString(),
    registeredAtUtcOffsetMinutes: REGISTERED_AT_UTC_OFFSET_MINUTES,
    existingFolderNames: [] as string[],
  };
  onStage?.("validate");
  const preview = prepareCsvImport({ name: asset.name, bytes }, options);
  if (!preview.ok)
    return rejectFile(
      "schema",
      preview.error === "INVALID_UTF8" ? "invalid-encoding" : "missing-product-info",
    );
  if (preview.plan.totalCount === 0) return rejectFile("schema", "missing-product-info");
  onProgress({ completed: 0, total: preview.plan.totalCount });

  onStage?.("hash");
  const hash = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new Uint8Array(bytes));
  const fingerprint = [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const storageKey = `csv-import-pending:${auth.user.id}`;
  let pending:
    { fingerprint: string; requestId: string; importedAt: string; retryCount: number } | undefined;
  onStage?.("storage");
  const stored = await AsyncStorage.getItem(storageKey);
  if (stored) {
    try {
      const parsed: unknown = JSON.parse(stored);
      if (
        isObject(parsed) &&
        parsed.fingerprint === fingerprint &&
        typeof parsed.requestId === "string" &&
        typeof parsed.importedAt === "string" &&
        Number.isFinite(Date.parse(parsed.importedAt))
      ) {
        // 끝나지 않은 같은 파일을 다시 가져오는 것이라 다시 시도한 횟수를 하나 올린다.
        const retryCount = typeof parsed.retryCount === "number" ? parsed.retryCount + 1 : 1;
        pending = {
          fingerprint,
          requestId: parsed.requestId,
          importedAt: parsed.importedAt,
          retryCount,
        };
      }
    } catch {
      /* 읽을 수 없는 이전 기록은 새 요청으로 바꾼다. */
    }
  }
  if (!pending) {
    pending = {
      fingerprint,
      requestId: Crypto.randomUUID(),
      importedAt: options.importedAt,
      retryCount: 0,
    };
    // 앱은 서버의 import_jobs.id를 받지 않는다. 같은 작업을 가리키는 request_id를 작업 ID로 쓴다.
    // 실패한 파일을 다시 가져오면 같은 작업을 이어 가므로 시작 이벤트를 다시 보내지 않는다.
    trackEvent("wishlist_import_start", { import_job_id: pending.requestId });
  }
  let isFolderLimitConfirmed = false;

  // 조회한 폴더가 바뀌거나 삭제되면 최신 목록으로 최대 두 번 재계산한다.
  for (let attempt = 0; attempt < 3; attempt++) {
    onStage?.("folders");
    const { data: folders, error: folderError } = await supabase
      .from("folders")
      .select("name,csv_source_name")
      .eq("user_id", auth.user.id)
      .eq("kind", "custom");
    if (folderError) throw folderError;
    onStage?.("plan");
    const existingFolderNames = folders.map((folder) => folder.name);
    const prepared = prepareCsvImport(
      { name: asset.name, bytes },
      {
        ...options,
        importedAt: pending.importedAt,
        existingFolderNames,
        previousFolderMappings: folders.flatMap((folder) =>
          folder.csv_source_name === null
            ? []
            : [{ sourceName: folder.csv_source_name, folderName: folder.name }],
        ),
      },
    );
    if (!prepared.ok) throw new Error("CSV 파일을 읽을 수 없습니다.");
    const plan = prepared.plan;
    if (
      !isFolderLimitConfirmed &&
      plan.folderFailures.some((failure) => failure.reason === "FOLDER_LIMIT_EXCEEDED")
    ) {
      if (!confirmFolderLimit || !(await confirmFolderLimit())) return null;
      isFolderLimitConfirmed = true;
    }
    onStage?.("storage");
    await AsyncStorage.setItem(storageKey, JSON.stringify(pending));
    onStage?.("save");
    let data: unknown;
    try {
      if (attempt > 0) onProgress({ completed: 0, total: plan.totalCount });
      data = await streamCsvImport(
        {
          request_id: pending.requestId,
          import_plan: {
            userId: auth.user.id,
            totalCount: plan.totalCount,
            products: plan.products,
            folderMappings: plan.folderMappings.map((mapping) =>
              existingFolderNames.includes(mapping.folderName)
                ? { ...mapping, reuseExisting: true }
                : mapping,
            ),
            failures: plan.failures,
            duplicates: plan.duplicates,
          } satisfies Json,
        },
        plan.totalCount,
        onProgress,
      );
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if ((code === "40001" || code === "40P01") && attempt < 2) continue;
      throw error;
    }
    onStage?.("result");
    const result = readResult(data);
    trackEvent("wishlist_import_complete", {
      import_job_id: pending.requestId,
      total_count: plan.totalCount,
      success_count: result.importedCount,
      duplicate_count: result.excludedProducts.filter((entry) => entry.kind === "duplicate").length,
      fail_count: result.excludedProducts.filter((entry) => entry.kind === "failed").length,
      retry_count: pending.retryCount,
      // readResult가 사유를 화면 문구로 바꾸므로 응답의 사유 코드에서 종류별로 한 번씩 담는다.
      fail_reasons: [
        ...new Set(
          (data as { excludedProducts: { kind: string; reason: string }[] }).excludedProducts
            .filter((entry) => entry.kind === "failed")
            .map((entry) => entry.reason),
        ),
      ],
    });
    onProgress({ completed: plan.totalCount, total: plan.totalCount });
    // 저장된 결과를 받았으므로 로컬 기록 삭제 실패 때문에 완료를 실패로 바꾸지 않는다.
    await AsyncStorage.removeItem(storageKey).catch(() => {});
    onStage?.("refresh");
    return result;
  }
  throw new Error("폴더 목록이 변경되었습니다. 다시 시도해 주세요.");
}
