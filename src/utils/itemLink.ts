const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

// 옵션의 쉼표는 보존하고 다음 링크가 시작되는 구분자만 공백으로 바꾼다.
const LINK_SEPARATOR = /[,;，、](?=[([{（]?https?:\/\/)|([)\]}）])(?=[([{（]https?:\/\/)/gi;
const SHARED_LINK = /https:\/\/[^\s<>"'“”‘’\u200b\ufeff]+/gi;

const CLOSING_BRACKETS = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["（", "）"],
]);

function trimSharedLink(value: string, preceding: string): string {
  const closing = CLOSING_BRACKETS.get(preceding);
  if (closing) {
    // 주소 안에서 짝을 이룬 괄호는 건너뛴다. 옵션에 A)B처럼 닫는 괄호만
    // 들어갈 수도 있어 짝이 없는 마지막 닫는 괄호를 바깥 경계로 본다.
    let depth = 0;
    let boundary = -1;
    for (let i = 0; i < value.length; i++) {
      if (value[i] === preceding) depth++;
      if (value[i] !== closing) continue;
      if (depth > 0) depth--;
      else boundary = i;
    }
    // A(B처럼 옵션에 여는 괄호만 있으면 바깥 닫는 괄호가 내부 짝으로 소비된다.
    if (boundary < 0) boundary = value.lastIndexOf(closing);
    if (boundary >= 0) return value.slice(0, boundary);
  }
  let end = value.length;
  while (end > 0 && ".,!;，。！、".includes(value[end - 1])) end--;
  return value.slice(0, end);
}

/** 제목과 링크를 같이 복사하는 앱이 많아 전체 일치가 아니라 첫 링크를 뽑는다. */
export function findItemLink(text: string): string | null {
  const input = text.trim().replace(LINK_SEPARATOR, "$1 ");
  for (const match of input.matchAll(SHARED_LINK)) {
    const value = match[0];
    if (value === input && isItemLink(value)) return value;
    const link = trimSharedLink(value, input.charAt(match.index - 1));
    if (isItemLink(link)) return link;
  }
  return null;
}

/** 사용자가 직접 붙여넣은 값은 통째로 링크여야 한다. */
export function isItemLink(text: string): boolean {
  const link = text.trim();
  if (
    !/^https:\/\/[^/?#:@]+(?::\d+)?(?:[/?#]|$)/i.test(link) ||
    /[\s\\<>"'“”‘’\u200b\ufeff]/.test(link)
  )
    return false;
  try {
    // URL은 포트 범위와 국제화 도메인을 검증하는 데만 사용하고 원본 주소를 전달한다.
    const { hostname } = new URL(link);
    const labels = hostname.split(".");
    return (
      labels.length >= 2 &&
      labels[labels.length - 1].length >= 2 &&
      labels.every((label) => HOST_LABEL.test(label))
    );
  } catch {
    return false;
  }
}

// scheme:// 로 시작하는 모든 주소. http · https 가 아니면 앱 전용 주소다.
// 스킴 글자가 이어지는 중간에서는 시작하지 않게 막는다. \b로 두면 긴 공유 글에서 같은 구간을 되짚어 수 초씩 멈췄다.
const ANY_SCHEME = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\//i;

/** 공유로 받은 값을 왜 쓸 수 없는지 가른다. 쓸 수 있으면 null 이다. */
export function classifyItemLink(text: string): "no_url" | "deeplink" | "invalid_format" | null {
  if (findItemLink(text)) return null;
  const scheme = ANY_SCHEME.exec(text)?.[0];
  if (!scheme) return "no_url";
  // https://ㅁㄴㅇㄹ 처럼 웹 주소 모양이지만 호스트가 성립하지 않는 경우
  return /^https?:\/\//i.test(scheme) ? "invalid_format" : "deeplink";
}
