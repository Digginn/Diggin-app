import { Text, View } from "react-native";

import { Button } from "@/components/Button";
import { colors } from "@/theme/colors";

type FolderManageButtonProps = {
  folderCount: number;
  /** Figma MSG-PDT-017: 소장 중인 상품은 '소장 중'으로 막는다. 소장 해제는 위 바구니로 한다. */
  isOwned?: boolean;
  onPress: () => void;
};

export function FolderManageButton({
  folderCount,
  isOwned = false,
  onPress,
}: FolderManageButtonProps) {
  const isSaved = folderCount > 0;
  if (isOwned) {
    return (
      <Button isDisabled accessibilityLabel="소장 중" onPress={onPress}>
        소장 중
      </Button>
    );
  }

  return (
    <Button
      variant={isSaved ? "secondary" : "primary"}
      bgColor={isSaved ? colors.gray[0] : undefined}
      className={`gap-1.5 ${isSaved ? "border-[1.5px] border-gray-900" : ""}`}
      accessibilityLabel={isSaved ? `폴더 관리, ${folderCount}개 폴더에 저장됨` : "폴더에 추가"}
      onPress={onPress}
    >
      {isSaved ? "폴더 관리" : "폴더에 추가"}
      {folderCount > 1 && (
        <View className="h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gray-900 px-[5px]">
          <Text className="text-center text-gray-0 font-label-12-semibold">
            {folderCount > 99 ? "99+" : folderCount}
          </Text>
        </View>
      )}
    </Button>
  );
}
