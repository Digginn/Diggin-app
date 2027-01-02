import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { cssInterop } from "nativewind";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Platform,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { IconBack, IconKebab } from "@/assets/images/appbar";
import MemoSavedIcon from "@/assets/images/icon-memo-saved.svg";
import MemoIcon from "@/assets/images/icon-memo.svg";
import { AppBar } from "@/components/app-bar";
import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { FallbackImg } from "@/components/FallbackImg";
import { FirstVisitGuide } from "@/components/FirstVisitGuide";
import { WISH_LEVEL_HINT, WISH_LEVEL_HINT_WIDE } from "@/components/ItemInfoFields";
import { LoadingDialog } from "@/components/Loading";
import { ActionModal } from "@/components/modal";
import { requestProductImageNow } from "@/components/ProductImageFiller";
import { WishLevel } from "@/components/WishLevel";
import { STATE_MESSAGES, TOAST_MESSAGES, selectFolderSavedMessage } from "@/constants/messages";
import { useCreateFolder } from "@/hooks/useCreateFolder";
import { useFirstVisitGuide } from "@/hooks/useFirstVisitGuide";
import { useFolders } from "@/hooks/useFolders";
import { useLinkDetectionPause } from "@/hooks/useLinkDetectionPause";
import { useProductCounts } from "@/hooks/useProductCounts";
import { useToast } from "@/hooks/useToast";
import { trackEvent } from "@/lib/analytics";
import { useDeleteProducts } from "@/screens/all/mutations/useDeleteProducts";
import { FolderMenu } from "@/screens/folder/components/FolderMenu";
import { itemSaveErrorMessage } from "@/screens/save/domain/itemSaveError";
import { colors } from "@/theme";
import type { WishItem, WishLevelCounts } from "@/types/wish-item";

import { FolderManageButton } from "./components/FolderManageButton";
import { FolderManageSheet } from "./components/FolderManageSheet";
import { ItemEditSheet } from "./components/ItemEditSheet";
import { ItemInfo } from "./components/ItemInfo";
import { OwnedToggle } from "./components/OwnedToggle";
import { RecommendSection } from "./components/RecommendSection";
import { VotePrompt } from "./components/VotePrompt";
import { useIsImageDark } from "./hooks/useIsImageDark";
import { useSaveProductFolders } from "./mutations/useSaveProductFolders";
import { useSetOwned } from "./mutations/useSetOwned";
import { useUpdateProduct } from "./mutations/useUpdateProduct";
import { useProduct } from "./queries/useProduct";
import { useProductFolderIds } from "./queries/useProductFolderIds";
import { useProductMemo } from "./queries/useProductMemo";

const StyledImage = cssInterop(Image, { className: "style" });

// PDT-01 시안(375×812)의 이미지 높이 520 비율을 모든 기기에서 유지한다(BUG-009).
const HERO_HEIGHT_RATIO = 520 / 812;
const HERO_FRAME = "h-full w-full bg-gray-10 ";

// MVP 에서 추천 아이템을 빼기로 하면서 그만큼 이미지가 커졌다.
// 다시 넣을 때 true 로 바꾸면 된다.
const SHOWS_RECOMMEND = false;

const EMPTY_LEVELS: WishLevelCounts = { high: 0, medium: 0, low: 0 };

// TODO: 추천 아이템 API 연결 전까지 쓰는 임시 데이터.
const MOCK_RECOMMENDS: WishItem[] = Array.from({ length: 9 }, (_, index) => ({
  id: `recommend-${index}`,
  name: "아이템명",
  price: 0,
  brand: "브랜드명",
  thumbnailUrl: null,
}));

const ENTRY_POINTS = ["all", "folder", "search", "already_saved"] as const;
const isEntryPoint = (value: unknown): value is (typeof ENTRY_POINTS)[number] =>
  ENTRY_POINTS.includes(value as (typeof ENTRY_POINTS)[number]);

export function ItemDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const guide = useFirstVisitGuide("item-detail");
  // PDT-008 ? 툴팁을 닫기 전까지 바구니 옆에 ?를 두고, 닫으면 계정 기준으로 다시 보이지 않는다.
  const ownedHelp = useFirstVisitGuide("owned-tooltip");
  // BUG-273 ? 표시 여부를 받기 전에 그리면 칩이 32에서 64로 늘어난다. 정해진 뒤에 보이고,
  // 메모 화면 등에서 돌아와 다시 확인하는 동안에는 마지막 값을 써 칩이 깜빡이지 않는다.
  const checkedOwnedHelp = ownedHelp.isVisible || !ownedHelp.isPending ? ownedHelp.isVisible : null;
  const [lastOwnedHelp, setLastOwnedHelp] = useState<boolean | null>(null);
  if (checkedOwnedHelp !== null && checkedOwnedHelp !== lastOwnedHelp)
    setLastOwnedHelp(checkedOwnedHelp);
  const hasOwnedHelp = checkedOwnedHelp ?? lastOwnedHelp;
  const [isOwnedTooltipOpen, setOwnedTooltipOpen] = useState(false);
  // BUG-221 말풍선을 봤는지는 계정 기준으로 남긴다. 기록이 없으면 첫 터치에 말풍선부터 띄운다.
  const ownedTooltipUnseen = useFirstVisitGuide("owned-tooltip-seen");
  const showToast = useToast();
  const wishGuideRef = useRef<View>(null);
  const voteGuideRef = useRef<View>(null);
  const ownedGuideRef = useRef<View>(null);
  const ownedHelpGuideRef = useRef<View>(null);
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  // 공유·딥링크로 바로 열리면 돌아갈 화면이 없어 ALL로 보낸다.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/all"));

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (router.canGoBack()) return false;
        router.replace("/(tabs)/all");
        return true;
      });
      return () => subscription.remove();
    }, [router]),
  );
  const product = useProduct(id);
  const memo = useProductMemo(id, product.isSuccess);
  const viewedId = product.isSuccess ? id : null;
  const sentViewId = useRef<string | null>(null);
  // 상세를 새로 열 때만 1회 보낸다. 수정 시트·백그라운드 복귀 뒤 다시 조회해도 같은 화면에서는 보내지 않는다.
  // 추천 상품처럼 entry_point가 정해지지 않은 경로로 연 상세는 보내지 않는다.
  const viewedSource = product.data?.source;
  useEffect(() => {
    if (!viewedId || !viewedSource || sentViewId.current === viewedId || !isEntryPoint(from))
      return;
    sentViewId.current = viewedId;
    trackEvent("saved_product_view", {
      product_id: viewedId,
      entry_point: from,
      product_source: viewedSource,
    });
  }, [viewedId, viewedSource, from]);
  const counts = useProductCounts();
  const updateProduct = useUpdateProduct(id);
  const setOwned = useSetOwned(id);
  // isPending은 다시 그린 뒤에야 바구니를 막아, 그 사이 들어온 연타는 여기서 막는다.
  const isTogglingOwnedRef = useRef(false);
  const isOpeningFolderRef = useRef(false);
  const [isOpeningFolder, setOpeningFolder] = useState(false);
  const item = product.data?.values;
  const isOwned = product.data?.isOwned ?? false;

  /** PDT-008 바구니를 누르면 모달 없이 소장·해제하고 Toast로 알린다. 실패하면 상태를 바꾸지 않는다. */
  function toggleOwned() {
    // 폴더 목록을 불러오는 중에 소장하면 시트가 소장 전 목록으로 열려, 완료를 누를 때 소장이 풀린다.
    if (isTogglingOwnedRef.current || isOpeningFolderRef.current) return;
    isTogglingOwnedRef.current = true;
    const nextOwned = !isOwned;
    // 소장하면 ?가 사라지므로 열린 툴팁도 닫는다. 해제했을 때 닫지 않은 툴팁이 다시 뜨지 않게 한다.
    setOwnedTooltipOpen(false);
    setOwned.mutate(nextOwned, {
      onSuccess: () =>
        showToast(nextOwned ? TOAST_MESSAGES.PDT_017 : TOAST_MESSAGES.PDT_018, "success"),
      onError: () => showToast(TOAST_MESSAGES.SYS_001, "error"),
      onSettled: () => {
        isTogglingOwnedRef.current = false;
      },
    });
  }
  // 디자인 확정(BUG-221): ?는 칩이 처음 소장(Owned)이 된 순간부터 숨긴다. 말풍선을 닫아도 남는다.
  // 소장이 실패하면 남기고, 수정 화면에서 소장했거나 응답 전에 화면을 떠났어도 다음에 소장으로 보이면 숨긴다.
  useEffect(() => {
    if (isOwned && ownedHelp.isVisible) ownedHelp.dismiss();
  }, [isOwned, ownedHelp]);
  function openOwnedTooltip() {
    if (ownedTooltipUnseen.isVisible) ownedTooltipUnseen.dismiss();
    setOwnedTooltipOpen(true);
  }
  /**
   * 디자인 확정(BUG-221): ?가 있는 동안 계정에서 처음 1회는 바구니를 눌러도 말풍선부터 띄운다.
   * 한 번 본 뒤에는 바구니는 소장 전환, ?는 말풍선 다시 보기로 따로 동작한다.
   */
  function pressOwnedBasket() {
    if (!isOwned && hasOwnedHelp && ownedTooltipUnseen.isVisible) return openOwnedTooltip();
    toggleOwned();
  }
  const imageSourceUrl = product.data?.needsImage ? item?.sourceUrl : undefined;
  useEffect(() => {
    if (imageSourceUrl) requestProductImageNow(id, imageSourceUrl);
  }, [id, imageSourceUrl]);
  const [failed, setFailed] = useState(false);
  const [isEditOpen, setEditOpen] = useState(false);
  const [editError, setEditError] = useState<string>();
  const [bottomHeight, setBottomHeight] = useState(0);
  const [isFolderOpen, setFolderOpen] = useState(false);
  const folders = useFolders();
  const folderIds = useProductFolderIds(id);
  const createFolder = useCreateFolder();
  const saveFolders = useSaveProductFolders(id);
  const thumbnail = item?.thumbnailUrl && !failed ? item.thumbnailUrl : undefined;
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const heroHeight = Math.round(windowHeight * HERO_HEIGHT_RATIO);
  const isBackAreaDark = useIsImageDark(
    thumbnail,
    { width: windowWidth, height: heroHeight },
    { x: 0, y: insets.top, width: 48, height: 48 },
  );
  const isMoreAreaDark = useIsImageDark(
    thumbnail,
    { width: windowWidth, height: heroHeight },
    { x: windowWidth - 48, y: insets.top, width: 48, height: 48 },
  );
  const isMemoAreaDark = useIsImageDark(
    thumbnail,
    { width: windowWidth, height: heroHeight },
    { x: windowWidth - 96, y: insets.top, width: 48, height: 48 },
  );
  const hasMemo = Boolean(memo.data);
  const MemoStatusIcon = hasMemo ? MemoSavedIcon : MemoIcon;
  const [isMenuOpen, setMenuOpen] = useState(false);
  const [isDeleteOpen, setDeleteOpen] = useState(false);
  const deleteProduct = useDeleteProducts();
  // isPending은 다시 그린 뒤에야 버튼을 막아, 그 사이 들어온 연타·닫기는 여기서 막는다.
  const isDeletingRef = useRef(false);
  // 시트·모달 위에 클립보드 감지 모달이 겹치면 iOS가 무시하고 투명한 창만 남아 화면이 멈춘다.
  useLinkDetectionPause(isEditOpen || isFolderOpen || isMenuOpen || isDeleteOpen);
  useLinkDetectionPause(guide.isPending, true);
  const isHeaderDisabled = isEditOpen || isFolderOpen;
  const headerIconColor = (isDark: boolean) =>
    isHeaderDisabled ? "text-gray-400" : isDark ? "text-gray-0" : "text-gray-900";

  async function openFolderSheet() {
    // 바구니 소장 요청과 목록 갱신이 끝나기 전에 열면 소장 폴더가 빠진 옛 목록으로 저장해 소장이 풀린다.
    if (setOwned.isPending || isTogglingOwnedRef.current || isOpeningFolderRef.current) return;
    isOpeningFolderRef.current = true;
    setOpeningFolder(true);
    try {
      const [folderResult, folderIdsResult] = await Promise.all([
        folders.data && !folders.isError ? folders : folders.refetch(),
        folderIds.data && !folderIds.isError && !folderIds.isStale
          ? folderIds
          : folderIds.refetch(),
      ]);
      // 재조회가 실패해도 캐시된 이전 목록이 함께 오므로, 성공한 결과로만 연다.
      if (
        folderResult.isError ||
        folderIdsResult.isError ||
        !folderResult.data ||
        !folderIdsResult.data
      ) {
        showToast(TOAST_MESSAGES.SYS_001, "error");
        return;
      }
      saveFolders.reset();
      setFolderOpen(true);
    } finally {
      isOpeningFolderRef.current = false;
      setOpeningFolder(false);
    }
  }

  // 삭제하면 목록을 새로 고치면서 이 상품도 다시 불러와 "없음" 오류가 나는데, 곧 나가는 화면이라 무시한다.
  // 이미 보이는 상세는 오프라인으로 다시 불러오지 못해도 시트·선택 상태와 함께 그대로 둔다(PDT-003, BUG-237).
  const isOfflineRefetch = !!item && product.error?.message === "network_offline";
  if (
    product.isError &&
    !isOfflineRefetch &&
    !deleteProduct.isPending &&
    !deleteProduct.isSuccess
  ) {
    return (
      <View className="flex-1 bg-gray-0" style={{ paddingTop: insets.top }}>
        <AppBar.IconButton icon={IconBack} accessibilityLabel="뒤로 가기" onPress={goBack} />
        <ErrorState message={STATE_MESSAGES.loadFailed} onRetry={() => void product.refetch()} />
      </View>
    );
  }

  if (!item) {
    return (
      <View className="flex-1 bg-gray-0">
        <LoadingDialog visible message="아이템 정보를 불러오는 중입니다." />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-gray-0">
      <ScrollView contentContainerStyle={{ paddingBottom: bottomHeight }}>
        <View className="relative" style={{ height: heroHeight }}>
          {thumbnail ? (
            <StyledImage
              className={HERO_FRAME}
              contentFit="cover"
              autoplay={false}
              onError={() => setFailed(true)}
              source={thumbnail}
            />
          ) : (
            <FallbackImg size="detail" className={HERO_FRAME} />
          )}

          <LinearGradient
            colors={["transparent", "rgba(0, 0, 0, 0.5)"]}
            locations={[0.8, 1]}
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
            }}
          />

          {/* TODO: 추천 영역의 폴더 드롭다운은 Dropdown 에 배경 옵션이 생기면 붙인다. */}
          <View className="absolute left-0 top-0" style={{ paddingTop: insets.top }}>
            <AppBar.IconButton
              icon={IconBack}
              accessibilityLabel="뒤로 가기"
              onPress={goBack}
              disabled={isHeaderDisabled}
              className={headerIconColor(isBackAreaDark)}
            />
          </View>
          <View className="absolute right-0 top-0 flex-row" style={{ paddingTop: insets.top }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                memo.data === undefined ? "메모 열기" : hasMemo ? "메모 있음" : "메모 없음"
              }
              accessibilityState={{ disabled: isHeaderDisabled }}
              disabled={isHeaderDisabled}
              onPress={() => router.push({ pathname: "/items/memo", params: { productId: id } })}
              className="size-12 items-center justify-center"
            >
              {/* REQ-024 어두운 배경에서는 Gray900 벡터만 흰색으로 바꾸고 체크 배지 색은 유지한다. */}
              <View className={isHeaderDisabled ? "opacity-40" : ""}>
                <MemoStatusIcon color={isMemoAreaDark ? colors.gray[0] : colors.gray[900]} />
              </View>
            </Pressable>
            <AppBar.IconButton
              icon={IconKebab}
              iconSize={24}
              accessibilityLabel="아이템 더보기"
              onPress={() => setMenuOpen(true)}
              disabled={isHeaderDisabled}
              className={headerIconColor(isMoreAreaDark)}
            />
          </View>

          {/* PDT-001 나의 소장템 상품은 위시레벨이 없어 표시하지 않는다. PDT-008 오른쪽에 바구니를 둔다. */}
          <View className="absolute bottom-3 left-4 h-12 flex-row items-center">
            <View ref={wishGuideRef} collapsable={false} className="h-12 justify-center">
              {isOwned ? null : (
                <WishLevel
                  levels={counts.data?.levels ?? EMPTY_LEVELS}
                  openDirection="up"
                  chipClassName="h-8"
                  selected={item.wishLevel}
                  onSelect={(level) =>
                    updateProduct.mutate(
                      { wishLevel: level },
                      {
                        onSuccess: () => trackEvent("product_edit", { product_id: id }),
                        onError: () => showToast(TOAST_MESSAGES.ALL_005, "error"),
                      },
                    )
                  }
                  hint={WISH_LEVEL_HINT_WIDE}
                  hintSeenKey={WISH_LEVEL_HINT}
                />
              )}
            </View>
            <OwnedToggle
              isOwned={isOwned}
              // 소장 칩은 ?가 없어 바로 그린다.
              isHidden={hasOwnedHelp === null && !isOwned}
              hasHelp={hasOwnedHelp ?? false}
              isTooltipOpen={isOwnedTooltipOpen}
              isDisabled={setOwned.isPending || saveFolders.isPending || isOpeningFolder}
              chipRef={ownedGuideRef}
              helpRef={ownedHelpGuideRef}
              onToggle={pressOwnedBasket}
              onOpenTooltip={openOwnedTooltip}
              onCloseTooltip={() => setOwnedTooltipOpen(false)}
            />
          </View>
        </View>

        <View className="gap-6 pt-4">
          <View className="gap-[13px] px-4">
            {item.brand.trim() ? (
              <View className="w-full flex-row items-center justify-between gap-2">
                <Text numberOfLines={1} className="flex-1 text-gray-1000 font-label-14">
                  {item.brand}
                </Text>
              </View>
            ) : null}
            <ItemInfo
              name={item.name}
              price={item.price === "" ? null : Number(item.price)}
              sourceUrl={item.sourceUrl}
            />
          </View>
          {SHOWS_RECOMMEND ? (
            <RecommendSection
              items={MOCK_RECOMMENDS}
              onItemPress={(recommend) => router.push(`/items/${recommend.id}`)}
            />
          ) : null}
        </View>
      </ScrollView>

      <ItemEditSheet
        key={isEditOpen ? "open" : "closed"}
        visible={isEditOpen}
        initialValues={item}
        onRequestClose={() => {
          setEditOpen(false);
          setEditError(undefined);
        }}
        isSubmitting={updateProduct.isPending}
        errorMessage={editError}
        onErrorDismiss={() => setEditError(undefined)}
        onSubmit={(values, hasEditedWishLevel) =>
          updateProduct.mutate(
            {
              name: values.name,
              brand: values.brand,
              price: values.price,
              // 소장 해제 후 복구된 레벨이 편집 시트의 초깃값보다 늦게 도착할 수 있다.
              ...(!isOwned && hasEditedWishLevel && { wishLevel: values.wishLevel }),
            },
            {
              onSuccess: () => {
                trackEvent("product_edit", { product_id: id });
                setEditOpen(false);
                showToast(TOAST_MESSAGES.ALL_004, "success");
              },
              onError: (error) =>
                setEditError(
                  error.message.includes("restricted_product")
                    ? itemSaveErrorMessage(error)
                    : TOAST_MESSAGES.ALL_005,
                ),
            },
          )
        }
      />

      {isMenuOpen && (
        <FolderMenu
          placement="header"
          subject="아이템"
          // 메뉴 위쪽이 앱바(56) 아래에 붙도록 앵커 높이를 맞춘다. FolderMenu는 앵커 아래에서 4를 빼 둔다.
          anchor={{ x: windowWidth - 48, y: insets.top, width: 48, height: 60 }}
          onClose={() => setMenuOpen(false)}
          onEdit={() => setEditOpen(true)}
          onDelete={() => setDeleteOpen(true)}
        />
      )}

      {/* PDT-007 상세에서 삭제할 때도 ALL 선택 삭제와 같은 확인 모달(MSG-PDT-003)을 쓴다. */}
      <ActionModal
        visible={isDeleteOpen}
        type="2Btn"
        title="아이템을 삭제하시겠습니까?"
        description={
          "삭제한 아이템은 복구할 수 없습니다.\n게시글·투표에 올린 아이템 정보는 유지됩니다."
        }
        // 이미 보낸 삭제는 닫아도 진행되니 삭제 중에는 닫지 못하게 한다.
        onRequestClose={() => {
          if (!isDeletingRef.current) setDeleteOpen(false);
        }}
        secondaryAction={{
          label: "취소",
          isDisabled: deleteProduct.isPending,
          onPress: () => {
            if (!isDeletingRef.current) setDeleteOpen(false);
          },
        }}
        primaryAction={{
          label: "삭제하기",
          isDisabled: deleteProduct.isPending,
          onPress: () => {
            if (isDeletingRef.current) return;
            isDeletingRef.current = true;
            deleteProduct.mutate([id], {
              onSettled: () => {
                isDeletingRef.current = false;
              },
              onSuccess: () => {
                setDeleteOpen(false);
                showToast(TOAST_MESSAGES.ALL_007, "success");
                goBack();
              },
              onError: () => {
                setDeleteOpen(false);
                showToast(TOAST_MESSAGES.ALL_008, "error");
              },
            });
          },
        }}
      />

      {isFolderOpen && folders.data && folderIds.data && (
        <FolderManageSheet
          folders={folders.data}
          selectedFolderIds={folderIds.data}
          onClose={() => setFolderOpen(false)}
          onCreateFolder={(name) => createFolder.mutateAsync(name)}
          isCompleting={saveFolders.isPending}
          errorMessage={
            saveFolders.isError
              ? saveFolders.error.message === "network_offline"
                ? TOAST_MESSAGES.SYS_001
                : TOAST_MESSAGES.SYS_002
              : undefined
          }
          onErrorDismiss={saveFolders.reset}
          onComplete={(ids) =>
            saveFolders.mutateAsync(ids).then(() => {
              setFolderOpen(false);
              showToast(selectFolderSavedMessage(ids.length), "success");
            })
          }
        />
      )}

      <View
        className="absolute inset-x-0 bottom-0"
        onLayout={(event) => setBottomHeight(event.nativeEvent.layout.height)}
      >
        <View ref={voteGuideRef} collapsable={false}>
          <VotePrompt onPress={() => router.push("/diggle")} />
        </View>

        <View
          className="flex-row gap-gutter border-t border-gray-200 bg-gray-0 px-margin pt-3"
          style={{ paddingBottom: Math.max(40, insets.bottom) }}
        >
          <View className="flex-1">
            <Button
              variant="secondary"
              onPress={() => {
                trackEvent("external_product_click", {
                  product_id: id,
                  click_source: "my_product",
                });
                Linking.openURL(item.sourceUrl).catch(() =>
                  showToast(TOAST_MESSAGES.EXT_001, "error"),
                );
              }}
            >
              웹사이트 이동
            </Button>
          </View>
          <View className="flex-1">
            <FolderManageButton
              folderCount={folderIds.data?.length ?? 0}
              isOwned={isOwned}
              onPress={openFolderSheet}
            />
          </View>
        </View>
      </View>
      {guide.isVisible && (
        <FirstVisitGuide
          kind="item-detail"
          targets={{
            wish: wishGuideRef,
            vote: voteGuideRef,
            basket: ownedGuideRef,
            basketHelp: ownedHelpGuideRef,
          }}
          onClose={guide.dismiss}
        />
      )}
    </View>
  );
}
