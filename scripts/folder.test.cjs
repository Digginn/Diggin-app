/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

const source = readFileSync(path.join(__dirname, "../src/screens/folder/FolderScreen.tsx"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const screenModule = { exports: {} };
let screenState;
let screenCursor = 0;
let toastTimer;
let toastTimerDuration;
let isGuideVisible = false;
const globalToasts = [];
const showGlobalToast = (message, variant) => globalToasts.push({ message, variant });
runInNewContext(compiled, {
  exports: screenModule.exports,
  module: screenModule,
  setTimeout: (callback, duration) => {
    toastTimer = callback;
    toastTimerDuration = duration;
    return 1;
  },
  clearTimeout: () => {},
  require: (name) => {
    if (name.endsWith("useToast")) return { useToast: () => showGlobalToast };
    if (name.endsWith("useNativeModalVisible"))
      return {
        whenNativeModalIdle: (callback) => {
          callback();
          return () => {};
        },
      };
    if (name.endsWith("useFirstVisitGuide"))
      return {
        useFirstVisitGuide: (_kind, isEnabled = true) => ({
          isVisible: isGuideVisible && isEnabled,
        }),
      };
    if (name.endsWith("FirstVisitGuide")) return { FirstVisitGuide: "FirstVisitGuide" };
    if (name.endsWith("useLinkDetectionPause")) return { useLinkDetectionPause: () => {} };
    if (name === "react-native") {
      return {
        Pressable: "Pressable",
        ScrollView: "ScrollView",
        Text: "Text",
        View: "View",
        Keyboard: { dismiss: () => {} },
        useWindowDimensions: () => ({ height: 812 }),
      };
    }
    if (name === "react/jsx-runtime") return require(name);
    if (name === "react")
      return {
        ...React,
        useRef: (initial) => ({ current: initial }),
        useEffect: (callback) => {
          if (screenState) callback();
        },
        useState: (value) => {
          if (!screenState) return [value, () => {}];
          const index = screenCursor++;
          if (screenState[index] === undefined) screenState[index] = value;
          return [
            screenState[index],
            (next) => {
              screenState[index] = next;
            },
          ];
        },
      };
    if (name === "clsx") return require(name);
    if (name.endsWith("FolderCard")) return { FolderCard: "FolderCard" };
    if (name.endsWith("FolderNameModal")) return { FolderNameModal: "FolderNameModal" };
    if (name.endsWith("FolderMenu")) return { FolderMenu: "FolderMenu" };
    if (name.endsWith("FolderToast")) return { FolderToast: "FolderToast" };
    if (name.endsWith("constants/folderMessages"))
      return require("../src/screens/folder/constants/folderMessages.ts");
    if (name.endsWith("FolderSortFilter")) return { FolderSortFilter: "FolderSortFilter" };
    if (name.endsWith("/modal")) return { ActionModal: "ActionModal" };
    if (name.endsWith("/Chip")) return { Chip: "Chip" };
    if (name.endsWith("/Button")) return { Button: "Button" };
    if (name.endsWith("/ErrorState")) return { ErrorState: "ErrorState" };
    if (name.endsWith("/app-bar"))
      return { AppBar: Object.assign(() => null, { IconButton: "IconButton" }) };
    if (name === "expo-status-bar") return { StatusBar: "StatusBar" };
    if (name.endsWith("image-fab-glow.svg")) return { __esModule: true, default: "FabGlow" };
    return { default: name };
  },
});

test("첫 진입 안내 중에만 소장템 한 장을 첫 칸에 보여주고 닫으면 원래 목록을 복원한다", () => {
  const folders = [
    { id: "one", name: "일반 폴더", itemCount: 1 },
    { id: "owned", name: "나의 소장템", itemCount: 0, isOwnedItems: true },
  ];
  try {
    isGuideVisible = true;
    const tree = screenModule.exports.FolderScreen({ folders });
    const cards = findAll(tree, "FolderCard");
    assert.deepEqual(
      cards.map((card) => card.props.folder.id),
      ["owned"],
    );
    assert.equal(cards[0].props.columnCount, 2);
    assert.equal(cards[0].props.isGuidePreview, true);
    assert.equal(findAll(tree, "FirstVisitGuide").length, 1);
  } finally {
    isGuideVisible = false;
  }
  const tree = screenModule.exports.FolderScreen({ folders });
  assert.deepEqual(
    findAll(tree, "FolderCard").map((card) => card.props.folder.id),
    ["one", "owned"],
  );
  assert.equal(findAll(tree, "FirstVisitGuide").length, 0);
  assert.ok(findAll(tree, "FolderCard").every((card) => !card.props.isGuidePreview));
});

test("초기 폴더는 나의 소장템 하나만 표시한다", () => {
  const tree = screenModule.exports.FolderScreen();
  assert.deepEqual(
    findAll(tree, "FolderCard").map((card) => card.props.folder.id),
    ["owned"],
  );
});

test("폴더 생성 완료 토스트는 모달이 닫힌 뒤 탭바 밖 전역 Toast에 표시한다", async () => {
  screenState = [];
  globalToasts.length = 0;
  let submitted;
  const render = () => {
    screenCursor = 0;
    return screenModule.exports.FolderScreen({
      onCreateFolder: (name) => {
        submitted = name;
      },
    });
  };
  const hasToast = (tree) =>
    findAll(tree, "FolderToast").some((toast) => toast.props.message === "폴더가 생성되었습니다.");
  try {
    let tree = render();
    assert.equal(hasToast(tree), false);
    findAll(tree, "Pressable")[0].props.onPress();
    tree = render();
    const modal = findAll(tree, "FolderNameModal")[0];
    await modal.props.onSubmit("여행");
    assert.equal(submitted, "여행");
    assert.equal(hasToast(render()), false);
    assert.equal(globalToasts.length, 0, "모달이 열린 동안 전역 Toast를 뒤에 띄우지 않는다");
    modal.props.onClose();
    tree = render();
    assert.equal(findAll(tree, "FolderNameModal").length, 0);
    assert.equal(
      hasToast(tree),
      false,
      "탭 화면의 높이에 의존하는 로컬 Toast를 중복 표시하지 않는다",
    );
    assert.deepEqual(globalToasts.at(-1), {
      message: "폴더가 생성되었습니다.",
      variant: "success",
    });
    assert.equal(toastTimerDuration, 2000);
    toastTimer();
    assert.equal(hasToast(render()), false);
  } finally {
    screenState = undefined;
  }
});

test("일반 폴더 49개는 생성하고 50개부터는 모달 안에 제한 토스트를 표시한다", async () => {
  for (const count of [49, 50, 51]) {
    screenState = [];
    let calls = 0;
    const folders = [
      { id: "owned", name: "나의 소장템", itemCount: 0, isOwnedItems: true },
      ...Array.from({ length: count }, (_, index) => ({
        id: String(index),
        name: `폴더${index}`,
        itemCount: 0,
      })),
    ];
    const render = () => {
      screenCursor = 0;
      return screenModule.exports.FolderScreen({ folders, onCreateFolder: () => calls++ });
    };
    try {
      findAll(render(), "Pressable")
        .find((node) => node.props.accessibilityLabel === "폴더 추가")
        .props.onPress();
      const modal = () => findAll(render(), "FolderNameModal")[0];
      const result = await modal().props.onSubmit("보존할 이름");
      assert.equal(result, count < 50);
      assert.equal(
        calls,
        count < 50 ? 1 : 0,
        "소장템은 제한 개수에서 제외하며 초과 요청은 전송하지 않는다",
      );
      if (count >= 50) {
        assert.ok(modal(), "제한에 걸려도 생성 모달은 유지한다");
        assert.equal(
          findAll(modal().props.overlay, "FolderToast")[0].props.message,
          "폴더는 최대 50개까지 만들 수 있습니다.",
        );
        assert.equal(modal().props.overlay.props.className, "absolute inset-x-0 bottom-[160px]");
        toastTimer();
        assert.equal(modal().props.overlay, undefined, "토스트만 자동으로 사라진다");
      }
    } finally {
      screenState = undefined;
    }
  }
});

test("최신 서버 응답의 폴더 제한과 일반 저장 실패를 구분한다", async () => {
  for (const [error, message] of [
    [{ reason: "limit" }, "폴더는 최대 50개까지 만들 수 있습니다."],
    [new Error("network"), "폴더를 생성하지 못했습니다. 다시 시도해 주세요."],
  ]) {
    screenState = [];
    const render = () => {
      screenCursor = 0;
      return screenModule.exports.FolderScreen({
        onCreateFolder: async () => {
          throw error;
        },
      });
    };
    try {
      findAll(render(), "Pressable")
        .find((node) => node.props.accessibilityLabel === "폴더 추가")
        .props.onPress();
      assert.equal(await findAll(render(), "FolderNameModal")[0].props.onSubmit("내 폴더"), false);
      const modal = findAll(render(), "FolderNameModal")[0];
      assert.equal(findAll(modal.props.overlay, "FolderToast")[0].props.message, message);
    } finally {
      screenState = undefined;
    }
  }
});

test("같은 이름 폴더는 토스트 대신 입력칸 아래 오류로 알리고 모달을 유지한다", async () => {
  screenState = [];
  const render = () => {
    screenCursor = 0;
    return screenModule.exports.FolderScreen({
      onCreateFolder: async () => {
        throw { reason: "duplicate" };
      },
    });
  };
  try {
    findAll(render(), "Pressable")
      .find((node) => node.props.accessibilityLabel === "폴더 추가")
      .props.onPress();
    assert.equal(
      await findAll(render(), "FolderNameModal")[0].props.onSubmit("가"),
      "이미 사용 중인 폴더 이름입니다.",
    );
    assert.equal(findAll(render(), "FolderNameModal")[0].props.overlay, undefined);
  } finally {
    screenState = undefined;
  }
});

test("삭제 메뉴는 확인 모달을 열고 취소는 삭제하지 않으며 확인한 폴더만 콜백으로 전달한다", async () => {
  screenState = [];
  const calls = [];
  const folder = { id: "test", name: "테스트", itemCount: 0 };
  const render = () => {
    screenCursor = 0;
    return screenModule.exports.FolderScreen({
      folders: [folder],
      onDeleteFolder: (selected) => calls.push(selected),
    });
  };
  const openDelete = () => {
    findAll(render(), "FolderCard")[0].props.onPressMenu({
      x: 24,
      y: 200,
      width: 155,
      height: 150,
    });
    const menu = findAll(render(), "FolderMenu")[0];
    menu.props.onClose();
    menu.props.onDelete();
    return findAll(render(), "ActionModal")[0];
  };
  try {
    let modal = openDelete();
    assert.equal(calls.length, 0);
    assert.equal(modal.props.type, "2Btn");
    assert.equal(modal.props.onClose, undefined);
    assert.equal(modal.props.title, "폴더 삭제하기");
    assert.equal(modal.props.primaryAction.label, "취소");
    assert.equal(modal.props.secondaryAction.label, "삭제하기");
    modal.props.primaryAction.onPress();
    assert.equal(calls.length, 0);
    assert.equal(findAll(render(), "ActionModal").length, 0);
    modal = openDelete();
    await modal.props.secondaryAction.onPress();
    assert.deepEqual(calls, [folder]);
    assert.equal(findAll(render(), "ActionModal").length, 0);
  } finally {
    screenState = undefined;
  }
});

test("폴더 메뉴는 화면 경계 안에 열리고 동작 전에 닫힌다", () => {
  const loaded = { exports: {} };
  const code = ts.transpileModule(
    readFileSync(path.join(__dirname, "../src/screens/folder/components/FolderMenu.tsx"), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    },
  ).outputText;
  runInNewContext(code, {
    exports: loaded.exports,
    module: loaded,
    require: (name) =>
      name === "@/hooks/useNativeModalVisible"
        ? { useNativeModalVisible: (visible) => visible }
        : name === "react-native"
          ? {
              Modal: "Modal",
              Pressable: "Pressable",
              Text: "Text",
              View: "View",
              useWindowDimensions: () => ({ width: 375, height: 812 }),
            }
          : name.endsWith(".svg")
            ? { default: name }
            : require(name),
  });
  const events = [];
  const tree = loaded.exports.FolderMenu({
    anchor: { x: 300, y: 780, width: 90, height: 120 },
    onClose: () => events.push("close"),
    onEdit: () => events.push("edit"),
    onDelete: () => events.push("delete"),
  });
  const menu = findAll(tree, "View").find((view) => view.props.style);
  assert.equal(menu.props.style.left, 259);
  assert.equal(menu.props.style.top, 692);
  const buttons = findAll(tree, "Pressable");
  buttons[1].props.onPress();
  buttons[2].props.onPress();
  buttons[0].props.onPress();
  assert.deepEqual(events, ["close", "edit", "close", "delete", "close"]);
});

test("생성·수정·삭제의 성공과 실패에 맞는 토스트를 표시하고 실패한 모달은 유지한다", async () => {
  const messages = {
    create: ["폴더가 생성되었습니다.", "폴더를 생성하지 못했습니다. 다시 시도해 주세요."],
    rename: ["폴더 이름이 변경되었습니다.", "폴더 이름을 변경하지 못했습니다. 다시 시도해 주세요."],
    delete: ["폴더가 삭제되었습니다.", "폴더를 삭제하지 못했습니다. 다시 시도해 주세요."],
  };
  for (const action of Object.keys(messages)) {
    for (const isFailure of [false, true]) {
      screenState = [];
      globalToasts.length = 0;
      const callback = async () => {
        if (isFailure) throw new Error("미리보기 실패");
      };
      const render = () => {
        screenCursor = 0;
        return screenModule.exports.FolderScreen({
          onCreateFolder: callback,
          onRenameFolder: callback,
          onDeleteFolder: callback,
        });
      };
      try {
        if (action === "create") findAll(render(), "Pressable")[0].props.onPress();
        else {
          findAll(render(), "FolderCard")[0].props.onPressMenu({
            x: 24,
            y: 200,
            width: 100,
            height: 100,
          });
          const menu = findAll(render(), "FolderMenu")[0];
          menu.props.onClose();
          menu.props[action === "rename" ? "onEdit" : "onDelete"]();
        }
        const modalType = action === "delete" ? "ActionModal" : "FolderNameModal";
        const modal = findAll(render(), modalType)[0];
        if (action === "delete") await modal.props.secondaryAction.onPress();
        else {
          const result = await modal.props.onSubmit("여행");
          assert.equal(result, !isFailure);
          if (result) modal.props.onClose();
        }
        const tree = render();
        const remainingModal = findAll(tree, modalType)[0];
        assert.equal(!!remainingModal, isFailure);
        // Native Modal의 오류는 overlay에, 완료 메시지는 전역 영역에 표시한다.
        if (isFailure) {
          const toast = findAll(remainingModal.props.overlay, "FolderToast")[0];
          assert.equal(toast.props.message, messages[action][1]);
          assert.equal(globalToasts.length, 0);
        } else {
          assert.deepEqual(globalToasts.at(-1), {
            message: messages[action][0],
            variant: "success",
          });
          assert.equal(findAll(tree, "FolderToast").length, 0);
        }
        // Figma ToastText: 실패(Error)는 4초, 완료(Success)는 2초
        assert.equal(toastTimerDuration, isFailure ? 4000 : 2000);
        toastTimer();
        const next = render();
        assert.equal(findAll(next, "FolderToast").length, 0);
        if (isFailure) assert.equal(findAll(next, modalType)[0].props.overlay, undefined);
      } finally {
        screenState = undefined;
      }
    }
  }
});

test("6개까지 2열, 7개부터 3열이며 마지막 행의 빈 칸을 유지한다", () => {
  for (const count of [6, 7, 8, 9]) {
    const columnCount = count < 7 ? 2 : 3;
    const folders = Array.from({ length: count }, (_, index) => ({
      id: String(index),
      name: "폴더",
      itemCount: 0,
    }));
    const tree = screenModule.exports.FolderScreen({ folders });
    const rows = React.Children.toArray(findAll(tree, "ScrollView")[0].props.children);
    assert.equal(rows.length, Math.ceil(count / columnCount));
    assert.equal(findAll(tree, "FolderCard").length, count);
    assert.equal(findAll(tree, "FabGlow").length, columnCount === 3 ? 1 : 0);
    assert.ok(
      findAll(tree, "View").some((node) =>
        node.props.className?.includes("flex-row justify-between px-margin pt-1.5"),
      ),
    );
    assert.ok(findAll(tree, "FolderCard").every((card) => card.props.columnCount === columnCount));
    for (const row of rows)
      assert.equal(React.Children.toArray(row.props.children).length, columnCount);
  }
});

test("첫 조회 중에는 오프라인 오류 화면이 뜨기 전이라도 FAB를 숨긴다", () => {
  const tree = screenModule.exports.FolderScreen({ isLoading: true });
  assert.equal(
    findAll(tree, "Pressable").filter((node) => node.props.accessibilityLabel === "폴더 추가")
      .length,
    0,
  );
});

test("폴더 목록이 준비되기 전에는 첫 방문 안내를 보류하고 완료 후 안내와 FAB를 함께 표시한다", () => {
  try {
    isGuideVisible = true;
    const loading = screenModule.exports.FolderScreen({ isLoading: true, folders: [] });
    assert.equal(findAll(loading, "FirstVisitGuide").length, 0);
    assert.equal(
      findAll(loading, "Pressable").filter((node) => node.props.accessibilityLabel === "폴더 추가")
        .length,
      0,
    );

    const ready = screenModule.exports.FolderScreen({
      isLoading: false,
      folders: [{ id: "owned", name: "나의 소장템", itemCount: 0, isOwnedItems: true }],
    });
    assert.equal(findAll(ready, "FirstVisitGuide").length, 1);
    assert.equal(findAll(ready, "FolderCard").length, 1);
    assert.equal(
      findAll(ready, "Pressable").filter((node) => node.props.accessibilityLabel === "폴더 추가")
        .length,
      1,
    );
  } finally {
    isGuideVisible = false;
  }
});

test("조회 오류는 기존 목록과 FAB를 숨기고 재시도 콜백을 호출한다", () => {
  let retryCount = 0;
  const tree = screenModule.exports.FolderScreen({
    isError: true,
    onRetry: () => {
      retryCount += 1;
    },
  });
  assert.equal(findAll(tree, "FolderCard").length, 0);
  assert.equal(findAll(tree, "ScrollView").length, 0);
  assert.equal(findAll(tree, "Pressable").length, 0);
  // BUG-075 ALL·게시글 상세와 같은 공용 오류 화면을 쓴다.
  const errorState = findAll(tree, "ErrorState")[0];
  assert.equal(errorState.props.message, "폴더를 불러올 수 없습니다.\n다시 시도해 주세요.");
  errorState.props.onRetry();
  assert.equal(retryCount, 1);
  assert.equal(
    findAll(screenModule.exports.FolderScreen({ isError: true }), "ErrorState")[0].props.onRetry,
    undefined,
  );
});

test("공용 오류 화면은 남은 영역이 아니라 기기 화면 전체 기준 정중앙으로 옮기고 재시도가 없으면 버튼을 막는다", () => {
  const module = { exports: {} };
  let offset = 0;
  runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, "../src/components/ErrorState.tsx"), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
    ).outputText,
    {
      module,
      exports: module.exports,
      require: (name) =>
        name === "react"
          ? {
              ...React,
              useRef: () => ({
                // 앱 바(106) 아래부터 탭 바(80) 위까지인 영역
                current: { measureInWindow: (callback) => callback(0, 106, 375, 626) },
              }),
              useState: () => [offset, (value) => (offset = value)],
            }
          : name === "react-native"
            ? { View: "View", Text: "Text", useWindowDimensions: () => ({ height: 812 }) }
            : name === "@/components/Button"
              ? { Button: "Button" }
              : require(name),
    },
  );
  const render = (props) => module.exports.ErrorState({ message: "실패", ...props });
  render({ onRetry() {} }).props.onLayout();
  assert.equal(offset, 812 / 2 - (106 + 626 / 2));
  const content = render({ onRetry() {} }).props.children;
  assert.equal(
    content.props.pointerEvents,
    "box-none",
    "위로 옮긴 빈 영역이 상단 컨트롤의 터치를 막지 않는다",
  );
  assert.equal(
    content.props.style.transform[0].translateY,
    -13,
    "앱 바·탭 바 차이의 절반만큼 올린다",
  );
  const button = findAll(render({}), "Button")[0];
  assert.equal(button.props.isDisabled, true);
  let retries = 0;
  const retryButton = findAll(render({ onRetry: () => retries++ }), "Button")[0];
  assert.equal(retryButton.props.isDisabled, false);
  retryButton.props.onPress();
  assert.equal(retries, 1, "빈 영역은 통과시키되 다시 시도 버튼은 동작한다");
});

function findAll(node, type) {
  if (!React.isValidElement(node)) return [];
  return [
    ...(node.type === type ? [node] : []),
    ...React.Children.toArray(node.props.children).flatMap((child) => findAll(child, type)),
  ];
}

test("폴더 이름 모달은 공백 포함 30글자로 제한하고 실패한 이름을 유지한다", async () => {
  const { createTextLimitHarness } = require("./text-limit-test-helper.cjs");
  const limit = createTextLimitHarness();
  const state = [];
  let cursor = 0;
  let focusCalls = 0;
  let focusCallback;
  let focusDelay;
  const loaded = { exports: {} };
  const compiledModal = ts.transpileModule(
    readFileSync(
      path.join(__dirname, "../src/screens/folder/components/FolderNameModal.tsx"),
      "utf8",
    ),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    },
  ).outputText;
  runInNewContext(compiledModal, {
    setTimeout: (callback, delay) => {
      focusCallback = callback;
      focusDelay = delay;
    },
    exports: loaded.exports,
    module: loaded,
    require: (name) => {
      if (limit.mocks[name]) return limit.mocks[name];
      if (name === "react")
        return {
          useRef: (initial) => ({
            current:
              initial === null
                ? {
                    focus: () => {
                      focusCalls += 1;
                    },
                  }
                : initial,
          }),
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
        };
      if (name === "react-native")
        return { Platform: { OS: "android" }, Text: "Text", View: "View" };
      if (name.endsWith("/Field")) return { TextField: "TextField", HelperText: "HelperText" };
      if (name.endsWith("/modal")) return { ActionModal: "ActionModal" };
      return require(name);
    },
  });
  let submitted;
  let closed = false;
  const render = (props = {}) => {
    cursor = 0;
    return loaded.exports.FolderNameModal({
      ...props,
      onClose: () => {
        closed = true;
      },
      onSubmit: (name) => {
        submitted = name;
        return props.isFailure ? false : undefined;
      },
    });
  };
  let tree = render();
  assert.equal(typeof tree.props.onShow, "function");
  tree.props.onShow();
  assert.equal(focusCalls, 0);
  assert.equal(focusDelay, 200);
  focusCallback();
  assert.equal(focusCalls, 1);
  assert.equal(tree.props.isPrimaryDisabled, true);
  assert.equal(tree.props.scrimOpacity, 0.36);
  assert.equal(findAll(tree, "TextField")[0].props.value, "새 폴더");
  assert.equal(findAll(tree, "TextField")[0].props.growsTo, 88);
  assert.equal(findAll(tree, "TextField")[0].props.submitBehavior, "submit");
  assert.equal(limit.counter(tree).props.children.join(""), "4/30");
  findAll(tree, "TextField")[0].props.onChangeText("주말\r\n데일리\u2028코디템");
  tree = render();
  assert.equal(findAll(tree, "TextField")[0].props.value, "주말 데일리 코디템");
  assert.equal(limit.counter(tree).props.children.join(""), "10/30");
  findAll(tree, "TextField")[0].props.onChangeText("  가족👨‍👩‍👧‍👦 여행  ");
  tree = render();
  assert.equal(tree.props.isPrimaryDisabled, false);
  assert.equal(limit.counter(tree).props.children.join(""), "6/30");
  const maxName = "가".repeat(29) + "👨‍👩‍👧‍👦";
  const longName = `${maxName}나`;
  let field = findAll(tree, "TextField")[0].props;
  field.onChangeText("a".repeat(29));
  tree = render();
  field = findAll(tree, "TextField")[0].props;
  field.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 0 } } });
  field.onChangeText("aaZ" + "a".repeat(29));
  tree = render();
  field = findAll(tree, "TextField")[0].props;
  assert.equal(field.value, "a".repeat(30), "맨 앞 붙여넣기가 기존 반복 문자를 밀어내지 않는다");
  field.onSelectionChange({ nativeEvent: { selection: { start: 0, end: field.value.length } } });
  findAll(tree, "TextField")[0].props.onChangeText(longName);
  tree = render();
  assert.equal(findAll(tree, "TextField")[0].props.value, maxName);
  assert.equal(findAll(tree, "TextField")[0].props.isError, false);
  assert.equal(limit.counter(tree).props.children.join(""), "30/30");
  assert.match(limit.counter(tree).props.className, /text-semantic-error/);
  assert.equal(tree.props.isPrimaryDisabled, false);
  assert.equal(findAll(tree, "HelperText").length, 0);
  limit.animations.at(-1).complete({ finished: true });
  findAll(tree, "TextField")[0].props.onChangeText(`  ${maxName}  `);
  tree = render();
  assert.equal(limit.counter(tree).props.children.join(""), "30/30");
  assert.match(limit.counter(tree).props.className, /text-gray-600/);
  await tree.props.primaryAction.onPress();
  assert.equal(submitted, maxName);
  assert.equal(closed, true);
  state.length = 0;
  closed = false;
  tree = render({ initialName: "기존 폴더명" });
  assert.equal(tree.props.title, "이름 수정하기");
  assert.equal(tree.props.primaryAction.label, "수정 완료");
  assert.equal(tree.props.isPrimaryDisabled, false);
  assert.equal(tree.props.keyboardGap, 24);
  assert.equal(tree.props.onShow, undefined);
  assert.equal(findAll(tree, "TextField")[0].props.growsTo, 88);
  assert.equal(limit.counter(tree).props.children.join(""), "6/30");
  findAll(tree, "TextField")[0].props.onSelectionChange({
    nativeEvent: { selection: { start: 0, end: "기존 폴더명".length } },
  });
  findAll(tree, "TextField")[0].props.onChangeText(longName);
  tree = render({ initialName: "기존 폴더명" });
  await findAll(tree, "TextField")[0].props.onSubmitEditing();
  assert.equal(submitted, maxName);
  assert.equal(closed, true);
  findAll(tree, "TextField")[0].props.onChangeText(maxName);
  tree = render({ initialName: "기존 폴더명" });
  await tree.props.primaryAction.onPress();
  assert.equal(submitted, maxName);
  assert.equal(closed, true);
  findAll(tree, "TextField")[0].props.onChangeText("   ");
  tree = render({ initialName: "기존 폴더명" });
  assert.equal(tree.props.isPrimaryDisabled, true);
  findAll(tree, "TextField")[0].props.onChangeText("보존할 이름");
  closed = false;
  tree = render({ initialName: "기존 폴더명", isFailure: true });
  await tree.props.primaryAction.onPress();
  assert.equal(closed, false);
  assert.equal(
    findAll(render({ initialName: "기존 폴더명" }), "TextField")[0].props.value,
    "보존할 이름",
  );
});

test("보기 순은 최근 아이템을 담은 시각·아이템 개수로 정렬하고 선택 및 바깥 탭 시 닫힌다", () => {
  screenState = [];
  const folders = [
    { id: "owned", name: "나의 소장템", itemCount: 100, createdAt: 100, isOwnedItems: true },
    { id: "a", name: "가방", itemCount: 2, createdAt: 10, lastItemAddedAt: 40 },
    { id: "b", name: "바지", itemCount: 9, createdAt: 30 },
    { id: "c", name: "나무", itemCount: 1, createdAt: 20 },
  ];
  let selected;
  const render = () => {
    screenCursor = 0;
    return screenModule.exports.FolderScreen({
      folders,
      onSort: (value) => {
        selected = value;
      },
    });
  };
  const ids = (tree) => findAll(tree, "FolderCard").map((card) => card.props.folder.id);
  try {
    let tree = render();
    assert.deepEqual(ids(tree), ["a", "b", "c", "owned"]);
    let filter = findAll(tree, "FolderSortFilter")[0];
    assert.equal(filter.props.value, "latest");
    filter.props.onToggle();
    tree = render();
    assert.equal(findAll(tree, "FolderSortFilter")[0].props.isOpen, true);
    findAll(tree, "Pressable")
      .find((node) => node.props.accessibilityLabel === "보기 순 필터 닫기")
      .props.onPress();
    assert.equal(findAll(render(), "FolderSortFilter")[0].props.isOpen, false);
    for (const [order, expected] of [
      ["item-count", ["b", "a", "c", "owned"]],
      ["latest", ["a", "b", "c", "owned"]],
    ]) {
      filter = findAll(render(), "FolderSortFilter")[0];
      filter.props.onToggle();
      findAll(render(), "FolderSortFilter")[0].props.onChange(order);
      tree = render();
      assert.deepEqual(ids(tree), expected);
      assert.equal(selected, order);
      assert.equal(findAll(tree, "FolderSortFilter")[0].props.isOpen, false);
    }
    assert.deepEqual(
      folders.map((folder) => folder.id),
      ["owned", "a", "b", "c"],
    );
  } finally {
    screenState = undefined;
  }
});

test("보기 순 필터는 도움말·점·개수 없이 두 정렬 옵션만 표시한다", () => {
  const loaded = { exports: {} };
  const code = ts.transpileModule(
    readFileSync(
      path.join(__dirname, "../src/screens/folder/components/FolderSortFilter.tsx"),
      "utf8",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText;
  runInNewContext(code, {
    exports: loaded.exports,
    module: loaded,
    require: (name) => {
      if (name === "react-native") return { Pressable: "Pressable", Text: "Text", View: "View" };
      if (name.endsWith("/Chip")) return { Chip: "Chip" };
      return require(name);
    },
  });
  let selected;
  const props = {
    isOpen: true,
    value: null,
    onToggle: () => {},
    onChange: (value) => {
      selected = value;
    },
  };
  const tree = loaded.exports.FolderSortFilter(props);
  assert.equal(findAll(tree, "Chip")[0].props.label, "최근 담은 순");
  const buttons = findAll(tree, "Pressable");
  assert.deepEqual(
    buttons.map((button) => button.props.accessibilityLabel),
    ["최근 담은 순", "많이 담은 순"],
  );
  assert.deepEqual(
    findAll(tree, "Text").map((text) => text.props.children),
    ["최근 담은 순", "많이 담은 순"],
  );
  assert.equal(
    findAll(tree, "View").some((view) => view.props.className.includes("size-2")),
    false,
  );
  buttons[1].props.onPress();
  assert.equal(selected, "item-count");
  assert.equal(
    findAll(loaded.exports.FolderSortFilter({ ...props, isOpen: false }), "Pressable").length,
    0,
  );
});

test("폴더 썸네일은 1·2·3장으로 제한되고 소장템과 빈 폴더는 닫힌 이미지를 유지한다", () => {
  function loadComponent(filename, mocks) {
    const loaded = { exports: {} };
    const code = ts.transpileModule(readFileSync(path.join(__dirname, filename), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    runInNewContext(code, {
      exports: loaded.exports,
      module: loaded,
      require: (name) =>
        name in mocks
          ? mocks[name]
          : name.endsWith(".svg")
            ? { __esModule: true, default: name }
            : name.endsWith(".png")
              ? name
              : require(name),
    });
    return loaded.exports;
  }
  const mocks = {
    "react": {
      useRef: () => ({
        current: { measureInWindow: (callback) => callback(24, 200, 155, 150) },
      }),
      useState: () => [undefined, () => {}],
    },
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "expo-image": { Image: "Image" },
    "nativewind": { cssInterop: (component) => component },
    "@/components/FallbackImg": { FallbackImg: "FallbackImg" },
    "./FolderPreview": { FolderPreview: "FolderPreview" },
    "./ClosedFolder": { ClosedFolder: "ClosedFolder" },
  };
  const { FolderCard } = loadComponent("../src/screens/folder/components/FolderCard.tsx", mocks);
  const { FolderPreview } = loadComponent(
    "../src/screens/folder/components/FolderPreview.tsx",
    mocks,
  );
  function thumbnails(tree) {
    return findAll(tree, "View")
      .flatMap((node) => React.Children.toArray(node.props.children))
      .filter((node) => typeof node.type === "function" && node.type.name === "Thumbnail");
  }
  for (const columnCount of [2, 3]) {
    const events = [];
    const props = {
      columnCount,
      onPress: () => events.push("detail"),
      onPressMenu: (anchor) => events.push(anchor),
    };
    const name = "일이삼사오육칠팔구십".repeat(3);
    const card = FolderCard({ ...props, folder: { id: "test", name, itemCount: 0 } });
    const title = findAll(card, "Text")[0];
    assert.equal(title.props.children, name);
    assert.equal(title.props.numberOfLines, 1);
    assert.equal(title.props.ellipsizeMode, "tail");
    assert.ok(card.props.accessibilityLabel.includes(name));
    const menuButton = findAll(card, "Pressable")[1];
    assert.ok(menuButton);
    if (columnCount === 3) {
      assert.ok(title.props.className.includes("font-folder-name-compact"));
      assert.ok(card.props.className.includes("pt-6"));
      assert.ok(menuButton.props.className.includes("top-1"));
      assert.ok(menuButton.props.className.includes("right-0"));
      assert.ok(!menuButton.props.className.includes("-top-"));
    } else {
      assert.ok(title.props.className.includes("max-w-[115px] font-folder-name"));
      assert.ok(card.props.className.includes("pt-[22px]"));
      assert.ok(card.props.className.includes("gap-2.5"));
      assert.ok(menuButton.props.className.includes("size-12"));
      assert.ok(menuButton.props.className.includes("-top-[7px]"));
      assert.ok(menuButton.props.className.includes("right-0"));
    }
    assert.equal(findAll(menuButton, "@/assets/images/folder/icon-folder-more.svg").length, 1);
    card.props.onPress();
    assert.deepEqual(events, ["detail"]);
    card.props.onLongPress();
    let stopped = false;
    menuButton.props.onPress({
      stopPropagation: () => {
        stopped = true;
      },
    });
    assert.equal(stopped, true);
    assert.deepEqual(
      events.slice(1).map((anchor) => ({ ...anchor })),
      [
        { x: 24, y: 200, width: 155, height: 150 },
        { x: 24, y: 200, width: 155, height: 150 },
      ],
    );
    for (const folder of [{ id: "owned", name: "나의 소장템", itemCount: 0, isOwnedItems: true }]) {
      const special = FolderCard({ ...props, folder });
      if (columnCount === 3) assert.ok(special.props.className.includes("pt-6"));
      assert.equal(findAll(special, "Pressable").length, 1);
      assert.equal(special.props.onLongPress, undefined);
      assert.equal(special.props.onPress, props.onPress);
      assert.equal(findAll(special, "@/assets/images/folder/icon-folder-more.svg").length, 0);
      const guide = FolderCard({ ...props, folder, isGuidePreview: true });
      assert.equal(findAll(guide, "@/assets/images/folder/icon-folder-more.svg").length, 1);
      assert.equal(findAll(guide, "Pressable").length, 1);
      assert.equal(guide.props.onLongPress, undefined);
    }
    for (const itemCount of [0, 1, 2, 3, 8]) {
      const folder = { id: "test", name: "폴더", itemCount, thumbnails: [101, 102, 103, 104] };
      let tree = FolderCard({ folder, columnCount });
      const preview = findAll(tree, "FolderPreview")[0];
      assert.equal(!!preview, itemCount > 0);
      if (preview) {
        tree = FolderPreview(preview.props);
        assert.equal(
          findAll(tree, "View").some((view) => view.props.className.includes("scale-x")),
          false,
        );
        const rendered = thumbnails(tree);
        assert.equal(rendered.length, Math.min(itemCount, 3));
        assert.deepEqual(
          rendered.map((node) => node.props.source).sort(),
          [101, 102, 103].slice(0, Math.min(itemCount, 3)),
        );
        assert.equal(
          findAll(
            tree,
            columnCount === 3
              ? "@/assets/images/folder/image-open-folder-small.svg"
              : "@/assets/images/folder/image-open-folder.svg",
          ).length,
          1,
        );
      } else {
        assert.equal(findAll(tree, "ClosedFolder")[0].props.isCompact, columnCount === 3);
      }
      tree = FolderCard({ folder: { ...folder, isOwnedItems: true }, columnCount });
      assert.equal(findAll(tree, "FolderPreview").length, 0);
      assert.equal(findAll(tree, "Image").length, 0);
      assert.equal(findAll(tree, "ClosedFolder")[0].props.isCompact, columnCount === 3);
    }
    const tree = FolderPreview({ itemCount: 2, isCompact: columnCount === 3 });
    const thumbnail = thumbnails(tree)[0];
    assert.equal(thumbnail.type(thumbnail.props).type, "FallbackImg");
  }
});

test("폴더 목록은 2열로 배치하고 빈 목록은 안내 화면을 표시한다", () => {
  const { FolderScreen } = screenModule.exports;
  const folders = Array.from({ length: 3 }, (_, index) => ({
    id: String(index),
    name: "폴더",
    itemCount: 0,
  }));
  let selected;
  const tree = FolderScreen({
    folders,
    onOpenFolder: (folder) => {
      selected = folder;
    },
  });
  const cards = findAll(tree, "FolderCard");
  assert.equal(cards.length, 3);
  assert.equal(findAll(findAll(tree, "ScrollView")[0], "Chip").length, 0);
  assert.equal(findAll(tree, "FolderSortFilter").length, 1);
  assert.equal(
    findAll(tree, "View").filter((view) => view.props.className === "flex-row gap-gutter").length,
    2,
  );
  cards[2].props.onPress();
  assert.equal(selected, folders[2]);
  const empty = FolderScreen({ folders: [] });
  assert.equal(findAll(empty, "FolderCard").length, 0);
  assert.equal(findAll(empty, "ScrollView").length, 0);
  assert.ok(
    findAll(empty, "Text").some((text) => text.props.children.includes("아직 생성된 폴더")),
  );
});
