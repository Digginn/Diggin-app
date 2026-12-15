import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, Text, View } from "react-native";

import { addProductsToFolders, FolderError, folderKeys } from "@/api/folders";
import { fetchExistingProductIds, productKeys } from "@/api/products";
import { Button } from "@/components/Button";
import { selectFolderFailedMessage, TOAST_MESSAGES } from "@/constants/messages";
import { useCreateFolder } from "@/hooks/useCreateFolder";
import { useFolders } from "@/hooks/useFolders";
import { useToast } from "@/hooks/useToast";
import type { FolderItem } from "@/screens/folder/components/FolderCard";
import { FOLDER_MESSAGES } from "@/screens/folder/constants/folderMessages";
import { FolderManageSheet } from "@/screens/item-detail/components/FolderManageSheet";

type AddItemsToFolderSheetProps = {
  productIds: readonly string[];
  onClose: () => void;
  onMissingProducts: (ids: readonly string[]) => void;
  onSuccess: (folderCount: number) => void;
};

export function isMissingProductError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    error.message === "product_not_found"
  );
}

export function AddItemsToFolderSheet({
  productIds,
  onClose,
  onMissingProducts,
  onSuccess,
}: AddItemsToFolderSheetProps) {
  const queryClient = useQueryClient();
  const folders = useFolders();
  const createFolder = useCreateFolder();
  const showToast = useToast();
  const add = useMutation({
    mutationFn: (folderIds: string[]) => addProductsToFolders(productIds, folderIds),
    onError: async (error) => {
      if (!isMissingProductError(error)) {
        // MSG-ALL-009 시트를 닫고 선택은 그대로 둔 채 알린다.
        showToast(selectFolderFailedMessage(productIds.length), "error");
        onClose();
        return;
      }
      const existingIds = await fetchExistingProductIds(productIds).catch(() => null);
      if (!existingIds) return;
      const missingIds = productIds.filter((id) => !existingIds.has(id));
      if (missingIds.length > 0) onMissingProducts(missingIds);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
      ]),
  });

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
      mode="add-items"
      onClose={onClose}
      onCreateFolder={folders.data ? handleCreateFolder : undefined}
      getCreateErrorMessage={(error) => {
        if (error instanceof FolderError) {
          if (error.reason === "limit") return FOLDER_MESSAGES.createLimit;
          if (error.reason === "duplicate") return FOLDER_MESSAGES.duplicateName;
        }
        return FOLDER_MESSAGES.createError;
      }}
      onComplete={async (folderIds) => {
        await add.mutateAsync(folderIds);
        onSuccess(folderIds.length);
      }}
      isCompleting={add.isPending}
      errorMessage={
        add.isError && isMissingProductError(add.error)
          ? TOAST_MESSAGES.SELECT_ITEMS_UNAVAILABLE
          : undefined
      }
      onErrorDismiss={add.reset}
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
