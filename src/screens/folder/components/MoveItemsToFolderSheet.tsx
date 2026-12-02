import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import {
  FolderError,
  folderKeys,
  KEEP_OTHER_FOLDERS_REQUIRED,
  moveProductsToFolder,
} from "@/api/folders";
import { fetchExistingProductIds, productKeys } from "@/api/products";
import { Button } from "@/components/Button";
import { ActionModal } from "@/components/modal";
import { TOAST_MESSAGES } from "@/constants/messages";
import { useCreateFolder } from "@/hooks/useCreateFolder";
import { useFolders } from "@/hooks/useFolders";
import { isMissingProductError } from "@/screens/all/components/AddItemsToFolderSheet";
import type { FolderItem } from "@/screens/folder/components/FolderCard";
import { FOLDER_MESSAGES, moveItemsErrorMessage } from "@/screens/folder/constants/folderMessages";
import { FolderManageSheet } from "@/screens/item-detail/components/FolderManageSheet";

type MoveItemsToFolderSheetProps = {
  productIds: readonly string[];
  sourceFolderId: string;
  onClose: () => void;
  onMissingProducts: (ids: readonly string[]) => void;
  /** movedCount는 서버가 실제로 옮긴 개수다. 0이면 모두 이미 빠진 아이템이다. */
  onSuccess: (folderName: string, movedCount: number) => void;
};

function isKeepOtherFoldersRequired(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    error.message === KEEP_OTHER_FOLDERS_REQUIRED
  );
}

/** FLD-013 폴더 상세에서 고른 아이템을 다른 폴더 1개로 옮긴다. */
export function MoveItemsToFolderSheet({
  productIds,
  sourceFolderId,
  onClose,
  onMissingProducts,
  onSuccess,
}: MoveItemsToFolderSheetProps) {
  const queryClient = useQueryClient();
  const folders = useFolders();
  const createFolder = useCreateFolder();
  // 나의 소장템으로 옮길 때 다른 일반 폴더에도 든 아이템이 있으면 유지 여부를 묻는다(MSG-PDT-009).
  const [pendingTargetId, setPendingTargetId] = useState<string | null>(null);
  // Modal이 닫히며 다시 그려지기 전에 들어온 두 번째 탭이 같은 이동을 또 보내지 않게 한다.
  const pendingTargetRef = useRef<string | null>(null);
  const move = useMutation({
    mutationFn: ({ targetId, keep }: { targetId: string; keep?: boolean }) =>
      moveProductsToFolder(productIds, sourceFolderId, targetId, keep),
    onError: async (error) => {
      if (!isMissingProductError(error)) return;
      const existingIds = await fetchExistingProductIds(productIds).catch(() => null);
      if (!existingIds) return;
      const missingIds = productIds.filter((id) => !existingIds.has(id));
      if (missingIds.length > 0) onMissingProducts(missingIds);
    },
    onSettled: (_data, error) =>
      isKeepOtherFoldersRequired(error)
        ? undefined
        : Promise.all([
            queryClient.invalidateQueries({ queryKey: productKeys.all }),
            queryClient.invalidateQueries({ queryKey: folderKeys.all }),
          ]),
  });

  function finish(targetId: string, movedCount: number) {
    onSuccess(folders.data?.find((folder) => folder.id === targetId)?.name ?? "", movedCount);
  }

  function ask(targetId: string | null) {
    pendingTargetRef.current = targetId;
    setPendingTargetId(targetId);
  }

  function choose(keep: boolean) {
    const targetId = pendingTargetRef.current;
    ask(null);
    if (targetId)
      move.mutate({ targetId, keep }, { onSuccess: (movedCount) => finish(targetId, movedCount) });
  }

  async function handleCreateFolder(name: string) {
    const queryKey = folderKeys.list();
    const folderListQuery = queryClient.getQueryCache().find({ queryKey });
    const folder = await createFolder.mutateAsync(name);
    // 저장 도중 로그아웃으로 목록 캐시가 초기화되면 이전 계정의 폴더를 되살리지 않는다.
    if (folderListQuery === queryClient.getQueryCache().find({ queryKey })) {
      queryClient.setQueryData<FolderItem[]>(queryKey, (previous) =>
        previous && !previous.some(({ id }) => id === folder.id) ? [folder, ...previous] : previous,
      );
    }
    return folder;
  }

  return (
    <FolderManageSheet
      folders={folders.data ?? []}
      selectedFolderIds={[]}
      mode="move-items"
      disabledFolderId={sourceFolderId}
      title="이동할 폴더 선택"
      completeLabel="이동"
      onBack={onClose}
      backLabel="취소"
      onClose={onClose}
      onCreateFolder={folders.data ? handleCreateFolder : undefined}
      getCreateErrorMessage={(error) => {
        if (error instanceof FolderError) {
          if (error.reason === "limit") return FOLDER_MESSAGES.createLimit;
          if (error.reason === "duplicate") return FOLDER_MESSAGES.duplicateName;
        }
        return FOLDER_MESSAGES.createError;
      }}
      onComplete={async ([targetId]) => {
        let movedCount: number;
        try {
          movedCount = await move.mutateAsync({ targetId });
        } catch (error) {
          if (!isKeepOtherFoldersRequired(error)) throw error;
          move.reset();
          ask(targetId);
          return;
        }
        finish(targetId, movedCount);
      }}
      isCompleting={move.isPending}
      errorMessage={
        move.isError
          ? isMissingProductError(move.error)
            ? TOAST_MESSAGES.SELECT_ITEMS_UNAVAILABLE
            : moveItemsErrorMessage(productIds.length)
          : undefined
      }
      onErrorDismiss={move.reset}
      // overlay를 넘기면 시트의 새 폴더 이름 모달을 대신하므로 물을 때만 넘긴다.
      overlay={
        pendingTargetId === null ? undefined : (
          <ActionModal
            visible
            type="2Btn"
            title="기존 폴더에서도 삭제할까요?"
            description={"나의 소장템에 추가한 후,\n기존 폴더의 아이템을 유지할지 선택해 주세요."}
            secondaryAction={{ label: "유지하기", onPress: () => choose(true) }}
            primaryAction={{ label: "삭제하기", onPress: () => choose(false) }}
            onRequestClose={() => ask(null)}
          />
        )
      }
      folderListFallback={
        folders.isPending ? (
          <ActivityIndicator className="py-4" />
        ) : folders.isError ? (
          <View className="items-center gap-2 py-2">
            <Text className="text-gray-600 font-b2">폴더를 불러오지 못했습니다.</Text>
            <Button variant="secondary" onPress={() => void folders.refetch()}>
              다시 시도
            </Button>
          </View>
        ) : undefined
      }
    />
  );
}
