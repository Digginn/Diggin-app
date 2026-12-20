import { Pressable, Text, View } from "react-native";

import ChevronRight from "@/assets/images/icon-chevron-right.svg";
import DiggleIcon from "@/assets/images/nav/icon-nav-diggle-active.svg";
import { colors } from "@/theme";

const ICON_SIZE = 18;

type VotePromptProps = {
  onPress: () => void;
};

export function VotePrompt({ onPress }: VotePromptProps) {
  return (
    <Pressable
      accessibilityLabel="커뮤니티로 이동"
      accessibilityRole="button"
      className="flex-row items-center justify-center gap-[72px] border-t border-gray-300 bg-gray-100 py-2.5 pr-0.5 active:opacity-75"

      style={{ boxShadow: `0px -15px 30px 0px ${colors.gray[0]}` }}
      onPress={onPress}
    >
      <View className="flex-row items-center gap-[5px]">
        <DiggleIcon width={ICON_SIZE} height={ICON_SIZE} color={colors.gray[800]} />
        <Text className="text-gray-800 font-b3">혼자 결정하기 어렵다면?</Text>
      </View>
      {/* Figma 선 5×10·굵기 1.4. SVG 원본 크기에 선 두께 여백이 있어 줄이지 않고 간격에서 뺀다. */}
      <View className="flex-row items-center gap-[7.3px]">
        <Text className="text-gray-900 font-label-14">커뮤니티로 이동</Text>
        <ChevronRight />
      </View>
    </Pressable>
  );
}
