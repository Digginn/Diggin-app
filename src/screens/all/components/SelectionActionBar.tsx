import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";

type SelectionActionBarProps = {
  selectedCount: number;
  onDelete: () => void;
  onAddToFolder: () => void;
};

export function SelectionActionBar({
  selectedCount,
  onDelete,
  onAddToFolder,
}: SelectionActionBarProps) {
  const { bottom } = useSafeAreaInsets();
  const isEmpty = selectedCount === 0;

  return (
    <View
      className="flex-row gap-2 bg-gray-0 px-margin pt-5"
      style={{ paddingBottom: Math.max(bottom, 32) }}
    >
      <View className="flex-1">
        <Button variant="outline" isDisabled={isEmpty} hasDisabledOpacity onPress={onDelete}>
          삭제
        </Button>
      </View>
      <View className="flex-1">
        <Button isDisabled={isEmpty} hasDisabledOpacity onPress={onAddToFolder}>
          폴더에 추가
        </Button>
      </View>
    </View>
  );
}
