import { getNetworkStateAsync } from "expo-network";
import { useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { BottomSheet } from "@/components/BottomSheet";
import { Button } from "@/components/Button";
import { HelperText, TextField } from "@/components/Field";
import { TOAST_MESSAGES } from "@/constants/messages";
import { findItemLink } from "@/utils/itemLink";

type ItemLinkSheetProps = {
  visible: boolean;
  onRequestClose: () => void;
  onSubmit: (url: string) => void;
  onDismiss?: () => void;
};

export function ItemLinkSheet({
  visible,
  onRequestClose,
  onSubmit,
  onDismiss,
}: ItemLinkSheetProps) {
  const [url, setUrl] = useState("");
  const [isError, setError] = useState(false);
  const [toast, setToast] = useState<string>();
  // 입력 변경·취소 직전의 응답이 새 요청을 제출하거나 해제하지 않도록 요청을 구분한다.
  const pendingCheckRef = useRef<symbol | null>(null);

  function cancel() {
    pendingCheckRef.current = null;
    onRequestClose();
  }

  async function handleSubmit() {
    // 입력 중에는 원문을 유지하고, 제목과 함께 붙여넣은 경우에만 제출 시 링크를 추출한다.
    const link = findItemLink(url);
    if (!link) {
      setError(true);
      // 시안 MSG-SAVE-004: 형식이 틀린 링크는 다른 링크를 넣으라고 안내한다.
      setToast(TOAST_MESSAGES.SAVE_005);
      return;
    }
    if (pendingCheckRef.current !== null) return;
    const request = Symbol();
    pendingCheckRef.current = request;
    const network = await getNetworkStateAsync().catch(() => null);
    if (pendingCheckRef.current !== request) return;
    pendingCheckRef.current = null;
    // MSG-SYS-001: 연결이 없으면 페이지를 열지 않고 시트와 입력한 링크를 그대로 둔다(BUG-178).
    if (network?.isConnected === false || network?.isInternetReachable === false) {
      setToast(TOAST_MESSAGES.SYS_001);
      return;
    }
    onSubmit(link);
  }

  return (
    <BottomSheet
      visible={visible}
      isScrimClosable={false}
      toastMessage={toast}
      toastVariant="error"
      onToastDismiss={() => setToast(undefined)}
      onRequestClose={cancel}
      onDismiss={onDismiss}
    >
      <ScrollView
        className="px-margin"
        contentContainerStyle={{ gap: 25 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-[30px]">
          <View className="items-center gap-1">
            <Text className="text-gray-1000 font-label-16-semibold">아이템 추가</Text>
            <Text className="text-center text-gray-700 font-b3">
              저장할 아이템 링크를 붙여넣어 주세요.{"\n"}링크를 붙여넣으면 아이템 정보를 불러옵니다.
            </Text>
          </View>

          <View className="gap-2">
            <Text className="text-gray-900 font-b3">아이템 링크</Text>
            <TextField
              autoCapitalize="none"
              isError={isError}
              keyboardType="url"
              placeholder="아이템 링크를 붙여넣어 주세요."
              value={url}
              onChangeText={(next) => {
                pendingCheckRef.current = null;
                setUrl(next);
                setError(false);
              }}
            />
            {isError ? (
              <HelperText status="error" message="https로 시작하는 아이템 링크를 입력해 주세요." />
            ) : null}
          </View>
        </View>

        <View className="flex-row gap-4">
          <Button className="flex-1" variant="secondary" onPress={cancel}>
            취소
          </Button>
          <Button className="flex-1" isDisabled={url.trim().length === 0} onPress={handleSubmit}>
            불러오기
          </Button>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}
