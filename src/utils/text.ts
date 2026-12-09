import { splitGraphemes } from "unicode-segmenter/grapheme";

export function normalizeText(value: string) {
  return value.replace(/\r\n?/g, "\n").normalize("NFC");
}

export function textLength(value: string) {
  return [...splitGraphemes(normalizeText(value))].length;
}

export function limitTextEdit(
  previous: string,
  next: string,
  limit: number,
  countCharacters: (text: string) => number,
) {
  const nextCount = countCharacters(next);
  if (nextCount <= limit || nextCount < countCharacters(previous)) return next;

  const before = [...splitGraphemes(previous)];
  const after = [...splitGraphemes(next)];
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1;
  }

  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }

  const prefix = after.slice(0, start).join("");
  const suffix = after.slice(afterEnd).join("");
  if (countCharacters(prefix + suffix) > limit) return previous;

  // 붙여넣기가 한도를 넘으면 새로 입력한 부분만 잘라 기존 앞뒤 텍스트를 유지한다.
  let accepted = "";
  for (const part of after.slice(start, afterEnd)) {
    if (countCharacters(prefix + accepted + part + suffix) > limit) break;
    accepted += part;
  }
  return prefix + accepted + suffix;
}
