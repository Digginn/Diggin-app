/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function nodes(node) {
  if (!React.isValidElement(node)) return [];
  // 화면을 나눈 컴포넌트(ItemInfoFields 등)도 펼쳐서 안쪽 입력 칸까지 본다.
  if (typeof node.type === "function") return [node, ...nodes(node.type(node.props))];
  return [node, ...React.Children.toArray(node.props.children).flatMap(nodes)];
}

const LOGIN_SOURCES = {
  "@/lib/loginIntent": "../src/lib/loginIntent.ts",
  "@/hooks/useLoginGate": "../src/hooks/useLoginGate.tsx",
  "@/screens/save/domain/itemSaveError": "../src/screens/save/domain/itemSaveError.ts",
};

test("아이템 저장은 통신 오류만 연결 확인 토스트로 구분한다", () => {
  const { TOAST_MESSAGES } = load("../src/constants/messages.ts", {});
  const mocks = {
    "expo-router": { useRouter: () => ({}) },
    "@/components/Loading": { LoadingDialog: "LoadingDialog" },
    "@/constants/messages": { TOAST_MESSAGES },
    "@/hooks/useItemSave": { EMPTY_ITEM_SAVE_VALUES: {} },
    "@/lib/analytics": { trackEvent: () => {} },
    "@/hooks/useToast": { useToast: () => () => {} },
    "@/screens/save/components/ItemSavePage": { ItemSavePage: "ItemSavePage" },
    "@/screens/save/components/ProductPageReader": { ProductPageReader: "ProductPageReader" },
  };
  const { ItemSaveFlow } = load("../src/components/ItemSaveFlow.tsx", mocks);
  for (const [error, expected] of [
    [new TypeError("Network request failed"), TOAST_MESSAGES.SYS_001],
    [
      { message: "TypeError: Network request failed", code: "", details: "", hint: "" },
      TOAST_MESSAGES.SYS_001,
    ],
    [{ message: "Failed to fetch" }, TOAST_MESSAGES.SYS_001],
    [
      { message: "Error: fetch failed: The Internet connection appears to be offline." },
      TOAST_MESSAGES.SYS_001,
    ],
    [{ message: "permission denied", code: "42501" }, TOAST_MESSAGES.SAVE_012],
    [new Error("invalid_name"), TOAST_MESSAGES.SAVE_012],
    [
      { message: "restricted_product", code: "22023" },
      "이용정책에 따라 저장할 수 없는 상품입니다.",
    ],
    [null, TOAST_MESSAGES.SAVE_012],
  ]) {
    const page = nodes(ItemSaveFlow({ itemSave: { save: { isError: true, error } } })).find(
      (node) => node.type === "ItemSavePage",
    );
    assert.equal(page.props.errorMessage, expected);
  }
  const page = nodes(ItemSaveFlow({ itemSave: { save: { isError: false } } })).find(
    (node) => node.type === "ItemSavePage",
  );
  assert.equal(page.props.errorMessage, undefined);
});

test("실제 SDK의 응답 없는 저장 실패는 오류 문구·선택 폴더 수와 무관하게 연결 확인으로 안내한다", async () => {
  const { createClient } = require("@supabase/supabase-js");
  const { TOAST_MESSAGES } = load("../src/constants/messages.ts", {});
  const { itemSaveErrorMessage } = load("../src/screens/save/domain/itemSaveError.ts", {
    "@/constants/messages": { TOAST_MESSAGES },
  });
  const values = {
    name: "테스트 상품",
    brand: "브랜드",
    price: "1000",
    sourceUrl: "https://example.com/products/1",
    thumbnailUrl: null,
    wishLevel: null,
  };
  for (const message of ["Network request failed", "Load failed", "fetch failed"]) {
    for (const count of [0, 1, 50]) {
      const supabase = createClient("https://offline-test.supabase.co", "public-test-key", {
        accessToken: async () => "test-token",
        db: { retry: false },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          fetch: async (_url, options) => {
            assert.equal(JSON.parse(options.body).folder_ids.length, count);
            throw new TypeError(message);
          },
        },
      });
      const { saveProduct } = load("../src/api/products.ts", { "@/lib/supabase": { supabase } });
      await assert.rejects(
        saveProduct(
          values,
          Array.from({ length: count }, (_, i) => String(i + 1)),
        ),
        (error) => {
          assert.equal(itemSaveErrorMessage(error), TOAST_MESSAGES.SYS_001, `${message}, ${count}`);
          return true;
        },
      );
    }
  }
  const supabase = createClient("https://offline-test.supabase.co", "public-test-key", {
    accessToken: async () => "test-token",
    db: { retry: false },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async () =>
        new Response(JSON.stringify({ code: "42501", message: "permission denied" }), {
          status: 403,
        }),
    },
  });
  const { saveProduct } = load("../src/api/products.ts", { "@/lib/supabase": { supabase } });
  await assert.rejects(saveProduct(values), (error) => {
    assert.equal(error.code, "42501");
    assert.equal(itemSaveErrorMessage(error), TOAST_MESSAGES.SAVE_012);
    return true;
  });
});

function load(file, mocks) {
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (name) =>
        mocks[name] ??
        (name === "../domain/restrictedProduct"
          ? load("../src/screens/save/domain/restrictedProduct.ts", mocks)
          : name.startsWith("@/assets/")
            ? name
            : LOGIN_SOURCES[name]
              ? load(LOGIN_SOURCES[name], mocks)
              : require(name)),
    },
  );
  return module.exports;
}

test("아이템명이 비면 바로 오류를 띄우고 저장을 막으며, 가격은 선택값이고 숫자만 저장한다", async () => {
  const state = [];
  const submittingRef = { current: false };
  let cursor = 0;
  const saved = [];
  const mocks = {
    "react": {
      useRef: (initial) => (initial === false ? submittingRef : { current: initial }),
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [
          state[index],
          (next) => {
            state[index] = typeof next === "function" ? next(state[index]) : next;
          },
        ];
      },
    },
    "react-native": {
      Modal: "Modal",
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      Text: "Text",
      View: "View",
    },
    "nativewind": { cssInterop: (component) => component },
    "@/components/BottomSheet": { BottomSheet: "BottomSheet" },
    "@/components/Button": { Button: "Button" },
    "@/components/Field": { TextField: "TextField" },
    "@/components/modal": { ActionModal: "ActionModal" },
    "@/constants/messages": { TOAST_MESSAGES: { SAVE_006: "아이템명을 입력해 주세요." } },
    "@/components/Tooltip": { Tooltip: "Tooltip" },
    "@/hooks/useNativeModalVisible": { useNativeModalVisible: (visible) => visible },
    "@/components/WishLevelSelect": { WishLevelSelect: "WishLevelSelect" },
    "@/utils/formatPriceInput": load("../src/utils/formatPriceInput.ts", {}),
  };
  mocks["@/components/ItemInfoFields"] = load("../src/components/ItemInfoFields.tsx", mocks);
  const { ItemEditSheet } = load("../src/screens/item-detail/components/ItemEditSheet.tsx", mocks);

  const render = (props = {}) => {
    cursor = 0;
    return nodes(
      ItemEditSheet({
        visible: true,
        initialValues: {
          name: "아이템",
          brand: "",
          price: "",
          sourceUrl: "https://example.com",
          thumbnailUrl: null,
          wishLevel: null,
        },
        onSubmit: (values) => saved.push(values),
        onRequestClose() {},
        ...props,
      }),
    );
  };
  const priceField = () => render().find((node) => node.props.keyboardType === "number-pad");
  const nameField = () => render().find((node) => node.props.growsTo === 88);
  const saveButton = () =>
    render().find((node) => node.type === "Button" && node.props.children === "저장하기");
  // 라벨 옆 *필수 정보는 FieldLabel 이 isMissing 일 때 그린다.
  const requiredCount = () => render().filter((node) => node.props.isMissing === true).length;

  // SAVE-005 가격은 선택값이라 비어 있어도 저장할 수 있고 null로 넘어간다.
  assert.ok(!priceField().props.isError, "가격이 비어도 오류가 아니다");
  assert.equal(requiredCount(), 0);
  assert.equal(saveButton().props.isDisabled, false);
  await saveButton().props.onPress();
  assert.equal(saved.at(-1).price, "", "빈 가격은 빈 값으로 넘겨 null로 저장한다");

  priceField().props.onChangeText("70,000원");
  assert.equal(priceField().props.value, "70,000", "숫자만 남기고 쉼표를 찍는다");
  await saveButton().props.onPress();
  assert.equal(saved.at(-1).price, "70000", "저장 값은 쉼표 없는 숫자다");

  // 소장 해제 후 상세 재조회로 high가 복구되어도 열린 시트에서 가격만 바꿨으면 레벨을 덮지 않는다.
  const wishLevelEdits = [];
  const refreshed = {
    initialValues: { ...saved.at(-1), wishLevel: "high" },
    onSubmit: (values, hasEditedWishLevel) =>
      wishLevelEdits.push([values.wishLevel, hasEditedWishLevel]),
  };
  const saveAfterRefetch = () =>
    render(refreshed)
      .find((node) => node.type === "Button" && node.props.children === "저장하기")
      .props.onPress();
  await saveAfterRefetch();
  render(refreshed)
    .find((node) => node.type === "WishLevelSelect")
    .props.onSelect("low");
  await saveAfterRefetch();
  assert.deepEqual(wishLevelEdits, [
    [null, false],
    ["low", true],
  ]);

  priceField().props.onChangeText("0");
  await saveButton().props.onPress();
  assert.equal(saved.at(-1).price, "0");

  // DB가 거절하는 길이·범위는 입력 단계에서 막는다.
  priceField().props.onChangeText("1,000,000,000");
  await saveButton().props.onPress();
  assert.equal(saved.at(-1).price, "1000000000", "10억도 자르지 않고 저장한다");
  priceField().props.onChangeText("2,147,483,6470");
  assert.equal(priceField().props.value, "1,000,000,000", "정수 최댓값을 넘는 입력은 받지 않는다");
  priceField().props.onChangeText("2147483647");
  assert.equal(priceField().props.value, "2,147,483,647");
  const brandField = () =>
    render().find((node) => node.type === "TextField" && node.props.placeholder === "선택 입력");
  assert.equal(nameField().props.maxLength, undefined);
  assert.equal(brandField().props.maxLength, undefined);
  const decomposed = "가".normalize("NFD");
  brandField().props.onChangeText(decomposed.repeat(16));
  assert.equal(brandField().props.value.normalize("NFC"), "가".repeat(16));
  brandField().props.onChangeText(decomposed.repeat(31));
  assert.equal(brandField().props.value.normalize("NFC"), "가".repeat(30));
  nameField().props.onChangeText(decomposed.repeat(101));
  assert.equal(nameField().props.value.normalize("NFC"), "가".repeat(100));
  nameField().props.onChangeText(`${"새".repeat(99)}👍🏻초과`);
  brandField().props.onChangeText(`${"브".repeat(29)}👨‍👩‍👧‍👦초과`);
  // DB는 코드 포인트로 세어(👍🏻 2자) 넘칠 이모지는 조합째 받지 않는다.
  assert.equal(nameField().props.value, "새".repeat(99));
  assert.equal(brandField().props.value, "브".repeat(29));
  brandField().props.onChangeText(`${"브".repeat(28)}👍🏻`);
  assert.equal(brandField().props.value, `${"브".repeat(28)}👍🏻`);
  nameField().props.onChangeText("새".repeat(100));
  nameField().props.onChangeText(`${nameField().props.value}상품`);
  assert.equal(nameField().props.value, "새".repeat(100));
  brandField().props.onChangeText("브".repeat(31));
  assert.equal(brandField().props.value, "브".repeat(30));
  await saveButton().props.onPress();
  assert.equal(saved.at(-1).name, "새".repeat(100), "초과 입력 시 원래 상품명으로 돌아가지 않는다");
  assert.equal(saved.at(-1).brand, "브".repeat(30));
  nameField().props.onChangeText("수정한 상품");
  assert.equal(nameField().props.value, "수정한 상품", "삭제 후 다시 입력할 수 있다");

  // 저장 응답 전 연타와 취소·끌어내리기는 막고, 끝나면 풀린다. 실패해도 풀린다.
  let submitCount = 0;
  let closeCount = 0;
  let finishSave;
  const saving = {
    onSubmit: () => {
      submitCount += 1;
      return new Promise((resolve) => {
        finishSave = resolve;
      });
    },
    onRequestClose: () => {
      closeCount += 1;
    },
  };
  const button = (tree, label) =>
    tree.find((node) => node.type === "Button" && node.props.children === label);
  let tree = render(saving);
  const submitting = button(tree, "저장하기").props.onPress();
  button(tree, "저장하기").props.onPress();
  button(tree, "취소").props.onPress();
  tree[0].props.onRequestClose();
  assert.equal(submitCount, 1);
  assert.equal(closeCount, 0);
  finishSave();
  await submitting;
  button(render(saving), "취소").props.onPress();
  assert.equal(closeCount, 1);
  await button(
    render({ onSubmit: () => Promise.reject(new Error("fail")) }),
    "저장하기",
  ).props.onPress();
  assert.equal(submittingRef.current, false);
  tree = render({ isSubmitting: true });
  assert.equal(tree[0].props.isCloseConfirmed, true);
  assert.equal(button(tree, "취소").props.isDisabled, true);
  assert.equal(button(tree, "저장하기").props.isDisabled, true);

  // BUG-024 공유 시트는 클립보드 저장(SAVE-10)처럼 폴더 선택하기 버튼 하나만 둔다.
  const shared = render({ submitLabel: "폴더 선택하기" }).filter((node) => node.type === "Button");
  assert.deepEqual(
    shared.map((node) => node.props.children),
    ["폴더 선택하기"],
  );

  nameField().props.onChangeText("   ");
  assert.equal(nameField().props.isError, true, "공백만 있는 아이템명은 빈 값이다");
  assert.equal(requiredCount(), 1);
  assert.equal(saveButton().props.isDisabled, true);

  // BUG-166 iOS 공유 시트도 버튼은 켜 두고, 누르면 폴더 선택 대신 MSG-SAVE-006을 띄운다.
  const sharedButton = () =>
    render({ submitLabel: "폴더 선택하기" }).find((node) => node.type === "Button");
  const savedBeforeShare = saved.length;
  assert.equal(sharedButton().props.isDisabled, false);
  await sharedButton().props.onPress();
  assert.equal(saved.length, savedBeforeShare);
  assert.equal(
    render({ submitLabel: "폴더 선택하기" })[0].props.toastMessage,
    "아이템명을 입력해 주세요.",
  );
});

test("폴더 선택하기는 폴더 목록이 없으면 다시 불러오고, 그래도 없으면 시트 대신 안내를 띄운다", async () => {
  const state = [];
  let cursor = 0;
  let folders;
  let refetchResult;
  const { ItemSavePage } = load("../src/screens/save/components/ItemSavePage.tsx", {
    "react": {
      useEffect: () => {},
      useRef: (initial) => ({ current: initial }),
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [
          state[index],
          (next) => {
            state[index] = typeof next === "function" ? next(state[index]) : next;
          },
        ];
      },
    },
    "react-native": {
      Keyboard: { addListener: () => ({ remove() {} }), dismiss() {} },
      KeyboardAvoidingView: "KeyboardAvoidingView",
      Modal: "Modal",
      Platform: { OS: "ios" },
      ScrollView: "ScrollView",
      Text: "Text",
      View: "View",
    },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
    "@/lib/analytics": { trackEvent: () => {} },
    "@/api/products": { findProductIdByUrl: async () => null },
    "@/components/app-bar": { AppBar: "AppBar" },
    "@/components/app-bar/NotificationButton": { NotificationButton: "NotificationButton" },
    "@/components/Button": { Button: "Button" },
    "@/components/modal": { ActionModal: "ActionModal" },
    "@/components/ToastText": { ToastText: "ToastText" },
    "@/constants/messages": {
      TOAST_MESSAGES: { SYS_001: "연결 확인", SAVE_006: "아이템명을 입력해 주세요." },
    },
    "@/hooks/useCreateFolder": { useCreateFolder: () => ({}) },
    "@/hooks/useFolders": {
      useFolders: () => ({ data: folders, refetch: async () => refetchResult }),
    },
    "@/screens/item-detail/components/FolderManageSheet": {
      FolderManageSheet: "FolderManageSheet",
    },
    "@/screens/item-detail/components/ItemEditSheet": { ITEM_INFO_DESCRIPTION: {} },
    "@/components/ItemInfoFields": { ItemInfoFields: "ItemInfoFields" },
  });
  let name = "아이템";
  const render = () => {
    cursor = 0;
    return nodes(
      ItemSavePage({
        visible: true,
        initialValues: {
          name,
          brand: "",
          price: "",
          sourceUrl: "https://shop.com/p/1",
          thumbnailUrl: null,
          wishLevel: null,
        },
        hasExtractionFailed: false,
        onRequestClose() {},
        onSubmit: async () => {},
        onOpenDuplicate() {},
        isSubmitting: false,
        onErrorDismiss() {},
      }),
    );
  };
  const openSheet = () =>
    render()
      .find((node) => node.type === "Button" && node.props.children === "폴더 선택하기")
      .props.onPress();

  // BUG-166 아이템명이 비어도 버튼은 켜져 있고, 누르면 시트 대신 MSG-SAVE-006을 띄운다.
  name = " ";
  folders = [{ id: "1", name: "바지" }];
  const button = render().find(
    (node) => node.type === "Button" && node.props.children === "폴더 선택하기",
  );
  assert.equal(button.props.isDisabled, false);
  await openSheet();
  const blank = render();
  assert.equal(
    blank.find((node) => node.type === "FolderManageSheet"),
    undefined,
  );
  assert.equal(
    blank.find((node) => node.type === "ToastText").props.message,
    "아이템명을 입력해 주세요.",
  );
  state.length = 0;
  name = "아이템";

  folders = undefined;
  refetchResult = { data: undefined };
  await openSheet();
  let tree = render();
  assert.equal(
    tree.find((node) => node.type === "FolderManageSheet"),
    undefined,
  );
  assert.equal(tree.find((node) => node.type === "ToastText").props.message, "연결 확인");

  refetchResult = { data: [{ id: "1", name: "바지" }] };
  await openSheet();
  folders = refetchResult.data;
  tree = render();
  assert.deepEqual(tree.find((node) => node.type === "FolderManageSheet").props.folders, folders);
});

// 테스트마다 화면이 보이는지 바꾼다.
let isScreenFocused = true;

test("ALL 목록의 저장 복귀와 선택 모드 동작을 확인한다", async (t) => {
  const state = [];
  let cursor = 0;
  let params = {};
  let isListError = false;
  let hasListData = true;
  let isListPending = false;
  let isGuideVisible = false;
  let isCountsPending = false;
  const listArgs = [];
  const deletedIds = [];
  const toasts = [];
  const deletingRef = { current: false };
  const refs = [];
  let refCursor = 0;
  const listErrors = {};
  let pendingDelete;
  const items = [
    { id: "1", name: "첫 아이템", price: 0 },
    { id: "2", name: "둘째 아이템", price: 0 },
  ];
  let cancelFromBack;
  const reactMock = {
    useCallback: (callback) => callback,
    useEffect: (effect) => void effect(),
    useLayoutEffect: () => {},
    // 삭제 중 표시(false로 시작)는 테스트가 직접 본다. 나머지는 다시 그려도 같은 ref를 돌려준다.
    useRef: (initial) => {
      if (initial === false) return deletingRef;
      const index = refCursor++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
    useState: (initial) => {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [
        state[index],
        (next) => {
          state[index] = typeof next === "function" ? next(state[index]) : next;
        },
      ];
    },
  };
  const toastMock = {
    useToast:
      () =>
      (...args) =>
        toasts.push(args),
  };
  const messagesMock = {
    STATE_MESSAGES: {},
    TOAST_MESSAGES: {
      SELECT_ITEMS_UNAVAILABLE: "아이템을 찾을 수 없습니다.",
      SYS_001: "연결 상태를 확인한 후 다시 시도해 주세요.",
    },
    selectFolderSavedMessage: (count) => `폴더 ${count}개에 추가했습니다.`,
  };
  const { AllScreen } = load("../src/screens/all/AllScreen.tsx", {
    "react": reactMock,
    "@tanstack/react-query": {
      useQueryClient: () => ({
        // 오프라인으로 처음 불러오지 못하는 정렬·필터 조합이면 실패한다.
        fetchInfiniteQuery: async ({ filter }) => {
          if (listErrors[filter]) throw new Error("network_offline");
        },
      }),
    },
    "@/hooks/useFilterAfterLoad": load("../src/hooks/useFilterAfterLoad.ts", {
      "react": reactMock,
      "@/constants/messages": messagesMock,
      "@/hooks/useToast": toastMock,
    }),
    "react-native": { Platform: { OS: "ios" }, Pressable: "Pressable", Text: "Text", View: "View" },
    "expo-router": {
      useLocalSearchParams: () => params,
      useNavigation: () => ({ setOptions: () => {}, isFocused: () => isScreenFocused }),
      useRouter: () => ({ push: () => {} }),
    },
    "@/assets/images/appbar": { IconNotification: "IconNotification", IconSearch: "IconSearch" },
    "@/components/app-bar": { AppBar: Object.assign(() => null, { IconButton: "IconButton" }) },
    "@/components/app-bar/NotificationButton": { NotificationButton: "NotificationButton" },
    "@/components/EmptyState": { EmptyState: "EmptyState" },
    "@/components/ErrorState": { ErrorState: "ErrorState" },
    "@/components/FirstVisitGuide": { FirstVisitGuide: "FirstVisitGuide" },
    "@/components/ItemSaveFlow": { ItemSaveFlow: "ItemSaveFlow" },
    "@/components/modal": { ActionModal: "ActionModal", LoginRequiredModal: "LoginRequiredModal" },
    "@/contexts/AuthContext": { useAuth: () => ({ session: { user: { id: "u" } } }) },
    "@/components/WishItemGrid": { WishItemGrid: "WishItemGrid" },
    "@/components/WishLevel": { WishLevel: "WishLevel" },
    "@/constants/messages": messagesMock,
    "@/hooks/useFirstVisitGuide": { useFirstVisitGuide: () => ({ isVisible: isGuideVisible }) },
    "@/hooks/useItemSave": { useItemSave: () => ({ start: () => {} }) },
    "@/hooks/useLinkDetectionPause": { useLinkDetectionPause: () => {} },
    "@/hooks/useProductCounts": {
      useProductCounts: () => ({
        isPending: isCountsPending,
        data: { total: items.length, levels: { high: 0, medium: 0, low: 0 } },
      }),
    },
    "@/hooks/useProductList": {
      productListOptions: (sortOrder, wishLevel) => ({ filter: `${sortOrder}:${wishLevel}` }),
      useProductList: (sortOrder, wishLevel) => {
        listArgs.push([sortOrder, wishLevel]);
        return {
          isPending: isListPending,
          isError: isListError,
          isSuccess: !isListPending && !isListError,
          data: isListPending || !hasListData ? undefined : { pages: [items] },
        };
      },
    },
    "@/lib/analytics": { trackEvent: () => {} },
    "@/hooks/useToast": toastMock,
    "@/screens/save/components/ItemLinkSheet": { ItemLinkSheet: "ItemLinkSheet" },
    "./components/AddItemsToFolderSheet": { AddItemsToFolderSheet: "AddItemsToFolderSheet" },
    "./components/SelectionActionBar": { SelectionActionBar: "SelectionActionBar" },
    "./components/SelectModeBar": { SelectModeBar: "SelectModeBar" },
    "./components/SortLabel": { SortLabel: "SortLabel" },
    "./constants": { WISH_LEVEL_HINT: "hint" },
    "./hooks/useSelectionBack": {
      useSelectionBack: (enabled, cancel) => {
        cancelFromBack = enabled ? cancel : undefined;
      },
    },
    "./domain/selection": load("../src/screens/all/domain/selection.ts", {}),
    "./mutations/useDeleteProducts": {
      useDeleteProducts: () => ({
        isPending: pendingDelete !== undefined,
        mutate(ids, callbacks) {
          assert.equal(pendingDelete, undefined, "삭제 요청은 한 번만 보낸다");
          pendingDelete = { ids, ...callbacks };
        },
      }),
    },
  });
  let tree;
  const render = () => {
    cursor = 0;
    refCursor = 0;
    tree = AllScreen();
    return nodes(tree).find((node) => node.type === "WishItemGrid");
  };
  // 개수·위시레벨·정렬은 목록 밖에 고정돼 있다.
  const header = (grid, type) => {
    assert.equal(grid.props.header, undefined, "목록 머리말로 넣으면 같이 스크롤된다");
    return nodes(tree).find((node) => node.type === type);
  };

  let grid = render();
  // 새 조건을 불러온 뒤에 바꾼다.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  header(grid, "SortLabel").props.onChange("oldest");
  await settle();
  header(render(), "WishLevel").props.onSelect("high");
  await settle();
  render();
  assert.deepEqual(listArgs.at(-1), ["oldest", "high"]);

  params = { savedAt: "1" };
  // React는 렌더 중 상태를 바꾸면 바로 다시 그린다.
  render();
  grid = render();
  assert.deepEqual(listArgs.at(-1), ["latest", null]);
  assert.equal(grid.key, ".$1", "저장마다 목록을 새로 그려 맨 위부터 보인다");

  header(grid, "SortLabel").props.onChange("oldest");
  await settle();
  render();
  assert.deepEqual(listArgs.at(-1), ["oldest", null], "같은 저장 신호로는 다시 되돌리지 않는다");

  const fab = () => nodes(tree).find((node) => node.props.accessibilityLabel === "아이템 추가");
  assert.ok(fab());
  isGuideVisible = true;
  render();
  assert.equal(fab(), undefined, "TUT-01 안내 중에는 FAB를 숨긴다");
  isGuideVisible = false;
  isCountsPending = true;
  render();
  assert.equal(fab(), undefined, "오프라인 오류 화면이 뜨기 전 첫 조회 중에도 FAB를 숨긴다");
  isCountsPending = false;
  isListPending = true;
  render();
  assert.equal(fab(), undefined, "개수 조회가 먼저 끝나도 목록의 첫 조회 중에는 FAB를 숨긴다");
  isListPending = false;
  render();
  assert.ok(fab(), "개수와 목록 조회가 모두 완료되면 FAB를 복원한다");
  listErrors["oldest:low"] = true;
  toasts.length = 0;
  header(render(), "WishLevel").props.onSelect("low");
  await settle();
  render();
  assert.deepEqual(
    listArgs.at(-1),
    ["oldest", null],
    "불러오지 못한 필터로 바꾸지 않는다(ALL-001)",
  );
  assert.ok(render(), "필터를 바꾼 조회가 실패해도 기존 목록이 보인다");
  assert.deepEqual(toasts, [["연결 상태를 확인한 후 다시 시도해 주세요.", "error"]]);

  isListError = true;
  isScreenFocused = false;
  toasts.length = 0;
  render();
  assert.deepEqual(
    toasts,
    [],
    "상품 상세 아래에 깔린 ALL은 안내를 띄우지 않아 상세의 안내와 겹치지 않는다",
  );
  isScreenFocused = true;
  assert.ok(render(), "목록이 보이는 중에 다시 불러오지 못하면 목록을 둔다(BUG-227)");
  assert.equal(
    nodes(tree).some((node) => node.type === "ErrorState"),
    false,
  );
  assert.deepEqual(toasts, [["연결 상태를 확인한 후 다시 시도해 주세요.", "error"]]);
  hasListData = false;
  render();
  assert.ok(
    nodes(tree).some((node) => node.type === "ErrorState"),
    "처음 불러오기 실패는 전체 화면 오류",
  );
  assert.equal(fab(), undefined, "오프라인 오류 화면에서는 아이템 추가 FAB를 숨긴다");
  hasListData = true;

  await t.test("아이템을 길게 누르면 첫 선택으로 넣고 카드를 계속 고를 수 있다", () => {
    isListError = false;
    const idleGrid = render();
    idleGrid.props.onItemLongPress(items[1]);
    const selectingGrid = render();
    assert.deepEqual([...selectingGrid.props.selectedIds], ["2"]);
    // ALL-01 선택 중 ChipStack Type=Selecting은 위시레벨 없이 개수와 정렬만 둔다.
    assert.equal(header(selectingGrid, "WishLevel"), undefined);
    assert.ok(header(selectingGrid, "SortLabel"));
    assert.equal(typeof selectingGrid.props.onItemLongPress, "function");
    selectingGrid.props.onItemPress(items[0]);
    assert.deepEqual([...render().props.selectedIds], ["2", "1"]);
    cancelFromBack();
    render();
    nodes(tree)
      .find((node) => node.type === "ActionModal" && node.props.visible)
      .props.secondaryAction.onPress();
    assert.equal(render().props.selectedIds, undefined);
  });

  await t.test("선택 취소·삭제 확인에서 Figma의 버튼 순서와 동작을 유지한다", () => {
    isListError = false;
    const find = (predicate) => nodes(tree).find(predicate);
    function selectItem() {
      render();
      find(
        (node) => node.type === "Pressable" && node.props.children?.props?.children === "선택",
      ).props.onPress();
      const currentGrid = render();
      currentGrid.props.onItemPress(currentGrid.props.items[0]);
    }
    function confirmFrom(control, open) {
      render();
      find((node) => node.type === control).props[open]();
      render();
      return find((node) => node.type === "ActionModal" && node.props.visible).props;
    }

    selectItem();
    const cancelModal = confirmFrom("SelectModeBar", "onCancel");
    assert.equal(cancelModal.scrimOpacity, 0.36);
    assert.equal(cancelModal.secondaryAction.label, "선택 취소");
    assert.equal(cancelModal.primaryAction.label, "계속 선택");
    cancelModal.primaryAction.onPress();
    assert.equal(render().props.selectedIds.size, 1);
    confirmFrom("SelectModeBar", "onCancel").secondaryAction.onPress();
    assert.equal(render().props.selectedIds, undefined);

    selectItem();
    const deleteModal = confirmFrom("SelectionActionBar", "onDelete");
    assert.equal(deleteModal.scrimOpacity, 0.36);
    assert.equal(deleteModal.title, "1개 아이템을 삭제하시겠습니까?");
    assert.equal(deleteModal.secondaryAction.label, "삭제하기");
    assert.equal(deleteModal.primaryAction.label, "취소");
    deleteModal.primaryAction.onPress();
    assert.deepEqual(deletedIds, []);
    assert.equal(render().props.selectedIds.size, 1);
    const confirmedDelete = confirmFrom("SelectionActionBar", "onDelete");
    confirmedDelete.secondaryAction.onPress();
    confirmedDelete.secondaryAction.onPress();
    confirmedDelete.onRequestClose();
    render();
    const pendingModal = find((node) => node.type === "ActionModal" && node.props.visible).props;
    assert.equal(
      pendingModal.title,
      deleteModal.title,
      "삭제 시작 직후에도 뒤로가기로 닫히지 않는다",
    );
    assert.equal(pendingModal.secondaryAction.isDisabled, true);
    assert.equal(pendingModal.primaryAction.isDisabled, true);
    pendingModal.primaryAction.onPress();
    const bar = find((node) => node.type === "SelectionActionBar").props;
    assert.equal(bar.isDisabled, true);
    bar.onAddToFolder();
    render();
    assert.equal(
      find((node) => node.type === "AddItemsToFolderSheet"),
      undefined,
    );
    assert.ok(find((node) => node.type === "ActionModal" && node.props.visible));

    const failedDelete = pendingDelete;
    pendingDelete = undefined;
    failedDelete.onError();
    failedDelete.onSettled();
    assert.deepEqual([...render().props.selectedIds], ["1"], "실패하면 선택을 유지한다");
    assert.equal(find((node) => node.type === "SelectionActionBar").props.isDisabled, false);

    confirmFrom("SelectionActionBar", "onDelete").secondaryAction.onPress();
    const successfulDelete = pendingDelete;
    pendingDelete = undefined;
    deletedIds.push(...successfulDelete.ids);
    successfulDelete.onSuccess();
    successfulDelete.onSettled();
    assert.deepEqual(deletedIds, ["1"]);
    assert.equal(render().props.selectedIds, undefined);
  });

  await t.test("폴더 시트를 닫으면 선택을 유지하고 저장이 완료되면 선택 모드를 종료한다", () => {
    render();
    nodes(tree)
      .find((node) => node.type === "Pressable" && node.props.children?.props?.children === "선택")
      .props.onPress();
    const grid = render();
    grid.props.onItemPress(grid.props.items[0]);

    function openSheet() {
      render();
      nodes(tree)
        .find((node) => node.type === "SelectionActionBar")
        .props.onAddToFolder();
      render();
      return nodes(tree).find((node) => node.type === "AddItemsToFolderSheet").props;
    }

    const sheet = openSheet();
    assert.deepEqual(Array.from(sheet.productIds), ["1"]);
    sheet.onClose();
    assert.deepEqual([...render().props.selectedIds], ["1"]);
    assert.ok(!nodes(tree).some((node) => node.type === "AddItemsToFolderSheet"));

    openSheet().onSuccess(2);
    assert.equal(render().props.selectedIds, undefined);
    assert.ok(!nodes(tree).some((node) => node.type === "AddItemsToFolderSheet"));
    assert.deepEqual(toasts.at(-1), ["폴더 2개에 추가했습니다.", "success"]);
  });

  await t.test("시스템 뒤로가기는 선택 개수에 따라 취소 모달을 열거나 바로 종료한다", () => {
    const enterSelection = () => {
      render();
      nodes(tree)
        .find(
          (node) => node.type === "Pressable" && node.props.children?.props?.children === "선택",
        )
        .props.onPress();
      return render();
    };
    assert.equal(cancelFromBack, undefined);
    enterSelection();
    cancelFromBack();
    assert.equal(render().props.selectedIds, undefined);

    enterSelection().props.onItemPress(items[0]);
    render();
    cancelFromBack();
    render();
    const modal = nodes(tree).find(
      (node) => node.type === "ActionModal" && node.props.visible,
    ).props;
    assert.equal(modal.title, "선택을 취소하시겠습니까?");
    modal.primaryAction.onPress();
    assert.deepEqual([...render().props.selectedIds], ["1"]);
  });

  await t.test("폴더 추가 중 없어진 아이템만 선택에서 제외하고 전부 사라지면 종료한다", () => {
    render().props.onItemPress(items[1]);
    render();
    nodes(tree)
      .find((node) => node.type === "SelectionActionBar")
      .props.onAddToFolder();
    const getSheet = () => nodes(tree).find((node) => node.type === "AddItemsToFolderSheet");
    render();

    assert.deepEqual(Array.from(getSheet().props.productIds), ["1", "2"]);
    getSheet().props.onMissingProducts(["1"]);
    assert.deepEqual([...render().props.selectedIds], ["2"]);
    assert.deepEqual(Array.from(getSheet().props.productIds), ["2"]);

    getSheet().props.onMissingProducts(["2"]);
    assert.equal(render().props.selectedIds, undefined);
    assert.equal(getSheet(), undefined);
    assert.deepEqual(toasts.at(-1), ["아이템을 찾을 수 없습니다.", "error"]);
  });
});

test("ALL 선택 모드는 기기 뒤로가기와 앱의 화면 교체를 구분한다", () => {
  const platform = { OS: "android" };
  let isFocused = true;
  let backListener;
  let removeBackListener;
  let preventNavigation;
  let replayNavigation;
  let cancelCount = 0;
  let exitCount = 0;
  const dispatchedActions = [];
  const navigationRef = {
    dispatch: (action) => {
      assert.equal(preventNavigation, undefined, "선택 모드의 이동 방지가 해제된 뒤 다시 이동한다");
      dispatchedActions.push(action);
    },
  };
  const pendingAction = { current: null };
  const { useSelectionBack } = load("../src/screens/all/hooks/useSelectionBack.ts", {
    "expo-router": {
      useFocusEffect: (callback) => {
        removeBackListener = callback();
      },
      useIsFocused: () => isFocused,
      useNavigationContainerRef: () => navigationRef,
    },
    "expo-router/react-navigation": {
      usePreventRemove: (enabled, callback) => {
        preventNavigation = enabled ? callback : undefined;
      },
    },
    "react": {
      useCallback: (callback) => callback,
      useEffect: (callback) => {
        replayNavigation = callback;
      },
      useMemo: (factory) => factory(),
      useRef: () => pendingAction,
    },
    "react-native": {
      BackHandler: {
        addEventListener: (name, callback) => {
          assert.equal(name, "hardwareBackPress");
          backListener = callback;
          return { remove: () => (backListener = undefined) };
        },
      },
      I18nManager: { isRTL: false },
      PanResponder: { create: (handlers) => ({ panHandlers: handlers }) },
      Platform: platform,
      useWindowDimensions: () => ({ width: 390 }),
    },
  });
  const onCancel = () => cancelCount++;
  const onExit = () => exitCount++;
  function SelectionBackHarness(isSelected) {
    const handlers = useSelectionBack(isSelected, onCancel, onExit);
    replayNavigation?.();
    return handlers;
  }
  assert.equal(SelectionBackHarness(false), undefined);
  assert.equal(backListener, undefined);
  assert.equal(preventNavigation, undefined);

  assert.equal(SelectionBackHarness(true), undefined);
  assert.equal(backListener(), true);
  preventNavigation({ data: { action: { type: "GO_BACK" } } });
  preventNavigation({ data: { action: { type: "POP" } } });
  assert.equal(cancelCount, 3);
  removeBackListener();
  assert.equal(backListener, undefined);

  platform.OS = "ios";
  const swipe = SelectionBackHarness(true);
  const fromEdge = { moveX: 36, dx: 22, dy: 4, numberActiveTouches: 1 };
  assert.equal(swipe.onMoveShouldSetPanResponderCapture(null, fromEdge), true);
  assert.equal(swipe.onMoveShouldSetPanResponderCapture(null, { ...fromEdge, moveX: 120 }), false);
  assert.equal(swipe.onMoveShouldSetPanResponderCapture(null, { ...fromEdge, dy: 31 }), false);
  swipe.onPanResponderRelease(null, { dx: 10, vx: 0 });
  assert.equal(cancelCount, 3);
  swipe.onPanResponderRelease(null, { dx: 50, vx: 0 });
  assert.equal(cancelCount, 4);

  for (const [index, name] of ["index", "login"].entries()) {
    SelectionBackHarness(true);
    const action = { type: "REPLACE", target: "root-stack", payload: { name } };
    preventNavigation({ data: { action } });
    assert.equal(cancelCount, 4, "세션 만료·이용 정지 시 선택 취소 모달을 열지 않는다");
    assert.equal(exitCount, index + 1);
    assert.equal(dispatchedActions.length, index);

    SelectionBackHarness(false);
    SelectionBackHarness(false);
    assert.equal(dispatchedActions.length, index + 1, "원래 이동은 한 번만 다시 실행한다");
    assert.equal(dispatchedActions.at(-1), action);
  }

  isFocused = false;
  assert.equal(SelectionBackHarness(true), undefined);
  assert.equal(preventNavigation, undefined);
});

test("폴더 일괄 추가는 없는 아이템만 조회해 반환하고 나머지로 다시 시도할 수 있다", async () => {
  const { MutationObserver, QueryClient } = require("@tanstack/react-query");
  const queryClient = new QueryClient();
  const requests = [];
  const missing = [];
  const successes = [];
  const productNotFound = { message: "product_not_found" };
  const serverError = { message: "boom" };
  const toasts = [];
  let closes = 0;
  const { AddItemsToFolderSheet } = load(
    "../src/screens/all/components/AddItemsToFolderSheet.tsx",
    {
      "@tanstack/react-query": {
        useMutation: (options) => {
          const observer = new MutationObserver(queryClient, options);
          return { mutateAsync: observer.mutate };
        },
        useQueryClient: () => queryClient,
      },
      "react-native": {},
      "@/api/folders": {
        addProductsToFolders: async (ids, folders) => {
          requests.push([ids, folders]);
          if (ids.includes("1")) throw productNotFound;
          if (ids.includes("9")) throw serverError;
        },
        folderKeys: { all: ["folders"] },
      },
      "@/api/products": {
        fetchExistingProductIds: async (ids) => {
          assert.deepEqual(ids, ["1", "2"]);
          return new Set(["2"]);
        },
        productKeys: { all: ["products"] },
      },
      "@/components/Button": { Button: "Button" },
      "@/constants/messages": {
        TOAST_MESSAGES: {},
        selectFolderFailedMessage: (count) => `${count}개 아이템을 담지 못했습니다.`,
      },
      "@/hooks/useCreateFolder": { useCreateFolder: () => ({}) },
      "@/hooks/useFolders": { useFolders: () => ({ data: [{ id: "3" }] }) },
      "@/hooks/useToast": { useToast: () => (message, variant) => toasts.push([message, variant]) },
      "@/screens/folder/constants/folderMessages": { FOLDER_MESSAGES: {} },
      "@/screens/item-detail/components/FolderManageSheet": {
        FolderManageSheet: "FolderManageSheet",
      },
    },
  );

  const render = (productIds) =>
    AddItemsToFolderSheet({
      productIds,
      onMissingProducts: (ids) => missing.push(Array.from(ids)),
      onSuccess: (count) => successes.push(count),
      onClose: () => closes++,
    }).props;
  await assert.rejects(render(["1", "2"]).onComplete(["3"]), (error) => error === productNotFound);
  assert.deepEqual(missing, [["1"]]);
  assert.deepEqual(successes, []);
  await render(["2"]).onComplete(["3"]);
  assert.deepEqual(requests, [
    [["1", "2"], ["3"]],
    [["2"], ["3"]],
  ]);
  assert.deepEqual(successes, [1]);
  assert.deepEqual(toasts, []);

  // MSG-ALL-009 그 밖의 실패는 시트를 닫고 담으려던 개수로 알린다.
  await assert.rejects(render(["9", "2"]).onComplete(["3"]), (error) => error === serverError);
  assert.deepEqual(toasts, [["2개 아이템을 담지 못했습니다.", "error"]]);
  assert.equal(closes, 1);
  assert.deepEqual(successes, [1]);
});

test("비회원 ALL은 개인 목록을 조회하지 않고 빈 상태를 보이며 아이템 추가 FAB를 두지 않는다", () => {
  const state = [];
  let cursor = 0;
  const enabled = [];
  const routes = [];
  const loginIntent = load("../src/lib/loginIntent.ts", {});
  const { AllScreen } = load("../src/screens/all/AllScreen.tsx", {
    "react": {
      useCallback: (callback) => callback,
      useEffect: () => {},
      useLayoutEffect: () => {},
      useRef: (initial) => ({ current: initial }),
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [
          state[index],
          (next) => {
            state[index] = typeof next === "function" ? next(state[index]) : next;
          },
        ];
      },
    },
    "react-native": { Platform: { OS: "ios" }, Pressable: "Pressable", Text: "Text", View: "View" },
    "expo-router": {
      useLocalSearchParams: () => ({}),
      useNavigation: () => ({ setOptions: () => {}, isFocused: () => isScreenFocused }),
      useRouter: () => ({ push: (route) => routes.push(route) }),
    },
    "@/assets/images/appbar": { IconNotification: "IconNotification", IconSearch: "IconSearch" },
    "@/components/app-bar/NotificationButton": { NotificationButton: "NotificationButton" },
    "@/components/app-bar": { AppBar: Object.assign(() => null, { IconButton: "IconButton" }) },
    "@/components/EmptyState": { EmptyState: "EmptyState" },
    "@/components/ErrorState": { ErrorState: "ErrorState" },
    "@/components/FirstVisitGuide": { FirstVisitGuide: "FirstVisitGuide" },
    "@/components/ItemSaveFlow": { ItemSaveFlow: "ItemSaveFlow" },
    "@/components/modal": { ActionModal: "ActionModal", LoginRequiredModal: "LoginRequiredModal" },
    "@/contexts/AuthContext": { useAuth: () => ({ session: null }) },
    "@/lib/loginIntent": loginIntent,
    "@/components/WishItemGrid": { WishItemGrid: "WishItemGrid" },
    "@/components/WishLevel": { WishLevel: "WishLevel" },
    "@/constants/messages": {
      STATE_MESSAGES: { allEmpty: "빈 ALL" },
      TOAST_MESSAGES: {},
    },
    "@/hooks/useFirstVisitGuide": { useFirstVisitGuide: () => ({ isVisible: false }) },
    "@/hooks/useItemSave": { useItemSave: () => ({ start: () => {} }) },
    "@/hooks/useLinkDetectionPause": { useLinkDetectionPause: () => {} },
    "@/hooks/useProductCounts": {
      useProductCounts: (_query, isEnabled) => {
        enabled.push(isEnabled);
        return { isPending: true, isError: false };
      },
    },
    "@tanstack/react-query": { useQueryClient: () => ({}) },
    "@/hooks/useFilterAfterLoad": {
      useFilterAfterLoad: (initial) => [initial, async () => {}, () => {}],
    },
    "@/hooks/useProductList": {
      productListOptions: () => ({}),
      useProductList: (_sort, _level, _query, isEnabled) => {
        enabled.push(isEnabled);
        return { isPending: true, isError: false };
      },
    },
    "@/lib/analytics": { trackEvent: () => {} },
    "@/hooks/useToast": { useToast: () => () => {} },
    "@/screens/save/components/ItemLinkSheet": { ItemLinkSheet: "ItemLinkSheet" },
    "./components/AddItemsToFolderSheet": { AddItemsToFolderSheet: "AddItemsToFolderSheet" },
    "./components/SelectionActionBar": { SelectionActionBar: "SelectionActionBar" },
    "./components/SelectModeBar": { SelectModeBar: "SelectModeBar" },
    "./components/SortLabel": { SortLabel: "SortLabel" },
    "./constants": { WISH_LEVEL_HINT: "hint" },
    "./hooks/useSelectionBack": { useSelectionBack: () => {} },
    "./domain/selection": load("../src/screens/all/domain/selection.ts", {}),
    "./mutations/useDeleteProducts": { useDeleteProducts: () => ({}) },
  });
  const render = () => {
    cursor = 0;
    return nodes(AllScreen());
  };
  const tree = render();
  assert.deepEqual(enabled, [false, false], "비회원은 상품을 조회하지 않는다");
  assert.equal(tree.find((node) => node.type === "EmptyState").props.message, "빈 ALL");
  assert.ok(!tree.some((node) => node.type === "ErrorState"));

  // BUG-168 비회원은 저장할 계정이 없어 Figma ALL-03 Empty처럼 아이템 추가 FAB를 두지 않는다.
  assert.equal(
    tree.find((node) => node.props.accessibilityLabel === "아이템 추가"),
    undefined,
  );
});
