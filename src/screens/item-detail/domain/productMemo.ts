import { textLength } from "@/utils/text";

export const PRODUCT_MEMO_LIMIT = 500;

export function productMemoLength(value: string) {
  return textLength(value.replace(/\r\n?|\n/g, ""));
}
