// 호스트에 점이 있고 끝이 두 글자 이상인 https 주소만 아이템 링크로 본다.
// musinsa.com 은 통과하고, https://ㅁㄴㅇㄹ 이나 https:// . 처럼 존재할 수 없는 주소는 걸러진다.
const ITEM_LINK = /https:\/\/[^\s/:<>"']+\.[^\s/:<>"']{2,}(?:\/[^\s<>"']*)?/i;
const ITEM_LINK_ONLY = new RegExp(`^${ITEM_LINK.source}$`, "i");

// 쉼표 등은 주소 안에서도 쓰이므로 다음 웹 주소가 바로 이어질 때만 구분한다.
const SHARED_LINK = /https:\/\/(?:(?![,;，、](?=https?:\/\/))[^\s<>"'“”‘’\u200b\ufeff])+/gi;

const CLOSING_BRACKETS = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["（", "）"],
]);

function trimSharedLink(value: string): string {
  // 상품명에 포함된 괄호는 유지하고 주소를 감싼 닫는 괄호만 떼어 낸다.
  const stack: string[] = [];
  let end = value.length;
  for (let i = "https://".length; i < value.length; i++) {
    const char = value[i];
    const closer = CLOSING_BRACKETS.get(char);
    if (closer) stack.push(closer);
    else if (char === stack.at(-1)) stack.pop();
    else if (")]}）".includes(char)) {
      end = i;
      break;
    }
  }
  while (end > 0 && ".,!;，。！、".includes(value[end - 1])) end--;
  return value.slice(0, end);
}

/** 제목과 링크를 같이 복사하는 앱이 많아 전체 일치가 아니라 첫 링크를 뽑는다. */
export function findItemLink(text: string): string | null {
  for (const [value] of text.matchAll(SHARED_LINK)) {
    const link = trimSharedLink(value);
    if (!isItemLink(link)) continue;
    try {
      const { hostname } = new URL(link);
      if (!/^(?:[^.]+\.)+[^.]{2,}$/.test(hostname)) continue;
      return link;
    } catch {
      // 잘못된 주소 뒤에 유효한 링크가 이어질 수 있다.
    }
  }
  return null;
}

/** 사용자가 직접 붙여넣은 값은 통째로 링크여야 한다. */
export function isItemLink(text: string): boolean {
  return ITEM_LINK_ONLY.test(text.trim());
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
