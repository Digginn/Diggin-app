import { splitGraphemes } from "unicode-segmenter/grapheme";

export function normalizeText(value: string) {
  return value.replace(/\r\n?/g, "\n").normalize("NFC");
}

export function textLength(value: string) {
  return [...splitGraphemes(normalizeText(value))].length;
}

export type TextSelection = { start: number; end: number };

export function limitTextEdit(
  previous: string,
  next: string,
  limit: number,
  countCharacters: (text: string) => number,
  selection: TextSelection | null,
) {
  const nextCount = countCharacters(next);
  if (nextCount <= limit || nextCount < countCharacters(previous)) return next;

  const range = selection ?? (previous.length === 0 ? { start: 0, end: 0 } : null);
  if (!range || range.start < 0 || range.end < range.start || range.end > previous.length) {
    return previous;
  }

  // 네이티브 선택 범위는 UTF-16 위치이므로 기존 조합 문자의 경계에서만 잘라낸다.
  let offset = 0;
  const boundaries = new Set([0]);
  for (const part of splitGraphemes(previous)) {
    offset += part.length;
    boundaries.add(offset);
    if (offset >= range.end) break;
  }
  if (!boundaries.has(range.start) || !boundaries.has(range.end)) return previous;

  const prefix = previous.slice(0, range.start);
  const suffix = previous.slice(range.end);
  const insertedEnd = next.length - suffix.length;
  if (insertedEnd < prefix.length || !next.startsWith(prefix) || !next.endsWith(suffix)) {
    return previous;
  }
  if (countCharacters(prefix + suffix) > limit) return previous;

  // 붙여넣기가 한도를 넘으면 새로 입력한 부분만 잘라 기존 앞뒤 텍스트를 유지한다.
  let accepted = "";
  for (const part of splitGraphemes(next.slice(prefix.length, insertedEnd))) {
    if (countCharacters(prefix + accepted + part + suffix) > limit) break;
    accepted += part;
  }
  return prefix + accepted + suffix;
}
