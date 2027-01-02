/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

const LOGIN_SOURCES = {
  "@/lib/loginIntent": "../src/lib/loginIntent.ts",
  "@/hooks/useLoginGate": "../src/hooks/useLoginGate.tsx",
};

function load(filename, mocks) {
  const loaded = { exports: {} };
  const compiled = ts.transpileModule(readFileSync(path.join(__dirname, filename), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(compiled, {
    __DEV__: true,
    setTimeout,
    clearTimeout,
    exports: loaded.exports,
    module: loaded,
    require: (name) =>
      name in mocks
        ? mocks[name]
        : name.endsWith(".svg")
          ? { default: name }
          : LOGIN_SOURCES[name]
            ? load(LOGIN_SOURCES[name], mocks)
            : require(name),
  });
  return loaded.exports;
}

function findAll(node, type) {
  if (!React.isValidElement(node)) return [];
  return [
    ...(node.type === type ? [node] : []),
    ...React.Children.toArray(node.props.children).flatMap((child) => findAll(child, type)),
  ];
}

test("다중 선택 하단은 폴더 상세에서만 전체 너비 삭제 버튼을 표시한다", () => {
  const { SelectionActionBar } = load("../src/screens/all/components/SelectionActionBar.tsx", {
    "react-native": { View: "View" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 34 }) },
    "@/components/Button": { Button: "Button" },
  });
  const onDelete = () => {};
  const onAddToFolder = () => {};
  const render = (selectedCount, isDisabled, folderAction) =>
    SelectionActionBar({ selectedCount, isDisabled, onDelete, onAddToFolder: folderAction });
  const folderFooter = render(0, false);
  const [inactiveDelete] = findAll(folderFooter, "Button");
  assert.equal(findAll(folderFooter, "Button").length, 1);
  assert.equal(folderFooter.props.style.paddingBottom, 34);
  assert.equal(inactiveDelete.props.variant, "primary");
  assert.equal(inactiveDelete.props.size, "large");
  assert.equal(inactiveDelete.props.isDisabled, true);
  assert.equal(inactiveDelete.props.hasDisabledOpacity, false);
  const [activeDelete] = findAll(render(3, false), "Button");
  assert.equal(activeDelete.props.isDisabled, false);
  assert.equal(activeDelete.props.onPress, onDelete);
  assert.equal(findAll(render(3, true), "Button")[0].props.isDisabled, true);

  const [allDelete, addToFolder] = findAll(render(3, false, onAddToFolder), "Button");
  assert.equal(allDelete.props.variant, "outline");
  assert.equal(allDelete.props.size, "regular");
  assert.equal(addToFolder.props.children, "폴더에 추가");
  assert.equal(addToFolder.props.onPress, onAddToFolder);
});

test("폴더 관리 버튼은 1개 이하 배지를 숨기고 100개 이상을 99+로 표시한다", () => {
  const { FolderManageButton } = load(
    "../src/screens/item-detail/components/FolderManageButton.tsx",
    {
      "react-native": { Text: "Text", View: "View" },
      "@/components/Button": { Button: "Button" },
      "@/theme/colors": { colors: { gray: { 0: "#FFFFFF" } } },
    },
  );
  let opened = false;
  const render = (folderCount) =>
    FolderManageButton({
      folderCount,
      onPress: () => {
        opened = true;
      },
    });
  for (const count of [0, 1]) assert.equal(findAll(render(count), "Text").length, 0);
  assert.equal(render(0).props.variant, "primary");
  assert.equal(render(0).props.children[0], "폴더에 추가");
  assert.equal(render(1).props.children[0], "폴더 관리");
  assert.equal(render(1).props.bgColor, "#FFFFFF");
  assert.ok(render(1).props.className.includes("border-gray-900"));
  for (const count of [2, 99, 100, 123]) {
    const tree = render(count);
    assert.equal(findAll(tree, "Text")[0].props.children, count > 99 ? "99+" : count);
    assert.equal(tree.props.accessibilityLabel, `폴더 관리, ${count}개 폴더에 저장됨`);
  }
  render(2).props.onPress();
  assert.equal(opened, true);
});

function loadFolderDetailRoute({
  params,
  folders = { data: undefined, isError: false },
  items,
  counts,
  hooks,
  fetchFails = false,
}) {
  const calls = { destination: undefined, itemFolderIds: [], foldersEnabled: [], toasts: [] };
  const route = load("../src/app/folder-detail.tsx", {
    "react": {
      ...React,
      useState: (initial) => [initial, () => {}],
      useEffect: (effect) => effect(),
      useCallback: (callback) => callback,
      useRef: (initial) => ({ current: initial }),
      ...hooks,
    },
    "react-native": { View: "View" },
    "@tanstack/react-query": {
      useMutation: () => ({ mutate: () => {}, isPending: false }),
      useQueryClient: () => ({
        fetchInfiniteQuery: async (options) => {
          calls.fetchedFilters = [...(calls.fetchedFilters ?? []), options.filter];
          if (fetchFails) throw new Error("network_offline");
        },
      }),
    },
    // 실제 훅 동작은 filter-after-load.test.cjs에서 본다. 여기서는 불러온 뒤 바꾸는지만 본다.
    "@/hooks/useFilterAfterLoad": {
      useFilterAfterLoad: (initial, load) => [
        calls.filter ?? initial,
        async (next) => {
          try {
            await load(next);
            calls.filter = next;
          } catch {
            calls.toasts.push("SYS_001");
          }
        },
        () => {},
      ],
    },
    "@/api/folders": { folderKeys: { all: ["folders"] }, removeProductsFromFolder: () => {} },
    "@/api/products": { fetchExistingProductIds: () => {}, productKeys: { all: ["products"] } },
    "@/screens/all/components/AddItemsToFolderSheet": { isMissingProductError: () => false },
    "@/screens/all/components/SelectionActionBar": { SelectionActionBar: "SelectionActionBar" },
    "@/screens/all/hooks/useSelectionBack": { useSelectionBack: () => undefined },
    "@/screens/all/domain/selection": load("../src/screens/all/domain/selection.ts", {}),
    "@/screens/all/mutations/useDeleteProducts": {
      useDeleteProducts: () => ({ mutate: () => {}, isPending: false }),
    },
    "@/screens/folder/components/FolderItemsDeleteModal": {
      FolderItemsDeleteModal: "FolderItemsDeleteModal",
    },
    "@/components/app-bar": { AppBar: "AppBar" },
    "@/components/ErrorState": { ErrorState: "ErrorState" },
    "@/components/Loading": { Spinner: "Spinner" },
    "@/components/modal": { ActionModal: "ActionModal" },
    "@/hooks/useFolders": {
      useFolders: (isEnabled) => {
        calls.foldersEnabled.push(isEnabled);
        return { ...folders, refetch: () => {} };
      },
    },
    "@/hooks/useToast": { useToast: () => (message) => calls.toasts.push(message) },
    "@/constants/messages": {
      TOAST_MESSAGES: { SYS_001: "연결 상태를 확인한 후 다시 시도해 주세요." },
    },
    "@/screens/folder/components/FolderNameModal": { FolderNameModal: "FolderNameModal" },
    "@/screens/folder/components/FolderToast": { FolderToast: "FolderToast" },
    "@/screens/folder/constants/folderMessages": {
      FOLDER_MESSAGES: {},
      DELETE_ITEMS_EVERYWHERE_SUCCESS: "",
      removeItemsSuccessMessage: () => "",
    },
    "@/screens/folder/mutations/useDeleteFolder": {
      useDeleteFolder: () => ({ mutate: () => {}, isPending: false }),
    },
    "@/screens/folder/mutations/useRenameFolder": { useRenameFolder: () => ({}) },
    "@/screens/folder/queries/useFolderItems": {
      folderItemsOptions: (folderId, sort, wishLevel, query) => ({
        filter: [folderId, sort, wishLevel, query],
      }),
      useFolderItems: (folderId, sort, wishLevel) => {
        calls.itemFolderIds.push(folderId);
        calls.itemFilters = [...(calls.itemFilters ?? []), [sort, wishLevel]];
        const result = typeof items === "function" ? items(sort, wishLevel) : items;
        return result ?? { data: undefined, isError: false };
      },
    },
    "@/screens/folder/queries/useFolderCounts": {
      useFolderCounts: () => counts ?? { data: undefined },
    },
    "expo-router": {
      useNavigation: () => ({ isFocused: () => true }),
      useLocalSearchParams: () => params,
      useRouter: () => ({
        push: (value) => {
          calls.destination = value;
        },
      }),
    },
    "@/screens/folder/FolderDetailScreen": { FolderDetailScreen: "FolderDetailScreen" },
    "@/assets/images/folder/image-item-preview.png": 123,
    "@/components/MemberOnly": { MemberOnly: "MemberOnly" },
  });
  const render = () => {
    hooks?.beforeRender?.();
    const entry = route.default().props.children;
    const rendered = entry.type(entry.props);
    const screen =
      typeof rendered.type === "function"
        ? React.Children.toArray(rendered.type(rendered.props).props.children).find(
            (node) => node.type === "FolderDetailScreen",
          )
        : undefined;
    return { rendered, screen };
  };
  return { calls, render, ...render() };
}

test("폴더 상세 경로는 누른 아이템 ID로 기존 상세 화면을 연다", () => {
  const { calls, screen } = loadFolderDetailRoute({ params: { id: "3", name: "내 폴더" } });
  assert.deepEqual(calls.foldersEnabled, [false]);
  assert.deepEqual(calls.itemFolderIds, ["3"]);
  assert.equal(screen.props.folderName, "내 폴더");
  screen.props.onOpenItem({ id: "selected-item", name: "선택한 아이템", price: 0 });
  assert.equal(calls.destination.pathname, "/items/[id]");
  assert.equal(calls.destination.params.id, "selected-item");
  assert.equal(calls.destination.params.from, "folder");
});

test("폴더 상세 정렬·필터는 새 조건을 불러온 뒤에 바꾸고, 오프라인이면 그대로 두고 MSG-SYS-001만 띄운다(BUG-233)", async () => {
  const params = { id: "12", name: "내 폴더" };
  const counts = { data: { total: 1, levels: { high: 0, medium: 0, low: 0 } } };
  const offline = loadFolderDetailRoute({ params, counts, fetchFails: true });
  await offline.screen.props.onToggleSort();
  assert.deepEqual(offline.calls.fetchedFilters, [["12", "oldest", null, ""]]);
  assert.equal(offline.render().screen.props.isOldestFirst, false, "정렬이 바뀌지 않는다");
  assert.deepEqual(
    offline.calls.itemFilters.at(-1),
    ["latest", null],
    "기존 목록 조회를 그대로 쓴다",
  );
  assert.deepEqual(offline.calls.toasts, ["SYS_001"]);

  const online = loadFolderDetailRoute({ params, counts });
  await online.screen.props.onSelectWishLevel("high");
  online.render();
  assert.deepEqual(online.calls.itemFilters.at(-1), ["latest", "high"]);
});

test("폴더 상세 조회 실패는 기존 데이터를 유지하고 연결 확인 토스트만 표시한다", () => {
  for (const [cached, errorTarget] of [
    [true, "items"],
    [false, "items"],
    [true, "counts"],
  ]) {
    const previous = [{ id: "1", name: "저장한 상품", price: 10000 }];
    let itemRefreshes = 0;
    let countRefreshes = 0;
    const h = loadFolderDetailRoute({
      params: { id: "12", name: "내 폴더" },
      items: {
        isError: errorTarget === "items",
        errorUpdatedAt: 1,
        data: cached ? { pages: [previous] } : undefined,
        refetch: () => {
          itemRefreshes += 1;
        },
      },
      counts: {
        data: { total: 5 },
        isError: errorTarget === "counts",
        refetch: () => {
          countRefreshes += 1;
        },
      },
    });
    assert.equal(h.screen.props.folderName, "내 폴더");
    assert.equal(h.screen.props.items.length, cached ? 1 : 0);
    assert.equal(h.screen.props.savedItemCount, 5);
    assert.equal(h.screen.props.isEmpty, false);
    assert.deepEqual(h.calls.toasts, ["연결 상태를 확인한 후 다시 시도해 주세요."]);
    assert.equal(h.screen.props.onRetry, undefined);
    h.screen.props.onRefresh();
    assert.equal(itemRefreshes, 1);
    assert.equal(countRefreshes, 1);
  }
});

test("필터 없이 0개로 확인된 폴더만 빈 폴더로 넘긴다", () => {
  const route = (total) =>
    loadFolderDetailRoute({
      params: { id: "12", name: "내 폴더" },
      items: { data: { pages: [[]] }, refetch() {} },
      counts: { data: total === undefined ? undefined : { total }, refetch() {} },
    }).screen.props.isEmpty;
  assert.equal(route(0), true);
  assert.equal(route(3), false);
  assert.equal(route(undefined), false);
});

test("비회원 때 연 나의 소장템은 로그인 후 실제 소장템 폴더 ID로 조회한다", () => {
  const params = { id: "owned", name: "나의 소장템", owned: "1" };
  const loading = loadFolderDetailRoute({ params });
  assert.equal(loading.rendered.type, "Spinner");
  assert.deepEqual(loading.calls.itemFolderIds, []);

  const loaded = loadFolderDetailRoute({
    params,
    folders: {
      data: [
        { id: "7", name: "가방", isOwnedItems: false },
        { id: "12", name: "나의 소장템", isOwnedItems: true },
      ],
      isError: false,
    },
  });
  assert.deepEqual(loaded.calls.foldersEnabled, [true]);
  assert.deepEqual(loaded.calls.itemFolderIds, ["12"]);
  assert.equal(loaded.screen.props.isOwnedFolder, true);

  const failed = loadFolderDetailRoute({ params, folders: { data: undefined, isError: true } });
  assert.equal(failed.rendered.type, "FolderDetailScreen");
  assert.equal(failed.rendered.props.folderName, "나의 소장템");
  assert.deepEqual(failed.calls.toasts, ["연결 상태를 확인한 후 다시 시도해 주세요."]);
  assert.deepEqual(failed.calls.itemFolderIds, []);
});

test("폴더 관리는 소장템 행 없이 일반 폴더만 표시하고 다중 선택·새 폴더 선택 배경을 유지한다", async () => {
  const state = [];
  const submittingRef = { current: false };
  let cursor = 0;
  let scrollPosition;
  let folders = [
    { id: "gift", name: "선물 리스트" },
    { id: "pants", name: "바지" },
    { id: "owned", name: "나의 소장템", isOwnedItems: true },
  ];
  let completed;
  const { FolderManageSheet } = load(
    "../src/screens/item-detail/components/FolderManageSheet.tsx",
    {
      "react": {
        useRef: (initial) =>
          initial === null
            ? {
                current: {
                  scrollTo: (value) => {
                    scrollPosition = value.y;
                  },
                },
              }
            : submittingRef,
        useState: (initial) => {
          const index = cursor++;
          if (state[index] === undefined) state[index] = initial;
          return [
            state[index],
            (next) => {
              state[index] = typeof next === "function" ? next(state[index]) : next;
            },
          ];
        },
      },
      "react-native": {
        View: "View",
        Text: "Text",
        Pressable: "Pressable",
        ScrollView: "ScrollView",
      },
      "@/components/BottomSheet": { BottomSheet: "BottomSheet" },
      "@/components/Button": { Button: "Button" },
      "@/components/modal": { ActionModal: "ActionModal" },
      "@/screens/folder/components/FolderNameModal": { FolderNameModal: "FolderNameModal" },
      "@/screens/folder/components/FolderToast": { FolderToast: "FolderToast" },
      "@/screens/folder/constants/folderMessages": { FOLDER_MESSAGES: {} },
    },
  );
  const render = (props = {}) => {
    cursor = 0;
    return FolderManageSheet({
      ...props,
      folders,
      selectedFolderIds: [],
      onClose: () => {},
      onCreateFolder: (name) => {
        const folder = { id: "new", name };
        folders = [folder, ...folders];
        return folder;
      },
      onComplete: (ids) => {
        completed = ids;
      },
      ...props,
    });
  };
  const row = (tree, name) =>
    findAll(tree, "Pressable").find((node) => node.props.accessibilityLabel === name);
  let tree = render();
  const listRows = () => findAll(findAll(tree, "ScrollView")[0], "Pressable");
  assert.deepEqual(
    listRows().map((node) => node.props.accessibilityLabel),
    ["선물 리스트", "바지"],
  );
  // 폴더 수만큼 자라다 702 에서 멈추고 목록이 스크롤된다.
  assert.equal(tree.props.height, undefined);
  assert.equal(tree.props.maxHeight, 702);
  assert.equal(findAll(tree, "ScrollView")[0].props.className, "grow-0");
  assert.equal(row(tree, "선물 리스트").props.accessibilityState.checked, false);
  row(tree, "선물 리스트").props.onPress();
  tree = render();
  assert.ok(row(tree, "선물 리스트").props.className.includes("bg-gray-100"));
  assert.equal(row(tree, "선물 리스트").props.accessibilityState.checked, true);
  row(tree, "바지").props.onPress();
  tree = render();
  assert.equal(row(tree, "바지").props.accessibilityState.checked, true);
  assert.ok(row(tree, "바지").props.className.includes("bg-gray-100"));
  row(tree, "새 폴더 만들기").props.onPress();
  tree = render();
  assert.equal(tree.props.overlay.type, "FolderNameModal");
  tree.props.overlay.props.onClose();
  assert.equal(render().props.overlay, undefined);
  row(render(), "새 폴더 만들기").props.onPress();
  const modal = render().props.overlay;
  assert.equal(await modal.props.onSubmit("캠핑"), true);
  modal.props.onClose();
  tree = render();
  assert.equal(tree.props.overlay, undefined);
  assert.equal(listRows()[0].props.accessibilityLabel, "캠핑");
  assert.equal(row(tree, "캠핑").props.accessibilityState.checked, true);
  assert.ok(row(tree, "캠핑").props.className.includes("bg-gray-100"));
  assert.equal(scrollPosition, 0);
  await findAll(tree, "Button")[0].props.onPress();
  assert.deepEqual(Array.from(completed), ["gift", "pants", "new"]);

  // 저장 응답 전 연타와 닫기는 막고, 끝나면 풀린다. 실패해도 풀린다.
  let saveCount = 0;
  let closeCount = 0;
  let finishSave;
  const saving = {
    onComplete: () => {
      saveCount += 1;
      return new Promise((resolve) => {
        finishSave = resolve;
      });
    },
    onClose: () => {
      closeCount += 1;
    },
  };
  tree = render(saving);
  const submitting = findAll(tree, "Button")[0].props.onPress();
  findAll(tree, "Button")[0].props.onPress();
  tree.props.onRequestClose();
  assert.equal(saveCount, 1);
  assert.equal(closeCount, 0);
  finishSave();
  await submitting;
  render(saving).props.onRequestClose();
  assert.equal(closeCount, 1);
  await findAll(
    render({ onComplete: () => Promise.reject(new Error("fail")) }),
    "Button",
  )[0].props.onPress();
  assert.equal(submittingRef.current, false);

  // 시트 밖(소장템 유지 여부 Modal)에서 보낸 요청이 진행 중이어도 닫지 않는다.
  render({ ...saving, isCompleting: true }).props.onRequestClose();
  assert.equal(closeCount, 1);
  tree = render({ isCompleting: true, onBack: () => {} });
  assert.equal(tree.props.isCloseConfirmed, true);
  assert.equal(findAll(tree, "Button").length, 2);
  assert.ok(findAll(tree, "Button").every((button) => button.props.isDisabled));
});

test("폴더 상세는 3열·정렬·카드 동작을 유지하고 오류 화면으로 목록을 가리지 않는다", async () => {
  const state = [];
  let cursor = 0;
  let lastEffect;
  const guideCalls = [];
  const { FolderDetailScreen } = load("../src/screens/folder/FolderDetailScreen.tsx", {
    "@/assets/images/appbar": { IconKebab: "IconKebab" },
    "react": {
      useRef: (initial) => ({ current: initial }),
      useEffect: (effect) => {
        lastEffect = effect;
      },
      useState: (initial) => {
        const index = cursor++;
        if (state[index] === undefined) state[index] = initial;
        return [
          state[index],
          (value) => {
            state[index] = value;
          },
        ];
      },
    },
    "react-native": {
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
      FlatList: "FlatList",
      RefreshControl: "RefreshControl",
      Keyboard: { dismiss: () => {} },
      useWindowDimensions: () => ({ width: 375, height: 812 }),
    },
    "react-native-safe-area-context": {
      SafeAreaView: "SafeAreaView",
      useSafeAreaInsets: () => ({ top: 50 }),
    },
    "./components/FolderMenu": { FolderMenu: "FolderMenu" },
    "expo-status-bar": { StatusBar: "StatusBar" },
    "@/components/app-bar": {
      AppBar: Object.assign(() => null, { IconButton: "IconButton" }),
      SearchBar: "SearchBar",
    },
    "@/components/RefreshArea": { RefreshArea: "RefreshArea", REFRESH_TINT: undefined },
    "@/components/Button": { Button: "Button" },
    "@/components/card": { Card: "Card" },
    "@/components/EmptyState": { EmptyState: "EmptyState" },
    "@/components/ProductImageFiller": { onVisibleItemsChanged: () => {} },
    "@/components/WishLevel": { WishLevel: "WishLevel" },
    "@/screens/all/components/SelectModeBar": { SelectModeBar: "SelectModeBar" },
    "@/components/FirstVisitGuide": { FirstVisitGuide: "FirstVisitGuide" },
    "@/hooks/useFirstVisitGuide": {
      useFirstVisitGuide: (kind, isEnabled) => {
        guideCalls.push([kind, isEnabled]);
        return { isVisible: false, isPending: false, dismiss: () => {} };
      },
    },
    "@/hooks/useLinkDetectionPause": { useLinkDetectionPause: () => {} },
  });
  const items = Array.from({ length: 4 }, (_, index) => ({
    id: String(index),
    name: "아이템명",
    price: 0,
  }));
  let selected;
  const render = (props = {}) => {
    cursor = 0;
    return FolderDetailScreen({
      folderName: "나의 폴더",
      items,
      onOpenItem: (item) => {
        selected = item;
      },
      ...props,
    });
  };
  let tree = render();
  let list = findAll(tree, "FlatList")[0];
  assert.equal(list.props.numColumns, 3);
  assert.equal(list.props.data.length, 6);
  assert.equal(list.props.data[4], null);
  assert.equal(list.props.data[5], null);
  list.props.renderItem({ item: items[0] }).props.onPress();
  assert.equal(selected, items[0]);
  assert.equal(list.props.renderItem({ item: null }).type, "View");
  // FLD-012 아이템이 있으면 '선택'을 두고, 선택 중에는 상단을 선택 바로 바꾸고 카드는 선택·해제만 한다.
  let started = false;
  const startButton = findAll(render({ onStartSelect: () => (started = true) }), "Pressable").find(
    (node) => findAll(node, "Text").some((text) => text.props.children === "선택"),
  );
  startButton.props.onPress();
  assert.equal(started, true);
  const selectModeBar = load("../src/screens/all/components/SelectModeBar.tsx", {
    "react-native": { Pressable: "Pressable", Text: "Text", View: "View" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 50 }) },
  }).SelectModeBar;
  const renderSelectBar = (appBarHeight) => {
    const appBar = React.Children.toArray(render().props.children).find(
      (node) => node.props.isTitleWrapping,
    );
    appBar.props.onBarLayout?.({ nativeEvent: { layout: { height: appBarHeight } } });
    const selection = render({ selectedIds: new Set() });
    const { props } = findAll(selection, "SelectModeBar")[0];
    return selectModeBar(props).props.children.props.style.height;
  };
  assert.equal(renderSelectBar(48), 48, "한 줄 폴더와 선택 모드의 상단 높이가 같다");
  assert.equal(renderSelectBar(64), 56, "여러 줄일 때는 기존 선택 바 높이를 쓴다");
  const longPressed = [];
  const idleList = findAll(render({ onStartSelect: (id) => longPressed.push(id) }), "FlatList")[0];
  idleList.props.renderItem({ item: items[1] }).props.onLongPress();
  assert.deepEqual(longPressed, ["1"]);
  const toggled = [];
  let sortToggled = false;
  const selecting = render({
    selectedIds: new Set(["1"]),
    onStartSelect: () => {},
    onToggleSort: () => {
      sortToggled = true;
    },
    onToggleItem: (item) => toggled.push(item.id),
    footer: "Footer",
  });
  assert.equal(findAll(selecting, "SelectModeBar")[0].props.selectedCount, 1);
  assert.equal(findAll(selecting, "AppBar").length, 0);
  assert.equal(
    findAll(selecting, "Pressable").some((node) =>
      findAll(node, "Text").some((text) => text.props.children === "선택"),
    ),
    false,
  );
  const selectingList = findAll(selecting, "FlatList")[0];
  assert.equal(selectingList.props.extraData.has("1"), true);
  assert.equal(selectingList.props.renderItem({ item: items[1] }).props.select, "selected");
  assert.equal(
    typeof selectingList.props.renderItem({ item: items[1] }).props.onLongPress,
    "function",
  );
  assert.equal(selectingList.props.renderItem({ item: items[0] }).props.select, "unselected");
  selected = undefined;
  selectingList.props.renderItem({ item: items[0] }).props.onPress();
  assert.deepEqual(toggled, ["0"]);
  assert.equal(selected, undefined, "선택 중에는 아이템 상세로 가지 않는다");
  // REQ-036 선택 중 ChipStack은 Type=Selecting이라 위시레벨 없이 개수와 정렬이 한 줄에 있다.
  assert.equal(findAll(selecting, "WishLevel").length, 0);
  const selectingRow = findAll(selecting, "View").find((node) =>
    node.props.className?.startsWith("h-12 flex-row"),
  );
  assert.ok(
    findAll(selectingRow, "Text").some((text) =>
      String(text.props.children).startsWith("저장한 아이템"),
    ),
  );
  assert.equal(
    findAll(selecting, "View").some((node) => node.props.pointerEvents === "none"),
    false,
    "ISS-179 선택 중에도 정렬은 막지 않는다",
  );
  sortToggled = false;
  findAll(selectingRow, "Pressable")[0].props.onPress();
  assert.equal(sortToggled, true);
  assert.equal(findAll(selecting, "SafeAreaView")[0].props.edges.length, 0);
  // BUG-056 빈 폴더는 목록·개수 대신 폴더명을 넣은 Empty State를 보여 준다.
  const empty = render({ items: [], isEmpty: true });
  assert.equal(findAll(empty, "FlatList").length, 0);
  assert.equal(findAll(empty, "WishLevel").length, 0);
  assert.equal(
    findAll(empty, "EmptyState")[0].props.message,
    "아직 나의 폴더 폴더에\n저장된 아이템이 없습니다.",
  );
  // BUG-194 제목이 두 줄(78)이 되면 늘어난 30만큼 아래 여백을 줘 아이콘 높이를 유지한다.
  const emptyWrapper = (barHeight) => {
    const appBar = React.Children.toArray(render({ items: [], isEmpty: true }).props.children).find(
      (node) => node.props.isTitleWrapping,
    );
    appBar.props.onBarLayout({ nativeEvent: { layout: { height: barHeight } } });
    return findAll(render({ items: [], isEmpty: true }), "View").find(
      (node) => node.props.style?.paddingBottom !== undefined,
    ).props.style.paddingBottom;
  };
  assert.equal(emptyWrapper(78), 30);
  assert.equal(emptyWrapper(48), 0);
  sortToggled = false;
  tree = render({
    onToggleSort: () => {
      sortToggled = true;
    },
  });
  findAll(tree, "Pressable")[0].props.onPress();
  assert.equal(sortToggled, true, "정렬은 서버에서 다시 불러오도록 라우트에 알린다");
  tree = render({ isOldestFirst: true });
  assert.ok(findAll(tree, "Text").some((node) => node.props.children === "오래된 순"));
  tree = render({ isError: true });
  assert.equal(findAll(tree, "FlatList").length, 1);
  assert.equal(findAll(tree, "FlatList")[0].props.data[0].id, "0");
  assert.equal(findAll(tree, "WishLevel").length, 1);
  assert.equal(findAll(tree, "Button").length, 0);
  tree = render();
  const appBar = React.Children.toArray(tree.props.children).find(
    (node) => node.props.isTitleLeftAligned,
  );
  assert.equal(appBar.props.isTitleWrapping, true);
  const headerButtons = React.Children.toArray(appBar.props.right.props.children);
  assert.equal(headerButtons.length, 2);
  assert.equal(headerButtons[1].props.accessibilityLabel, "폴더 상세 더보기");
  tree = render({ isOwnedFolder: true });
  const ownedAppBar = React.Children.toArray(tree.props.children).find(
    (node) => node.props.isTitleLeftAligned,
  );
  assert.equal(
    React.Children.toArray(ownedAppBar.props.right.props.children).length,
    1,
    "나의 소장템은 더보기 메뉴를 숨긴다(FLD-004)",
  );
  assert.equal(findAll(tree, "WishLevel").length, 0, "나의 소장템은 위시레벨 필터를 숨긴다");
  assert.equal(
    findAll(tree, "FlatList")[0].props.renderItem({ item: items[0] }).props.hasOwnedDim,
    false,
  );
  assert.equal(headerButtons[1].props.iconSize, 24, "시안의 24px 케밥");
  let menuOpened = false;
  const menuAppBar = React.Children.toArray(
    render({
      onPressMenu: () => {
        menuOpened = true;
      },
    }).props.children,
  ).find((node) => node.props.isTitleLeftAligned);
  React.Children.toArray(menuAppBar.props.right.props.children)[1].props.onPress();
  assert.equal(menuOpened, true);
  let edited = false;
  let deleted = false;
  const menu = findAll(
    render({
      onEditFolder: () => {
        edited = true;
      },
      onDeleteFolder: () => {
        deleted = true;
      },
    }),
    "FolderMenu",
  )[0];
  assert.equal(menu.props.placement, "header");
  assert.equal(menu.props.anchor.x, 311);
  assert.equal(menu.props.anchor.y, 50);
  assert.equal(menu.props.anchor.height, 48);
  menu.props.onEdit();
  menu.props.onDelete();
  assert.equal(edited, true);
  assert.equal(deleted, true);
  menu.props.onClose();
  assert.equal(findAll(render(), "FolderMenu").length, 0);
  headerButtons[0].props.onPress();
  tree = render();
  const searchBar = findAll(tree, "SearchBar")[0];
  assert.equal(searchBar.props.placeholder, "찾고 싶은 아이템을 입력하세요");
  assert.equal(searchBar.props.autoFocus, undefined);
  assert.equal(
    findAll(tree, "FlatList")[0].props.data[0],
    items[0],
    "순서는 받은 그대로 보여 준다",
  );
  searchBar.props.onChangeText("검색어");
  assert.equal(findAll(render(), "SearchBar")[0].props.value, "검색어");
  searchBar.props.onBack();
  assert.equal(findAll(render(), "SearchBar").length, 0);
  assert.ok(
    findAll(render({ savedItemCount: 1234 }), "Text").some(
      (node) => React.Children.toArray(node.props.children).join("") === "저장한 아이템 1,234개",
    ),
  );
  headerButtons[0].props.onPress();
  const searchItems = [
    { ...items[0], name: "Real Good Pants 엄청 좋은 바지" },
    { ...items[1], brand: "Good brand" },
    items[2],
  ];
  let submitted;
  const renderSearch = () =>
    render({
      items: searchItems,
      onSubmitSearch: (value) => {
        submitted = value;
      },
    });
  let bar = findAll(renderSearch(), "SearchBar")[0];
  bar.props.onChangeText(" GOOD ");
  bar = findAll(renderSearch(), "SearchBar")[0];
  bar.props.onSubmitEditing();
  tree = renderSearch();
  assert.equal(findAll(tree, "SearchBar")[0].props.value, "GOOD");
  assert.equal(submitted, "GOOD", "검색은 서버에서 찾도록 라우트에 넘긴다");
  assert.ok(
    findAll(tree, "Text").some(
      (node) => React.Children.toArray(node.props.children).join("") === "검색된 아이템 3개",
    ),
  );
  // 결과 화면의 뒤로가기와 X는 모두 검색 대기 화면으로 복귀한다.
  findAll(tree, "SearchBar")[0].props.onBack();
  tree = renderSearch();
  assert.equal(findAll(tree, "SearchBar")[0].props.value, "");
  assert.equal(findAll(tree, "FlatList")[0].props.data.filter(Boolean).length, 3);
  bar = findAll(tree, "SearchBar")[0];
  bar.props.onChangeText("없는 검색어");
  findAll(renderSearch(), "SearchBar")[0].props.onSubmitEditing();
  assert.equal(submitted, "없는 검색어");
  findAll(renderSearch(), "SearchBar")[0].props.onClear();
  assert.equal(submitted, "", "X는 검색을 푼다");
  findAll(renderSearch(), "SearchBar")[0].props.onChangeText("   ");
  findAll(renderSearch(), "SearchBar")[0].props.onSubmitEditing();
  assert.equal(submitted, "", "공백만 입력하면 검색하지 않는다");
  // 입력을 멈추면 검색 버튼 없이도 검색한다(ALL-004와 같은 동작).
  findAll(renderSearch(), "SearchBar")[0].props.onChangeText(" 바지 ");
  renderSearch();
  lastEffect();
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(submitted, "바지");
});

test("공용 Card는 가격 없음과 0원을 구분하고 로컬 썸네일을 표시한다", () => {
  const { Card } = load("../src/components/card/Card.tsx", {
    "react": { useState: () => [undefined, () => {}] },
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "expo-image": { Image: "Image" },
    "nativewind": { cssInterop: (value) => value },
    "@/components/FallbackImg": { FallbackImg: "FallbackImg" },
  });
  let tree = Card({ name: "아이템명", price: null });
  let labels = findAll(tree, "Text").map((node) => node.props.children);
  assert.ok(labels.includes("가격 정보 없음"));
  assert.equal(labels.includes("원"), false);
  tree = Card({ name: "아이템명", price: 0, thumbnailSource: 123 });
  labels = findAll(tree, "Text").map((node) => node.props.children);
  assert.ok(labels.includes("0"));
  assert.ok(labels.includes("원"));
  assert.equal(findAll(tree, "Image")[0].props.source, 123);
  const onPress = () => {};
  tree = Card({
    name: "선택된 아이템",
    price: 0,
    thumbnailSource: 123,
    select: "selected",
    onPress,
  });
  assert.equal(tree.props.accessibilityRole, "checkbox");
  assert.equal(tree.props.accessibilityState.checked, true);
  assert.equal(tree.props.onPress, onPress);
  assert.equal(findAll(tree, "Image")[0].props.source, 123);
  assert.ok(findAll(tree, "View").some((node) => node.props.className.includes("bg-gray-1000/15")));
  tree = Card({ name: "선택되지 않은 아이템", price: 0, select: "unselected", onPress });
  assert.equal(tree.props.accessibilityState.checked, false);
  assert.ok(
    findAll(tree, "View").some(
      (node) => node.props.className === "h-3 w-full flex-row items-center",
    ),
  );
  tree = Card({ name: "아이템명", price: "000,000" });
  assert.ok(findAll(tree, "Text").some((node) => node.props.children === "000,000"));
  tree = Card({
    name: "아주 긴 아이템명이 한 줄을 초과할 때",
    price: 1234567890,
    brand: "Maison Lune Atelier Seoul Studio",
  });
  const texts = findAll(tree, "Text");
  for (const text of [texts[0], texts[1], texts[3]]) {
    assert.equal(text.props.numberOfLines, 1);
    assert.equal(text.props.ellipsizeMode, "tail");
  }
  assert.equal(texts[0].props.children, "아주 긴 아이템명이 한 줄을 초과할 때");
  assert.ok(texts[0].props.className.includes("font-label-12-regular"));
  assert.ok(texts[1].props.className.includes("max-w-[94px]"));
  assert.ok(texts[1].props.className.includes("shrink"));
  assert.equal(texts[1].props.children, "1,234,567,890");
  assert.equal(texts[2].props.children, "원");
});

test("폴더 상세 삭제는 일부만 실패해도 선택 모드를 끝내고 실패를 알리며, 오프라인이면 선택을 유지한다(ISS-151·152·181)", async () => {
  const state = [];
  const refs = [];
  let cursor = 0;
  let refCursor = 0;
  let removeCallbacks;
  let removeOptions;
  let everywhereCallbacks;
  const toasts = [];
  const route = load("../src/app/folder-detail.tsx", {
    "react": {
      ...React,
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [
          state[index],
          (next) => (state[index] = typeof next === "function" ? next(state[index]) : next),
        ];
      },
      useRef: (initial) => (refs[refCursor++] ??= { current: initial }),
      useEffect: (effect) => effect(),
      useCallback: (callback) => callback,
    },
    "react-native": { View: "View" },
    "@tanstack/react-query": {
      useMutation: (options) => {
        removeOptions = options;
        return { isPending: false, mutate: (_ids, callbacks) => (removeCallbacks = callbacks) };
      },
      useQueryClient: () => ({}),
    },
    "@/api/folders": { folderKeys: { all: ["folders"] }, removeProductsFromFolder: () => {} },
    "@/api/products": {
      productKeys: { all: ["products"] },
    },
    "@/screens/all/components/AddItemsToFolderSheet": {
      isMissingProductError: (error) => error.message === "product_not_found",
    },
    "@/screens/all/components/SelectionActionBar": { SelectionActionBar: "SelectionActionBar" },
    "@/screens/all/hooks/useSelectionBack": { useSelectionBack: () => undefined },
    "@/screens/all/domain/selection": load("../src/screens/all/domain/selection.ts", {}),
    "@/screens/all/mutations/useDeleteProducts": {
      useDeleteProducts: () => ({
        isPending: false,
        mutate: (_ids, callbacks) => (everywhereCallbacks = callbacks),
      }),
    },
    "@/screens/folder/components/FolderItemsDeleteModal": {
      FolderItemsDeleteModal: "FolderItemsDeleteModal",
    },
    "@/components/app-bar": { AppBar: "AppBar" },
    "@/components/ErrorState": { ErrorState: "ErrorState" },
    "@/components/Loading": { Spinner: "Spinner" },
    "@/components/modal": { ActionModal: "ActionModal" },
    "@/hooks/useFolders": { useFolders: () => ({}) },
    "@/hooks/useFilterAfterLoad": {
      useFilterAfterLoad: (initial) => [initial, async () => {}, () => {}],
    },
    "@/hooks/useToast": { useToast: () => (message) => toasts.push(message) },
    "@/constants/messages": {
      TOAST_MESSAGES: {
        SELECT_ITEMS_UNAVAILABLE: "볼 수 없는 아이템",
        SELECT_DELETE_FAILED: "삭제 실패",
        SELECT_LIMIT: "100개까지",
        SYS_001: "연결 확인",
      },
    },
    "@/screens/folder/components/FolderNameModal": { FolderNameModal: "FolderNameModal" },
    "@/screens/folder/constants/folderMessages": {
      FOLDER_MESSAGES: {},
      DELETE_ITEMS_EVERYWHERE_SUCCESS: "모두 삭제 완료",
      removeItemsSuccessMessage: (count) => `${count}개 삭제 완료`,
    },
    "@/screens/folder/mutations/useDeleteFolder": { useDeleteFolder: () => ({}) },
    "@/screens/folder/mutations/useRenameFolder": { useRenameFolder: () => ({}) },
    "@/screens/folder/queries/useFolderItems": {
      folderItemsOptions: () => ({}),
      useFolderItems: () => ({ data: undefined, isError: false }),
    },
    "@/screens/folder/queries/useFolderCounts": { useFolderCounts: () => ({ data: undefined }) },
    "expo-router": {
      useLocalSearchParams: () => ({ id: "3" }),
      useNavigation: () => ({ isFocused: () => true }),
      useRouter: () => ({}),
    },
    "@/screens/folder/FolderDetailScreen": { FolderDetailScreen: "FolderDetailScreen" },
    "@/components/MemberOnly": { MemberOnly: "MemberOnly" },
  });
  const render = () => {
    cursor = 0;
    refCursor = 0;
    const entry = route.default().props.children;
    const content = entry.type(entry.props);
    return React.Children.toArray(content.type(content.props).props.children);
  };
  const screen = () => render().find((node) => node.type === "FolderDetailScreen").props;
  screen().onStartSelect("A");
  assert.deepEqual([...screen().selectedIds], ["A"]);
  assert.equal(screen().footer.props.onAddToFolder, undefined);
  screen().onToggleItem({ id: "B" });
  const deleteModal = () => render().find((node) => node.type === "FolderItemsDeleteModal").props;
  screen().footer.props.onDelete();
  assert.equal(deleteModal().visible, true);
  assert.equal(deleteModal().count, 2);
  deleteModal().onDelete(false);
  // 선택한 아이템 하나가 다른 기기에서 지워져 서버가 전체를 거절해도 선택 모드를 끝낸다.
  removeCallbacks.onError(new Error("product_not_found"));
  removeCallbacks.onSettled();
  assert.equal(screen().selectedIds, undefined);
  assert.deepEqual(toasts, ["삭제 실패"]);

  const openRemove = (isEverywhere = false) => {
    screen().footer.props.onDelete();
    deleteModal().onDelete(isEverywhere);
  };
  screen().onStartSelect();
  // 서버가 하나도 빼지 않았으면 완료 대신 볼 수 없는 아이템이라고 알린다.
  screen().onToggleItem({ id: "D" });
  openRemove();
  removeCallbacks.onSuccess(0);
  removeCallbacks.onSettled();
  assert.equal(screen().selectedIds, undefined);
  assert.equal(toasts.at(-1), "볼 수 없는 아이템");
  screen().onStartSelect();
  screen().onToggleItem({ id: "E" });
  screen().onToggleItem({ id: "E2" });
  openRemove();
  // 다른 기기에서 하나를 먼저 뺐다면 실제로 처리한 개수만 알린다.
  removeCallbacks.onSuccess(1);
  removeCallbacks.onSettled();
  assert.equal(screen().selectedIds, undefined);
  assert.equal(toasts.at(-1), "1개 삭제 완료");

  // FLD-014 삭제 실패와 Modal 취소는 선택 모드를 끝낸다.
  screen().onStartSelect("F");
  openRemove();
  removeCallbacks.onError(new Error("network"));
  removeCallbacks.onSettled();
  assert.equal(screen().selectedIds, undefined);
  assert.equal(toasts.at(-1), "삭제 실패");
  screen().onStartSelect("G");
  screen().footer.props.onDelete();
  deleteModal().onCancel();
  assert.equal(screen().selectedIds, undefined);

  // ISS-181 오프라인 실패는 MSG-SYS-001 하나만 띄우고 선택을 유지하며, 목록을 다시 불러오지 않는다.
  screen().onStartSelect("J");
  for (const isEverywhere of [false, true]) {
    const toastCount = toasts.length;
    openRemove(isEverywhere);
    const callbacks = isEverywhere ? everywhereCallbacks : removeCallbacks;
    callbacks.onError(new Error("network_offline"));
    callbacks.onSettled();
    assert.deepEqual([...screen().selectedIds], ["J"]);
    assert.equal(deleteModal().visible, false);
    assert.deepEqual(toasts.slice(toastCount), ["연결 확인"]);
  }
  assert.equal(removeOptions.onSettled(undefined, new Error("network_offline")), undefined);
  screen().footer.props.onDelete();
  deleteModal().onCancel();

  // 체크하면 ALL·모든 폴더에서 지우고 완료 문구를 바꾼다.
  // 요청 중 연타·취소·Android 뒤로가기는 받지 않는다.
  screen().onStartSelect("H");
  openRemove(true);
  const firstRequest = everywhereCallbacks;
  deleteModal().onDelete(true);
  assert.equal(everywhereCallbacks, firstRequest, "삭제를 다시 눌러도 요청을 또 보내지 않는다");
  deleteModal().onCancel();
  screen().onCancelSelect();
  assert.deepEqual([...screen().selectedIds], ["H"]);
  everywhereCallbacks.onSuccess();
  everywhereCallbacks.onSettled();
  assert.equal(screen().selectedIds, undefined);
  assert.equal(toasts.at(-1), "모두 삭제 완료");
  screen().onStartSelect("I");
  openRemove(true);
  everywhereCallbacks.onError(new Error("product_not_found"));
  everywhereCallbacks.onSettled();
  assert.equal(screen().selectedIds, undefined, "모든 곳 삭제가 거절돼도 선택 모드를 끝낸다");
  assert.equal(toasts.at(-1), "삭제 실패");
  // ISS-153 101개째는 고르지 않고 알린다. 고른 카드 해제는 그대로 된다.
  screen().onStartSelect();
  for (let index = 0; index < 100; index += 1) screen().onToggleItem({ id: `L${index}` });
  screen().onToggleItem({ id: "L100" });
  assert.equal(screen().selectedIds.size, 100);
  assert.equal(toasts.at(-1), "100개까지");
  screen().onToggleItem({ id: "L0" });
  screen().onToggleItem({ id: "L100" });
  assert.equal(screen().selectedIds.has("L100"), true);
});

test("삭제 확인 Modal은 다시 열 때마다 전체 삭제 체크를 해제한다", () => {
  let cells = [];
  let cursor = 0;
  let rerender = false;
  const { FolderItemsDeleteModal } = load(
    "../src/screens/folder/components/FolderItemsDeleteModal.tsx",
    {
      "react": {
        useState(initial) {
          const index = cursor++;
          if (!(index in cells)) cells[index] = initial;
          return [
            cells[index],
            (value) => {
              cells[index] = typeof value === "function" ? value(cells[index]) : value;
              rerender = true;
            },
          ];
        },
      },
      "react-native": { Pressable: "Pressable", Text: "Text", View: "View" },
      "@/components/modal/Modal": { Modal: "Modal" },
      "@/components/modal/ModalButton": { ModalButton: "ModalButton" },
    },
  );
  const deleted = [];
  const render = (visible) => {
    let tree;
    do {
      rerender = false;
      cursor = 0;
      tree = FolderItemsDeleteModal({
        visible,
        count: 1,
        isDeleting: false,
        onDelete: (isEverywhere) => deleted.push(isEverywhere),
        onCancel: () => {},
      });
    } while (rerender);
    return tree;
  };
  const checkbox = (tree) =>
    findAll(tree, "Pressable").find((node) => node.props.accessibilityRole === "checkbox");

  checkbox(render(true)).props.onPress();
  assert.equal(checkbox(render(true)).props.accessibilityState.checked, true);
  // ISS-181 오프라인 실패는 선택을 유지한 채 Modal만 닫는다. 다른 상품으로 바꿔 다시 연다.
  render(false);
  const reopened = render(true);
  assert.equal(checkbox(reopened).props.accessibilityState.checked, false);
  findAll(reopened, "ModalButton")[0].props.action.onPress();
  assert.deepEqual(deleted, [false]);
});
