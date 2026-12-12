import { fetch } from "expo/fetch";

import { isUnreadableProductUrl, toMobileSmartStoreUrl } from "../domain/productPageUrl";

export const isNaverShortLink = (url: string) =>
  /^https:\/\/naver\.me\/[a-z0-9]+\/?(?:[?#].*)?$/i.test(url);

/** 네이버 짧은 공유 링크는 상품 주소부터 확인한다. 상품 정보 자체는 기존 WebView가 읽는다. */
export async function resolveProductPageUrl(url: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return url;
  if (!isNaverShortLink(url)) return toMobileSmartStoreUrl(url);
  const abort = new AbortController();
  const cancel = () => abort.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 4000);
  try {
    // 상품 페이지까지 HTTP 요청으로 따라가면 429가 올 수 있어 짧은 링크의 Location만 읽는다.
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      credentials: "omit",
      signal: abort.signal,
    });
    const target = response.headers.get("location");
    if (!target || ![301, 302, 303, 307, 308].includes(response.status)) return url;
    if (
      /^https:\/\/(?:m\.)?(?:smartstore|brand)\.naver\.com\/[^/?#]+\/products\/\d+(?:[/?#]|$)/i.test(
        target,
      )
    ) {
      return toMobileSmartStoreUrl(target);
    }
    // 가격비교로 가는 짧은 링크는 열지 않고 판별만 하도록 실제 주소를 돌려준다(SAVE-007).
    if (isUnreadableProductUrl(target)) return target;
  } catch {
    // 해석 실패·시간 초과는 기존 WebView 경로로 넘긴다. 앱 링크나 다른 사이트를 임의로 열지 않는다.
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
  return url;
}
