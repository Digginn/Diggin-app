import { useCallback, useEffect, useRef, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { WebView } from "react-native-webview";

import { isNaverShortLink, resolveProductPageUrl } from "../api/resolveProductPageUrl";
import type { PageReadFailure } from "../domain/extractResult";
import { PRODUCT_PAGE_SCRIPT, type ProductPageRaw } from "../domain/productPageScript";
import { isUnreadableProductUrl, toMobileSmartStoreUrl } from "../domain/productPageUrl";

// 페이지 스크립트는 페이지마다 최대 8초를 기다린다. 앱 공유 링크는 짧은 링크→중간 페이지→상품 페이지를 거친다.
// 로드가 끝나지 않거나 스크립트가 못 돌면(쿠팡 빈 화면) 여기서 끊는다.
const READER_TIMEOUT_MS = 20000;

type ProductPageReaderProps = {
  url: string;
  /** 다 읽으면 페이지 재료를, 실패하면 null과 이유를 한 번만 넘긴다. */
  onDone: (raw: ProductPageRaw | null, failure?: PageReadFailure) => void;
};

/**
 * SAVE-005 사용자가 넣은 링크 한 페이지만 숨긴 WebView로 열어 공개 정보를 읽는다.
 * 서버가 아니라 사용자 기기에서 여는 건 쇼핑몰의 서버 차단과 한 곳에서의 대량 수집을 피하려는 것이다(#84).
 */
export function ProductPageReader({ url, onDone }: ProductPageReaderProps) {
  const { width, height } = useWindowDimensions();
  const isDoneRef = useRef(false);
  // 403·429는 봇 확인 뒤 다시 열리기도 해 바로 끊지 않고, 그대로 시간이 다 되면 막힌 것으로 본다.
  const wasBlockedRef = useRef(false);
  const [resolved, setResolved] = useState<{ source: string; target: string } | null>(null);
  const pageUrl = isNaverShortLink(url)
    ? resolved?.source === url
      ? resolved.target
      : null
    : toMobileSmartStoreUrl(url);
  const isUnreadable = pageUrl !== null && isUnreadableProductUrl(pageUrl);
  const finish = useCallback(
    (raw: ProductPageRaw | null, failure?: PageReadFailure) => {
      if (isDoneRef.current) return;
      isDoneRef.current = true;
      onDone(raw, failure);
    },
    [onDone],
  );

  useEffect(() => {
    const timer = setTimeout(
      () => finish(null, wasBlockedRef.current ? "BLOCKED" : "TIMEOUT"),
      READER_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [finish]);

  // SAVE-007 읽을 수 없는 링크는 페이지를 열지 않고 바로 직접 입력으로 넘긴다.
  useEffect(() => {
    if (isUnreadable) finish(null, "UNSUPPORTED_SITE");
  }, [isUnreadable, finish]);

  useEffect(() => {
    if (!isNaverShortLink(url)) return;
    let isActive = true;
    const abort = new AbortController();
    void resolveProductPageUrl(url, abort.signal).then((target) => {
      if (isActive) setResolved({ source: url, target });
    });
    return () => {
      isActive = false;
      abort.abort();
    };
  }, [url]);

  if (!pageUrl || isUnreadable) return null;

  return (
    // iOS 웹뷰는 투명해도 터치를 가져갈 수 있어 크기 0인 틀 안에 넣는다. 안의 웹뷰는 휴대폰 화면 크기로 그려야 쇼핑몰이 모바일 페이지를 준다.
    <View
      pointerEvents="none"
      style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
    >
      <WebView
        source={{ uri: pageUrl }}
        injectedJavaScriptBeforeContentLoaded={PRODUCT_PAGE_SCRIPT}
        onMessage={(event) => {
          try {
            finish(JSON.parse(event.nativeEvent.data) as ProductPageRaw);
          } catch {
            finish(null, "UNKNOWN");
          }
        }}
        onError={() => finish(null, "NETWORK_ERROR")}
        // 삭제된 상품 페이지의 "찾을 수 없음" 제목이 상품명으로 들어가지 않게 한다.
        // 403 등은 봇 확인 뒤 다시 열리는 쇼핑몰이 있어 끊지 않는다.
        onHttpError={(event) => {
          const { statusCode } = event.nativeEvent;
          if ([404, 410].includes(statusCode)) finish(null, "NOT_FOUND");
          if ([403, 429].includes(statusCode)) wasBlockedRef.current = true;
        }}
        // 쇼핑몰이 딥링크(ably:// 등)로 앱을 열려고 해도 사용자 모르게 다른 앱이 뜨지 않게 웹 이동만 허용한다.
        // originWhitelist 밖의 주소는 WebView가 Linking.openURL로 바깥 앱을 열어 버리므로 전부 아래 판단으로 보낸다.
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(request) => /^https?:\/\//i.test(request.url)}
        // 쿠키를 남기지 않아 매번 처음 방문처럼 연다.
        incognito
        // window.open·target=_blank도 새 창 없이 이 웹뷰 안에서만 연다.
        setSupportMultipleWindows={false}
        style={{ width, height }}
      />
    </View>
  );
}
