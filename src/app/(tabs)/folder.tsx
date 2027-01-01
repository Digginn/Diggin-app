import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect } from "react";

import { TOAST_MESSAGES } from "@/constants/messages";
import { useCreateFolder } from "@/hooks/useCreateFolder";
import { useFolders } from "@/hooks/useFolders";
import { useLoginGate } from "@/hooks/useLoginGate";
import { useProductCounts } from "@/hooks/useProductCounts";
import { useToast } from "@/hooks/useToast";
import { FolderScreen } from "@/screens/folder/FolderScreen";
import { useDeleteFolder } from "@/screens/folder/mutations/useDeleteFolder";
import { useRenameFolder } from "@/screens/folder/mutations/useRenameFolder";

export default function FolderRoute() {
  const router = useRouter();
  const { requireLogin, loginModal, isGuest } = useLoginGate();
  // 비회원은 조회하지 않고 화면 기본값인 빈 나의 소장템을 보여 준다(ONB-003).
  const folders = useFolders(!isGuest);
  const counts = useProductCounts("", !isGuest);
  const showToast = useToast();
  // FLD 탭은 처음 불러오기 실패만 전체 화면 오류로 보이고, 그 뒤에는 목록을 두고 MSG-SYS-001만 띄운다.
  const isRefetchFailed = !isGuest && folders.data !== undefined && folders.isError;
  // 뒤에 깔린 탭에서는 띄우지 않아 보이는 화면의 안내와 겹치지 않는다.
  // 실패한 순간 보이는 화면인지로 본다. 돌아올 때 지난 실패를 다시 알리지 않는다.
  const navigation = useNavigation();
  useEffect(() => {
    if (isRefetchFailed && navigation.isFocused()) showToast(TOAST_MESSAGES.SYS_001, "error");
  }, [isRefetchFailed, folders.errorUpdatedAt, navigation, showToast]);

  // AUTH-001 시안대로 비회원은 FOLDER 탭에 들어오면 로그인 모달을 본다.
  useFocusEffect(
    useCallback(() => {
      if (isGuest) requireLogin(() => undefined);
    }, [isGuest, requireLogin]),
  );
  const createFolder = useCreateFolder();
  const renameFolder = useRenameFolder();
  const deleteFolder = useDeleteFolder();

  return (
    <>
      <FolderScreen
        isGuest={isGuest}
        requireLogin={requireLogin}
        isError={!isGuest && folders.isError && folders.data === undefined}
        isLoading={!isGuest && folders.isPending}
        onRetry={() => void folders.refetch()}
        folders={isGuest ? undefined : (folders.data ?? [])}
        savedItemCount={counts.data?.total ?? 0}
        onNotifications={() => router.push("/notifications")}
        onOpenFolder={(folder) =>
          router.push({
            pathname: "/folder-detail",
            params: { id: folder.id, name: folder.name, owned: folder.isOwnedItems ? "1" : "" },
          })
        }
        onCreateFolder={async (name) => {
          await createFolder.mutateAsync(name);
        }}
        onRenameFolder={async (folder, name) => {
          await renameFolder.mutateAsync({ id: folder.id, name });
        }}
        onDeleteFolder={async (folder) => {
          await deleteFolder.mutateAsync(folder.id);
        }}
      />
      {loginModal}
    </>
  );
}
