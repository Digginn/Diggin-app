import { useFocusEffect, useIsFocused, useNavigationContainerRef } from "expo-router";
import { usePreventRemove, type NavigationAction } from "expo-router/react-navigation";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  BackHandler,
  I18nManager,
  PanResponder,
  Platform,
  useWindowDimensions,
} from "react-native";

const EDGE_WIDTH = 24;
const START_DISTANCE = 12;
const COMPLETE_DISTANCE = 48;
const COMPLETE_VELOCITY = 0.5;

export function useSelectionBack(
  isSelectMode: boolean,
  onCancel: () => void,
  onExitSelectMode: () => void,
) {
  const isFocused = useIsFocused();
  const navigation = useNavigationContainerRef();
  const { width } = useWindowDimensions();
  const pendingAction = useRef<NavigationAction | null>(null);
  const isEnabled = isSelectMode && isFocused;

  usePreventRemove(isEnabled, ({ data: { action } }) => {
    if (action.type === "GO_BACK" || action.type === "POP") {
      onCancel();
      return;
    }
    pendingAction.current = action;
    onExitSelectMode();
  });

  useEffect(() => {
    const action = pendingAction.current;
    if (isSelectMode || !action) return;
    pendingAction.current = null;
    // 선택 모드의 이동 방지가 해제된 뒤 세션 만료·이용 정지 등에서 보낸 원래 이동을 실행한다.
    navigation.dispatch(action);
  }, [isSelectMode, navigation]);

  useFocusEffect(
    useCallback(() => {
      if (!isEnabled || Platform.OS !== "android") return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        onCancel();
        return true;
      });
      return () => subscription.remove();
    }, [isEnabled, onCancel]),
  );

  // ALL은 탭의 첫 화면일 수 있어 iOS 스택에서 뒤로가기 이벤트가 오지 않는 경우가 있다.
  return useMemo(() => {
    if (!isEnabled || Platform.OS !== "ios") return undefined;
    const isRtl = I18nManager.isRTL;
    const direction = isRtl ? -1 : 1;
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, { dx, dy, moveX, numberActiveTouches }) => {
        const startX = moveX - dx;
        const edgeDistance = isRtl ? width - startX : startX;
        return (
          numberActiveTouches === 1 &&
          edgeDistance <= EDGE_WIDTH &&
          dx * direction > Math.max(START_DISTANCE, Math.abs(dy))
        );
      },
      onPanResponderRelease: (_event, { dx, vx }) => {
        const distance = dx * direction;
        if (distance >= COMPLETE_DISTANCE || (distance > 0 && vx * direction >= COMPLETE_VELOCITY))
          onCancel();
      },
    }).panHandlers;
  }, [isEnabled, onCancel, width]);
}
