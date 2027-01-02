import { useEffect, useState, type RefObject } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { Easing, FadeIn, LinearTransition } from "react-native-reanimated";

import BasketCheckedIcon from "@/assets/images/icon-basket-checked.svg";
import BasketIcon from "@/assets/images/icon-basket.svg";
import TooltipIcon from "@/assets/images/icon-tooltip.svg";
import { Tooltip } from "@/components/Tooltip";
import { colors } from "@/theme";

// MSG-PDT-020. 줄바꿈은 Figma 그대로 둔다(BUG-271).
export const OWNED_TOOLTIP_MESSAGE =
  "이미 구매한 아이템은\n나의 소장템에 추가하여\n기록할 수 있습니다.";

type OwnedToggleProps = {
  isOwned: boolean;
  /** 툴팁을 닫기 전까지 바구니 옆에 ?를 둔다(PDT-008). */
  hasHelp: boolean;
  isTooltipOpen: boolean;
  isDisabled?: boolean;
  /** ? 표시 여부를 확인하기 전에는 자리만 두고 그리지 않는다(BUG-273). */
  isHidden?: boolean;
  /** TUT-03 나의 소장템 안내가 칩 위치(Spotlight)와 ? 위치(포인터 점)를 잰다(PDT-012). */
  chipRef?: RefObject<View | null>;
  helpRef?: RefObject<View | null>;
  onToggle: () => void;
  /** ?가 있는 동안에는 바구니·? 어디를 눌러도 부른다. 첫 1회 말풍선을 띄울지는 화면이 정한다. */
  onPressHelp: () => void;
  onCloseTooltip: () => void;
};

function Basket({ isOwned }: { isOwned: boolean }) {
  return (
    <View className="size-6 items-center justify-center">
      {isOwned ? <BasketCheckedIcon /> : <BasketIcon />}
    </View>
  );
}

// Figma OwnedToggle: 미소장→소장은 바구니가 먼저 바뀌고(0.1초) 칩이 넓어진다(0.18초). 해제는 0.18초. 곡선은 Figma Ease out.
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);
const OWN_LAYOUT = LinearTransition.delay(100).duration(180).easing(EASE_OUT);
const UNOWN_LAYOUT = LinearTransition.duration(180).easing(EASE_OUT);
// 두 전환 중 긴 쪽(0.28초)이 끝날 때까지 움직임을 켜 둔다.
const LAYOUT_ANIMATION_MS = 300;

/** Figma OwnedToggle. 미소장은 바구니(+?), 소장은 체크 바구니와 '나의 소장템'. 터치 높이 48. */
export function OwnedToggle({
  isOwned,
  hasHelp,
  isTooltipOpen,
  isDisabled = false,
  isHidden = false,
  chipRef,
  helpRef,
  onToggle,
  onPressHelp,
  onCloseTooltip,
}: OwnedToggleProps) {
  const isHelpVisible = !isOwned && hasHelp;
  const basketOnly = !isOwned && !hasHelp;
  // 소장·해제할 때만 움직인다. ? 표시 여부를 늦게 받아 칩이 늘어날 때는 바로 그린다(BUG-273).
  const [shownOwned, setShownOwned] = useState(isOwned);
  const isTransitioning = shownOwned !== isOwned;
  useEffect(() => {
    if (!isTransitioning) return;
    const timer = setTimeout(() => setShownOwned(isOwned), LAYOUT_ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [isOwned, isTransitioning]);
  const layout = isTransitioning ? (isOwned ? OWN_LAYOUT : UNOWN_LAYOUT) : undefined;
  return (
    // Figma 위시레벨 칩과 소장 칩 사이 12(BUG-213). 바구니만 있으면 48 터치 영역 안쪽 8에 4를 더한다.
    <View
      className={`h-12 flex-row items-center ${isHelpVisible ? "ml-3" : basketOnly ? "ml-1" : ""} ${isHidden ? "opacity-0" : ""}`}
      pointerEvents={isHidden ? "none" : "auto"}
    >
      {/* 바구니와 ?가 바탕 하나를 같이 써야 둘 사이에 이음선이 생기지 않는다(BUG-207). */}
      <Animated.View
        pointerEvents="none"
        layout={layout}
        style={{
          position: "absolute",
          left: basketOnly ? 8 : 0,
          right: basketOnly ? 8 : 0,
          // Figma OwnedToggle 모든 상태의 칩 높이 32(REQ-039).
          top: 8,
          height: 32,
          borderRadius: 999,
          backgroundColor: colors.gray[0],
        }}
      />
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="나의 소장템"
        accessibilityState={{ checked: isOwned, disabled: isDisabled }}
        disabled={isDisabled}
        // 디자인 확정: ?가 있으면 OwnedToggle 전체(80×48)가 한 터치 영역이다. 칩 양옆 8까지 받는다.
        onPress={isHelpVisible ? onPressHelp : onToggle}
        hitSlop={isHelpVisible ? { left: 8 } : undefined}
        className={
          isOwned || isHelpVisible ? "h-12 justify-center" : "size-12 items-center justify-center"
        }
      >
        {/* 상태마다 같은 칩을 다시 그려야 넓어지고 좁아지는 움직임이 이어진다. */}
        <Animated.View
          layout={layout}
          style={{
            borderRadius: 999,
            overflow: "hidden",
          }}
        >
          <View
            ref={chipRef}
            collapsable={false}
            className={
              isOwned
                ? "flex-row items-center gap-1 py-1 pl-2 pr-3"
                : isHelpVisible
                  ? "h-8 justify-center pl-2 pr-1"
                  : "size-8 items-center justify-center"
            }
          >
            <Basket isOwned={isOwned} />
            {isOwned ? (
              <Animated.View entering={FadeIn.delay(100).duration(180).easing(EASE_OUT)}>
                <Text numberOfLines={1} className="text-gray-900 font-label-12-semibold">
                  나의 소장템
                </Text>
              </Animated.View>
            ) : null}
          </View>
        </Animated.View>
      </Pressable>
      {isHelpVisible ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="나의 소장템 안내"
          disabled={isDisabled}
          onPress={onPressHelp}
          hitSlop={{ right: 8 }}
          className="h-12 justify-center"
        >
          <View className="h-8 justify-center pr-2">
            <View ref={helpRef} collapsable={false}>
              <TooltipIcon width={20} height={20} />
            </View>
          </View>
        </Pressable>
      ) : null}
      {/* Figma QA-UI-BUG 204:1753: 말풍선은 칩 왼쪽 13, 터치 영역 위 10. 꼬리 끝이 터치 영역 위에 닿는다(BUG-271). */}
      {isHelpVisible && isTooltipOpen ? (
        <View className="absolute bottom-[58px] left-[13px]">
          <Tooltip
            arrowPosition="bottom"
            maxWidthClassName="max-w-[340px]"
            message={OWNED_TOOLTIP_MESSAGE}
            onClose={onCloseTooltip}
          />
        </View>
      ) : null}
    </View>
  );
}
