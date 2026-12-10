import type { ItemSaveValues } from "@/types/wish-item";

import { isAppLinkLanding } from "./normalizeProductPage";
import type { ProductPageRaw } from "./productPageScript";

/** 페이지를 끝까지 읽지 못한 이유. ProductPageReader가 정한다. */
export type PageReadFailure =
  "UNSUPPORTED_SITE" | "NOT_FOUND" | "BLOCKED" | "TIMEOUT" | "NETWORK_ERROR" | "UNKNOWN";

/** 기획 확인(ISS-146): www.·m.만 떼서 musinsa.com처럼 보낸다. 전체 주소·상품 ID는 보내지 않는다. */
export function productDomain(url: string) {
  const host = /^https?:\/\/([^/?#:]+)/i.exec(url)?.[1]?.toLowerCase() ?? "";
  return host.replace(/^(www|m)\./, "");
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
  const base = { domain: productDomain(raw?.finalUrl ?? sourceUrl), duration_ms: durationMs };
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
