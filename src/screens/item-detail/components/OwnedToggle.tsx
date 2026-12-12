import type { RefObject } from "react";
import { Pressable, Text, View } from "react-native";

import BasketCheckedIcon from "@/assets/images/icon-basket-checked.svg";
import BasketIcon from "@/assets/images/icon-basket.svg";
import TooltipIcon from "@/assets/images/icon-tooltip.svg";
import { Tooltip } from "@/components/Tooltip";

export const OWNED_TOOLTIP_MESSAGE =
  "나의 소장템에 추가하여 이미 가진 아이템으로 기록할 수 있습니다.";

type OwnedToggleProps = {
  isOwned: boolean;
  /** 툴팁을 닫기 전까지 바구니 옆에 ?를 둔다(PDT-008). */
  hasHelp: boolean;
  isTooltipOpen: boolean;
  isDisabled?: boolean;
  /** TUT-03 나의 소장템 안내가 바구니 아이콘 위치를 잰다(PDT-012). */
  basketRef?: RefObject<View | null>;
  onToggle: () => void;
  onOpenTooltip: () => void;
  onCloseTooltip: () => void;
};

function Basket({ isOwned, basketRef }: { isOwned: boolean; basketRef?: RefObject<View | null> }) {
  return (
    <View ref={basketRef} collapsable={false} className="size-6 items-center justify-center">
      {isOwned ? <BasketCheckedIcon /> : <BasketIcon />}
    </View>
  );
}

/** Figma OwnedToggle. 미소장은 바구니(+?), 소장은 체크 바구니와 '나의 소장템'. 터치 높이 48. */
export function OwnedToggle({
  isOwned,
  hasHelp,
  isTooltipOpen,
  isDisabled = false,
  basketRef,
  onToggle,
  onOpenTooltip,
  onCloseTooltip,
}: OwnedToggleProps) {
  const toggle = (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="나의 소장템"
      accessibilityState={{ checked: isOwned, disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onToggle}
      className={isOwned || hasHelp ? "h-12 justify-center" : "size-12 items-center justify-center"}
    >
      {isOwned ? (
        <View className="flex-row items-center gap-1 rounded-full bg-gray-0 py-1 pl-2 pr-3">
          <Basket isOwned basketRef={basketRef} />
          <Text className="text-gray-900 font-label-12-semibold">나의 소장템</Text>
        </View>
      ) : hasHelp ? (
        <View className="h-7 justify-center rounded-l-full bg-gray-0 pl-2 pr-1">
          <Basket isOwned={false} basketRef={basketRef} />
        </View>
      ) : (
        <View className="size-8 items-center justify-center rounded-full bg-gray-0">
          <Basket isOwned={false} basketRef={basketRef} />
        </View>
      )}
    </Pressable>
  );

  if (isOwned || !hasHelp) return toggle;

  return (
    // Figma ChipRow gap 8. 미소장(바구니만)은 48 터치 영역의 안쪽 여백이 같은 8을 만든다.
    <View className="ml-2 h-12 flex-row items-center">
      {toggle}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="나의 소장템 안내"
        disabled={isDisabled}
        onPress={onOpenTooltip}
        className="h-12 justify-center"
      >
        <View className="h-7 justify-center rounded-r-full bg-gray-0 pr-2">
          <TooltipIcon width={20} height={20} />
        </View>
      </Pressable>
      {isTooltipOpen ? (
        <View className="absolute bottom-[59px] left-[13px]">
          <Tooltip
            arrowPosition="bottom"
            message={OWNED_TOOLTIP_MESSAGE}
            onClose={onCloseTooltip}
          />
        </View>
      ) : null}
    </View>
  );
}
