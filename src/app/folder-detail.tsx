import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { folderKeys, removeProductsFromFolder } from "@/api/folders";
import { fetchExistingProductIds, productKeys } from "@/api/products";
import { AppBar } from "@/components/app-bar";
import { ErrorState } from "@/components/ErrorState";
import { Spinner } from "@/components/Loading";
import { MemberOnly } from "@/components/MemberOnly";
import { ActionModal } from "@/components/modal";
import { TOAST_MESSAGES } from "@/constants/messages";
import { useFolders } from "@/hooks/useFolders";
import { useToast } from "@/hooks/useToast";
import { isMissingProductError } from "@/screens/all/components/AddItemsToFolderSheet";
import { SelectionActionBar } from "@/screens/all/components/SelectionActionBar";
import { toggleSelection } from "@/screens/all/domain/selection";
import { useSelectionBack } from "@/screens/all/hooks/useSelectionBack";
import { useDeleteProducts } from "@/screens/all/mutations/useDeleteProducts";
import { FolderItemsDeleteModal } from "@/screens/folder/components/FolderItemsDeleteModal";
import { FolderNameModal } from "@/screens/folder/components/FolderNameModal";
import {
  DELETE_ITEMS_EVERYWHERE_SUCCESS,
  FOLDER_MESSAGES,
  removeItemsSuccessMessage,
} from "@/screens/folder/constants/folderMessages";
import { FolderDetailScreen } from "@/screens/folder/FolderDetailScreen";
import { useDeleteFolder } from "@/screens/folder/mutations/useDeleteFolder";
import { useRenameFolder } from "@/screens/folder/mutations/useRenameFolder";
import { useFolderCounts } from "@/screens/folder/queries/useFolderCounts";
import { useFolderItems } from "@/screens/folder/queries/useFolderItems";
import type { WishLevelKey } from "@/types/wish-item";

function FolderDetailContent({ folderId }: { folderId: string }) {
  const params = useLocalSearchParams<{ name?: string; owned?: string }>();
  const router = useRouter();
  const [name, setName] = useState(params.name ?? "");
  const [isOldestFirst, setIsOldestFirst] = useState(false);
  const [query, setQuery] = useState("");
  const [wishLevel, setWishLevel] = useState<WishLevelKey | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const showToast = useToast();
  const items = useFolderItems(folderId, isOldestFirst ? "oldest" : "latest", wishLevel, query);
  // 아이템 변경 뒤 다시 불러올 때는 표시하지 않고 직접 당긴 새로고침에만 표시한다.
  const [isRefreshing, setIsRefreshing] = useState(false);
  const counts = useFolderCounts(folderId);
  const renameFolder = useRenameFolder();
  const deleteFolder = useDeleteFolder();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/folder"));

  // FLD-012 선택 모드. ALL 선택 모드와 같은 취소·뒤로가기 규칙을 쓴다.
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string> | null>(null);
  const [confirming, setConfirming] = useState<"cancel" | "remove" | null>(null);
  const isRemovingRef = useRef(false);
  const selectedCount = selectedIds?.size ?? 0;
  // 선택 모드에 들어갈 때마다 번호를 바꾼다. 늦게 온 응답은 보낸 때의 번호와 지금 선택을 확인한 뒤에만 반영한다.
  const [selectionId, setSelectionId] = useState(0);
  const latest = useRef({ selectedIds, selectionId });
  useEffect(() => {
    latest.current = { selectedIds, selectionId };
  }, [selectedIds, selectionId]);
  const remove = useMutation({
    mutationFn: (ids: string[]) => removeProductsFromFolder(ids, folderId),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
      ]),
  });
  const deleteEverywhere = useDeleteProducts();
  const isDeleting = remove.isPending || deleteEverywhere.isPending;

  function startSelect(itemId?: string) {
    setSelectedIds(new Set(itemId === undefined ? [] : [itemId]));
    setSelectionId((id) => id + 1);
  }

  const exitSelectMode = useCallback(() => {
    setSelectedIds(null);
    setConfirming(null);
  }, []);
  const handleCancel = useCallback(() => {
    if (confirming || isRemovingRef.current) return;
    if (selectedCount === 0) exitSelectMode();
    else setConfirming("cancel");
  }, [confirming, exitSelectMode, selectedCount]);
  const backSwipeHandlers = useSelectionBack(selectedIds !== null, handleCancel, exitSelectMode);

  /** 사라진 아이템을 선택에서 빼고 알린다. 남은 선택이 없으면 선택 모드도 끝낸다. */
  function handleMissingProducts(missingIds: readonly string[], forSelection: number) {
    const current = latest.current;
    if (!current.selectedIds || current.selectionId !== forSelection) return;
    const remaining = [...current.selectedIds].filter((id) => !missingIds.includes(id));
    if (remaining.length === 0) exitSelectMode();
    else setSelectedIds(new Set(remaining));
    showToast(TOAST_MESSAGES.SELECT_ITEMS_UNAVAILABLE, "error");
  }

  /** 서버가 처리한 개수가 0이면 모두 이미 빠진 아이템이라 완료 대신 알린다. */
  function finishSelection(processedCount: number, successMessage: string) {
    exitSelectMode();
    if (processedCount === 0) showToast(TOAST_MESSAGES.SELECT_ITEMS_UNAVAILABLE, "error");
    else showToast(successMessage, "success");
  }

  function handleRemove(isEverywhere: boolean) {
    if (isRemovingRef.current || !selectedIds?.size) return;
    isRemovingRef.current = true;
    const ids = [...selectedIds];
    const forSelection = selectionId;
    if (isEverywhere) {
      deleteEverywhere.mutate(ids, {
        onSuccess: () => finishSelection(ids.length, DELETE_ITEMS_EVERYWHERE_SUCCESS),
        onError: () => {
          if (latest.current.selectionId !== forSelection) return;
          exitSelectMode();
          showToast(TOAST_MESSAGES.SELECT_DELETE_FAILED, "error");
        },
        onSettled: () => {
          isRemovingRef.current = false;
        },
      });
      return;
    }
    remove.mutate(ids, {
      onSuccess: (removedCount) =>
        finishSelection(removedCount, removeItemsSuccessMessage(ids.length)),
      onError: async (error) => {
        setConfirming(null);
        if (isMissingProductError(error)) {
          const existingIds = await fetchExistingProductIds(ids).catch(() => null);
          const missingIds = existingIds ? ids.filter((id) => !existingIds.has(id)) : [];
          if (missingIds.length > 0) {
            return handleMissingProducts(missingIds, forSelection);
          }
        }
        // FLD-014 삭제 실패는 선택 모드를 끝내고 MSG-FOLDER-015를 띄운다.
        if (latest.current.selectionId !== forSelection) return;
        exitSelectMode();
        showToast(TOAST_MESSAGES.SELECT_DELETE_FAILED, "error");
      },
      onSettled: () => {
        isRemovingRef.current = false;
      },
    });
  }

  useEffect(() => {
    if (items.isError || counts.isError) showToast(TOAST_MESSAGES.SYS_001, "error");
  }, [items.isError, items.errorUpdatedAt, counts.isError, counts.errorUpdatedAt, showToast]);

  return (
    <>
      <FolderDetailScreen
        folderName={name}
        isOwnedFolder={params.owned === "1"}
        // ALL처럼 개수로 판단해 상단이 잠깐 보였다 사라지지 않게 하고, 필터 결과가 비면 상단을 남긴다.
        isEmpty={wishLevel === null && counts.data?.total === 0}
        items={items.data?.pages.flat() ?? []}
        savedItemCount={
          wishLevel ? (counts.data?.levels[wishLevel] ?? 0) : (counts.data?.total ?? 0)
        }
        levels={counts.data?.levels}
        isOldestFirst={isOldestFirst}
        onToggleSort={() => setIsOldestFirst((prev) => !prev)}
        onSubmitSearch={setQuery}
        wishLevel={wishLevel}
        onSelectWishLevel={(level) => setWishLevel((prev) => (prev === level ? null : level))}
        onEndReached={() => {
          if (items.hasNextPage && !items.isFetchingNextPage) void items.fetchNextPage();
        }}
        isRefreshing={isRefreshing}
        onRefresh={() => {
          setIsRefreshing(true);
          void Promise.all([items.refetch(), counts.refetch()]).finally(() =>
            setIsRefreshing(false),
          );
        }}
        onBack={goBack}
        onOpenItem={(item) =>
          router.push({ pathname: "/items/[id]", params: { id: item.id, from: "folder" } })
        }
        onEditFolder={() => setIsRenaming(true)}
        onDeleteFolder={() => setIsDeleteConfirmOpen(true)}
        selectedIds={selectedIds ?? undefined}
        onStartSelect={startSelect}
        onToggleItem={(item) => {
          if (selectedIds && !toggleSelection(selectedIds, item.id)) {
            showToast(TOAST_MESSAGES.SELECT_LIMIT, "error");
            return;
          }
          setSelectedIds(
            (previous) => previous && (toggleSelection(previous, item.id) ?? previous),
          );
        }}
        onCancelSelect={handleCancel}
        panHandlers={backSwipeHandlers}
        footer={
          selectedIds ? (
            <SelectionActionBar
              selectedCount={selectedCount}
              isDisabled={isDeleting}
              onDelete={() => {
                if (!isRemovingRef.current) setConfirming("remove");
              }}
            />
          ) : undefined
        }
      />
      <ActionModal
        visible={confirming === "cancel"}
        onRequestClose={() => setConfirming(null)}
        type="2Btn"
        scrimOpacity={0.36}
        title="선택을 취소하시겠습니까?"
        description="선택한 아이템이 모두 해제됩니다."
        secondaryAction={{ label: "선택 취소", onPress: exitSelectMode }}
        primaryAction={{ label: "계속 선택", onPress: () => setConfirming(null) }}
      />
      <FolderItemsDeleteModal
        key={selectionId}
        visible={confirming === "remove"}
        count={selectedCount}
        isDeleting={isDeleting}
        onDelete={handleRemove}
        // FLD-014 취소하면 선택도 모두 풀고 일반 목록으로 돌아간다. 삭제 요청 중에는 받지 않는다.
        onCancel={() => {
          if (!isRemovingRef.current) exitSelectMode();
        }}
      />
      {isRenaming && (
        <FolderNameModal
          initialName={name}
          onClose={() => setIsRenaming(false)}
          onSubmit={async (nextName) => {
            try {
              await renameFolder.mutateAsync({ id: folderId, name: nextName });
              setName(nextName);
              showToast(FOLDER_MESSAGES.renameSuccess, "success");
              return true;
            } catch {
              showToast(FOLDER_MESSAGES.renameError, "error");
              return false;
            }
          }}
        />
      )}
      <ActionModal
        visible={isDeleteConfirmOpen}
        type="2Btn"
        title="폴더 삭제하기"
        description={"삭제된 폴더는 복구할 수 없으며,\n폴더 내 아이템은 삭제되지 않습니다."}
        onRequestClose={() => setIsDeleteConfirmOpen(false)}
        secondaryAction={{
          label: "삭제하기",
          isDisabled: deleteFolder.isPending,
          onPress: () =>
            deleteFolder.mutate(folderId, {
              onSuccess: () => {
                setIsDeleteConfirmOpen(false);
                showToast(FOLDER_MESSAGES.deleteSuccess, "success");
                goBack();
              },
              onError: () => showToast(FOLDER_MESSAGES.deleteError, "error"),
            }),
        }}
        primaryAction={{ label: "취소", onPress: () => setIsDeleteConfirmOpen(false) }}
      />
    </>
  );
}

// 비회원 FOLDER 탭의 나의 소장템은 임시 ID("owned")라 로그인 후 실제 폴더 ID로 바꿔 연다.
function FolderDetailEntry() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isPlaceholder = id === "owned";
  const folders = useFolders(isPlaceholder);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const showToast = useToast();
  useEffect(() => {
    if (isPlaceholder && folders.isError) showToast(TOAST_MESSAGES.SYS_001, "error");
  }, [isPlaceholder, folders.isError, folders.errorUpdatedAt, showToast]);
  if (!isPlaceholder) return <FolderDetailContent folderId={id} />;
  const ownedId = folders.data?.find((folder) => folder.isOwnedItems)?.id;
  if (ownedId) return <FolderDetailContent folderId={ownedId} />;
  if (!folders.isError && !folders.data) return <Spinner />;
  if (folders.isError) {
    return (
      <FolderDetailScreen
        folderName="나의 소장템"
        isOwnedFolder
        isRefreshing={isRefreshing}
        onRefresh={() => {
          setIsRefreshing(true);
          void folders.refetch().finally(() => setIsRefreshing(false));
        }}
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/folder"))}
      />
    );
  }
  return (
    <View className="flex-1 bg-gray-0">
      <AppBar
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/folder"))}
      />
      <ErrorState
        message={"폴더를 불러오지 못했습니다.\n잠시 후 다시 시도해 주세요."}
        onRetry={() => void folders.refetch()}
      />
    </View>
  );
}

export default function FolderDetailRoute() {
  return (
    <MemberOnly>
      <FolderDetailEntry />
    </MemberOnly>
  );
}
