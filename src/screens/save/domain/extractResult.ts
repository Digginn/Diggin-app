import type { ItemSaveValues } from "@/types/wish-item";

import { isAppLinkLanding } from "./normalizeProductPage";
import type { ProductPageRaw } from "./productPageScript";

/** 페이지를 끝까지 읽지 못한 이유. ProductPageReader가 정한다. */
export type PageReadFailure =
  "UNSUPPORTED_SITE" | "NOT_FOUND" | "BLOCKED" | "TIMEOUT" | "NETWORK_ERROR" | "UNKNOWN";

/** 기획 확인(ISS-146): www.·m.만 떼서 musinsa.com처럼 보낸다. 전체 주소·상품 ID는 보내지 않는다. */
export function productDomain(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.hostname.replace(/^(www|m)\./, "");
  } catch {
    return "";
  }
}

/**
 * ISS-146 product_extract_result 속성.
 * partial은 상품명은 읽었지만 이미지·가격 중 일부가 없는 경우다.
 */
export function extractResult(
  sourceUrl: string,
  raw: ProductPageRaw | null,
  readFailure: PageReadFailure | undefined,
  loaded: { values: ItemSaveValues; hasFailed: boolean },
  durationMs: number,
) {
  // 실패하면 로그인·앱 연결 페이지에서 끝났을 수 있어 쇼핑몰을 알 수 있는 원래 링크로 센다.
  const domainUrl = loaded.hasFailed ? sourceUrl : (raw?.finalUrl ?? sourceUrl);
  const base = { domain: productDomain(domainUrl), duration_ms: durationMs };
  if (loaded.hasFailed) {
    const failReason: PageReadFailure = raw
      ? isAppLinkLanding(raw.finalUrl)
        ? "UNSUPPORTED_SITE"
        : "UNKNOWN"
      : (readFailure ?? "UNKNOWN");
    return { ...base, result: "fail" as const, fail_reason: failReason };
  }
  const { thumbnailUrl, price } = loaded.values;
  return { ...base, result: thumbnailUrl && price ? ("success" as const) : ("partial" as const) };
}
