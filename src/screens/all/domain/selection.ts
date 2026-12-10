/** ISS-153 서버가 한 번에 처리하는 아이템 수 상한. 넘으면 요청 전체를 거절한다. */
export const MAX_BULK_ITEMS = 100;

/** 고른 카드를 다시 누르면 해제한다. 상한에 닿았으면 더 고르지 않고 null을 돌려준다. */
export function toggleSelection(selected: ReadonlySet<string>, id: string) {
  if (selected.has(id)) {
    const next = new Set(selected);
    next.delete(id);
    return next;
  }
  if (selected.size >= MAX_BULK_ITEMS) return null;
  return new Set(selected).add(id);
}
