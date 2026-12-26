import { type ImageSource } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  FlatList,
  type GestureResponderHandlers,
  Keyboard,
  Pressable,
  RefreshControl,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { IconKebab } from "@/assets/images/appbar";
import SearchIcon from "@/assets/images/folder/icon-detail-search.svg";
import SortIcon from "@/assets/images/folder/icon-sort.svg";
import { AppBar, SearchBar } from "@/components/app-bar";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/EmptyState";
import { FirstVisitGuide } from "@/components/FirstVisitGuide";
import { onVisibleItemsChanged } from "@/components/ProductImageFiller";
import { REFRESH_TINT, RefreshArea } from "@/components/RefreshArea";
import { WishLevel } from "@/components/WishLevel";
import { useFirstVisitGuide } from "@/hooks/useFirstVisitGuide";
import { useLinkDetectionPause } from "@/hooks/useLinkDetectionPause";
import { SelectModeBar } from "@/screens/all/components/SelectModeBar";
import type { WishLevelKey } from "@/types/wish-item";

import { FolderMenu } from "./components/FolderMenu";

export type FolderDetailItem = {
  id: string;
  name: string;
  price: number | string | null;
  brand?: string | null;
  thumbnailUrl?: string | null;
  thumbnailSource?: ImageSource | number;
  isOwned?: boolean;
};

type FolderDetailScreenProps = {
  folderName: string;
  items?: FolderDetailItem[];
  savedItemCount?: number;
  levels?: { high: number; medium: number; low: number };
  /** FLD-004 나의 소장템은 위시레벨 필터와 더보기 메뉴를 숨기고 카드에 Dim을 넣지 않는다. */
  isOwnedFolder?: boolean;
  /** 위시레벨 필터 없이 저장된 아이템이 0개로 확인된 폴더. */
  isEmpty?: boolean;
  isOldestFirst?: boolean;
  onToggleSort?: () => void;
  /** 입력이 멈추거나 검색을 누르면 넘긴다. 빈 문자열이면 검색을 푼다. */
  onSubmitSearch?: (query: string) => void;
  wishLevel?: WishLevelKey | null;
  onSelectWishLevel?: (level: WishLevelKey) => void;
  onEndReached?: () => void;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  onBack?: () => void;
  onSearch?: () => void;
  onPressMenu?: () => void;
  onEditFolder?: () => void;
  onDeleteFolder?: () => void;
  onOpenItem?: (item: FolderDetailItem) => void;
  /** FLD-012 선택 모드. 있으면 상단을 선택 바로 바꾸고 카드를 탭하면 선택·해제한다. */
  selectedIds?: ReadonlySet<string>;
  onStartSelect?: (itemId?: string) => void;
  onToggleItem?: (item: FolderDetailItem) => void;
  onCancelSelect?: () => void;
  /** 선택 모드 하단 버튼 바. 자체적으로 하단 안전 영역을 띄운다. */
  footer?: ReactNode;
  panHandlers?: GestureResponderHandlers;
};

const SEARCH_DELAY_MS = 300;

function DetailSearchIcon() {
  return (
    <View className="size-7 items-center justify-center">
      <SearchIcon />
    </View>
  );
}

export function FolderDetailScreen({
  folderName,
  items = [],
  savedItemCount = items.length,
  levels = { high: 0, medium: 0, low: 0 },
  isOwnedFolder = false,
  isEmpty = false,
  isOldestFirst = false,
  onToggleSort,
  onSubmitSearch,
  wishLevel = null,
  onSelectWishLevel,
  onEndReached,
  isRefreshing = false,
  onRefresh,
  onBack,
  onSearch,
  onPressMenu,
  onEditFolder,
  onDeleteFolder,
  onOpenItem,
  selectedIds,
  onStartSelect,
  onToggleItem,
  onCancelSelect,
  footer,
  panHandlers,
}: FolderDetailScreenProps) {
  const isSelectMode = selectedIds !== undefined;
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [titleBarHeight, setTitleBarHeight] = useState<number>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const hasSearchResults = submittedQuery.length > 0;
  // FLD-015 아이템이 있는 폴더에서만 첫 카드를 짚어 준다.
  const guide = useFirstVisitGuide("folder-detail", items.length > 0);
  useLinkDetectionPause(guide.isPending, true);
  const firstCardRef = useRef<View>(null);

  // ALL 검색(ALL-004)처럼 입력을 멈추면 검색한다. 글자마다 요청하지 않도록 잠깐 기다린다.
  useEffect(() => {
    const timer = setTimeout(() => {
      const query = searchQuery.trim();
      setSubmittedQuery(query);
      onSubmitSearch?.(query);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchQuery, onSubmitSearch]);
  const itemCountLabel = `${hasSearchResults ? "검색된 아이템" : "저장한 아이템"} ${(hasSearchResults ? items.length : savedItemCount).toLocaleString("ko-KR")}개`;
  const fillerCount = (3 - (items.length % 3)) % 3;
  const rows: (FolderDetailItem | null)[] = [
    ...items,
    ...Array.from({ length: fillerCount }, () => null),
  ];

  return (
    <SafeAreaView edges={footer ? [] : ["bottom"]} className="flex-1 bg-gray-0" {...panHandlers}>
      <StatusBar style="dark" />
      {isSelectMode ? (
        <SelectModeBar
          selectedCount={selectedIds.size}
          onCancel={() => onCancelSelect?.()}
          maxHeight={isSearching ? undefined : titleBarHeight}
        />
      ) : isSearching ? (
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          onClear={() => {
            setSearchQuery("");
            setSubmittedQuery("");
            onSubmitSearch?.("");
          }}
          onSubmitEditing={() => {
            const query = searchQuery.trim();
            if (!query) return;
            setSearchQuery(query);
            setSubmittedQuery(query);
            onSubmitSearch?.(query);
            Keyboard.dismiss();
          }}
          placeholder="찾고 싶은 아이템을 입력하세요"
          accessibilityLabel="폴더 내 아이템 검색어"
          onBack={() => {
            Keyboard.dismiss();
            setSearchQuery("");
            setSubmittedQuery("");
            onSubmitSearch?.("");
            if (!hasSearchResults) setIsSearching(false);
          }}
        />
      ) : (
        <AppBar
          title={folderName}
          isTitleLeftAligned
          isTitleWrapping
          onBarLayout={({ nativeEvent }) => setTitleBarHeight(nativeEvent.layout.height)}
          onBack={onBack}
          right={
            <>
              <AppBar.IconButton
                icon={DetailSearchIcon}
                accessibilityLabel="폴더 내 아이템 검색"
                onPress={() => {
                  setIsSearching(true);
                  onSearch?.();
                }}
              />
              {isOwnedFolder ? null : (
                <AppBar.IconButton
                  icon={IconKebab}
                  iconSize={24}
                  accessibilityLabel="폴더 상세 더보기"
                  onPress={() => {
                    setIsMenuOpen(true);
                    onPressMenu?.();
                  }}
                />
              )}
            </>
          }
        />
      )}
      {isEmpty ? (
        // BUG-056 ALL-03 Empty와 같은 구성에 폴더 문구만 바꾼다.
        // BUG-194 폴더명이 길어 제목이 여러 줄(한 줄 48)이 되어도 아이콘은 같은 높이에 둔다.
        <View
          className="flex-1"
          // 검색 중에는 제목 대신 높이가 고정된 검색창이라 늘어난 높이를 빼지 않는다.
          style={{ paddingBottom: isSearching ? 0 : Math.max(0, (titleBarHeight ?? 48) - 48) }}
        >
          <EmptyState message={`아직 ${folderName} 폴더에\n저장된 아이템이 없습니다.`} />
        </View>
      ) : (
        <>
          {/* FLD-08 선택 중에는 ChipStack Type=Selecting으로 위시레벨 없이 개수와 정렬만 둔다. */}
          <View className={isSelectMode ? "px-4 pt-4" : "gap-2 px-4 pt-4"}>
            {isSelectMode ? null : (
              <View className="h-[21px] flex-row items-center justify-between">
                <Text className="text-gray-1000 font-label-12-semibold">{itemCountLabel}</Text>
                {/* ALL과 같이 아이템이 있을 때만 두고, 선택 중에는 상단 바가 취소를 맡는다. */}
                {onStartSelect && items.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    className="active:opacity-75"
                    hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                    onPress={() => onStartSelect()}
                  >
                    <Text className="text-gray-900 font-label-14">선택</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            {/* FLD-012 선택 중에는 정렬을 막는다. */}
            <View
              className="h-12 flex-row items-center justify-between gap-1"
              pointerEvents={isSelectMode ? "none" : "auto"}
            >
              {isSelectMode ? (
                <Text className="flex-1 text-gray-1000 font-label-12-semibold">
                  {itemCountLabel}
                </Text>
              ) : (
                <View className="h-12 justify-center">
                  {isOwnedFolder ? null : (
                    <WishLevel
                      levels={levels}
                      label="위시레벨"
                      selected={wishLevel}
                      onSelect={onSelectWishLevel}
                    />
                  )}
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${isOldestFirst ? "오래된 순" : "최신 순"}, 정렬 변경`}
                className="h-12 flex-row items-center gap-1 active:opacity-75"
                onPress={onToggleSort}
              >
                <Text className="text-gray-600 font-label-12-semibold">
                  {isOldestFirst ? "오래된 순" : "최신 순"}
                </Text>
                <SortIcon />
              </Pressable>
            </View>
          </View>
          <RefreshArea isRefreshing={isRefreshing}>
            <FlatList
              className="flex-1"
              numColumns={3}
              data={rows}
              extraData={selectedIds}
              keyExtractor={(item, index) => item?.id ?? `filler-${index}`}
              columnWrapperClassName="gap-3"
              contentContainerClassName="gap-5 px-4 pb-6"
              onEndReached={onEndReached}
              onViewableItemsChanged={onVisibleItemsChanged}
              refreshControl={
                onRefresh ? (
                  <RefreshControl
                    refreshing={isRefreshing}
                    onRefresh={onRefresh}
                    tintColor={REFRESH_TINT}
                  />
                ) : undefined
              }
              renderItem={({ item, index }) => {
                if (!item) return <View className="flex-1" />;
                const card = (
                  <Card
                    {...item}
                    hasOwnedDim={!isOwnedFolder}
                    className="flex-1"
                    select={
                      isSelectMode ? (selectedIds.has(item.id) ? "selected" : "unselected") : "none"
                    }
                    onPress={
                      isSelectMode
                        ? () => onToggleItem?.(item)
                        : onOpenItem
                          ? () => onOpenItem(item)
                          : undefined
                    }
                    onLongPress={
                      onStartSelect
                        ? () => (isSelectMode ? onToggleItem?.(item) : onStartSelect(item.id))
                        : undefined
                    }
                  />
                );
                // TUT-04가 첫 카드 위치를 재도록 감싼다.
                return index === 0 ? (
                  <View ref={firstCardRef} collapsable={false} className="flex-1">
                    {card}
                  </View>
                ) : (
                  card
                );
              }}
            />
          </RefreshArea>
        </>
      )}
      {footer}
      {guide.isVisible && items.length > 0 && (
        <FirstVisitGuide
          kind="folder-detail"
          targets={{ card: firstCardRef }}
          onClose={guide.dismiss}
        />
      )}
      {isMenuOpen && (
        <FolderMenu
          placement="header"
          anchor={{ x: width - 64, y: insets.top, width: 48, height: 48 }}
          onClose={() => setIsMenuOpen(false)}
          onEdit={onEditFolder}
          onDelete={onDeleteFolder}
        />
      )}
    </SafeAreaView>
  );
}
