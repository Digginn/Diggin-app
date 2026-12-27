/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function load(file, mocks, globals = {}) {
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      ...globals,
      require: (name) => mocks[name] ?? (name.startsWith("@/assets/") ? name : require(name)),
    },
  );
  return module.exports;
}

function guideHarness({ records = new Map(), storageFailure = false } = {}) {
  let state, focus;
  const auth = { session: { user: { id: "user-a" } }, isRestoring: false };
  const params = {};
  const reads = [],
    writes = [];
  let pendingRead;
  const mockApi = {
    fetchDismissedFirstVisitGuides: async (userId) => {
      reads.push(userId);
      if (pendingRead) return pendingRead(userId);
      if (storageFailure) throw new Error("offline");
      return [...(records.get(userId) ?? [])];
    },
    dismissFirstVisitGuide: async (userId, kind) => {
      writes.push({ userId, kind });
      if (storageFailure) throw new Error("offline");
      records.set(userId, new Set([...(records.get(userId) ?? []), kind]));
    },
  };
  const { useFirstVisitGuide } = load(
    "../src/hooks/useFirstVisitGuide.ts",
    {
      "react": {
        useState: (initial) => {
          if (state === undefined) state = initial;
          return [
            state,
            (value) => {
              state = value;
            },
          ];
        },
        useCallback: (fn) => fn,
      },
      "expo-router": {
        useFocusEffect: (fn) => {
          focus = fn;
        },
        useLocalSearchParams: () => params,
        useIsFocused: () => true,
      },
      "@/contexts/AuthContext": { useAuth: () => auth },
      "@/api/firstVisitGuides": mockApi,
      // 이전 기기 단위 기록은 새 계정의 서버 기록으로 승계하지 않는다.
      "@react-native-async-storage/async-storage": {
        getItem: async () => "dismissed",
        setItem: async () => {},
      },
    },
    { __DEV__: true },
  );
  return {
    auth,
    params,
    records,
    reads,
    writes,
    render: function GuideHarness(kind = "all", enabled = true) {
      return useFirstVisitGuide(kind, enabled);
    },
    focus: () => focus(),
    deferRead: (fn) => {
      pendingRead = fn;
    },
  };
}

const settleGuide = () => new Promise((resolve) => setImmediate(resolve));

test("세 안내는 계정별로 별도 기록하고 같은 계정 재로그인·새 기기에서도 반복하지 않는다", async () => {
  const h = guideHarness();
  for (const kind of ["all", "folder", "item-detail"]) {
    assert.equal(h.render(kind).isVisible, false);
    const blur = h.focus();
    await settleGuide();
    assert.equal(h.render(kind).isVisible, true);
    h.render(kind).dismiss();
    await settleGuide();
    assert.equal(h.render(kind).isVisible, false);
    assert.ok(h.records.get("user-a").has(kind));
    blur();
    h.render(kind);
    h.focus();
    await settleGuide();
    assert.equal(h.render(kind).isVisible, false);
  }
  assert.equal(h.writes.length, 3);
  const otherDevice = guideHarness({ records: h.records });
  for (const kind of ["all", "folder", "item-detail"]) {
    otherDevice.render(kind);
    otherDevice.focus();
    await settleGuide();
    assert.equal(otherDevice.render(kind).isVisible, false);
  }
  h.auth.session = { user: { id: "user-b" } };
  h.render();
  h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, true, "같은 기기의 다른 계정에는 표시한다");
  h.render().dismiss();
  await settleGuide();
  assert.deepEqual(h.writes.at(-1), { userId: "user-b", kind: "all" });
  h.auth.session = { user: { id: "rejoined-user" } };
  h.render();
  h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, true, "탈퇴 후 새 계정으로 재가입하면 표시한다");
});

test("복원 중·비회원·비활성 화면에는 표시하지 않고 계정 전환 전 늦은 응답을 버린다", async () => {
  const h = guideHarness();
  h.auth.isRestoring = true;
  h.render();
  h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, false);
  assert.equal(h.reads.length, 0);
  h.auth.isRestoring = false;
  h.auth.session = null;
  h.render();
  h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, false);
  assert.equal(h.reads.length, 0);
  h.auth.session = { user: { id: "user-a" } };
  h.render("folder", false);
  h.focus();
  await settleGuide();
  assert.equal(h.render("folder", false).isVisible, false);
  let resolve;
  h.deferRead(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  h.render();
  const blur = h.focus();
  h.auth.session = { user: { id: "user-b" } };
  assert.equal(h.render().isVisible, false);
  blur();
  resolve([]);
  await settleGuide();
  assert.equal(h.render().isVisible, false);
  const visible = guideHarness();
  visible.render();
  visible.focus();
  await settleGuide();
  assert.equal(visible.render().isVisible, true);
  visible.auth.session = { user: { id: "user-b" } };
  assert.equal(visible.render().isVisible, false, "새 계정 첫 렌더에 이전 안내가 남지 않는다");
});

test("기록을 못 읽으면 안내를 띄우지 않고, 저장 실패에도 닫을 수 있으며 개발 미리보기는 서버 기록을 변경하지 않는다", async () => {
  const h = guideHarness({ storageFailure: true });
  h.render();
  const blur = h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, false, "오프라인에서는 이미 본 안내일 수 있어 띄우지 않는다");
  assert.equal(h.render().isPending, false, "다른 모달을 막지 않는다");
  blur();
  h.deferRead(async () => []);
  h.render();
  h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, true, "다음 진입 때 다시 확인한다");
  h.render().dismiss();
  await settleGuide();
  h.render();
  h.focus();
  await settleGuide();
  assert.equal(h.render().isVisible, false);
  const preview = guideHarness();
  preview.params.guide = "all";
  preview.auth.session = null;
  preview.render();
  const previewBlur = preview.focus();
  assert.equal(preview.render().isVisible, true);
  preview.render().dismiss();
  previewBlur();
  assert.equal(preview.reads.length, 0);
  assert.equal(preview.writes.length, 0);
});

for (const os of ["android", "ios"]) {
  test(`${os} 강조 영역은 측정 좌표에 상태바 높이를 중복 가산하지 않는다`, () => {
    const states = [];
    let cursor = 0;
    const timers = [];
    let closeCount = 0;
    const modalRef = { current: null };
    const configuredTags = [];
    const { FirstVisitGuide } = load(
      "../src/components/FirstVisitGuide.tsx",
      {
        "react": {
          useRef: () => modalRef,
          useEffect: (callback) => callback(),
          useState: (initial) => {
            const index = cursor++;
            states[index] ??= initial;
            return [
              states[index],
              (value) => {
                states[index] = typeof value === "function" ? value(states[index]) : value;
              },
            ];
          },
        },
        "react-native": {
          findNodeHandle: (instance) => instance?.tag ?? null,
          Modal: "Modal",
          View: "View",
          Text: "Text",
          Pressable: "Pressable",
          Platform: { OS: os },
          StyleSheet: { absoluteFill: {} },
          useWindowDimensions: () => ({ width: 375, height: 762 }),
        },
        "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 50, bottom: 0 }) },
        "@/hooks/useNativeModalVisible": { useNativeModalVisible: (visible) => visible },
        "expo-image": { Image: "Image" },
        "expo-status-bar": { StatusBar: "StatusBar" },
        "../../modules/diggin-tutorial-window": {
          DigginTutorialWindow: {
            applyNavigationBar: async (tag) => {
              configuredTags.push(tag);
            },
          },
        },
        "react-native-svg": {
          __esModule: true,
          default: "Svg",
          Defs: "Defs",
          Mask: "Mask",
          Rect: "Rect",
        },
        "@/theme": { colors: { gray: { 1000: "#000" } } },
      },
      {
        setTimeout: (callback, ms) => timers.push({ callback, ms }),
        clearTimeout() {},
        requestAnimationFrame: (callback) => callback(),
        cancelAnimationFrame() {},
      },
    );
    const props = {
      kind: "item-detail",
      onClose: () => closeCount++,
      targets: {
        wish: { current: { measureInWindow: (callback) => callback(17, 410, 84, 48) } },
        vote: { current: { measureInWindow: (callback) => callback(0, 620, 375, 42) } },
        // Figma TUT-03: 칩 왼쪽 112·위 470(높이 28), ? 아이콘 148·474(20×20).
        basket: { current: { measureInWindow: (callback) => callback(112, 470, 36, 28) } },
        basketHelp: { current: { measureInWindow: (callback) => callback(148, 474, 20, 20) } },
      },
    };
    const render = () => {
      cursor = 0;
      return FirstVisitGuide(props);
    };
    const runTimers = (ms) =>
      timers.filter((timer) => timer.ms === ms).forEach((timer) => timer.callback());
    render();
    render();
    runTimers(150);
    let tree = render();
    const find = (node, type) =>
      !React.isValidElement(node)
        ? []
        : [
            ...(node.type === type ? [node] : []),
            ...React.Children.toArray(node.props.children).flatMap((child) => find(child, type)),
          ];
    const findByName = (node, name) =>
      !React.isValidElement(node)
        ? []
        : [
            ...(node.type.name === name ? [node] : []),
            ...React.Children.toArray(node.props.children).flatMap((child) =>
              findByName(child, name),
            ),
          ];
    const holes = find(tree, "Rect").filter((node) => node.props.fill === "black");
    // REQ-094 위시레벨 구멍은 Figma처럼 칩(32)보다 위아래 4 큰 40, 모서리 Full이다.
    assert.deepEqual(
      [holes[0].props.x, holes[0].props.y, holes[0].props.width, holes[0].props.height],
      [13, 414, 92, 40],
    );
    assert.equal(holes[0].props.rx, 20);
    assert.equal(holes[1].props.y, 620);
    assert.equal(holes[1].props.width, 375);
    assert.equal(holes[1].props.height, 42);
    // BUG-212 구멍은 Figma처럼 지름 40, 칩 왼쪽보다 4 바깥에서 시작한다. ?는 비추지 않는다.
    assert.equal(holes.length, 3);
    assert.deepEqual(
      [holes[2].props.x, holes[2].props.y, holes[2].props.width, holes[2].props.rx],
      [108, 464, 40, 20],
    );
    // BUG-214 포인터 점(왼쪽 끝에서 4)은 ? 아이콘 정중앙(158, 484)에 온다.
    const pointer = findByName(tree, "CoachPointer").find((node) => node.props.length === 50);
    assert.deepEqual([pointer.props.left, pointer.props.top], [154, 478]);
    // BUG-199 측정 크기와 관계없이 창 전체를 덮는다.
    assert.equal(find(tree, "Svg")[0].props.width, "100%");
    assert.equal(find(tree, "Svg")[0].props.height, "100%");
    assert.equal(find(tree, "Mask")[0].props.maskUnits, "userSpaceOnUse");
    const root = find(tree, "View").find((view) => view.props.accessibilityViewIsModal);
    if (os === "android") {
      for (const [width, height] of [
        [377.4, 810.2],
        [815.6, 379.3],
      ]) {
        root.props.onLayout({ nativeEvent: { layout: { width, height } } });
        tree = render();
        const layers = [
          find(tree, "Svg")[0],
          find(tree, "Mask")[0],
          ...find(tree, "Rect").filter((node) => node.props.fill === "white" || node.props.mask),
        ];
        for (const layer of layers) {
          assert.deepEqual(
            [layer.props.width, layer.props.height],
            [Math.ceil(width), Math.ceil(height)],
          );
        }
      }
    } else {
      assert.equal(root.props.onLayout, undefined);
    }
    // BUG-211 상태표시줄 아이콘도 Dim 아래처럼 어둡게 둔다.
    assert.equal(find(tree, "StatusBar")[0].props.style, "dark");
    const guideModal = find(tree, "Modal")[0];
    assert.deepEqual(configuredTags, []);
    guideModal.props.onShow?.();
    assert.deepEqual(configuredTags, []);
    for (const tag of [41, 73]) {
      guideModal.props.ref.current = { tag };
      guideModal.props.onShow?.();
    }
    assert.deepEqual(configuredTags, os === "android" ? [41, 73] : []);
    // ISS-161 닫기(X) 없이 1.5초 뒤 화면 아무 곳이나 누르면 닫힌다.
    const closeLayer = () => find(tree, "Pressable").at(-1);
    assert.equal(find(tree, "CloseIcon").length, 0);
    closeLayer().props.onPress();
    find(tree, "Modal")[0].props.onRequestClose();
    assert.equal(closeCount, 0, "1.5초 전에는 닫히지 않는다");
    runTimers(1500);
    tree = render();
    assert.equal(closeLayer().props.className, "absolute inset-0");
    closeLayer().props.onPress();
    find(tree, "Modal")[0].props.onRequestClose();
    assert.equal(closeCount, 2);
  });
}

test("안내를 띄울지 확인하는 동안과 떠 있는 동안만 다른 모달을 막는다", async () => {
  const h = guideHarness();
  let resolveRead;
  h.deferRead(() => new Promise((resolve) => (resolveRead = resolve)));
  h.render();
  h.focus();
  assert.equal(h.render().isPending, true, "서버 기록 확인 중");
  resolveRead([]);
  await settleGuide();
  assert.equal(h.render().isVisible, true);
  assert.equal(h.render().isPending, true, "안내가 떠 있는 동안");
  h.render().dismiss();
  await settleGuide();
  assert.equal(h.render().isPending, false, "닫은 뒤");

  const seen = guideHarness({ records: new Map([["user-a", new Set(["all"])]]) });
  seen.render();
  seen.focus();
  await settleGuide();
  assert.equal(seen.render().isPending, false, "이미 본 안내는 확인이 끝나면 막지 않는다");
});
