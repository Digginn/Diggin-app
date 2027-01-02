/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function load(file, mocks) {
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "..", file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (name) => {
        if (name in mocks) return mocks[name];
        if (name === "react/jsx-runtime") return require(name);
        const component = path.basename(name).replace(/\.svg$/, "");
        return { [component]: component };
      },
    },
  );
  return module.exports;
}

function nodes(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(nodes)];
}

function setup(params = { id: "1" }, bottomInset = 0, { isStateful = false } = {}) {
  // isStateful이면 다시 그려도 useState 값이 이어진다. 기본은 늘 처음 값이다.
  const cells = [];
  let stateCursor = 0;
  const moreSvg = (props) => React.createElement("MoreSvg", props);
  const state = { thumbnailUrl: "https://shop.test/dark.jpg", backDark: true, moreDark: true };
  const sampled = [];
  const events = [];
  const refs = [];
  let refCursor = 0;
  const product = { isSuccess: true, source: "share", isError: false, hasData: true };
  const ownedRequests = [];
  const productPatches = [];
  const toasts = [];
  const ownedHelp = { isVisible: false, isPending: false, dismissed: 0 };
  // 소장템 말풍선을 본 기록(owned-tooltip-seen). isVisible은 아직 안 봤다는 뜻이다.
  const ownedTooltipUnseen = { isVisible: false, dismissed: 0 };
  const folderRefetches = [];
  const foldersQuery = {
    data: [],
    isError: false,
    refetch: async () => (folderRefetches.push(1), { data: [] }),
  };
  const folderIdsQuery = { refetch: async () => ({ data: [] }) };
  let sheetOpens = 0;
  const navigation = { canGoBack: true, calls: [] };
  const router = {
    canGoBack: () => navigation.canGoBack,
    back: () => navigation.calls.push(["back"]),
    replace: (href) => navigation.calls.push(["replace", href]),
  };
  const mocks = {
    "react": {
      useCallback: (callback) => callback,
      useEffect: (effect) => void effect(),
      useRef: (initial) => {
        const index = refCursor++;
        if (!(index in refs)) refs[index] = { current: initial };
        return refs[index];
      },
      useState: (initial) => {
        if (!isStateful) return [initial, () => {}];
        const index = stateCursor++;
        if (!(index in cells)) cells[index] = initial;
        return [
          cells[index],
          (next) => (cells[index] = typeof next === "function" ? next(cells[index]) : next),
        ];
      },
    },
    "react-native": {
      Platform: { OS: "android" },
      BackHandler: {
        addEventListener(event, callback) {
          assert.equal(event, "hardwareBackPress");
          navigation.systemBack = callback;
          return { remove: () => delete navigation.systemBack };
        },
      },
      View: "View",
      Text: "Text",
      ScrollView: "ScrollView",
      Pressable: "Pressable",
      useWindowDimensions: () => ({ width: 375, height: 874 }),
    },
    "expo-image": { Image: "Image" },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "expo-router": {
      useLocalSearchParams: () => params,
      useRouter: () => router,
      useFocusEffect: (effect) => {
        navigation.blur = effect();
      },
    },
    "react-native-safe-area-context": {
      useSafeAreaInsets: () => ({ top: 59, bottom: bottomInset }),
    },
    "nativewind": {
      cssInterop: (Icon, config) => {
        if (!config.className.nativeStyleToProp?.color) return Icon;
        return ({ className, ...props }) =>
          Icon({ ...props, color: className === "text-gray-0" ? "#FFFFFF" : "#1E1E1E" });
      },
    },
    "@/assets/images/appbar": {
      IconBack: "BackSvg",
      IconKebab: ({ className, ...props }) =>
        moreSvg({ ...props, color: className === "text-gray-0" ? "#FFFFFF" : "#1E1E1E" }),
    },
    "@/hooks/useFirstVisitGuide": {
      useFirstVisitGuide: (kind) =>
        kind === "owned-tooltip"
          ? {
              isVisible: ownedHelp.isVisible,
              isPending: ownedHelp.isPending,
              dismiss: () => ownedHelp.dismissed++,
            }
          : kind === "owned-tooltip-seen"
            ? {
                isVisible: ownedTooltipUnseen.isVisible,
                dismiss: () => {
                  ownedTooltipUnseen.dismissed++;
                  ownedTooltipUnseen.isVisible = false;
                },
              }
            : { isVisible: false },
    },
    "@/hooks/useToast": { useToast: () => (message) => toasts.push(message) },
    "@/hooks/useFolders": { useFolders: () => foldersQuery },
    "@/hooks/useCreateFolder": { useCreateFolder: () => ({}) },
    "@/hooks/useProductCounts": { useProductCounts: () => ({}) },
    "@/hooks/useLinkDetectionPause": { useLinkDetectionPause: () => {} },
    "@/lib/analytics": { trackEvent: (name, properties) => events.push([name, properties]) },
    "@/screens/all/mutations/useDeleteProducts": { useDeleteProducts: () => ({}) },
    "./queries/useProduct": {
      useProduct: () => ({
        isSuccess: product.isSuccess,
        isError: product.isError,
        error: product.error,
        data: product.hasData
          ? {
              values: { thumbnailUrl: state.thumbnailUrl, brand: "" },
              source: product.source,
              isOwned: product.isOwned ?? false,
            }
          : undefined,
      }),
    },
    "./queries/useProductFolderIds": {
      useProductFolderIds: () => ({
        data: [],
        isStale: true,
        refetch: () => (folderRefetches.push(1), folderIdsQuery.refetch()),
      }),
    },
    "./queries/useProductMemo": { useProductMemo: () => ({ data: null }) },
    "./mutations/useUpdateProduct": {
      useUpdateProduct: () => ({ mutate: (patch) => productPatches.push(patch) }),
    },
    "./mutations/useSaveProductFolders": {
      useSaveProductFolders: () => ({ isPending: false, reset: () => sheetOpens++ }),
    },
    "./mutations/useSetOwned": {
      useSetOwned: () => ({
        isPending: false,
        mutate: (isOwned, callbacks) => ownedRequests.push({ isOwned, callbacks }),
      }),
    },
    "./components/OwnedToggle": { OwnedToggle: "OwnedToggle" },
    "@/constants/messages": {
      TOAST_MESSAGES: {
        PDT_017: "TOAST_MESSAGES.PDT_017",
        PDT_018: "TOAST_MESSAGES.PDT_018",
        SYS_001: "TOAST_MESSAGES.SYS_001",
        SYS_002: "TOAST_MESSAGES.SYS_002",
        ALL_004: "TOAST_MESSAGES.ALL_004",
        ALL_005: "TOAST_MESSAGES.ALL_005",
        ALL_007: "TOAST_MESSAGES.ALL_007",
        ALL_008: "TOAST_MESSAGES.ALL_008",
        EXT_001: "TOAST_MESSAGES.EXT_001",
      },
      STATE_MESSAGES: { loadFailed: "loadFailed" },
      selectFolderSavedMessage: () => "",
    },
    "@/theme": { colors: { gray: { 0: "#FFFFFF", 900: "#1E1E1E" } } },
    "./hooks/useIsImageDark": {
      useIsImageDark: (url, frame, area) => {
        sampled.push({ url, frame, area });
        return area.x === 0 ? state.backDark : state.moreDark;
      },
    },
  };
  mocks["@/components/app-bar"] = { AppBar: { IconButton: "IconButton" } };
  const { IconButton } = load("src/components/app-bar/IconButton.tsx", mocks);
  const { ItemDetailScreen } = load("src/screens/item-detail/ItemDetailScreen.tsx", mocks);
  const render = () => {
    refCursor = 0;
    stateCursor = 0;
    return ItemDetailScreen();
  };
  return {
    navigation,
    ItemDetailScreen: render,
    IconButton,
    state,
    sampled,
    events,
    product,
    ownedRequests,
    ownedHelp,
    ownedTooltipUnseen,
    productPatches,
    toasts,
    folderRefetches,
    foldersQuery,
    folderIdsQuery,
    sheetOpens: () => sheetOpens,
  };
}

test("상품 상세 헤더의 각 48px 터치 영역 밝기를 따로 확인하고 케밥 SVG에 색을 전달한다", () => {
  const { ItemDetailScreen, IconButton, state, sampled } = setup();
  for (const [back, more] of [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]) {
    state.backDark = back;
    state.moreDark = more;
    state.thumbnailUrl = `https://shop.test/${back}-${more}.jpg`;
    const buttons = nodes(ItemDetailScreen()).filter((node) => node.type === "IconButton");
    const previous = buttons.find((node) => node.props.accessibilityLabel === "뒤로 가기");
    const menu = buttons.find((node) => node.props.accessibilityLabel === "아이템 더보기");
    assert.equal(previous.props.className, back ? "text-gray-0" : "text-gray-900");
    assert.equal(menu.props.className, more ? "text-gray-0" : "text-gray-900");
    const icon = IconButton(menu.props).props.children;
    assert.equal(icon.type(icon.props).props.color, more ? "#FFFFFF" : "#1E1E1E");
    // REQ-024 메모 아이콘도 어두운 배경에서는 검은 선만 흰색으로 바꾼다(SVG는 currentColor).
    const memoButton = nodes(ItemDetailScreen()).find((node) =>
      /^메모/.test(node.props?.accessibilityLabel ?? ""),
    );
    const memo = nodes(memoButton).find((node) => node.props?.color);
    assert.equal(memo.props.color, more ? "#FFFFFF" : "#1E1E1E");
    assert.equal(sampled.at(-1).url, state.thumbnailUrl);
    // BUG-009 시안(375×812)의 이미지 520 비율을 기기 높이에 맞춰 유지한다: 874 × 520 / 812 ≈ 560
    assert.deepEqual({ ...sampled.at(-1).frame }, { width: 375, height: 560 });
    assert.deepEqual({ ...sampled.at(-1).area }, { x: 279, y: 59, width: 48, height: 48 });
    assert.deepEqual({ ...sampled.at(-2).area }, { x: 327, y: 59, width: 48, height: 48 });
    assert.deepEqual({ ...sampled.at(-3).area }, { x: 0, y: 59, width: 48, height: 48 });
  }
});

test("ALL·폴더·검색·이미 저장된 상품 안내에서 연 상품 상세는 조회에 성공하면 saved_product_view를 보낸다", () => {
  for (const from of ["all", "folder", "search", "already_saved"]) {
    const { ItemDetailScreen, events } = setup({ id: "7", from });
    ItemDetailScreen();
    assert.deepEqual(JSON.parse(JSON.stringify(events)), [
      ["saved_product_view", { product_id: "7", entry_point: from, product_source: "share" }],
    ]);
  }
  // ISS-146 저장 출처 컬럼 추가 전에 저장한 상품은 unknown으로 보낸다.
  const legacy = setup({ id: "8", from: "all" });
  legacy.product.source = "unknown";
  legacy.ItemDetailScreen();
  assert.equal(legacy.events[0][1].product_source, "unknown");
  const { ItemDetailScreen, events } = setup({ id: "7" });
  ItemDetailScreen();
  assert.deepEqual(events, [], "진입 경로 값이 정해지지 않은 상세는 보내지 않는다");
});

test("상품 상세는 다시 조회가 실패했다가 성공해도 같은 화면에서는 saved_product_view를 한 번만 보낸다", () => {
  const { ItemDetailScreen, events, product } = setup({ id: "7", from: "all" });
  ItemDetailScreen();
  product.isSuccess = false;
  ItemDetailScreen();
  product.isSuccess = true;
  ItemDetailScreen();
  assert.equal(events.length, 1);
});

test("상품 상세 하단 두 버튼은 시스템 안전 영역을 피하고 기본 40px 여백을 유지한다", () => {
  for (const bottomInset of [0, 24, 34, 48, 72]) {
    const { ItemDetailScreen } = setup({ id: "1" }, bottomInset);
    const footer = nodes(ItemDetailScreen()).find((node) =>
      node.props.className?.includes("flex-row gap-gutter border-t"),
    );
    const classPadding = footer.props.className.includes("pb-10") ? 40 : 0;
    const padding = footer.props.style?.paddingBottom ?? classPadding;
    assert.ok(padding >= 40, "시안의 기본 여백을 유지한다");
    assert.ok(padding >= bottomInset, `시스템 영역 ${bottomInset}px가 버튼을 가리지 않는다`);
    if (bottomInset <= 40) assert.equal(padding, 40);
    assert.ok(nodes(footer).some((node) => node.props.children === "웹사이트 이동"));
    assert.ok(nodes(footer).some((node) => node.type === "FolderManageButton"));
  }
});

test("상품 상세 바구니는 모달 없이 소장·해제하고 결과를 Toast로 알리며 요청 중 연타는 막는다(PDT-008)", () => {
  const { ItemDetailScreen, ownedRequests, toasts } = setup({ id: "7", from: "all" });
  const toggle = () => nodes(ItemDetailScreen()).find((node) => node.type === "OwnedToggle");
  assert.equal(toggle().props.isOwned, false);
  toggle().props.onToggle();
  toggle().props.onToggle();
  assert.equal(ownedRequests.length, 1, "응답 전 다시 눌러도 한 번만 요청한다");
  assert.equal(ownedRequests[0].isOwned, true);
  ownedRequests[0].callbacks.onSuccess();
  ownedRequests[0].callbacks.onSettled();
  assert.deepEqual(toasts, ["TOAST_MESSAGES.PDT_017"]);
  toggle().props.onToggle();
  ownedRequests[1].callbacks.onError();
  ownedRequests[1].callbacks.onSettled();
  assert.equal(
    toasts.at(-1),
    "TOAST_MESSAGES.SYS_001",
    "실패하면 상태를 바꾸지 않고 연결 안내를 띄운다",
  );
  const footer = nodes(ItemDetailScreen()).find(
    (node) => node.props.isOwned !== undefined && node.props.folderCount !== undefined,
  );
  assert.equal(footer.props.isOwned, false);
});

test("상세 편집에서 건드리지 않은 위시 레벨은 생략하고 변경·해제 값만 저장한다", () => {
  const { ItemDetailScreen, productPatches } = setup();
  const { onSubmit } = nodes(ItemDetailScreen()).find(
    (node) => node.type === "ItemEditSheet",
  ).props;
  const values = { name: "상품", brand: "", price: "", wishLevel: null };
  onSubmit(values, false);
  assert.equal(Object.hasOwn(productPatches[0], "wishLevel"), false);
  onSubmit({ ...values, wishLevel: "low" }, true);
  assert.equal(productPatches[1].wishLevel, "low");
  onSubmit(values, true);
  assert.equal(productPatches[2].wishLevel, null);
});

test("바구니 소장 요청과 목록 갱신이 끝나기 전에는 폴더 관리를 열지 않는다", async () => {
  const { ItemDetailScreen, ownedRequests, folderRefetches } = setup({ id: "7", from: "all" });
  const find = (type) => nodes(ItemDetailScreen()).find((node) => node.type === type);
  find("OwnedToggle").props.onToggle();
  await find("FolderManageButton").props.onPress();
  assert.equal(folderRefetches.length, 0, "옛 폴더 목록으로 시트를 열면 완료할 때 소장이 풀린다");
  ownedRequests[0].callbacks.onSettled();
  await find("FolderManageButton").props.onPress();
  assert.equal(folderRefetches.length, 1, "갱신이 끝나면 폴더 목록을 새로 받아 연다");
});

test("폴더 목록을 불러오는 동안에는 바구니를 눌러도 소장하지 않는다", async () => {
  const { ItemDetailScreen, ownedRequests, folderIdsQuery, sheetOpens } = setup({ id: "7" });
  const find = (type) => nodes(ItemDetailScreen()).find((node) => node.type === type);
  let finishFetch;
  folderIdsQuery.refetch = () => new Promise((resolve) => (finishFetch = resolve));
  const opening = find("FolderManageButton").props.onPress();
  find("OwnedToggle").props.onToggle();
  assert.equal(ownedRequests.length, 0, "옛 목록으로 시트가 열리면 완료할 때 소장이 풀린다");
  finishFetch({ data: [] });
  await opening;
  assert.equal(sheetOpens(), 1);
  find("OwnedToggle").props.onToggle();
  assert.equal(ownedRequests.length, 1, "목록을 다 불러온 뒤에는 다시 누를 수 있다");
});

test("캐시된 전체 폴더 조회가 실패했어도 연결 회복 후 한 번 더 누르면 재조회하고 연다", async () => {
  const { ItemDetailScreen, foldersQuery, sheetOpens, toasts } = setup();
  const press = () =>
    nodes(ItemDetailScreen())
      .find((node) => node.type === "FolderManageButton")
      .props.onPress();
  foldersQuery.isError = true;
  let online = false;
  let attempts = 0;
  foldersQuery.refetch = async () => {
    attempts++;
    return { data: foldersQuery.data, isError: !online };
  };
  await press();
  assert.equal(sheetOpens(), 0);
  online = true;
  await press();
  assert.equal(attempts, 2);
  assert.equal(sheetOpens(), 1);
  assert.deepEqual(toasts, ["TOAST_MESSAGES.SYS_001"]);
});

test("폴더 목록 재조회가 실패하면 캐시된 이전 목록으로 시트를 열지 않는다", async () => {
  const { ItemDetailScreen, folderIdsQuery, sheetOpens, toasts } = setup({ id: "7" });
  const find = (type) => nodes(ItemDetailScreen()).find((node) => node.type === type);
  folderIdsQuery.refetch = async () => ({ isError: true, data: ["owned-folder"] });
  await find("FolderManageButton").props.onPress();
  assert.equal(sheetOpens(), 0);
  assert.deepEqual(toasts, ["TOAST_MESSAGES.SYS_001"]);
});

test("소장 후 상품을 다시 불러오지 못해도 바구니는 바뀐 소장 상태를 기준으로 다음 요청을 보낸다", async () => {
  const { MutationObserver, QueryClient, QueryObserver } = require("@tanstack/react-query");
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const productKeys = { all: ["products"], detail: (id) => ["products", "detail", id] };
  const requests = [];
  const { useSetOwned } = load("src/screens/item-detail/mutations/useSetOwned.ts", {
    "@tanstack/react-query": {
      useMutation: (options) => new MutationObserver(queryClient, options),
      useQueryClient: () => queryClient,
    },
    "@/api/folders": {
      folderKeys: { all: ["folders"] },
      setOwned: async (id, isOwned) => requests.push([id, isOwned]),
    },
    "@/api/products": { productKeys },
  });
  const detail = new QueryObserver(queryClient, {
    queryKey: productKeys.detail("7"),
    queryFn: async () => {
      throw new Error("offline");
    },
    enabled: false,
  });
  const unsubscribe = detail.subscribe(() => {});
  queryClient.setQueryData(productKeys.detail("7"), {
    isOwned: false,
    values: { wishLevel: "high" },
  });
  detail.setOptions({ ...detail.options, enabled: true });

  await useSetOwned("7").mutate(true);
  const cached = queryClient.getQueryData(productKeys.detail("7"));
  assert.equal(queryClient.getQueryState(productKeys.detail("7")).status, "error");
  assert.equal(cached.isOwned, true, "다음 탭은 해제 요청이어야 한다");
  assert.equal(cached.values.wishLevel, null);
  assert.deepEqual(requests, [["7", true]]);
  unsubscribe();
});

test("이미 보이는 상세는 오프라인으로 다시 불러오지 못할 때만 그대로 두고, 그 밖의 오류와 처음 불러오기 실패는 오류 화면으로 바꾼다", () => {
  const { ItemDetailScreen, product } = setup({ id: "7" });
  const hasErrorState = () => nodes(ItemDetailScreen()).some((node) => node.type === "ErrorState");
  product.isError = true;
  product.error = new Error("network_offline");
  assert.equal(hasErrorState(), false, "폴더 관리 시트와 선택 상태가 사라지면 안 된다(BUG-237)");
  product.error = { code: "PGRST116", message: "상품 없음" };
  assert.equal(hasErrorState(), true, "삭제·권한 오류는 가리지 않는다");
  product.error = new Error("network_offline");
  product.hasData = false;
  assert.equal(hasErrorState(), true);
});

test("? 표시 여부를 확인하기 전에는 칩을 그리지 않아 진입할 때 32에서 64로 늘어나지 않는다(BUG-273)", () => {
  const { ItemDetailScreen, ownedHelp } = setup({ id: "7" });
  const toggle = () => nodes(ItemDetailScreen()).find((node) => node.type === "OwnedToggle").props;
  ownedHelp.isPending = true;
  assert.equal(toggle().isHidden, true);
  assert.equal(toggle().hasHelp, false);
  ownedHelp.isPending = false;
  ownedHelp.isVisible = true;
  assert.equal(toggle().isHidden, false);
  assert.equal(toggle().hasHelp, true, "처음부터 Help 상태로 그린다");
});

test("?가 있으면 계정에서 말풍선을 처음 볼 때까지 바구니도 말풍선을 띄우고, 본 뒤에는 바구니는 소장·?는 말풍선 다시 보기로 따로 동작한다(BUG-221)", () => {
  const { ItemDetailScreen, ownedRequests, ownedHelp, ownedTooltipUnseen, product } = setup(
    { id: "7" },
    0,
    {
      isStateful: true,
    },
  );
  ownedHelp.isVisible = true;
  ownedTooltipUnseen.isVisible = true;
  const toggle = () => nodes(ItemDetailScreen()).find((node) => node.type === "OwnedToggle").props;
  toggle().onToggle();
  assert.equal(
    toggle().isTooltipOpen,
    true,
    "디자인 확정: 첫 1회는 바구니를 눌러도 말풍선을 띄운다",
  );
  assert.equal(ownedRequests.length, 0);
  assert.equal(ownedTooltipUnseen.dismissed, 1, "말풍선을 본 기록을 계정에 남긴다");
  toggle().onCloseTooltip();
  assert.equal(toggle().isTooltipOpen, false);
  assert.equal(ownedHelp.dismissed, 0, "말풍선을 닫아도 ?는 남는다");
  toggle().onOpenTooltip();
  assert.equal(toggle().isTooltipOpen, true, "말풍선을 본 뒤 ?를 누르면 다시 볼 수 있다");
  assert.equal(ownedRequests.length, 0);
  toggle().onCloseTooltip();
  toggle().onToggle();
  assert.equal(ownedRequests.length, 1, "말풍선을 본 뒤 바구니는 소장한다");
  assert.equal(ownedRequests[0].isOwned, true);
  product.isOwned = true;
  toggle();
  assert.equal(ownedHelp.dismissed, 1, "칩이 처음 소장으로 바뀐 순간 ?를 숨긴다");
});

test("?는 칩이 실제로 소장으로 바뀌어야 숨기고, 소장이 실패하면 남기며, 다른 화면에서 소장해도 숨긴다(BUG-221)", () => {
  const { ItemDetailScreen, ownedRequests, ownedHelp, product } = setup({ id: "7" }, 0, {
    isStateful: true,
  });
  ownedHelp.isVisible = true;
  const render = () => nodes(ItemDetailScreen()).find((node) => node.type === "OwnedToggle").props;
  // 말풍선을 이미 본 상태에서 바구니를 누른다.
  render().onOpenTooltip();
  render().onToggle();
  assert.equal(ownedHelp.dismissed, 0, "누르기만 해서는 숨기지 않는다");
  ownedRequests[0].callbacks.onError();
  ownedRequests[0].callbacks.onSettled();
  render();
  assert.equal(ownedHelp.dismissed, 0, "소장이 실패하면 칩이 소장으로 바뀌지 않아 ?를 남긴다");
  // 소장에 성공했거나, 수정 화면에서 소장했거나, 응답 전에 나갔다 돌아와 소장으로 보일 때
  product.isOwned = true;
  render();
  assert.equal(ownedHelp.dismissed, 1);
});

test("소장 해제는 되살아난 위시레벨과 함께 반영해 미선택 상태를 거치지 않고, 다시 불러오지 못하면 해제만 반영한다", async () => {
  const { MutationObserver, QueryClient, QueryObserver } = require("@tanstack/react-query");
  const productKeys = { all: ["products"], detail: (id) => ["products", "detail", id] };
  for (const isOnline of [true, false]) {
    let isServerOwned = true;
    let detailFetches = 0;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { useSetOwned } = load("src/screens/item-detail/mutations/useSetOwned.ts", {
      "@tanstack/react-query": {
        useMutation: (options) => new MutationObserver(queryClient, options),
        useQueryClient: () => queryClient,
      },
      "@/api/folders": {
        folderKeys: { all: ["folders"] },
        setOwned: async (_, isOwned) => {
          isServerOwned = isOwned;
        },
      },
      "@/api/products": { productKeys },
    });
    const detail = new QueryObserver(queryClient, {
      queryKey: productKeys.detail("7"),
      queryFn: async () => {
        detailFetches += 1;
        if (!isOnline) throw new Error("offline");
        return isServerOwned
          ? { isOwned: true, values: { wishLevel: null } }
          : { isOwned: false, values: { wishLevel: "high" } };
      },
      enabled: false,
    });
    const unsubscribe = detail.subscribe(() => {});
    queryClient.setQueryData(productKeys.detail("7"), {
      isOwned: true,
      values: { wishLevel: null },
    });
    detail.setOptions({ ...detail.options, enabled: true });
    // 화면 알림은 묶여서 오므로 캐시에 쓰인 값을 모두 기록한다.
    const seen = [];
    const query = queryClient.getQueryCache().find({ queryKey: productKeys.detail("7") });
    const setData = query.setData.bind(query);
    query.setData = (data, options) => (seen.push(data), setData(data, options));

    const fetchesBefore = detailFetches;
    await useSetOwned("7").mutate(false);
    // 무효화로 인한 다시 불러오기가 끝날 때까지 기다린다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (isOnline)
      assert.equal(
        detailFetches - fetchesBefore,
        1,
        "다시 불러온 상세를 무효화로 또 부르지 않는다",
      );
    const unowned = seen.filter((data) => !data.isOwned);
    if (isOnline) {
      assert.ok(unowned.length > 0);
      assert.ok(
        unowned.every((data) => data.values.wishLevel === "high"),
        "해제된 순간부터 소장 전 위시레벨이 보여야 한다(BUG-205)",
      );
    } else {
      assert.equal(queryClient.getQueryData(productKeys.detail("7")).isOwned, false);
    }
    unsubscribe();
  }
});

test("공유·딥링크로 바로 연 상세에서 뒤로 가면 ALL로 이동하고, 이전 화면이 있으면 그대로 돌아간다", () => {
  const { ItemDetailScreen, navigation } = setup({ id: "7", from: "already_saved" });
  const back = () =>
    nodes(ItemDetailScreen())
      .find((node) => node.props?.accessibilityLabel === "뒤로 가기")
      .props.onPress();
  navigation.canGoBack = false;
  back();
  assert.deepEqual(navigation.calls.at(-1), ["replace", "/(tabs)/all"]);
  navigation.canGoBack = true;
  back();
  assert.deepEqual(navigation.calls.at(-1), ["back"]);
});

test("Android 시스템 뒤로가기는 상세에 이전 화면이 없을 때만 ALL로 이동한다", () => {
  const { ItemDetailScreen, navigation } = setup({ id: "7" });
  navigation.canGoBack = false;
  ItemDetailScreen();
  assert.equal(navigation.systemBack(), true);
  assert.deepEqual(navigation.calls, [["replace", "/(tabs)/all"]]);
  navigation.canGoBack = true;
  assert.equal(navigation.systemBack(), false);
  assert.equal(navigation.calls.length, 1);
  navigation.blur();
  assert.equal(navigation.systemBack, undefined);
});

test("계정에서 이미 말풍선을 봤다면 다른 상품 상세에서도 첫 터치에 바구니가 바로 소장한다(BUG-221)", () => {
  const { ItemDetailScreen, ownedRequests, ownedHelp, ownedTooltipUnseen } = setup({ id: "8" });
  ownedHelp.isVisible = true;
  ownedTooltipUnseen.isVisible = false;
  const toggle = () => nodes(ItemDetailScreen()).find((node) => node.type === "OwnedToggle").props;
  toggle().onToggle();
  assert.equal(toggle().isTooltipOpen, false);
  assert.equal(ownedRequests.length, 1);
  assert.equal(ownedRequests[0].isOwned, true);
});
