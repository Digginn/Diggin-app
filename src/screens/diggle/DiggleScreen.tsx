import { useQueryClient } from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { ensureCommunityWriteAllowed, restrictionMessage } from "@/api/accountAccess";
import FabGlow from "@/assets/images/folder/image-fab-glow.svg";
import { AppBar } from "@/components/app-bar";
import { NotificationButton } from "@/components/app-bar/NotificationButton";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Fab } from "@/components/Fab";
import { Spinner } from "@/components/Loading";
import { Post } from "@/components/Post";
import { REFRESH_TINT, RefreshArea } from "@/components/RefreshArea";
import { ReportFlow, type ReportTarget } from "@/components/ReportFlow";
import { TopTab } from "@/components/TopTab";
import { DIGGLE_EMPTY_MESSAGES, TOAST_MESSAGES } from "@/constants/messages";
import { useAuth } from "@/contexts/AuthContext";
import { useLoginGate } from "@/hooks/useLoginGate";
import { useToast } from "@/hooks/useToast";
import { trackEvent } from "@/lib/analytics";

import { communityKeys } from "./api/community";
import { FeaturedNotice } from "./components/FeaturedNotice";
import { useCommunityFeed } from "./queries/useCommunity";
import { formatCommunityAuthor } from "./utils/formatCommunityAuthor";
import { communityErrorMessage, formatCommunityTime } from "./utils/formatCommunityTime";

const FEED_BOTTOM_SPACE = 136;

const TABS = [
  { key: "all", label: "전체 게시글" },
  { key: "vote", label: "투표" },
];

export function DiggleScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { tab: requestedTab } = useLocalSearchParams<{ tab?: string }>();
  const tab = requestedTab === "vote" ? "vote" : "all";
  const { session, isRestoring } = useAuth();
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const { requireLogin, loginModal } = useLoginGate();
  const showToast = useToast();
  const network = useNetworkState();
  const isOffline = network.isConnected === false || network.isInternetReachable === false;
  const isCheckingConnection = network.isConnected === undefined;
  const feed = useCommunityFeed(tab, !isCheckingConnection && !isOffline);
  const posts = feed.data?.pages.flat() ?? [];
  const isOpeningWriter = useRef(false);
  const isFeedLoaded = !isCheckingConnection && !isOffline && feed.isSuccess;
  // 오프라인에서 실패한 공지는 다시 불러오지 않아, 연결이 돌아오면 피드와 함께 다시 불러온다(BUG-180).
  const wasOffline = useRef(isOffline);
  useEffect(() => {
    if (wasOffline.current && !isOffline)
      void queryClient.invalidateQueries({ queryKey: [...communityKeys.all, "featured-notice"] });
    wasOffline.current = isOffline;
  }, [isOffline, queryClient]);
  const navigation = useNavigation();
  const isReturning = useRef(false);
  const isViewPending = useRef(false);

  // 탭은 그대로인데 가려졌으면 게시글 상세처럼 위에 쌓인 화면이다. 거기서 돌아올 때는 탭에 새로 들어온 것으로 보지 않는다.
  useEffect(
    () =>
      navigation.addListener("blur", () => {
        const state = navigation.getState();
        isReturning.current = state?.routes[state.index]?.name === "diggle";
      }),
    [navigation],
  );

  useFocusEffect(
    useCallback(() => {
      if (!isReturning.current) isViewPending.current = true;
      isReturning.current = false;
    }, []),
  );

  // 탭에 들어와 조회에 성공한 뒤 1회 보낸다. 새로고침·추가 로드 중에는 다시 보내지 않는다.
  useFocusEffect(
    useCallback(() => {
      if (!isFeedLoaded || !isViewPending.current) return;
      isViewPending.current = false;
      trackEvent("community_view", { view_type: "feed" });
    }, [isFeedLoaded]),
  );

  // 좋아요·투표·댓글·앱 복귀도 피드를 다시 불러온다. 직접 당긴 새로고침에만 표시해야 멈춘 스피너가 뜨지 않는다.
  // 탭마다 진행 중인 새로고침을 따로 기억해, 여러 탭을 당겨도 각 탭의 완료가 자기 표시만 끄게 한다.
  const [refreshingTabs, setRefreshingTabs] = useState<Record<string, object>>({});
  const isRefreshing = tab in refreshingTabs;

  const refreshFeed = () => {
    if (isOffline) {
      showToast(TOAST_MESSAGES.SYS_001, "error");
      return;
    }
    void queryClient.invalidateQueries({ queryKey: [...communityKeys.all, "featured-notice"] });
    const target = tab;
    const token = {};
    setRefreshingTabs((current) => ({ ...current, [target]: token }));
    void feed.refetch().finally(() =>
      setRefreshingTabs((current) => {
        if (current[target] !== token) return current;
        const { [target]: _done, ...rest } = current;
        return rest;
      }),
    );
  };

  useFocusEffect(
    useCallback(() => {
      isOpeningWriter.current = false;
    }, []),
  );

  useEffect(() => {
    if (feed.error && posts.length > 0) showToast(communityErrorMessage(feed.error), "error");
  }, [feed.error, posts.length, showToast]);

  return (
    <View className="flex-1 bg-gray-0">
      <AppBar
        left="logo"
        right={<NotificationButton onPress={() => router.push("/notifications")} />}
      />
      <TopTab items={TABS} activeKey={tab} onChange={(key) => router.setParams({ tab: key })} />
      <FeaturedNotice />
      {isCheckingConnection && posts.length === 0 ? null : (isOffline || feed.isError) &&
        posts.length === 0 ? (
        <ErrorState
          // MSG-DIGGLE-012 목록 조회 실패 안내. ISS-143에서 상세 실패와 같은 문구로 통일했다.
          message={"게시글을 불러오지 못했습니다.\n잠시 후 다시 시도해 주세요."}
          onRetry={refreshFeed}
        />
      ) : isRestoring || (feed.isPending && !isOffline) ? (
        <View
          accessibilityLabel="게시글 불러오는 중"
          accessibilityState={{ busy: true }}
          className="gap-6 px-margin pt-6"
        >
          {[0, 1, 2].map((key) => (
            <View key={key} className="gap-3">
              <View className="h-4 w-3/4 rounded bg-gray-100" />
              <View className="h-32 rounded bg-gray-100" />
            </View>
          ))}
        </View>
      ) : (
        <RefreshArea isRefreshing={isRefreshing}>
          <FlatList
            data={posts}
            keyExtractor={(post) => post.id}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={refreshFeed}
                tintColor={REFRESH_TINT}
              />
            }
            onEndReached={() => {
              if (!isOffline && feed.hasNextPage && !feed.isFetching && !feed.isFetchNextPageError)
                void feed.fetchNextPage();
            }}
            onEndReachedThreshold={0.4}
            // BUG-136 빈 안내는 탭 아래부터 하단 바 위까지의 세로 가운데에 둔다.
            // DGL-02 마지막 글의 케밥 메뉴가 FAB에 가리지 않게 아래에 136px을 둔다.
            contentContainerStyle={
              posts.length === 0 ? { flexGrow: 1 } : { paddingBottom: FEED_BOTTOM_SPACE }
            }
            ListEmptyComponent={
              <View className="flex-1">
                <EmptyState
                  variant={tab === "all" ? "post" : "vote"}
                  message={DIGGLE_EMPTY_MESSAGES[tab]}
                />
              </View>
            }
            ListFooterComponent={
              feed.isFetchingNextPage ? (
                <View className="items-center py-5">
                  <Spinner />
                </View>
              ) : feed.isFetchNextPageError ? (
                <Button onPress={() => void feed.fetchNextPage()}>다시 시도</Button>
              ) : null
            }
            renderItem={({ item }) => (
              <Post
                type={item.type === "vote" ? "vote" : "all"}
                isPreview={item.isPreview}
                body={item.body}
                items={item.items}
                timeLabel={formatCommunityTime(item.createdAt)}
                authorLabel={formatCommunityAuthor(item.authorNickname, item.isMine)}
                likeCount={item.type === "post" ? (item.likeCount ?? undefined) : undefined}
                commentCount={item.commentCount ?? 0}
                onPressReport={
                  session && !item.isMine
                    ? () => setReportTarget({ type: "post", id: item.id })
                    : undefined
                }
                onPressBlock={
                  session && !item.isMine
                    ? () => setReportTarget({ type: "post", id: item.id, action: "block" })
                    : undefined
                }
                onPress={() =>
                  requireLogin(() =>
                    router.push({
                      pathname: item.type === "vote" ? "/votes/[id]" : "/posts/[id]",
                      params: { id: item.id },
                    }),
                  )
                }
              />
            )}
          />
        </RefreshArea>
      )}
      {/* Figma DGL-02 FAB: 버튼 가운데에 흰 원을 깔아 뒤 콘텐츠를 흐리게 가린다(BUG-181).
          버튼 위치(오른쪽 27·아래 24)는 그대로 두고 원의 가운데를 버튼 가운데에 맞춘다. */}
      <View pointerEvents="box-none" className="absolute -bottom-[49px] -right-[46px] size-[200px]">
        {/* Figma DGL-02 FAB의 White는 지름 160 원형 그라데이션이다(ALL·FOLDER는 200). */}
        <View pointerEvents="none" className="absolute left-5 top-5">
          <FabGlow width={160} height={160} />
        </View>
        <View className="absolute left-[73px] top-[73px]">
          <Fab
            accessibilityLabel={tab === "vote" ? "투표글 작성" : "게시글 작성"}
            isDisabled={isRestoring || isCheckingConnection}
            onPress={() =>
              requireLogin(() => {
                if (isOffline) {
                  showToast(TOAST_MESSAGES.SYS_001, "error");
                  return;
                }
                if (isOpeningWriter.current) return;
                isOpeningWriter.current = true;
                void ensureCommunityWriteAllowed()
                  .then(() => router.navigate(tab === "vote" ? "/votes/write" : "/posts/write"))
                  .catch((error) => {
                    isOpeningWriter.current = false;
                    showToast(
                      restrictionMessage(error) ??
                        communityErrorMessage(error, "게시글", TOAST_MESSAGES.SYS_002),
                      restrictionMessage(error) ? "notice" : "error",
                    );
                  });
              })
            }
          />
        </View>
      </View>
      <ReportFlow target={reportTarget} onClose={() => setReportTarget(null)} />
      {loginModal}
    </View>
  );
}
