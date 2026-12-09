import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Platform } from "react-native";

import { limitTextEdit } from "@/utils/text";

export function useTextLimit(
  value: string,
  limit: number,
  countCharacters: (text: string) => number,
) {
  const [counterOffset] = useState(() => new Animated.Value(0));
  const [isExceeding, setIsExceeding] = useState(false);
  const activeShake = useRef<Animated.CompositeAnimation | null>(null);
  const count = countCharacters(value);

  const stopShake = useCallback(() => {
    const shake = activeShake.current;
    activeShake.current = null;
    shake?.stop();
    counterOffset.setValue(0);
  }, [counterOffset]);

  useEffect(() => stopShake, [stopShake]);

  function limitInput(next: string) {
    const nextCount = countCharacters(next);
    if (nextCount <= limit || nextCount < count) {
      if (nextCount < limit && activeShake.current) {
        stopShake();
        setIsExceeding(false);
      }
      return next;
    }

    stopShake();
    setIsExceeding(true);
    const shake = Animated.sequence(
      [-3, 3, -3, 0].map((toValue) =>
        Animated.timing(counterOffset, {
          toValue,
          duration: 75,
          useNativeDriver: Platform.OS !== "web",
        }),
      ),
    );
    activeShake.current = shake;
    shake.start(() => {
      if (activeShake.current !== shake) return;
      activeShake.current = null;
      setIsExceeding(false);
    });
    return limitTextEdit(value, next, limit, countCharacters);
  }

  return { count, limitInput, counterOffset, isExceeding };
}
