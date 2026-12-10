import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, type TextInputSelectionChangeEvent } from "react-native";

import { limitTextEdit, type TextSelection } from "@/utils/text";

const SHAKE_OFFSETS = [-4, 4, -3, 3, -1, 0];
const SHAKE_STEP_MS = 50;
const SHAKE_EASE_IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);
const SHAKE_EASE_OUT = Easing.bezier(0, 0, 0.58, 1);

export function useTextLimit(
  value: string,
  limit: number,
  countCharacters: (text: string) => number,
) {
  const [counterOffset] = useState(() => new Animated.Value(0));
  const [isExceeding, setIsExceeding] = useState(false);
  const activeShake = useRef<Animated.CompositeAnimation | null>(null);
  const edit = useRef<{ text: string; selection: TextSelection | null }>({
    text: value,
    selection: null,
  });
  const count = countCharacters(value);

  useLayoutEffect(() => {
    if (edit.current.text !== value) edit.current = { text: value, selection: null };
  }, [value]);

  const stopShake = useCallback(() => {
    const shake = activeShake.current;
    activeShake.current = null;
    shake?.stop();
    counterOffset.setValue(0);
  }, [counterOffset]);

  useEffect(() => stopShake, [stopShake]);

  function onSelectionChange(event: TextInputSelectionChangeEvent) {
    const { selection } = event.nativeEvent;
    if ("text" in event.nativeEvent && event.nativeEvent.text !== edit.current.text) return;
    edit.current.selection = selection.end <= edit.current.text.length ? selection : null;
  }

  function limitInput(next: string) {
    const previous = edit.current;
    const nextCount = countCharacters(next);
    if (nextCount <= limit || nextCount < countCharacters(previous.text)) {
      if (nextCount < limit && activeShake.current) {
        stopShake();
        setIsExceeding(false);
      }
      if (next !== previous.text) edit.current = { text: next, selection: null };
      return next;
    }

    stopShake();
    setIsExceeding(true);
    const shake = Animated.sequence(
      SHAKE_OFFSETS.map((toValue, index) =>
        Animated.timing(counterOffset, {
          toValue,
          duration: SHAKE_STEP_MS,
          easing: index === SHAKE_OFFSETS.length - 1 ? SHAKE_EASE_OUT : SHAKE_EASE_IN_OUT,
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
    const accepted = limitTextEdit(previous.text, next, limit, countCharacters, previous.selection);
    if (accepted !== previous.text) edit.current = { text: accepted, selection: null };
    return accepted;
  }

  return { count, limitInput, onSelectionChange, counterOffset, isExceeding };
}
