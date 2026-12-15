import { type ReactNode, useRef, useState } from "react";
import { Platform, Text, type TextInput, View } from "react-native";

import { HelperText, TextField } from "@/components/Field";
import { ActionModal } from "@/components/modal";
import { TextLimitCounter } from "@/components/TextLimitCounter";
import { useTextLimit } from "@/hooks/useTextLimit";
import { textLength } from "@/utils/text";

const INITIAL_FOLDER_NAME = "새 폴더";
const MAX_FOLDER_NAME_LENGTH = 30;
const MAX_FOLDER_NAME_FIELD_HEIGHT = 88;
// Android에서는 모달 창의 포커스가 준비된 뒤 입력 포커스를 요청해야 키보드가 열립니다.
const INPUT_FOCUS_DELAY_MS = 200;

function folderNameLength(name: string) {
  return textLength(name.trim());
}

type FolderNameModalProps = {
  initialName?: string;
  onClose: () => void;
  /** 문자열을 돌려주면 입력칸 아래 오류로 보여 주고 모달을 유지한다. */
  onSubmit?: (name: string) => boolean | string | void | Promise<boolean | string | void>;
  overlay?: ReactNode;
};

export function FolderNameModal({ initialName, onClose, onSubmit, overlay }: FolderNameModalProps) {
  const isEditing = initialName !== undefined;
  const inputRef = useRef<TextInput>(null);
  const [name, setName] = useState(initialName ?? INITIAL_FOLDER_NAME);
  const [hasEditedName, setHasEditedName] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const normalizedName = name.normalize("NFC").trim();
  const { limitInput, onSelectionChange, ...counter } = useTextLimit(
    name,
    MAX_FOLDER_NAME_LENGTH,
    folderNameLength,
  );
  const isOverNameLimit = counter.count > MAX_FOLDER_NAME_LENGTH;
  const canSubmit =
    (isEditing || hasEditedName) &&
    counter.count > 0 &&
    !isOverNameLimit &&
    !isSubmitting &&
    !!onSubmit;

  function handleClose() {
    if (!isSubmittingRef.current) onClose();
  }

  async function handleSubmit() {
    if (!canSubmit || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const result = await onSubmit?.(normalizedName);
      if (typeof result === "string") setSubmitError(result);
      else if (result !== false) onClose();
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <ActionModal
      visible
      scrimOpacity={0.36}
      overlay={overlay}
      isKeyboardAvoiding
      keyboardGap={isEditing ? 24 : 40}
      onShow={
        isEditing
          ? undefined
          : () => setTimeout(() => inputRef.current?.focus(), INPUT_FOCUS_DELAY_MS)
      }
      onRequestClose={handleClose}
      onClose={handleClose}
      title={isEditing ? "이름 수정하기" : "새 폴더 만들기"}
      description={
        isEditing ? "폴더의 이름을 수정해주세요." : "아이템을 담을 새 폴더를 만들어 주세요."
      }
      isPrimaryDisabled={!canSubmit}
      primaryAction={{ label: isEditing ? "수정 완료" : "폴더 만들기", onPress: handleSubmit }}
    >
      <View className="w-full gap-2">
        <Text className="text-gray-1000 font-b3">
          {isEditing ? "수정한 폴더 이름" : "폴더 이름"}
        </Text>
        <View>
          <TextField
            ref={inputRef}
            editable={!isSubmitting}
            selectTextOnFocus={!isEditing}
            accessibilityLabel={isEditing ? "수정한 폴더 이름" : "폴더 이름"}
            value={name}
            className="pr-16"
            growsTo={MAX_FOLDER_NAME_FIELD_HEIGHT}
            inputClassName={
              Platform.OS === "web"
                ? "max-h-[66px] !leading-[22px] [field-sizing:content]"
                : undefined
            }
            isError={isOverNameLimit || submitError !== null}
            onChangeText={(text) => {
              setName(limitInput(text.replace(/\r\n|[\r\n\u2028\u2029]/g, " ")));
              setHasEditedName(true);
              setSubmitError(null);
            }}
            onSelectionChange={onSelectionChange}
            returnKeyType="done"
            submitBehavior="submit"
            blurOnSubmit
            onSubmitEditing={handleSubmit}
          />
          <View pointerEvents="none" className="absolute inset-y-0 right-4 justify-center">
            <TextLimitCounter {...counter} limit={MAX_FOLDER_NAME_LENGTH} unit="" />
          </View>
        </View>
        {isOverNameLimit ? (
          <HelperText
            status="error"
            message={`폴더명은 최대 ${MAX_FOLDER_NAME_LENGTH}자까지 입력할 수 있습니다.`}
          />
        ) : submitError ? (
          <HelperText status="error" message={submitError} />
        ) : null}
      </View>
    </ActionModal>
  );
}
