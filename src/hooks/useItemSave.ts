import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { folderKeys } from "@/api/folders";
import { findProductIdByUrl, productKeys, saveProduct } from "@/api/products";
import { markLinkHandled } from "@/hooks/useDetectedLink";
import { trackEvent, type EntryPoint } from "@/lib/analytics";
import { extractResult, type PageReadFailure } from "@/screens/save/domain/extractResult";
import { normalizeProductPage } from "@/screens/save/domain/normalizeProductPage";
import type { ProductPageRaw } from "@/screens/save/domain/productPageScript";
import { isUnreadableProductUrl } from "@/screens/save/domain/productPageUrl";
import type { ItemSaveValues } from "@/types/wish-item";

export const EMPTY_ITEM_SAVE_VALUES: ItemSaveValues = {
  name: "",
  brand: "",
  price: "",
  sourceUrl: "",
  thumbnailUrl: null,
  wishLevel: null,
};

type Loaded = { values: ItemSaveValues; hasFailed: boolean };

/** ISS-146 이미 저장한 상품 안내로 끝나는 경우는 보내지 않는다. 저장 화면과 같은 링크로 미리 확인한다. */
function reportExtractResult(loaded: Loaded, result: ReturnType<typeof extractResult>) {
  const report = () => trackEvent("product_extract_result", result);
  void findProductIdByUrl(loaded.values.sourceUrl).then(
    (existingId) => existingId === null && report(),
    report,
  );
}

/**
 * 링크를 받아 아이템 정보를 불러오고 저장 시트를 띄운다. ALL 탭의 아이템 추가와 클립보드
 * 감지가 같은 흐름을 쓴다. 정보는 readingUrl이 있는 동안 ItemSaveFlow가 숨긴 WebView로 읽어
 * finishReading으로 돌려준다(WebView는 화면에 그려져야 페이지를 열 수 있다).
 *
 * iOS 는 모달이 닫히는 중에 다른 모달을 띄우면 무시한다. 로딩과 시트가 둘 다 모달이라
 * 로딩이 완전히 닫힌 뒤에 시트를 연다.
 */
export function useItemSave() {
  const [isLoading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // 로딩이 닫히기를 기다리는 결과. 닫히면 loaded 로 올라가 시트가 열린다.
  const [waiting, setWaiting] = useState<Loaded | null>(null);

  const [readingUrl, setReadingUrl] = useState<string | null>(null);
  const entryPoint = useRef<EntryPoint>("direct");
  // 화면에 넘길 진입 경로. ref는 렌더 중에 읽을 수 없어 따로 둔다.
  const [startedFrom, setStartedFrom] = useState<EntryPoint>("direct");
  const startedAt = useRef(0);

  const start = useCallback((sourceUrl: string, from: EntryPoint = "direct") => {
    // 링크 입력 시트로 직접 넣은 링크를 클립보드에서 다시 묻지 않는다.
    markLinkHandled(sourceUrl);
    entryPoint.current = from;
    setStartedFrom(from);
    startedAt.current = Date.now();
    trackEvent("product_add_start", { entry_point: from });
    // SAVE-007 읽을 수 없는 링크는 페이지를 열지 않는다. 로딩 창이 뜨기 전에 닫히면 iOS가 닫힘을 알리지 않아
    // 시트가 열리지 않으므로 로딩 없이 바로 직접 입력으로 연다.
    if (isUnreadableProductUrl(sourceUrl)) {
      const next: Loaded = {
        values: { ...EMPTY_ITEM_SAVE_VALUES, sourceUrl },
        hasFailed: true,
      };
      reportExtractResult(next, extractResult(sourceUrl, null, "UNSUPPORTED_SITE", next, 0));
      setLoaded(next);
      return;
    }
    setLoading(true);
    setReadingUrl(sourceUrl);
  }, []);

  const finishReading = useCallback(
    (raw: ProductPageRaw | null, failure?: PageReadFailure) => {
      if (readingUrl === null) return;
      // 페이지를 못 열면 링크만 남기고 사용자가 직접 채우게 한다(SAVE-007).
      const next: Loaded = raw
        ? normalizeProductPage(raw, readingUrl)
        : { values: { ...EMPTY_ITEM_SAVE_VALUES, sourceUrl: readingUrl }, hasFailed: true };
      reportExtractResult(
        next,
        extractResult(readingUrl, raw, failure, next, Date.now() - startedAt.current),
      );
      setReadingUrl(null);
      setLoading(false);
      if (Platform.OS === "ios") setWaiting(next);
      else setLoaded(next);
    },
    [readingUrl],
  );

  // 로딩 다이얼로그가 완전히 닫힌 뒤에 시트를 연다.
  // 앱이 뒤에 가 있으면 iOS가 시트를 띄우지 않는데 RN은 떠 있다고 보고 투명한 창이 터치를 막는다. 앞으로 돌아오면 연다.
  const openAfterLoading = useCallback(() => {
    const open = () =>
      setWaiting((pending) => {
        if (pending) setLoaded(pending);
        return null;
      });
    // 공유 확장(#91) 안에서는 앱 상태가 "extension"으로 와서, 화면 앞에 있는 것으로 본다.
    if (AppState.currentState === "active" || AppState.currentState === "extension") {
      open();
      return;
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      subscription.remove();
      open();
    });
  }, []);

  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: ({ values, folderIds }: { values: ItemSaveValues; folderIds: string[] }) =>
      saveProduct(values, folderIds, entryPoint.current),
    onSuccess: ({ isDuplicate }) => {
      if (isDuplicate) return;
      trackEvent("product_add_complete", { entry_point: entryPoint.current });
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
      ]);
    },
  });

  const close = useCallback(() => {
    setLoaded(null);
    save.reset();
  }, [save]);

  return {
    isLoading,
    values: loaded?.values ?? null,
    hasFailed: loaded?.hasFailed ?? false,
    // 로그인 뒤 이어 저장하는 공유 링크도 처음 진입 경로(share)로 집계한다.
    entryPoint: startedFrom,
    // 불러오는 중과 시트가 뜨기 직전에도 다른 창이 끼어들면 안 된다.
    isBusy: isLoading || waiting !== null || loaded !== null,
    start,
    readingUrl,
    finishReading,
    openAfterLoading,
    close,
    save,
  };
}
