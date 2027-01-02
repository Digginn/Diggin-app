import { useCallback, useRef, useState } from "react";

import { TOAST_MESSAGES } from "@/constants/messages";
import { useToast } from "@/hooks/useToast";

/**
 * ALL-001·FLD-004 정렬·필터는 새 조건의 목록을 불러온 뒤에 바꾼다.
 * 불러오지 못하면 조건과 기존 목록을 그대로 두고 MSG-SYS-001만 띄운다. 빠르게 연달아 바꾸면 마지막 요청만 반영한다.
 */
export function useFilterAfterLoad<T>(initial: T, load: (next: T) => Promise<unknown>) {
  const [filter, setFilter] = useState(initial);
  const showToast = useToast();
  const lastRequest = useRef(0);
  const change = useCallback(
    async (next: T) => {
      const request = ++lastRequest.current;
      try {
        await load(next);
      } catch {
        if (request === lastRequest.current) showToast(TOAST_MESSAGES.SYS_001, "error");
        return;
      }
      if (request === lastRequest.current) setFilter(next);
    },
    [load, showToast],
  );
  return [filter, change, setFilter] as const;
}
