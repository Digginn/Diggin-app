import { Platform, Pressable, Text, View } from "react-native";

import IconArrowLeft from "@/assets/images/icon-tooltip-arrow-left.svg";
import IconArrowTop from "@/assets/images/icon-tooltip-arrow-top.svg";
import IconCloseLeft from "@/assets/images/icon-tooltip-close-left.svg";
import IconCloseTop from "@/assets/images/icon-tooltip-close-top.svg";

type TooltipArrowPosition = "left" | "top" | "bottom";

type TooltipProps = {
  message: string;
  onClose: () => void;
  arrowPosition?: TooltipArrowPosition;
  className?: string;
  /** 문구에 줄바꿈을 넣은 넓은 말풍선(Figma ToolTip 최대 너비 340)에 쓴다. */
  maxWidthClassName?: string;
};

const ARROW_WIDTH = 13.8564;
const ARROW_HEIGHT = 10.5;
const CLOSE_SIZE = 12;

const tooltipIcons = {
  left: { Arrow: IconArrowLeft, Close: IconCloseLeft },
  top: { Arrow: IconArrowTop, Close: IconCloseTop },
  // Figma ToolTip Angle=Bottom은 위쪽 꼬리를 뒤집은 모양이다.
  bottom: { Arrow: IconArrowTop, Close: IconCloseTop },
} as const;

const arrowClassNames: Record<TooltipArrowPosition, string> = {
  top: "absolute -top-2.5 right-[25px]",
  left: "absolute left-[-10px] top-3",
  // Figma Polygon 틀(16)이 말풍선 왼쪽 11에 있고 삼각형(13.86)은 그 가운데에 그려진다.
  bottom: "absolute -bottom-2.5 left-[12px]",
};
const arrowRotations: Partial<Record<TooltipArrowPosition, string>> = {
  left: "-90deg",
  bottom: "180deg",
};

export function Tooltip({
  message,
  onClose,
  arrowPosition = "top",
  className,
  maxWidthClassName = "max-w-[193px]",
}: TooltipProps) {
  const { Arrow, Close } = tooltipIcons[arrowPosition];
  const isAndroid = Platform.OS === "android";

  return (
    <View
      className={`relative min-h-14 min-w-28 ${maxWidthClassName} justify-center self-start px-8 ${isAndroid ? "py-4" : "py-[18px]"} ${className ?? ""}`}
    >
      <View className="absolute inset-0 rounded-lg bg-gray-1000" pointerEvents="none" />
      <View
        pointerEvents="none"
        className={arrowClassNames[arrowPosition]}
        style={
          arrowRotations[arrowPosition]
            ? { transform: [{ rotate: arrowRotations[arrowPosition] }] }
            : undefined
        }
      >
        <Arrow width={ARROW_WIDTH} height={ARROW_HEIGHT} />
      </View>
      <Text
        className={`text-gray-0 font-b3 ${isAndroid ? "min-h-6" : ""}`}
        style={isAndroid ? { textAlignVertical: "center" } : undefined}
      >
        {message}
      </Text>
      <Pressable
        accessibilityLabel="툴팁 닫기"
        accessibilityRole="button"
        className="absolute -right-2.5 -top-2.5 size-12 items-center justify-center"
        onPress={onClose}
      >
        <Close width={CLOSE_SIZE} height={CLOSE_SIZE} />
      </Pressable>
    </View>
  );
}
