/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { setImmediate } = require("node:timers");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

const analyticsEvents = [];
const analytics = {
  trackEvent: (name, properties) => analyticsEvents.push([name, properties]),
  flushAnalytics: async () => {},
  syncAnalyticsConsent: async () => {},
};

const LOGIN_SOURCES = {
  "@/lib/loginIntent": "src/lib/loginIntent.ts",
  "@/hooks/useLoginGate": "src/hooks/useLoginGate.tsx",
};

function load(file, mocks = {}, globals = {}) {
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "..", file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (name) =>
        mocks[name] ??
        (name === "@/lib/analytics" ? analytics : undefined) ??
        (name === "@/components/ReportBlockMenu"
          ? { ReportBlockMenu: "ReportBlockMenu" }
          : name === "@/api/accountAccess"
            ? { ensureCommunityWriteAllowed: async () => undefined, restrictionMessage: () => null }
            : name.endsWith(".svg")
              ? name
              : LOGIN_SOURCES[name]
                ? load(LOGIN_SOURCES[name], mocks)
                : require(name)),
      ...globals,
    },
  );
  return module.exports;
}

function api(response, error = null) {
  const calls = [];
  const loaded = load("src/screens/diggle/api/community.ts", {
    "@/lib/supabase": {
      supabase: {
        rpc: async (name, args) => {
          calls.push({ name, args });
          return { data: response, error };
        },
      },
    },
  });
  return { ...loaded, calls };
}

const PREVIEW = {
  id: "12",
  type: "post",
  created_at: "2026-10-18T01:02:03.123456+00:00",
  content: "첫 줄 본문",
  items: [{ position: 1, image_url: null }],
};
const MEMBER = {
  ...PREVIEW,
  is_mine: false,
  author_nickname: "느긋한디기12",
  like_count: 0,
  is_liked: false,
  comment_count: 1,
  items: [
    {
      position: 1,
      image_url: null,
      name: "게시 시점 상품",
      brand: null,
      price: 0,
      url: "https://shop.test/snapshot",
    },
  ],
};

test("비회원 응답은 익명 UUID나 가짜 집계를 만들지 않고 미리보기로 매핑한다", async () => {
  const client = api([PREVIEW]);
  const [post] = await client.fetchCommunityFeed("all", null);
  assert.equal(post.isPreview, true);
  assert.equal(post.likeCount, null);
  assert.equal(post.items[0].url, null);
  assert.equal(post.items[0].name, null);
  assert.equal("authorId" in post, false);
  assert.equal(client.calls[0].name, "get_community_feed");
});

test("커서는 마이크로초 원본 시각과 id를 그대로 전달하고 사용자 id를 받지 않는다", async () => {
  const client = api([MEMBER]);
  const [post] = await client.fetchCommunityFeed("all", null);
  await client.fetchCommunityFeed("vote", post);
  const args = client.calls[1].args;
  assert.equal(args.after_created_at, PREVIEW.created_at);
  assert.equal(args.after_id, 12);
  assert.deepEqual(Object.keys(args).sort(), ["after_created_at", "after_id", "feed_type"]);
});

test("Snapshot의 null과 0원을 구분하고 없는 상세에 목업을 채우지 않는다", async () => {
  assert.equal((await api(MEMBER).fetchCommunityPost("12")).items[0].price, 0);
  assert.equal(
    (
      await api({ ...MEMBER, items: [{ ...MEMBER.items[0], price: null }] }).fetchCommunityPost(
        "12",
      )
    ).items[0].price,
    null,
  );
  assert.equal(await api(null).fetchCommunityPost("12"), null);
});

test("권한·네트워크 오류는 빈 성공 응답으로 바꾸지 않는다", async () => {
  const error = { code: "42501", message: "not_authenticated" };
  await assert.rejects(api(null, error).fetchCommunityPost("12"), (actual) => actual === error);
  await assert.rejects(
    api({ unexpected: true }).fetchCommunityFeed("all", null),
    /invalid_community_response/,
  );
  await assert.rejects(api(null).fetchCommunityPost("preview-1"), /invalid_post_id/);
});

test("댓글은 본인·글쓴이·탈퇴·익명번호만 매핑하고 원본 사용자 UUID를 보존하지 않는다", async () => {
  const client = api([
    {
      id: "2",
      created_at: PREVIEW.created_at,
      content: null,
      author_id: "must-not-retain",
      is_post_author: false,
      is_mine: false,
      is_withdrawn: true,
      anon_number: null,
    },
  ]);
  const [comment] = await client.fetchCommunityComments("12", null);
  assert.equal(comment.isWithdrawn, true);
  assert.equal(comment.body, null);
  assert.equal("authorId" in comment, false);
  assert.equal(client.calls[0].args.target_post_id, 12);
});

test("계정·비회원·탭별 조회 캐시는 분리한다", () => {
  const { communityKeys } = api([]);
  assert.notDeepEqual(communityKeys.feed("a", "all"), communityKeys.feed(null, "all"));
  assert.notDeepEqual(communityKeys.feed("a", "all"), communityKeys.feed("b", "all"));
  assert.notDeepEqual(communityKeys.feed("a", "all"), communityKeys.feed("a", "vote"));
});

test("조회 훅은 인증 복원을 기다리고 20개 미만이면 커서 요청을 종료한다", () => {
  let options;
  let auth = { session: null, isRestoring: true };
  const hooks = load("src/screens/diggle/queries/useCommunity.ts", {
    "@tanstack/react-query": {
      useInfiniteQuery: (value) => {
        options = value;
      },
      useQuery: (value) => {
        options = value;
      },
    },
    "@/contexts/AuthContext": { useAuth: () => auth },
    "../api/community": api([]),
  });
  hooks.useCommunityFeed("all");
  assert.equal(options.enabled, false);
  auth = { session: null, isRestoring: false };
  hooks.useCommunityFeed("all");
  assert.equal(options.enabled, true);
  hooks.useCommunityFeed("all", false);
  assert.equal(options.enabled, false, "오프라인·연결 확인 중에는 첫 조회를 시작하지 않는다");
  hooks.useCommunityFeed("all", true);
  assert.equal(options.enabled, true, "연결이 복구되면 목록 조회를 다시 활성화한다");
  assert.equal(options.getNextPageParam([]), undefined);
  const page = Array.from({ length: 20 }, (_, index) => ({
    id: String(index + 1),
    createdAt: PREVIEW.created_at,
  }));
  assert.equal(options.getNextPageParam(page).id, "20");
  hooks.useCommunityPost("12");
  assert.equal(options.enabled, false);
  auth = { session: { user: { id: "viewer" } }, isRestoring: false };
  hooks.useCommunityPost("12");
  assert.equal(options.enabled, true);
});

test("SYS-009 시간 경계와 네트워크/일반 실패 문구를 구분한다", () => {
  const { formatCommunityTime, communityErrorMessage } = load(
    "src/screens/diggle/utils/formatCommunityTime.ts",
  );
  const now = Date.parse("2026-10-18T12:00:00Z");
  const at = (seconds) => new Date(now - seconds * 1000).toISOString();
  for (const [seconds, expected] of [
    [59, "방금 전"],
    [60, "1분 전"],
    [3600, "1시간 전"],
    [86400, "어제"],
    [172800, "2일 전"],
  ])
    assert.equal(formatCommunityTime(at(seconds), now), expected);
  assert.match(communityErrorMessage(new Error("Network request failed")), /연결 상태/);
  // iOS 전역 fetch(expo/fetch)는 오프라인을 "fetch failed: …"로 알린다(BUG-130).
  assert.match(
    communityErrorMessage({
      message: "Error: fetch failed: The Internet connection appears to be offline.",
    }),
    /연결 상태/,
  );
  assert.match(communityErrorMessage({ message: "HTTP 500" }), /게시글/);
});

function voteClock() {
  let deviceNow = Date.parse("2026-10-18T16:59:00Z");
  let state = deviceNow;
  let tick;
  let onAppState;
  let cleanup;
  const receivedAt = deviceNow;
  const post = {
    id: "12",
    type: "vote",
    createdAt: "2026-10-17T12:00:00Z",
    serverNow: "2026-10-18T11:59:00Z",
  };
  const { useCommunityVoteTiming: renderTiming } = load(
    "src/screens/diggle/hooks/useCommunityVoteTiming.ts",
    {
      "react": {
        useState: () => [state, (update) => (state = update(state))],
        useEffect: (effect) => {
          cleanup = effect();
        },
      },
      "react-native": {
        AppState: {
          addEventListener: (_, handler) => {
            onAppState = handler;
            return { remove: () => (onAppState = undefined) };
          },
        },
      },
      "../utils/voteTiming": load("src/screens/diggle/utils/voteTiming.ts"),
    },
    {
      Date: class extends Date {
        static now() {
          return deviceNow;
        }
      },
      setInterval: (handler) => {
        tick = handler;
        return 1;
      },
      clearInterval: () => (tick = undefined),
    },
  );
  return {
    render: (value = post, updatedAt = receivedAt) => renderTiming(value, updatedAt),
    advance: (milliseconds) => (deviceNow += milliseconds),
    tick: () => tick?.(),
    activate: () => onAppState?.("active"),
    unmount: () => cleanup?.(),
    remount: () => {
      cleanup?.();
      state = deviceNow;
    },
    hasListeners: () => !!tick || !!onAppState,
    post,
  };
}

test("투표 상세는 서버 시각을 기준으로 남은 시간을 줄이고 24시간 경계에서 종료한다", () => {
  const clock = voteClock();
  assert.equal(clock.render().remainingLabel, "1분 남음");
  clock.advance(60_000);
  clock.tick();
  assert.equal(clock.render().isClosed, true);
  assert.equal(clock.render().remainingLabel, "투표가 종료되었습니다.");
  clock.unmount();
  assert.equal(clock.hasListeners(), false);
});

test("백그라운드에서 마감된 투표는 복귀 즉시 갱신한다", () => {
  const clock = voteClock();
  clock.render();
  clock.advance(120_000);
  clock.activate();
  assert.equal(clock.render().isClosed, true);
  clock.unmount();
});

test("오래된 캐시로 상세에 재진입해도 마감 상태를 유지하고 일반글은 타이머를 만들지 않는다", () => {
  const clock = voteClock();
  clock.render();
  clock.advance(120_000);
  clock.remount();
  assert.equal(clock.render().isClosed, true);
  clock.unmount();
  const ordinaryPost = voteClock();
  assert.equal(ordinaryPost.render({ ...ordinaryPost.post, type: "post" }), null);
  assert.equal(ordinaryPost.hasListeners(), false);
});

const communitySaveDomain = load("src/screens/diggle/domain/communitySave.ts");

function nodes(node, type) {
  if (!React.isValidElement(node)) return [];
  return [
    ...(node.type === type ? [node] : []),
    ...React.Children.toArray(node.props.children).flatMap((child) => nodes(child, type)),
    ...nodes(node.props.ListHeaderComponent, type),
    ...nodes(node.props.ListFooterComponent, type),
    ...(node.type === "FlatList"
      ? (node.props.data ?? []).flatMap((item) => nodes(node.props.renderItem({ item }), type))
      : []),
  ];
}

test("작성 권한 확인 중 연타해도 작성 화면을 한 번만 열고 목록 복귀 후에는 다시 열 수 있다", async () => {
  const state = screenMocks();
  let complete, reject, focus;
  let checks = 0;
  const routes = [];
  state.mocks["@/api/accountAccess"] = {
    ensureCommunityWriteAllowed: () => {
      checks++;
      return new Promise((resolve, fail) => {
        complete = resolve;
        reject = fail;
      });
    },
    restrictionMessage: () => null,
  };
  state.mocks["expo-router"].useRouter = () => ({
    push: (route) => routes.push(route),
    navigate: (route) => routes.push(route),
  });
  state.mocks["expo-router"].useFocusEffect = (callback) => {
    focus = callback;
  };
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const fab = nodes(DiggleScreen(), "Fab")[0];
  focus?.();
  fab.props.onPress();
  fab.props.onPress();
  assert.equal(checks, 1);
  complete();
  await new Promise((resolve) => setImmediate(resolve));
  fab.props.onPress();
  assert.equal(checks, 1, "화면 전환 중에도 중복 진입을 차단한다");
  assert.deepEqual(routes, ["/posts/write"]);
  focus();
  fab.props.onPress();
  assert.equal(checks, 2);
  complete();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(routes.length, 2);
  focus();
  fab.props.onPress();
  reject(new Error("offline"));
  await new Promise((resolve) => setImmediate(resolve));
  fab.props.onPress();
  assert.equal(checks, 4, "권한 확인 실패 후에는 재시도할 수 있다");
  complete();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(routes.length, 3);
});

test("DIGGLE 피드는 조회에 성공한 뒤에만 community_view를 보낸다", () => {
  for (const [feed, expected] of [
    [{ isPending: true, isSuccess: false }, 0],
    [{ isError: true, isSuccess: false }, 0],
    [{ isSuccess: true, data: { pages: [[]] } }, 1],
  ]) {
    const state = screenMocks({ feed });
    const focusEffects = [];
    state.mocks["expo-router"].useFocusEffect = (callback) => focusEffects.push(callback);
    const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
    analyticsEvents.length = 0;
    DiggleScreen();
    focusEffects.forEach((effect) => effect());
    assert.equal(
      analyticsEvents.filter(([name]) => name === "community_view").length,
      expected,
      JSON.stringify(feed),
    );
  }
});

test("오프라인·연결 확인 중에는 캐시가 성공 상태여도 피드 조회 이벤트를 보내지 않는다", () => {
  for (const network of [
    { isConnected: false, isInternetReachable: false },
    { isConnected: true, isInternetReachable: false },
    {},
  ]) {
    const state = screenMocks({ feed: { isSuccess: true, data: { pages: [[]] } } });
    state.mocks["expo-network"].useNetworkState = () => network;
    const focusEffects = [];
    state.mocks["expo-router"].useFocusEffect = (callback) => focusEffects.push(callback);
    const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
    analyticsEvents.length = 0;
    DiggleScreen();
    focusEffects.forEach((effect) => effect());
    assert.equal(analyticsEvents.length, 0, JSON.stringify(network));
  }
});

test("DIGGLE 피드는 게시글 상세에서 돌아올 때는 보내지 않고, 다른 탭에서 들어올 때는 다시 보낸다", () => {
  const state = screenMocks({ feed: { isSuccess: true, data: { pages: [[]] } } });
  const refs = [];
  let refCursor = 0;
  let onBlur;
  let activeTab = "diggle";
  let focusEffects = [];
  state.mocks.react = {
    ...state.mocks.react,
    useEffect: (effect) => void effect(),
    useRef: (initial) => {
      const index = refCursor++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
  };
  state.mocks["expo-router"].useNavigation = () => ({
    addListener: (event, listener) => {
      if (event === "blur") onBlur = listener;
      return () => {};
    },
    getState: () => ({ index: 0, routes: [{ name: activeTab }] }),
  });
  state.mocks["expo-router"].useFocusEffect = (callback) => focusEffects.push(callback);
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const focus = () => {
    refCursor = 0;
    focusEffects = [];
    DiggleScreen();
    focusEffects.forEach((effect) => effect());
  };
  const views = () => analyticsEvents.filter(([name]) => name === "community_view").length;
  analyticsEvents.length = 0;
  focus();
  assert.equal(views(), 1, "탭에 들어와 조회에 성공하면 보낸다");
  activeTab = "diggle";
  onBlur();
  focus();
  assert.equal(views(), 1, "게시글 상세처럼 위에 쌓인 화면에서 돌아오면 보내지 않는다");
  activeTab = "all";
  onBlur();
  focus();
  assert.equal(views(), 2, "다른 탭으로 갔다가 다시 들어오면 보낸다");
});

function screenMocks({
  session = { user: { id: "viewer" } },
  post = null,
  feed = {},
  comments = [],
  postResult = {},
  commentsResult = {},
  params = { id: "12" },
} = {}) {
  let destination;
  const toasts = [];
  const mocks = {
    "expo-network": { useNetworkState: () => ({ isConnected: true, isInternetReachable: true }) },
    "react": {
      ...React,
      useEffect: () => {},
      useCallback: (callback) => callback,
      useRef: (initial) => ({ current: initial }),
      useMemo: (callback) => callback(),
      useState: (initial) => [initial, () => {}],
    },
    "react-native": {
      View: "View",
      Text: "Text",
      FlatList: "FlatList",
      RefreshControl: "RefreshControl",
      ScrollView: "ScrollView",
      KeyboardAvoidingView: "KeyboardAvoidingView",
      Pressable: "Pressable",
      Platform: { OS: "android" },
      useWindowDimensions: () => ({ height: 812, width: 375 }),
      Keyboard: { isVisible: () => false, addListener: () => ({ remove() {} }), dismiss() {} },
      Linking: {
        openURL: async (url) => {
          destination = url;
        },
      },
    },
    "expo-router": {
      useFocusEffect: () => {},
      useNavigation: () => ({ addListener: () => () => {}, getState: () => undefined }),
      useLocalSearchParams: () => params,
      useRouter: () => ({
        dismissTo: (value) => {
          destination = value;
        },
        canGoBack: () => true,
        back: () => {},
        push: (value) => {
          destination = value;
        },
        replace: (value) => {
          destination = value;
        },
        setParams: () => {},
      }),
    },
    "expo-router/react-navigation": { usePreventRemove() {} },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "@/components/ReportFlow": { ReportFlow: "ReportFlow" },
    "@/components/CommentInput": { CommentInput: "CommentInput" },
    "@/components/CommentEditBanner": { CommentEditBanner: "CommentEditBanner" },
    "@/theme": load("src/theme/colors.ts"),
    "@/constants/comments": { COMMENT_MAX_LENGTH: 150 },
    "@/components/FloatingToolbar": { FloatingToolbar: "FloatingToolbar" },
    "./domain/comments": load("src/screens/diggle/domain/comments.ts"),
    "./domain/communitySave": communitySaveDomain,
    "./hooks/useCommentActions": {
      useCommentActions: () => ({
        changes: {},
        body: "",
        editing: null,
        deleteTarget: null,
        isSending: false,
        isDeleting: false,
      }),
    },
    "./hooks/useCommentLikes": {
      useCommentLikes: () => ({
        likeOf: (row) => ({ isLiked: row.isLiked ?? false, likeCount: row.likeCount ?? 0 }),
        toggle() {},
      }),
    },
    "./hooks/useCommunityLike": {
      useCommunityLike: (post) => ({
        likeCount: post?.likeCount ?? 0,
        isLiked: post?.isLiked ?? false,
        isPending: false,
        toggle() {},
      }),
    },
    "./hooks/useCommunityVote": {
      useCommunityVote: () => ({ isPending: false, choose() {} }),
    },
    "@/assets/images/appbar": { IconNotification: "IconNotification" },
    "@/components/app-bar": {
      AppBar: Object.assign(() => null, { IconButton: "IconButton", TextButton: "TextButton" }),
    },
    "@/components/app-bar/NotificationButton": { NotificationButton: "NotificationButton" },
    "@/components/Button": { Button: "Button" },
    "@/components/EmptyState": { EmptyState: "EmptyState" },
    "@/components/ErrorState": { ErrorState: "ErrorState" },
    "@/components/Fab": { Fab: "Fab" },
    "@/components/Loading": { Spinner: "Spinner" },
    "@/components/RefreshArea": { RefreshArea: "RefreshArea", REFRESH_TINT: undefined },
    "@/components/modal": { LoginRequiredModal: "LoginRequiredModal", ActionModal: "ActionModal" },
    "@/components/ToastText": { ToastText: "ToastText" },
    "@tanstack/react-query": { useQueryClient: () => ({ invalidateQueries: () => {} }) },
    "./api/community": { communityKeys: { all: ["community"] } },
    "./api/communityWrite": {
      deleteCommunityPost: async () => {},
      communityWriteError: () => "error",
    },
    "@/components/Post": { Post: "Post" },
    "@/components/TopTab": { TopTab: "TopTab" },
    "@/components/Comment": { Comment: "Comment" },
    "@/constants/messages": {
      DIGGLE_EMPTY_MESSAGES: { all: "empty", vote: "empty" },
      DIGGLE_TOAST_MESSAGES: { LIKE_002: "내 글에는 좋아요를 누를 수 없습니다." },
      TOAST_MESSAGES: {
        SYS_001: "연결 상태를 확인한 후 다시 시도해 주세요.",
        SYS_002: "요청을 처리하지 못했습니다. 다시 시도해 주세요.",
      },
    },
    "@/contexts/AuthContext": { useAuth: () => ({ session, isRestoring: false }) },
    "@/hooks/useToast": { useToast: () => (message) => toasts.push(message) },
    "@/utils/text": load("src/utils/text.ts"),
    "./queries/useCommunity": {
      useCommunityFeed: () => feed,
      useCommunityPost: () => ({ data: post, ...postResult }),
      useCommunityComments: () => ({
        data: { pages: [comments.map((row) => ({ parentId: null, replies: [], ...row }))] },
        ...commentsResult,
      }),
    },
    "./utils/formatCommunityTime": {
      formatCommunityTime: () => "방금 전",
      communityErrorMessage: load("src/screens/diggle/utils/formatCommunityTime.ts")
        .communityErrorMessage,
    },
    "./utils/formatCommunityAuthor": load("src/screens/diggle/utils/formatCommunityAuthor.ts"),
    "./components/FeaturedNotice": { FeaturedNotice: "FeaturedNotice" },
    "./components/NoticeHeader": { NoticeHeader: "NoticeHeader" },
    "./components/LikeCommentRow": { LikeCommentRow: "LikeCommentRow" },
    "./components/PostItemInfoSheet": { PostItemInfoSheet: "PostItemInfoSheet" },
    "./components/ProductImgGrid": { ProductImgGrid: "ProductImgGrid" },
    "./components/VoteBlock": { VoteBlock: "VoteBlock" },
    "./utils/voteTiming": load("src/screens/diggle/utils/voteTiming.ts"),
    "./hooks/useCommunityVoteTiming": {
      useCommunityVoteTiming: (post) =>
        post?.type === "vote"
          ? load("src/screens/diggle/utils/voteTiming.ts").getVoteTiming(
              Date.parse(post.createdAt),
              Date.parse(post.serverNow),
            )
          : null,
    },
  };
  return { mocks, toasts, destination: () => destination };
}

test("오프라인 첫 진입과 FAB 재시도는 스켈레톤·권한 요청 없이 연결 안내를 표시한다", () => {
  for (const tab of ["all", "vote"]) {
    const state = screenMocks({ feed: { isPending: true }, params: { tab } });
    state.mocks["expo-network"].useNetworkState = () => ({ isConnected: false });
    let checks = 0;
    state.mocks["@/api/accountAccess"] = {
      ensureCommunityWriteAllowed: async () => {
        checks++;
      },
      restrictionMessage: () => null,
    };
    const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
    const tree = DiggleScreen();
    assert.equal(
      nodes(tree, "View").some((node) => node.props.accessibilityLabel === "게시글 불러오는 중"),
      false,
    );
    assert.equal(nodes(tree, "ErrorState").length, 1);
    const fab = nodes(tree, "Fab")[0];
    fab.props.onPress();
    fab.props.onPress();
    assert.deepEqual(state.toasts, Array(2).fill("연결 상태를 확인한 후 다시 시도해 주세요."));
    assert.equal(checks, 0);
    assert.equal(state.destination(), undefined);
    nodes(tree, "ErrorState")[0].props.onRetry();
    assert.equal(state.toasts.length, 3);
  }
});

test("작성 권한 확인 도중 끊긴 연결과 서버 오류는 서로 다른 Toast를 표시한다", async () => {
  for (const [message, expected] of [
    ["TypeError: Network request failed", "연결 상태를 확인한 후 다시 시도해 주세요."],
    [
      "Error: fetch failed: The Internet connection appears to be offline.",
      "연결 상태를 확인한 후 다시 시도해 주세요.",
    ],
    ["HTTP 500", "요청을 처리하지 못했습니다. 다시 시도해 주세요."],
  ]) {
    const state = screenMocks();
    state.mocks["@/api/accountAccess"] = {
      ensureCommunityWriteAllowed: async () => {
        throw { message };
      },
      restrictionMessage: () => null,
    };
    const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
    nodes(DiggleScreen(), "Fab")[0].props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(state.toasts, [expected]);
    assert.equal(state.destination(), undefined);
  }
});

test("연결 확인 중에는 스켈레톤을 표시하지 않고 오프라인 전환 시 기존 게시글을 유지한다", async () => {
  const state = screenMocks({ feed: { isPending: true } });
  state.mocks["expo-network"].useNetworkState = () => ({});
  let { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const tree = DiggleScreen();
  assert.equal(nodes(tree, "ErrorState").length, 0, "미확정 상태를 오프라인으로 오인하지 않는다");
  assert.equal(
    nodes(tree, "View").some((node) => node.props.accessibilityLabel === "게시글 불러오는 중"),
    false,
  );
  assert.equal(nodes(tree, "Fab")[0].props.isDisabled, true);

  const post = await api(MEMBER).fetchCommunityPost("12");
  const cached = screenMocks({ feed: { data: { pages: [[post]] } } });
  cached.mocks["expo-network"].useNetworkState = () => ({
    isConnected: true,
    isInternetReachable: false,
  });
  ({ DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", cached.mocks));
  const cachedTree = DiggleScreen();
  assert.equal(nodes(cachedTree, "ErrorState").length, 0);
  assert.equal(nodes(cachedTree, "Post").length, 1);
});

test("비회원 상세 직접 진입은 로그인 안내로 차단하고 없는 글에 목업을 보여주지 않는다", () => {
  let state = screenMocks({ session: null });
  let { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  assert.equal(nodes(PostDetailScreen({}), "LoginRequiredModal")[0].props.visible, true);
  state = screenMocks();
  ({ PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks));
  assert.match(nodes(PostDetailScreen({}), "EmptyState")[0].props.message, /찾을 수 없습니다/);
});

test("삭제·숨김된 공지 상세는 이전 화면으로 돌아가 MSG-NOTI-004를 안내한다", () => {
  const state = screenMocks({ postResult: { isSuccess: true } });
  const toasts = [];
  let wentBack = 0;
  state.mocks.react = { ...state.mocks.react, useEffect: (effect) => effect() };
  state.mocks["@/hooks/useToast"] = {
    useToast: () => (message, variant) => toasts.push([message, variant]),
  };
  state.mocks["@/constants/messages"].TOAST_MESSAGES.NOTI_004 =
    "삭제되었거나 더 이상 볼 수 없는 콘텐츠입니다.";
  const router = state.mocks["expo-router"].useRouter();
  state.mocks["expo-router"].useRouter = () => ({ ...router, back: () => wentBack++ });
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const tree = PostDetailScreen({ type: "notice" });
  assert.deepEqual(toasts, [["삭제되었거나 더 이상 볼 수 없는 콘텐츠입니다.", "error"]]);
  assert.equal(wentBack, 1);
  assert.equal(nodes(tree, "EmptyState").length, 0);

  toasts.length = 0;
  PostDetailScreen({});
  assert.deepEqual(toasts, [], "일반 게시글은 기존 안내 화면을 유지한다");
});

test("상품 저장은 게시글·Snapshot 위치로 이동하고 취소 후 해당 정보 시트를 복원한다", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  const state = screenMocks({ post });
  const hooks = [];
  let cursor = 0,
    onFocus;
  state.mocks.react = {
    ...state.mocks.react,
    useRef: (initial) => {
      const index = cursor++;
      return (hooks[index] ??= { current: initial });
    },
    useState: (initial) => {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = initial;
      return [
        hooks[index],
        (value) => {
          hooks[index] = value;
        },
      ];
    },
  };
  state.mocks["expo-router"].useFocusEffect = (callback) => {
    onFocus = callback;
  };
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const render = () => {
    cursor = 0;
    return PostDetailScreen({});
  };
  nodes(render(), "ProductImgGrid")[0].props.onPressInfo(post.items[0]);
  nodes(render(), "PostItemInfoSheet")[0].props.onSaveToAll();
  const destination = state.destination();
  assert.equal(destination.pathname, "/posts/save");
  assert.equal(destination.params.postId, "12");
  assert.equal(destination.params.itemId, "1");
  assert.equal(nodes(render(), "PostItemInfoSheet")[0].props.visible, false);
  onFocus();
  const restored = nodes(render(), "PostItemInfoSheet")[0];
  assert.equal(restored.props.visible, true);
  assert.equal(restored.props.name, post.items[0].name);
  // 저장에 성공하고 돌아오면 정보 시트를 다시 열지 않는다.
  restored.props.onSaveToAll();
  communitySaveDomain.markCommunityItemSaved(post.items[0].id);
  onFocus();
  assert.equal(nodes(render(), "PostItemInfoSheet")[0].props.visible, false);
});

test("회원 피드는 all 탭에서도 투표글 유형으로 라우팅하고 마지막 페이지는 더 요청하지 않는다", () => {
  const state = screenMocks({
    feed: {
      data: {
        pages: [
          [{ id: "12", type: "vote", body: "vote", items: [], createdAt: PREVIEW.created_at }],
        ],
      },
      hasNextPage: false,
    },
  });
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const list = nodes(DiggleScreen(), "FlatList")[0];
  const card = list.props.renderItem({ item: list.props.data[0] });
  assert.equal(card.props.type, "vote");
  card.props.onPress();
  assert.equal(state.destination().pathname, "/votes/[id]");
  list.props.onEndReached();
});

test("추가 페이지 실패에도 기존 목록을 유지하고 명시적 재시도를 제공한다", () => {
  let retries = 0;
  const state = screenMocks({
    feed: {
      data: { pages: [[{ id: "12" }]] },
      hasNextPage: true,
      isFetchNextPageError: true,
      fetchNextPage: () => {
        retries++;
      },
    },
  });
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const list = nodes(DiggleScreen(), "FlatList")[0];
  assert.equal(list.props.data.length, 1);
  assert.equal(list.props.contentContainerStyle.paddingBottom, 136, "DGL-02 목록 끝 여백");
  list.props.onEndReached();
  assert.equal(retries, 0);
  list.props.ListFooterComponent.props.onPress();
  assert.equal(retries, 1);
});

test("상세는 실제 댓글 라벨을 표시하고 조회 화면에서 가짜 쓰기 동작을 제공하지 않는다", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  const state = screenMocks({
    post,
    comments: [
      {
        id: "1",
        authorNickname: "느긋한디기12",
        isPostAuthor: true,
        body: "글쓴이 댓글",
        createdAt: PREVIEW.created_at,
      },
      {
        id: "2",
        authorNickname: "다정한디기34",
        isMine: true,
        anonNumber: 1,
        body: "\n  줄바꿈\r\n\n\t　댓글  \n",
        createdAt: PREVIEW.created_at,
      },
      { id: "3", isWithdrawn: true, body: null, createdAt: PREVIEW.created_at },
    ],
  });
  let hookIndex = 0;
  let reportTarget;
  state.mocks.react.useState = (initial) => {
    const current = hookIndex++;
    return [
      initial,
      (value) => {
        if (current === 0) reportTarget = value;
      },
    ];
  };
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const screen = PostDetailScreen({});
  const comments = nodes(screen, "Comment");
  assert.equal(comments[0].props.author, "느긋한디기12 (글쓴이)");
  assert.equal(comments[1].props.author, "다정한디기34 (나)");
  assert.equal(comments[1].props.body, "줄바꿈 댓글");
  assert.equal(
    nodes(screen, "FlatList")[0].props.data[1].body,
    "\n  줄바꿈\r\n\n\t　댓글  \n",
    "수정용 원문은 변경하지 않는다",
  );
  assert.equal(comments[2].props.isDeleted, true);
  assert.equal(typeof comments[0].props.onPressReport, "function");
  assert.equal(comments[1].props.onPressReport, undefined);
  assert.equal(comments[2].props.onPressReport, undefined);
  assert.equal(typeof comments[0].props.onPressBlock, "function");
  assert.equal(comments[1].props.onPressBlock, undefined);
  assert.equal(comments[2].props.onPressBlock, undefined);
  assert.equal(typeof comments[1].props.onPressMenu, "function");
  assert.equal(comments[0].props.onPressMenu, undefined);
  assert.equal(comments[2].props.onPressMenu, undefined);
  comments[0].props.onPressBlock();
  assert.deepEqual({ ...reportTarget }, { type: "comment", id: "1", action: "block" });
  comments[0].props.onPressReport();
  assert.deepEqual({ ...reportTarget }, { type: "comment", id: "1" });
  assert.equal(typeof nodes(screen, "LikeCommentRow")[0].props.onPressLike, "function");
  assert.equal(nodes(screen, "PostItemInfoSheet")[0].props.onSaveToAll, undefined);
});

test("서버가 비공개로 내려준 투표 집계는 작성자·마감 화면에서도 0명 결과로 노출하지 않는다", () => {
  const { VoteBlock } = load("src/screens/diggle/components/VoteBlock.tsx", {
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
  });
  const tree = VoteBlock({
    vote: { buyCount: 0, notCount: 0, myChoice: null, isClosed: true, remainingLabel: "" },
    isMyVote: true,
    hasResults: false,
    isReadOnly: true,
  });
  assert.equal(nodes(tree, "Pressable").length, 2);
  assert.ok(nodes(tree, "Pressable").every((button) => button.props.disabled));
  const text = nodes(tree, "Text")
    .map((node) => React.Children.toArray(node.props.children).join(""))
    .join(" ");
  assert.ok(!text.includes("0명"));
});

test("게시글·투표 상세는 타인 글에 신고·차단 메뉴를 제공하고 본인 글은 삭제를 유지한다", async () => {
  for (const type of ["post", "vote"]) {
    for (const isMine of [false, true]) {
      const post = await api({ ...MEMBER, type, is_mine: isMine }).fetchCommunityPost("12");
      const state = screenMocks({ post });
      let hookIndex = 0;
      let selectedTarget;
      state.mocks.react.useState = (initial) => {
        const current = hookIndex++;
        return [
          initial,
          (value) => {
            if (current === 0) selectedTarget = value;
          },
        ];
      };
      const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
      const tree = PostDetailScreen({ type: type === "vote" ? "vote" : "all" });
      const bar = React.Children.toArray(tree.props.children)[0];
      if (isMine) assert.equal(bar.props.right.props.children, "삭제");
      else {
        const menu = bar.props.right;
        assert.equal(menu.type, "ReportBlockMenu");
        assert.equal(menu.props.placement, "header");
        assert.equal(menu.props.isDisabled, false);
        assert.equal(typeof menu.props.onReport, "function");
        assert.equal(typeof menu.props.onBlock, "function");
        menu.props.onBlock();
        assert.deepEqual({ ...selectedTarget }, { type: "post", id: "12", action: "block" });
        menu.props.onReport();
        assert.deepEqual({ ...selectedTarget }, { type: "post", id: "12" });
      }
    }
  }
});

test("상세 URL의 종류가 다르면 실제 글 주소로 교체하며 없는 글 안내를 띄우지 않는다", async () => {
  for (const actualType of ["post", "vote"]) {
    const post = await api({ ...MEMBER, type: actualType }).fetchCommunityPost("12");
    const state = screenMocks({ post });
    state.mocks.react.useEffect = (effect) => effect();
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const tree = PostDetailScreen({ type: actualType === "post" ? "vote" : "all" });
    assert.equal(
      state.destination().pathname,
      actualType === "vote" ? "/votes/[id]" : "/posts/[id]",
    );
    assert.equal(state.destination().params.id, "12");
    assert.equal(nodes(tree, "EmptyState").length, 0);
    assert.equal(nodes(tree, "Spinner").length, 1);
  }
});

test("댓글은 스크롤 끝에서 추가 조회하고 진행 중·마지막 페이지·실패 상태에서는 반복 요청하지 않는다", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  let requests = 0;
  const commentsResult = {
    hasNextPage: true,
    isFetching: false,
    isFetchNextPageError: false,
    fetchNextPage: (options) => {
      assert.equal(options.cancelRefetch, false);
      requests++;
    },
  };
  const state = screenMocks({ post, commentsResult });
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const list = () => nodes(PostDetailScreen({}), "FlatList")[0];
  list().props.onEndReached();
  assert.equal(requests, 1);
  commentsResult.isFetching = true;
  list().props.onEndReached();
  commentsResult.isFetching = false;
  commentsResult.hasNextPage = false;
  list().props.onEndReached();
  commentsResult.hasNextPage = true;
  commentsResult.isFetchNextPageError = true;
  list().props.onEndReached();
  assert.equal(requests, 1);
  assert.equal(
    nodes(PostDetailScreen({}), "Button").some(
      (button) => button.props.children === "댓글 더 보기",
    ),
    false,
  );
});

test("댓글 첫 조회와 추가 조회 실패는 본문·기존 댓글을 유지하고 댓글 전용 안내 및 올바른 재시도를 제공한다", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  for (const nextPage of [false, true]) {
    let refetched = 0,
      fetchedNext = 0;
    const state = screenMocks({
      post,
      comments: nextPage ? [{ id: "1", body: "기존 댓글", createdAt: PREVIEW.created_at }] : [],
      commentsResult: {
        isError: true,
        error: { message: "server error" },
        isFetchNextPageError: nextPage,
        refetch: () => refetched++,
        fetchNextPage: () => fetchedNext++,
      },
    });
    state.mocks.react.useEffect = (effect) => effect();
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const tree = PostDetailScreen({});
    assert.equal(
      nodes(tree, "Text").some((text) => text.props.children === post.body),
      true,
    );
    assert.equal(nodes(tree, "Comment").length, nextPage ? 1 : 0);
    assert.equal(
      nodes(tree, "Text").some(
        (text) => text.props.children === "댓글을 불러올 수 없습니다. 다시 시도해 주세요.",
      ),
      true,
      "MSG-COMMENT-007",
    );
    assert.deepEqual(state.toasts, []);
    nodes(tree, "Button")
      .find((button) => button.props.accessibilityLabel === "댓글 다시 불러오기")
      .props.onPress();
    assert.equal(refetched, nextPage ? 0 : 1);
    assert.equal(fetchedNext, nextPage ? 1 : 0);
  }
});

test("피드·상세 첫 조회 실패는 화면 안내만 표시하고 기존 게시글이 있는 재조회 실패만 토스트로 알린다", async () => {
  const error = { message: "server error" };
  const post = await api(MEMBER).fetchCommunityPost("12");
  for (const hasData of [false, true]) {
    const detail = screenMocks({
      post: hasData ? post : null,
      postResult: { isError: true, error },
    });
    detail.mocks.react.useEffect = (effect) => effect();
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", detail.mocks);
    const tree = PostDetailScreen({});
    assert.equal(detail.toasts.length, hasData ? 1 : 0);
    assert.equal(nodes(tree, "ErrorState").length, hasData ? 0 : 1);
    // Figma DGL-03 상세 조회 실패 문구
    if (!hasData)
      assert.equal(
        nodes(tree, "ErrorState")[0].props.message,
        "게시글을 불러올 수 없습니다.\n다시 시도해 주세요.",
      );
    const feed = screenMocks({
      feed: { data: { pages: [hasData ? [post] : []] }, isError: true, error },
    });
    feed.mocks.react.useEffect = (effect) => effect();
    const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", feed.mocks);
    const screen = DiggleScreen();
    assert.equal(feed.toasts.length, hasData ? 1 : 0);
    const errorStates = nodes(screen, "ErrorState");
    assert.equal(errorStates.length, hasData ? 0 : 1, "기존 게시글이 있으면 목록을 유지한다");
    if (!hasData)
      assert.equal(
        errorStates[0].props.message,
        "게시글을 불러오지 못했습니다.\n잠시 후 다시 시도해 주세요.",
      );
  }
});

test("댓글 영역이 다시 시도로 알리는 실패는 게시글 재조회 실패 토스트로 또 알리지 않는다", async () => {
  const error = { message: "Network request failed" };
  const post = await api(MEMBER).fetchCommunityPost("12");
  for (const [commentsResult, toastCount] of [
    [{ isError: true, error }, 0],
    [{ isFetching: true }, 0],
    [{}, 1],
  ]) {
    const detail = screenMocks({
      post,
      postResult: { isError: true, error, errorUpdatedAt: 1 },
      commentsResult,
    });
    detail.mocks.react.useEffect = (effect) => effect();
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", detail.mocks);
    PostDetailScreen({});
    assert.equal(detail.toasts.length, toastCount);
  }
});

test("투표 블록은 본문 컨테이너의 좌우 여백을 그대로 사용한다", () => {
  const { VoteBlock } = load("src/screens/diggle/components/VoteBlock.tsx", {
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
  });
  const tree = VoteBlock({
    vote: { buyCount: 0, notCount: 0, myChoice: null, isClosed: false, remainingLabel: "1시간" },
  });
  assert.equal(tree.props.className.includes("px-margin"), false);
});

test("게시글·투표·댓글·답글 삭제 모달은 왼쪽 삭제하기·오른쪽 취소이며 각 버튼이 올바른 동작을 실행한다", async () => {
  const { ActionModal } = load("src/components/modal/ActionModal.tsx", {
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "nativewind": { cssInterop: (icon) => icon },
    "./Modal": { Modal: "Modal" },
    "./ModalButton": { ModalButton: "ModalButton" },
  });
  const buttons = (modal) =>
    nodes(ActionModal(modal.props), "ModalButton").map((node) => node.props.action);
  for (const type of ["post", "vote"]) {
    const post = await api({ ...MEMBER, type, is_mine: true }).fetchCommunityPost("12");
    const state = screenMocks({ post });
    let deleted = 0;
    state.mocks["./api/communityWrite"].deleteCommunityPost = async () => {
      deleted++;
    };
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const modal = nodes(
      PostDetailScreen({ type: type === "vote" ? "vote" : "all" }),
      "ActionModal",
    ).find((node) => node.props.description === "댓글도 함께 삭제되며 복구할 수 없습니다.");
    const actions = buttons(modal);
    assert.deepEqual(
      actions.map((action) => action.label),
      ["삭제하기", "취소"],
    );
    actions[1].onPress();
    assert.equal(deleted, 0, "오른쪽 취소는 게시글을 삭제하지 않는다");
    actions[0].onPress();
    await new Promise(setImmediate);
    assert.equal(deleted, 1, "왼쪽 삭제하기만 게시글 삭제를 실행한다");
  }
  for (const parentId of [null, "88"]) {
    const post = await api(MEMBER).fetchCommunityPost("12");
    const state = screenMocks({ post });
    let cancelled = 0;
    let deleted = 0;
    state.mocks["./hooks/useCommentActions"].useCommentActions = () => ({
      changes: {},
      body: "",
      deleteTarget: { id: "90", parentId },
      isSending: false,
      isDeleting: false,
      cancelDelete: () => {
        cancelled++;
      },
      remove: async () => {
        deleted++;
      },
    });
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const modal = nodes(PostDetailScreen({ type: "all" }), "ActionModal").find(
      (node) => node.props.title === "댓글을 삭제하시겠습니까?",
    );
    const actions = buttons(modal);
    assert.deepEqual(
      actions.map((action) => action.label),
      ["삭제하기", "취소"],
    );
    actions[1].onPress();
    assert.equal(cancelled, 1);
    assert.equal(deleted, 0, "오른쪽 취소는 댓글·답글을 삭제하지 않는다");
    actions[0].onPress();
    assert.equal(deleted, 1, "왼쪽 삭제하기만 댓글·답글 삭제를 실행한다");
  }
});

test("답글이 있는 원댓글만 함께 삭제 안내를 표시하고 삭제 모달은 시안의 36% 배경을 사용한다", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  const reply = { id: "90", parentId: "88", replies: [], createdAt: "2026-11-26T00:00:01Z" };
  const parent = { id: "88", parentId: null, replies: [], createdAt: "2026-11-26T00:00:00Z" };
  for (const [target, comments, expected] of [
    [parent, [parent], "삭제한 댓글은 복구할 수 없습니다."],
    [
      parent,
      [{ ...parent, replies: [reply] }],
      "삭제한 댓글은 복구할 수 없으며,\n댓글에 달린 답글도 함께 삭제됩니다.",
    ],
    [reply, [{ ...parent, replies: [reply] }], "삭제한 댓글은 복구할 수 없습니다."],
  ]) {
    const state = screenMocks({ post, comments });
    state.mocks["./hooks/useCommentActions"].useCommentActions = () => ({
      changes: {},
      body: "",
      deleteTarget: target,
      isSending: false,
      isDeleting: false,
    });
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const modal = nodes(PostDetailScreen({ type: "all" }), "ActionModal").find(
      (node) => node.props.title === "댓글을 삭제하시겠습니까?",
    );
    assert.equal(modal.props.description, expected);
    assert.equal(modal.props.scrimOpacity, 0.36);
  }
});

test("삭제 성공은 진입 목록과 탭으로 복귀하며 일반 DIGGLE 진입은 기존 경로를 유지한다", async () => {
  for (const [returnTo, type, pathname, tab] of [
    ["my-posts", "post", "/my-posts", "posts"],
    ["my-posts", "vote", "/my-posts", "votes"],
    ["liked", "post", "/my-liked-posts", undefined],
    [undefined, "post", "/(tabs)/diggle", "all"],
    [undefined, "vote", "/(tabs)/diggle", "vote"],
  ]) {
    const post = await api({ ...MEMBER, type, is_mine: true }).fetchCommunityPost("12");
    const state = screenMocks({ post, params: { id: "12", returnTo } });
    const invalidations = [];
    state.mocks["@tanstack/react-query"] = {
      useQueryClient: () => ({ invalidateQueries: (input) => invalidations.push(input) }),
    };
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const tree = PostDetailScreen({ type: type === "vote" ? "vote" : "all" });
    await nodes(tree, "ActionModal")
      .find((node) => node.props.secondaryAction?.label === "삭제하기")
      .props.secondaryAction.onPress();
    await new Promise(setImmediate);
    const target = state.destination();
    assert.equal(typeof target === "string" ? target : target.pathname, pathname);
    if (tab) assert.equal(target.params.tab, tab);
    assert.equal(invalidations.length, 1);
  }
});

test("삭제 실패는 원래 상세에 남고 잘못된 글 종류를 교정해도 복귀 목록을 보존한다", async () => {
  const post = await api({ ...MEMBER, type: "vote", is_mine: true }).fetchCommunityPost("12");
  const state = screenMocks({ post, params: { id: "12", returnTo: "my-posts" } });
  state.mocks["./api/communityWrite"].deleteCommunityPost = async () => {
    throw Error("offline");
  };
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const tree = PostDetailScreen({ type: "vote" });
  await nodes(tree, "ActionModal")
    .find((node) => node.props.secondaryAction?.label === "삭제하기")
    .props.secondaryAction.onPress();
  await new Promise(setImmediate);
  assert.equal(state.destination(), undefined);
  state.mocks.react.useEffect = (effect) => effect();
  const corrected = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks).PostDetailScreen;
  corrected({ type: "all" });
  assert.equal(state.destination().params.returnTo, "my-posts");
});

test("투표글 미리보기 이미지가 없거나 불러오지 못하면 상품 카드와 같은 비율의 로고 Placeholder를 보여 준다", () => {
  const state = [];
  let cursor = 0;
  const { Post } = load("src/components/Post.tsx", {
    "react": {
      ...React,
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], (value) => (state[index] = value)];
      },
    },
    "react-native": { Pressable: "Pressable", Text: "Text", View: "View" },
    "expo-image": { Image: "Image" },
    "nativewind": { cssInterop: (component) => component },
    "@/components/FallbackImg": { FallbackImg: "FallbackImg" },
    "@/components/ProductImg": { ProductImg: "ProductImg" },
    "@/theme": { colors: { gray: {}, semantic: {} } },
  });
  const props = {
    type: "vote",
    body: "본문",
    timeLabel: "방금 전",
    authorLabel: "익명",
    commentCount: 0,
  };
  const thumb = (imageUrl) => {
    const element = Post({ ...props, items: [{ id: "1", imageUrl }] });
    const found = [];
    const walk = (node) => {
      if (!React.isValidElement(node)) return;
      if (typeof node.type === "function") found.push(node);
      React.Children.toArray(node.props.children).forEach(walk);
    };
    walk(element);
    cursor = 0;
    return found[0].type(found[0].props);
  };
  const placeholder = (tree) => nodes(tree, "FallbackImg").map((node) => node.props.size);
  assert.deepEqual(placeholder(thumb(null)), ["vote"]);
  const loaded = thumb("https://shop.test/a.jpg");
  assert.deepEqual(placeholder(loaded), []);
  nodes(loaded, "Image")[0].props.onError();
  assert.deepEqual(placeholder(thumb("https://shop.test/a.jpg")), ["vote"], "불러오기 실패");
});

test("투표글 피드는 일반글과 같은 하단 여백을 쓰고 높이를 고정하지 않아 구분선 간격이 같다(BUG-028·091)", () => {
  const { Post } = load("src/components/Post.tsx", {
    "react": { ...React, useState: (initial) => [initial, () => {}] },
    "react-native": { Pressable: "Pressable", Text: "Text", View: "View" },
    "expo-image": { Image: "Image" },
    "nativewind": { cssInterop: (component) => component },
    "@/components/FallbackImg": { FallbackImg: "FallbackImg" },
    "@/components/ProductImg": { ProductImg: "ProductImg" },
    "@/theme": { colors: { gray: {}, semantic: {} } },
  });
  const props = {
    body: "본문",
    timeLabel: "방금 전",
    authorLabel: "익명",
    commentCount: 0,
    items: [],
  };
  const vote = Post({ ...props, type: "vote" });
  const all = Post({ ...props, type: "all" });
  const bottom = (tree) => tree.props.className.match(/\bpb-\S+/)[0];
  assert.equal(bottom(vote), bottom(all));
  assert.doesNotMatch(
    React.Children.toArray(vote.props.children)[0].props.className,
    /h-\[120px\]/,
  );
});

test("본인 글 상세에서 좋아요를 누르면 등록하지 않고 MSG-LIKE-002를 띄운다(BUG-074)", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  const state = screenMocks({ post: { ...post, isMine: true } });
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const row = nodes(PostDetailScreen({}), "LikeCommentRow")[0];
  assert.equal(row.props.hasLike, true, "좋아요 수는 계속 보여 준다");
  row.props.onPressLike();
  row.props.onPressLike();
  assert.deepEqual(state.toasts, Array(2).fill("내 글에는 좋아요를 누를 수 없습니다."));
  assert.equal(row.props.isLiked, post.isLiked);
});

test("공지 상세는 운영자 헤더를 사용하고 댓글 닫기 상태에서는 댓글과 입력창을 숨긴다", async () => {
  const original = await api(MEMBER).fetchCommunityPost("12");
  for (const commentsClosed of [false, true]) {
    const post = { ...original, notice: { title: "운영 공지", commentsClosed } };
    const state = screenMocks({ post });
    const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
    const screen = PostDetailScreen({ type: "notice" });
    const list = nodes(screen, "FlatList")[0];
    assert.equal(nodes(list.props.ListHeaderComponent, "NoticeHeader")[0].props.title, "운영 공지");
    assert.equal(nodes(list.props.ListHeaderComponent, "ProductImgGrid").length, 0);
    assert.equal(
      nodes(list.props.ListHeaderComponent, "LikeCommentRow")[0].props.hasComment,
      !commentsClosed,
    );
    assert.equal(nodes(screen, "CommentInput").length, commentsClosed ? 0 : 1);
    assert.equal(
      nodes(list.props.ListFooterComponent, "View").some((node) =>
        /flex-1 bg-gray-100/.test(node.props.className),
      ),
      commentsClosed,
      "댓글을 닫으면 본문 아래를 화면 끝까지 Gray100으로 채운다",
    );
    assert.equal(list.props.contentContainerStyle?.flexGrow, commentsClosed ? 1 : undefined);
    assert.equal(
      nodes(screen, "ReportBlockMenu").length,
      0,
      "공지 헤더는 일반 글 신고·삭제 메뉴를 노출하지 않는다",
    );
  }
});

test("운영자 댓글은 신고·차단을 숨기고 본인 댓글 수정·삭제 메뉴는 유지한다", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  const state = screenMocks({
    post,
    comments: [
      { id: "1", isOperator: true, body: "운영자 안내", createdAt: PREVIEW.created_at },
      {
        id: "2",
        isOperator: true,
        isMine: true,
        body: "내 운영자 댓글",
        createdAt: PREVIEW.created_at,
      },
    ],
  });
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const comments = nodes(PostDetailScreen({}), "Comment");
  for (const comment of comments) {
    assert.equal(comment.props.onPressReport, undefined);
    assert.equal(comment.props.onPressBlock, undefined);
  }
  assert.equal(typeof comments[1].props.onPressMenu, "function");
});

test("본인 댓글·답글도 ♡를 보여 주고, 누르면 요청 없이 MSG-LIKE-002를 띄운다(REQ-042)", async () => {
  const post = await api(MEMBER).fetchCommunityPost("12");
  const state = screenMocks({
    post,
    comments: [
      { id: "1", body: "남의 댓글", likeCount: 2, isLiked: true, createdAt: PREVIEW.created_at },
      { id: "2", isMine: true, body: "내 댓글", likeCount: 1, createdAt: PREVIEW.created_at },
      { id: "3", isWithdrawn: true, body: null, createdAt: PREVIEW.created_at },
    ],
  });
  const { PostDetailScreen } = load("src/screens/diggle/PostDetailScreen.tsx", state.mocks);
  const comments = nodes(PostDetailScreen({}), "Comment");
  assert.equal(typeof comments[0].props.onPressLike, "function");
  assert.equal(comments[0].props.likeCount, 2);
  assert.equal(comments[0].props.isLiked, true);
  assert.equal(comments[1].props.likeCount, 1, "본인 댓글도 남이 누른 좋아요 수를 보여 준다");
  comments[1].props.onPressLike();
  comments[1].props.onPressLike();
  assert.deepEqual(state.toasts, Array(2).fill("내 글에는 좋아요를 누를 수 없습니다."));
  assert.equal(comments[2].props.onPressLike, undefined);
});

test("DIGGLE 새로고침 표시는 직접 당겼을 때만 켜고, 좋아요·투표 등으로 다시 불러올 때는 켜지 않는다", async () => {
  let resolveRefetch;
  const state = screenMocks({
    feed: {
      isSuccess: true,
      isRefetching: true,
      data: { pages: [[]] },
      refetch: () => new Promise((resolve) => (resolveRefetch = resolve)),
    },
  });
  state.mocks["react-native"].Platform = { OS: "ios" };
  const values = [];
  let cursor = 0;
  state.mocks.react.useState = (initial) => {
    const index = cursor++;
    if (!(index in values)) values[index] = initial;
    return [
      values[index],
      (next) => (values[index] = typeof next === "function" ? next(values[index]) : next),
    ];
  };
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const render = () => {
    cursor = 0;
    return DiggleScreen();
  };
  const control = () => nodes(render(), "FlatList")[0].props.refreshControl;
  assert.equal(
    control().props.refreshing,
    false,
    "다른 화면 동작으로 다시 불러오는 중에는 표시하지 않는다",
  );
  const area = () => nodes(render(), "RefreshArea")[0];
  assert.equal(area().props.isRefreshing, false);
  control().props.onRefresh();
  assert.equal(control().props.refreshing, true);
  assert.equal(area().props.isRefreshing, true, "새로고침 중 공통 Spinner를 그린다");
  resolveRefetch();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(control().props.refreshing, false, "다시 불러오면 표시를 끈다");
});

test("DIGGLE 새로고침 표시는 당긴 탭에만 나오고, 이전 탭의 완료가 새 탭의 새로고침을 끄지 않는다", async () => {
  const resolvers = [];
  const params = { tab: "all" };
  const state = screenMocks({
    params,
    feed: {
      isSuccess: true,
      data: { pages: [[]] },
      refetch: () => new Promise((resolve) => resolvers.push(resolve)),
    },
  });
  const values = [];
  let cursor = 0;
  state.mocks.react.useState = (initial) => {
    const index = cursor++;
    if (!(index in values)) values[index] = initial;
    return [
      values[index],
      (next) => (values[index] = typeof next === "function" ? next(values[index]) : next),
    ];
  };
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const control = () => {
    cursor = 0;
    return nodes(DiggleScreen(), "FlatList")[0].props.refreshControl;
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  control().props.onRefresh();
  params.tab = "vote";
  assert.equal(
    control().props.refreshing,
    false,
    "전체 게시글을 당기는 중 투표 탭에는 표시하지 않는다",
  );
  control().props.onRefresh();
  assert.equal(control().props.refreshing, true);
  params.tab = "all";
  assert.equal(
    control().props.refreshing,
    true,
    "투표 탭을 당긴 뒤 돌아와도 진행 중인 전체 게시글 표시는 유지한다",
  );
  resolvers[0]();
  await flush();
  assert.equal(control().props.refreshing, false, "전체 게시글 완료는 전체 탭 표시만 끈다");
  params.tab = "vote";
  assert.equal(
    control().props.refreshing,
    true,
    "전체 게시글 완료가 투표 탭의 새로고침을 끄지 않는다",
  );
  resolvers[1]();
  await flush();
  assert.equal(control().props.refreshing, false);
});

test("오프라인에서 연결이 돌아오면 상단 공지도 다시 불러온다(BUG-180)", () => {
  const state = screenMocks({ feed: { isError: true, data: { pages: [[]] } } });
  const refs = [];
  let refCursor = 0;
  const invalidations = [];
  let network = { isConnected: false, isInternetReachable: false };
  state.mocks.react = {
    ...state.mocks.react,
    useEffect: (effect) => void effect(),
    useRef: (initial) => {
      const index = refCursor++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
  };
  state.mocks["expo-network"].useNetworkState = () => network;
  state.mocks["@tanstack/react-query"] = {
    useQueryClient: () => ({ invalidateQueries: (input) => invalidations.push(input.queryKey) }),
  };
  const { DiggleScreen } = load("src/screens/diggle/DiggleScreen.tsx", state.mocks);
  const render = () => {
    refCursor = 0;
    DiggleScreen();
  };
  render();
  render();
  assert.equal(invalidations.length, 0, "오프라인 동안에는 다시 부르지 않는다");
  network = { isConnected: true, isInternetReachable: true };
  render();
  assert.equal(JSON.stringify(invalidations), JSON.stringify([["community", "featured-notice"]]));
  render();
  assert.equal(invalidations.length, 1, "연결된 뒤 다시 그려도 한 번만 부른다");
});
