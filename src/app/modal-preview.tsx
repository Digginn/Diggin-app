import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { Button } from "@/components/Button";
import { ActionModal, FolderModal, ReportModal } from "@/components/modal";
import { AppUpdateNotice } from "@/screens/app-update/AppUpdateNotice";
import {
  getUpdateNotice,
  type ReleaseNotes,
  type UpdateNoticeKind,
} from "@/screens/app-update/updateNotice";

type PreviewModal = "folder" | "folderWithActions" | "link" | "report" | null;

const QA_PREVIOUS_VERSION = { version: "1.0.2", build: "11" };
const QA_VERSION_POLICY = {
  latestVersion: { version: "1.0.3", build: "12" },
  minimumSupportedVersion: QA_PREVIOUS_VERSION,
};
const QA_RELEASE_NOTES: ReleaseNotes = {
  title: "12월 2차 업데이트",
  changes: [
    "메모 작성, 수정 및 삭제 기능 추가",
    "나의 소장템 등록 및 해제 칩 추가",
    "네이버 가격비교 링크 직접 입력 지원",
    "앱 업데이트 및 변경사항 안내 기능 추가",
  ],
  minorChange: "그 외 UI 및 기타 오류 수정과 안정성 개선",
};

function FolderNameField() {
  return (
    <View className="w-[295px] gap-2">
      <Text className="text-gray-1000 font-b3">폴더 이름</Text>
      <TextInput
        className="h-12 rounded-field border border-gray-300 px-4 py-0 text-gray-700 font-label-16-medium"
        defaultValue="새 폴더"
        textAlignVertical="center"
      />
    </View>
  );
}

export default function ModalPreview() {
  const router = useRouter();
  const { update } = useLocalSearchParams<{ update?: "required" }>();
  const [previewModal, setPreviewModal] = useState<PreviewModal>(null);
  const [updateNotice, setUpdateNotice] = useState<UpdateNoticeKind | null>(null);
  const [lastRunVersion, setLastRunVersion] = useState(QA_PREVIOUS_VERSION);
  const closeModal = () => setPreviewModal(null);
  const closeUpdateNotice = () => setUpdateNotice(null);

  const previewAvailableUpdate = () =>
    setUpdateNotice(
      getUpdateNotice({
        ...QA_VERSION_POLICY,
        installedVersion: QA_PREVIOUS_VERSION,
        previousVersion: QA_PREVIOUS_VERSION,
      }),
    );

  const previewAfterUpdate = () => {
    const installedVersion = QA_VERSION_POLICY.latestVersion;
    const notice = getUpdateNotice({
      ...QA_VERSION_POLICY,
      installedVersion,
      previousVersion: lastRunVersion,
    });
    setLastRunVersion(installedVersion);
    setUpdateNotice(notice);
    if (!notice) Alert.alert("같은 버전에서는 안내를 다시 표시하지 않습니다.");
  };

  if (
    __DEV__ &&
    update === "required" &&
    getUpdateNotice({
      ...QA_VERSION_POLICY,
      installedVersion: { version: "1.0.1", build: "10" },
      previousVersion: { version: "1.0.1", build: "10" },
    }) === "required"
  ) {
    return <AppUpdateNotice kind="required" notes={QA_RELEASE_NOTES} onDismiss={router.back} />;
  }

  return (
    <View className="flex-1 bg-gray-100">
      <ScrollView contentContainerClassName="gap-4 px-margin py-16">
        <Text className="text-gray-900 font-h1">Modal</Text>
        <Text className="text-gray-700 font-b3">버튼을 눌러 모달 상태를 확인하세요.</Text>
        <Pressable
          className="h-12 items-center justify-center rounded-field bg-gray-900"
          onPress={() => setPreviewModal("folder")}
        >
          <Text className="text-gray-0 font-label-16-semibold">Modal1 (1Btn) 열기</Text>
        </Pressable>
        <Pressable
          className="h-12 items-center justify-center rounded-field bg-gray-900"
          onPress={() => setPreviewModal("folderWithActions")}
        >
          <Text className="text-gray-0 font-label-16-semibold">Modal1 (2Btn) 열기</Text>
        </Pressable>
        <Pressable
          className="h-12 items-center justify-center rounded-field bg-gray-900"
          onPress={() => setPreviewModal("link")}
        >
          <Text className="text-gray-0 font-label-16-semibold">Modal2 열기</Text>
        </Pressable>
        <Pressable
          className="h-12 items-center justify-center rounded-field bg-gray-900"
          onPress={() => setPreviewModal("report")}
        >
          <Text className="text-gray-0 font-label-16-semibold">ModalReport 열기</Text>
        </Pressable>
        {__DEV__ && (
          <View className="gap-3">
            <Text className="text-gray-900 font-label-20">업데이트 안내</Text>
            <Button onPress={previewAvailableUpdate}>일반 업데이트 중앙 모달</Button>
            <Button
              onPress={() =>
                router.push({ pathname: "/modal-preview", params: { update: "required" } })
              }
            >
              강제 업데이트 풀페이지
            </Button>
            <Button onPress={previewAfterUpdate}>업데이트 후 앱 실행</Button>
            <Button variant="secondary" onPress={() => setLastRunVersion(QA_PREVIOUS_VERSION)}>
              업데이트 후 안내 상태 초기화
            </Button>
          </View>
        )}
      </ScrollView>
      {updateNotice === "available" && (
        <AppUpdateNotice kind="available" notes={QA_RELEASE_NOTES} onDismiss={closeUpdateNotice} />
      )}
      {updateNotice === "updated" && (
        <AppUpdateNotice
          kind="updated"
          notes={QA_RELEASE_NOTES}
          version={QA_VERSION_POLICY.latestVersion.version}
          build={QA_VERSION_POLICY.latestVersion.build}
          onDismiss={closeUpdateNotice}
        />
      )}
      {previewModal === "folder" && (
        <ActionModal
          visible
          onRequestClose={closeModal}
          type="1Btn"
          title="새 폴더 만들기"
          description={`아이템을 담을 새 폴더를 만들어 주세요.
공개 폴더는 외부 링크로 공유가 가능해요.`}
          onClose={closeModal}
          primaryAction={{ label: "폴더 만들기", onPress: closeModal }}
        >
          <FolderNameField />
        </ActionModal>
      )}
      {previewModal === "folderWithActions" && (
        <ActionModal
          visible
          onRequestClose={closeModal}
          type="2Btn"
          title="새 폴더 만들기"
          description={`아이템을 담을 새 폴더를 만들어 주세요.
공개 폴더는 외부 링크로 공유가 가능해요.`}
          primaryAction={{ label: "폴더 만들기", onPress: closeModal }}
          secondaryAction={{ label: "돌아가기", onPress: closeModal }}
        >
          <FolderNameField />
        </ActionModal>
      )}
      {previewModal === "link" && (
        <FolderModal
          visible
          onRequestClose={closeModal}
          title="제목"
          productName="아이템명"
          description="소제목 혹은 설명글이 들어갑니다. 1줄만 노출"
          selectedFolderName="선물 리스트"
          onPressFolderSelect={() => Alert.alert("폴더 선택", "목록 UI는 추후 연결 예정입니다.")}
          onBack={closeModal}
          onLoad={closeModal}
          onSave={closeModal}
        />
      )}
      {previewModal === "report" && (
        <ReportModal
          visible
          onRequestClose={closeModal}
          onCancel={closeModal}
          onReport={closeModal}
        />
      )}
    </View>
  );
}
