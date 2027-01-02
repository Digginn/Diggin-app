import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { IconSearch } from "@/assets/images/appbar";
import PlusIcon from "@/assets/images/folder/icon-folder-plus.svg";
import FabGlow from "@/assets/images/folder/image-fab-glow.svg";
import { AppBar } from "@/components/app-bar";
import { NotificationButton } from "@/components/app-bar/NotificationButton";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { FirstVisitGuide } from "@/components/FirstVisitGuide";
import { ItemSaveFlow } from "@/components/ItemSaveFlow";
import { ActionModal } from "@/components/modal";
import { WishItemGrid } from "@/components/WishItemGrid";
import { WishLevel } from "@/components/WishLevel";
import { selectFolderSavedMessage, STATE_MESSAGES, TOAST_MESSAGES } from "@/constants/messages";
import { useFilterAfterLoad } from "@/hooks/useFilterAfterLoad";
import { useFirstVisitGuide } from "@/hooks/useFirstVisitGuide";
import { useItemSave } from "@/hooks/useItemSave";
import { useLinkDetectionPause } from "@/hooks/useLinkDetectionPause";
import { useLoginGate } from "@/hooks/useLoginGate";
import { useProductCounts } from "@/hooks/useProductCounts";
import { productListOptions, useProductList } from "@/hooks/useProductList";
import { useToast } from "@/hooks/useToast";
import { trackEvent } from "@/lib/analytics";
import { ItemLinkSheet } from "@/screens/save/components/ItemLinkSheet";
import type { WishItem, WishLevelKey } from "@/types/wish-item";

import { AddItemsToFolderSheet } from "./components/AddItemsToFolderSheet";
import { SelectionActionBar } from "./components/SelectionActionBar";
import { SelectModeBar } from "./components/SelectModeBar";
import { SortLabel, type SortOrder } from "./components/SortLabel";
import { WISH_LEVEL_HINT } from "./constants";
import { toggleSelection } from "./domain/selection";
import { useSelectionBack } from "./hooks/useSelectionBack";
import { useDeleteProducts } from "./mutations/useDeleteProducts";

const EMPTY_LEVELS = { high: 0, medium: 0, low: 0 };

export function AllScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const showToast = useToast();
  const guide = useFirstVisitGuide("all");
  const queryClient = useQueryClient();
  const loadFilter = useCallback(
    (next: { sortOrder: SortOrder; wishLevel: WishLevelKey | null }) =>
      queryClient.fetchInfiniteQuery(productListOptions(next.sortOrder, next.wishLevel)),
    [queryClient],
  );
  // ALL-001 오프라인이면 정렬·필터를 바꾸지 않고 기존 목록을 둔다.
  const [{ sortOrder, wishLevel }, changeFilter, setFilter] = useFilterAfterLoad(
    { sortOrder: "latest" as SortOrder, wishLevel: null as WishLevelKey | null },
    loadFilter,
  );
  // SAVE-014 저장 직후에는 새 아이템이 정렬·필터에 가려지지 않게 기본으로 되돌리고 목록을 맨 위부터 다시 그린다.
  const { savedAt } = useLocalSearchParams<{ savedAt?: string }>();
  const [handledSavedAt, setHandledSavedAt] = useState(savedAt);
  if (savedAt !== handledSavedAt) {
    setHandledSavedAt(savedAt);
    setFilter({ sortOrder: "latest", wishLevel: null });
  }

  const { requireLogin, loginModal, isGuest } = useLoginGate();
  const list = useProductList(sortOrder, wishLevel, "", !isGuest);
  const counts = useProductCounts("", !isGuest);
  const deleteProducts = useDeleteProducts();
  const isDeletingRef = useRef(false);
  const items = list.data?.pages.flat() ?? [];
  const totalCount = counts.data?.total ?? 0;
  const shownCount = wishLevel ? (counts.data?.levels[wishLevel] ?? 0) : totalCount;
  // 빈 화면 시안에는 상단 영역이 없다. 개수로 먼저 판단해야 상단이 잠깐 보였다 사라지지 않는다.
  // 필터 결과가 비었을 때는 필터를 풀 수 있게 상단을 남긴다.
  const isEmpty = isGuest || (wishLevel === null && totalCount === 0);
  // ALL-001 목록이 보이는 중에 다시 불러오지 못하면 전체 화면 오류 대신 목록을 두고 MSG-SYS-001만 띄운다(BUG-227).
  const hasList = list.data !== undefined && counts.data !== undefined;
  const isLoadFailed = list.isError || counts.isError;
  const isError = !hasList && isLoadFailed;
  const isRefetchFailed = hasList && isLoadFailed;
  // 상세 등 위 화면에서 바꾼 뒤 뒤에 깔린 ALL까지 다시 불러오다 실패해도 안내는 보이는 화면에서 한 번만 띄운다.
  // 실패한 순간 보이는 화면인지로 본다. 돌아올 때 지난 실패를 다시 알리지 않는다.
  useEffect(() => {
    if (isRefetchFailed && navigation.isFocused()) showToast(TOAST_MESSAGES.SYS_001, "error");
  }, [isRefetchFailed, list.errorUpdatedAt, counts.errorUpdatedAt, navigation, showToast]);
  const isLoading = !isGuest && (counts.isPending || list.isPending);

  const [isSelectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [isFolderSheetOpen, setFolderSheetOpen] = useState(false);
  const [confirming, setConfirming] = useState<"cancel" | "delete" | null>(null);
  const [isLinkSheetOpen, setLinkSheetOpen] = useState(false);
  // 열 때마다 입력을 비우려고 키를 바꾼다. 닫을 때 바꾸면 닫힘 애니메이션 없이 사라져 onDismiss 가 오지 않는다.
  const [linkSheetKey, setLinkSheetKey] = useState(0);
  // 링크 시트가 다 닫힌 뒤 불러올 링크. iOS 는 닫히는 중에 띄운 로딩 모달을 무시한다.
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const itemSave = useItemSave();
  useLinkDetectionPause(isLinkSheetOpen || isFolderSheetOpen || itemSave.isBusy);
  // 첫 진입 안내보다 감지 모달이 먼저 뜨면 안내가 가려져 빈 화면만 남는다.
  useLinkDetectionPause(guide.isPending, true);

  const selectedCount = selectedIds.size;

  // 선택 모드에서는 하단 작업 바가 탭바 자리를 대신한다.
  useLayoutEffect(() => {
    navigation
      .getParent()
      ?.setOptions({ tabBarStyle: isSelectMode ? { display: "none" } : undefined });
  }, [navigation, isSelectMode]);

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
    setFolderSheetOpen(false);
    setConfirming(null);
  }, []);

  function startSelect(itemId?: string) {
    setSelectedIds(new Set(itemId === undefined ? [] : [itemId]));
    setSelectMode(true);
  }

  function toggleItem(item: WishItem) {
    if (!toggleSelection(selectedIds, item.id)) {
      showToast(TOAST_MESSAGES.SELECT_LIMIT, "error");
      return;
    }
    setSelectedIds((prev) => toggleSelection(prev, item.id) ?? prev);
  }

  const handleCancel = useCallback(() => {
    if (confirming || isFolderSheetOpen || itemSave.isBusy || isDeletingRef.current) return;
    // 고른 게 없으면 되돌릴 것도 없으니 바로 빠져나간다.
    if (selectedCount === 0) exitSelectMode();
    else setConfirming("cancel");
  }, [confirming, exitSelectMode, isFolderSheetOpen, itemSave.isBusy, selectedCount]);
  const backSwipeHandlers = useSelectionBack(
    isSelectMode && !isGuest,
    handleCancel,
    exitSelectMode,
  );

  function handleMissingProducts(missingIds: readonly string[]) {
    const missing = new Set(missingIds);
    const remaining = [...selectedIds].filter((id) => !missing.has(id));
    if (remaining.length === 0) {
      exitSelectMode();
      showToast(TOAST_MESSAGES.SELECT_ITEMS_UNAVAILABLE, "error");
    } else {
      setSelectedIds(new Set(remaining));
    }
  }

  function handleDelete() {
    // 다시 그리기 전에 들어온 뒤로가기나 연타도 삭제 요청과 겹치지 않게 막는다.
    if (isDeletingRef.current || selectedCount === 0) return;
    isDeletingRef.current = true;
    deleteProducts.mutate([...selectedIds], {
      onSuccess: () => {
        showToast(TOAST_MESSAGES.SELECT_DELETED, "success");
        exitSelectMode();
      },
      onError: () => {
        setConfirming(null);
        showToast(TOAST_MESSAGES.SELECT_DELETE_FAILED, "error");
      },
      onSettled: () => {
        isDeletingRef.current = false;
      },
    });
  }

  function closeDeleteConfirmation() {
    if (!isDeletingRef.current) setConfirming(null);
  }

  return (
    <View className="flex-1 bg-gray-0" {...backSwipeHandlers}>
      {isSelectMode ? (
        <SelectModeBar selectedCount={selectedCount} onCancel={handleCancel} />
      ) : (
        <AppBar
          left="logo"
          right={
            <>
              <AppBar.IconButton
                icon={IconSearch}
                accessibilityLabel="검색"
                onPress={() => router.push("/all/search")}
              />
              <NotificationButton onPress={() => router.push("/notifications")} />
            </>
          }
        />
      )}

      {guide.isVisible ? (
        <View className="flex-1" />
      ) : isGuest ? (
        <EmptyState message={STATE_MESSAGES.allEmpty} />
      ) : isError ? (
        <ErrorState
          message={STATE_MESSAGES.allLoadFailed}
          onRetry={() => {
            void list.refetch();
            void counts.refetch();
          }}
        />
      ) : isLoading ? (
        <View className="flex-1" />
      ) : isEmpty ? (
        <EmptyState message={STATE_MESSAGES.allEmpty} />
      ) : (
        <>
          {/* FOLDER 상세처럼 개수·위시레벨·정렬은 고정하고 목록만 스크롤한다. */}
          {/* ALL-01 선택 중에는 ChipStack Type=Selecting으로 위시레벨 없이 개수와 정렬만 둔다. */}
          <View className={isSelectMode ? "px-[15.75px] pt-4" : "gap-2 px-[15.75px] pt-4"}>
            {isSelectMode ? null : (
              <View className="h-[21px] flex-row items-center justify-between">
                <Text className="text-gray-1000 font-label-12-semibold">
                  저장한 아이템 {shownCount}개
                </Text>
                {items.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    className="active:opacity-75"
                    hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                    onPress={() => startSelect()}
                  >
                    <Text className="text-gray-900 font-label-14">선택</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            <View className="h-12 flex-row items-center justify-between gap-1">
              {isSelectMode ? (
                <Text className="flex-1 text-gray-1000 font-label-12-semibold">
                  저장한 아이템 {shownCount}개
                </Text>
              ) : (
                <View>
                  <WishLevel
                    hasScrim
                    levels={counts.data?.levels ?? EMPTY_LEVELS}
                    hint={WISH_LEVEL_HINT}
                    selected={wishLevel}
                    onSelect={(level) =>
                      void changeFilter({
                        sortOrder,
                        wishLevel: wishLevel === level ? null : level,
                      })
                    }
                  />
                </View>
              )}
              <SortLabel
                value={sortOrder}
                onChange={(next) => void changeFilter({ sortOrder: next, wishLevel })}
              />
            </View>
          </View>

          <WishItemGrid
            key={savedAt}
            items={items}
            isLoading={list.isPending}
            onEndReached={() => {
              if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
            }}
            selectedIds={isSelectMode ? selectedIds : undefined}
            onItemPress={(item) =>
              isSelectMode ? toggleItem(item) : router.push(`/items/${item.id}?from=all`)
            }
            onItemLongPress={(item) => (isSelectMode ? toggleItem(item) : startSelect(item.id))}
          />
        </>
      )}

      {isSelectMode ? (
        <SelectionActionBar
          selectedCount={selectedCount}
          isDisabled={deleteProducts.isPending}
          onDelete={() => {
            if (!isDeletingRef.current) setConfirming("delete");
          }}
          onAddToFolder={() => {
            if (!isDeletingRef.current) setFolderSheetOpen(true);
          }}
        />
      ) : null}

      {isFolderSheetOpen && (
        <AddItemsToFolderSheet
          productIds={[...selectedIds]}
          onClose={() => setFolderSheetOpen(false)}
          onMissingProducts={handleMissingProducts}
          onSuccess={(folderCount) => {
            exitSelectMode();
            showToast(selectFolderSavedMessage(folderCount), "success");
          }}
        />
      )}

      <ItemLinkSheet
        key={`link-${linkSheetKey}`}
        visible={isLinkSheetOpen}
        onRequestClose={() => {
          // ISS-146 링크를 넣지 않고 닫은 경우. 저장 Flow 첫 단계라 직접 추가(direct)다.
          trackEvent("product_add_abandon", { last_step: "link_input", entry_point: "direct" });
          setLinkSheetOpen(false);
        }}
        onSubmit={(url) => {
          setLinkSheetOpen(false);
          // 안드로이드는 이어서 띄워도 무시되지 않아 기다릴 필요가 없다.
          if (Platform.OS === "ios") setPendingUrl(url);
          else void itemSave.start(url);
        }}
        onDismiss={() => {
          if (pendingUrl === null) return;
          void itemSave.start(pendingUrl);
          setPendingUrl(null);
        }}
      />

      <ItemSaveFlow itemSave={itemSave} />
      {loginModal}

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

      {/* FOLDER 탭처럼 오류 화면에서는 FAB를 숨겨 오프라인에서 저장을 시작하지 못하게 한다(BUG-116).
          첫 조회 중에도 숨겨 오류 화면이 뜨기 전 재시도 동안 보이지 않게 하고, TUT-01 시안에는 FAB가 없어 안내 중에도 숨긴다.
          비로그인은 저장할 계정이 없어 Figma ALL-03 Empty처럼 FAB를 두지 않는다(BUG-168). */}
      {!isGuest && !isSelectMode && !isError && !isLoading && !guide.isVisible ? (
        <View
          pointerEvents="box-none"
          className="absolute -bottom-[49px] -right-[49px] z-20 size-[200px]"
        >
          <View pointerEvents="none" className="absolute inset-0">
            <FabGlow />
          </View>
          <Pressable
            accessibilityLabel="아이템 추가"
            accessibilityRole="button"
            className="absolute left-[73px] top-[73px] size-[54px] items-center justify-center rounded-full bg-gray-900 shadow-[0_4px_20px_rgba(0,0,0,0.1)] active:opacity-75"
            onPress={() =>
              requireLogin(() => {
                setLinkSheetKey((key) => key + 1);
                setLinkSheetOpen(true);
              })
            }
          >
            <PlusIcon />
          </Pressable>
        </View>
      ) : null}

      <ActionModal
        visible={confirming === "delete"}
        onRequestClose={closeDeleteConfirmation}
        type="2Btn"
        scrimOpacity={0.36}
        title={`${selectedCount}개 아이템을 삭제하시겠습니까?`}
        description={
          "삭제한 아이템은 복구할 수 없습니다.\n게시글·투표에 올린 아이템 정보는 유지됩니다."
        }
        secondaryAction={{
          label: "삭제하기",
          isDisabled: deleteProducts.isPending,
          onPress: handleDelete,
        }}
        primaryAction={{
          label: "취소",
          isDisabled: deleteProducts.isPending,
          onPress: closeDeleteConfirmation,
        }}
      />
      {guide.isVisible && <FirstVisitGuide kind="all" onClose={guide.dismiss} />}
    </View>
  );
}
