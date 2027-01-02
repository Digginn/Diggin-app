import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import CheckboxOff from "@/assets/images/icon-consent-checkbox-off.svg";
import CheckboxOn from "@/assets/images/icon-consent-checkbox-on.svg";
import { Modal } from "@/components/modal/Modal";
import { ModalButton } from "@/components/modal/ModalButton";

type FolderItemsDeleteModalProps = {
  visible: boolean;
  count: number;
  isDeleting: boolean;
  onDelete: (isEverywhere: boolean) => void;
  onCancel: () => void;
};

/** FLD-014 MSG-FOLDER-016. 체크하면 ALL과 모든 폴더에서 아이템 자체를 지운다. */
export function FolderItemsDeleteModal({
  visible,
  count,
  isDeleting,
  onDelete,
  onCancel,
}: FolderItemsDeleteModalProps) {
  const [isEverywhere, setIsEverywhere] = useState(false);
  // 오프라인 실패 뒤 선택을 바꿔 다시 열 수 있어(ISS-181) 열 때마다 체크를 푼다.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setIsEverywhere(false);
  }
  const cancel = () => {
    if (!isDeleting) onCancel();
  };

  return (
    <Modal
      visible={visible}
      onRequestClose={cancel}
      scrimOpacity={0.36}
      className="px-2.5 pb-4 pt-2"
    >
      <View className="w-full items-center gap-4">
        <View className="w-full items-center gap-1 pt-2.5">
          <Text
            accessibilityRole="header"
            className="text-center text-gray-900 font-label-16-semibold"
          >
            {`선택한 아이템 ${count}개를 삭제하시겠습니까?`}
          </Text>
          <Text className="text-center text-gray-700 font-b3">
            {"폴더에서 삭제해도 아이템은\nALL 탭에 그대로 유지됩니다."}
          </Text>
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isEverywhere, disabled: isDeleting }}
          disabled={isDeleting}
          className="w-full items-center justify-center rounded-lg bg-gray-50 px-4 py-3"
          onPress={() => setIsEverywhere((value) => !value)}
        >
          <Text className="text-gray-600 font-label-14">ALL 탭 및 모든 폴더에서도 삭제할까요?</Text>
          <View className="absolute right-0 size-12 items-center justify-center">
            {isEverywhere ? <CheckboxOn /> : <CheckboxOff />}
          </View>
        </Pressable>
      </View>
      <View className="w-full flex-row gap-modal-action">
        <View className="flex-1">
          <ModalButton
            variant="secondary"
            action={{
              label: "삭제",
              isDisabled: isDeleting,
              onPress: () => onDelete(isEverywhere),
            }}
          />
        </View>
        <View className="flex-1">
          <ModalButton action={{ label: "취소", isDisabled: isDeleting, onPress: cancel }} />
        </View>
      </View>
    </Modal>
  );
}
