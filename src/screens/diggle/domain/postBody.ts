import { splitGraphemes } from "unicode-segmenter/grapheme";

export const POST_BODY_LIMIT = 50;

export function postBodyLength(value: string) {
  return [...splitGraphemes(value.normalize("NFC"))].filter((part) => !/^\s+$/u.test(part)).length;
}

/** BUG-092 빈 줄은 한 줄까지만 둔다. 공백만 있는 줄도 빈 줄로 본다. 서버 create_post와 같은 기준이다. */
export function limitBlankLines(value: string) {
  return value.replace(/\r\n?/g, "\n").replace(/\n(?:[^\S\n]*\n){2,}/g, "\n\n");
}
