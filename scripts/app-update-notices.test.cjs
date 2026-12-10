/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function loadUpdateModule(name, mocks = {}, globals = {}) {
  const filename = path.join(__dirname, "../src/screens/app-update", name);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    ...globals,
    require: (module) => mocks[module] ?? require(module),
  });
  return exports;
}

const update = loadUpdateModule("updateNotice.ts");
const version = (version, build = "1") => ({ version, build });
const versionContext = {
  installedVersion: version("1.0.2"),
  previousVersion: version("1.0.2"),
  latestVersion: version("1.0.10", "12"),
  minimumSupportedVersion: version("1.0.2"),
};

test("최소 지원 버전 미만은 강제, 최소 지원 버전부터 최신 버전 미만까지는 일반 안내", () => {
  assert.equal(
    update.getUpdateNotice({ ...versionContext, installedVersion: version("1.0.1") }),
    "required",
  );
  assert.equal(update.getUpdateNotice(versionContext), "available");
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: version("1.0.9"),
      previousVersion: version("1.0.9"),
    }),
    "available",
  );
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: versionContext.latestVersion,
      previousVersion: versionContext.latestVersion,
    }),
    null,
  );
});

test("신규 설치에는 일반 및 업데이트 후 안내를 표시하지 않는다", () => {
  assert.equal(update.getUpdateNotice({ ...versionContext, previousVersion: null }), null);
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: version("1.0.1"),
      previousVersion: null,
    }),
    "required",
  );
});

test("업데이트 후 최초 실행에만 변경사항을 안내하고 강제 업데이트를 우선한다", () => {
  const afterUpdate = { ...versionContext, installedVersion: versionContext.latestVersion };
  assert.equal(update.getUpdateNotice(afterUpdate), "updated");
  assert.equal(
    update.getUpdateNotice({ ...afterUpdate, previousVersion: versionContext.latestVersion }),
    null,
  );
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: version("1.0.1"),
      previousVersion: version("1.0.0"),
    }),
    "required",
  );
});

test("버전 정보가 누락되거나 정책값이 어긋나면 화면을 차단하지 않는다", () => {
  assert.equal(update.getUpdateNotice({ ...versionContext, installedVersion: version("") }), null);
  assert.equal(
    update.getUpdateNotice({ ...versionContext, minimumSupportedVersion: version("2.0.0") }),
    null,
  );
  assert.equal(
    update.getUpdateNotice({ ...versionContext, latestVersion: version("unknown") }),
    null,
  );
  assert.equal(
    update.getUpdateNotice({ ...versionContext, latestVersion: version("1.0.10", "") }),
    null,
  );
});

test("같은 버전명에서도 빌드 번호를 비교하고 최소 지원값이 없는 출시는 일반 안내를 표시한다", () => {
  const previous = version("1.0.10", "11");
  const sameVersion = { ...versionContext, installedVersion: previous, previousVersion: previous };
  assert.equal(
    update.getUpdateNotice({ ...sameVersion, minimumSupportedVersion: null }),
    "available",
  );
  assert.equal(
    update.getUpdateNotice({
      ...sameVersion,
      minimumSupportedVersion: versionContext.latestVersion,
    }),
    "required",
  );
  assert.equal(
    update.getUpdateNotice({ ...sameVersion, installedVersion: versionContext.latestVersion }),
    "updated",
  );
  assert.equal(
    update.getUpdateNotice({
      ...sameVersion,
      installedVersion: version("1.0.10", "1.10"),
      previousVersion: version("1.0.10", "1.10"),
      latestVersion: version("1.0.10", "1.10.0"),
      minimumSupportedVersion: version("1.0.10", "1.9"),
    }),
    null,
  );
});

test("업데이트 후 안내는 실제 설치된 릴리스의 변경사항을 읽는다", async () => {
  const installedVersion = version("1.0.9", "10");
  const notes = { title: "설치 릴리스", changes: ["변경사항"] };
  const selected = [];
  const result = await update.resolveUpdateNotice(
    { ...versionContext, installedVersion },
    async (target) => {
      selected.push(target);
      return notes;
    },
  );
  assert.deepEqual(selected, [installedVersion]);
  assert.equal(result.kind, "updated");
  assert.equal(result.notes, notes);
  assert.equal(result.build, "10");
  assert.equal(await update.resolveUpdateNotice(versionContext, async () => null), null);
});

function createStartupCheck({ installed, stored, fetchPolicy }) {
  const effects = [];
  const timers = new Set();
  const previous = { current: null };
  let onAppStateChange;
  let state;
  const { useAppUpdateNotice: renderUpdateNotice } = loadUpdateModule(
    "hooks/useAppUpdateNotice.ts",
    {
      "@react-native-async-storage/async-storage": {
        getItem: async () => stored,
        setItem: async (_key, value) => {
          stored = value;
        },
      },
      "expo-application": {
        nativeApplicationVersion: installed.version,
        nativeBuildVersion: installed.build,
      },
      "react": {
        useCallback: (callback) => callback,
        useEffect: (effect) => effects.push(effect),
        useRef: () => previous,
        useState(initial) {
          state ??= initial;
          return [
            state,
            (next) => {
              state = typeof next === "function" ? next(state) : next;
            },
          ];
        },
      },
      "react-native": {
        Platform: { OS: "android" },
        AppState: {
          addEventListener(_event, listener) {
            onAppStateChange = listener;
            return {
              remove: () => {
                onAppStateChange = undefined;
              },
            };
          },
        },
      },
      "../api/appUpdates": {
        fetchAppUpdatePolicy: fetchPolicy,
        fetchAppReleaseNotes: async () => ({ title: "업데이트", changes: ["변경"] }),
      },
      "../updateNotice": update,
    },
    {
      AbortController,
      setTimeout(callback) {
        timers.add(callback);
        return callback;
      },
      clearTimeout(callback) {
        timers.delete(callback);
      },
    },
  );
  const render = () => {
    effects.length = 0;
    return renderUpdateNotice();
  };
  render();
  const stopStartup = effects[0]();
  return {
    get state() {
      return state;
    },
    get stored() {
      return stored;
    },
    dismiss: () => render().dismiss(),
    expire: () => [...timers].forEach((callback) => callback()),
    subscribeToResume() {
      render();
      return effects[1]();
    },
    resume: () => onAppStateChange?.("active"),
    stop: stopStartup,
  };
}

const flushCheck = () => new Promise((resolve) => setImmediate(resolve));

test("조회가 실패해도 스플래시를 해제하고 설치 버전을 기록한다", async () => {
  const installed = version("1.0.9", "11");
  const check = createStartupCheck({
    installed,
    stored: JSON.stringify(version("1.0.2")),
    fetchPolicy: async () => {
      throw new Error("network unavailable");
    },
  });
  await flushCheck();
  assert.equal(check.state.isReady, true);
  assert.equal(check.state.notice, null);
  assert.equal(check.stored, JSON.stringify(installed));
  check.stop();
});

test("조회 제한 시간을 지나 도착한 강제 정책은 앱 진입을 다시 막지 않는다", async () => {
  let deliverPolicy;
  let requestSignal;
  const check = createStartupCheck({
    installed: version("1.0.1"),
    fetchPolicy: (_platform, signal) => {
      requestSignal = signal;
      return new Promise((resolve) => {
        deliverPolicy = resolve;
      });
    },
  });
  assert.equal(check.state.isReady, false);
  check.expire();
  assert.equal(check.state.isReady, true);
  assert.equal(requestSignal.aborted, true);
  deliverPolicy(versionContext);
  await flushCheck();
  assert.equal(check.state.notice, null);
  check.stop();
});

test("강제 화면에서 복귀할 때 최신 정책을 다시 읽고 일반 안내는 현재 실행에서만 닫는다", async () => {
  let minimumSupportedVersion = version("1.0.2");
  const check = createStartupCheck({
    installed: version("1.0.1"),
    fetchPolicy: async () => ({ ...versionContext, minimumSupportedVersion }),
  });
  await flushCheck();
  assert.equal(check.state.notice.kind, "required");
  check.dismiss();
  assert.equal(check.state.notice.kind, "required");
  const unsubscribe = check.subscribeToResume();
  check.resume();
  await flushCheck();
  assert.equal(check.state.notice.kind, "required");
  minimumSupportedVersion = null;
  check.resume();
  await flushCheck();
  assert.equal(check.state.notice.kind, "available");
  check.dismiss();
  assert.equal(check.state.notice, null);
  unsubscribe();
  check.stop();
});

test("강제 업데이트가 진행 중이면 앱 내비게이션과 Android 뒤로가기를 차단한다", () => {
  let onBack;
  let cleanup;
  const { AppUpdateGate } = loadUpdateModule("AppUpdateGate.tsx", {
    "expo-status-bar": { StatusBar: "StatusBar" },
    "react": {
      useState: (value) => [value, () => {}],
      useEffect: (effect) => {
        cleanup = effect();
      },
    },
    "react-native": {
      Platform: { OS: "android" },
      BackHandler: {
        addEventListener(event, handler) {
          assert.equal(event, "hardwareBackPress");
          onBack = handler;
          return {
            remove: () => {
              onBack = undefined;
            },
          };
        },
      },
    },
    "@/hooks/useNativeModalVisible": {},
    "./AppUpdateNotice": { AppUpdateNotice: "AppUpdateNotice" },
  });
  const children = React.createElement("NavigationStack");
  const required = AppUpdateGate({
    notice: { kind: "required", notes: { title: "업데이트", changes: ["변경"] } },
    dismiss: () => {},
    children,
  });
  assert.deepEqual(
    React.Children.toArray(required.props.children).map((child) => child.type),
    ["StatusBar", "AppUpdateNotice"],
  );
  assert.equal(onBack(), true);
  cleanup();
  assert.equal(onBack, undefined);
});

test("최대 네 줄의 변경사항을 사용하며 사소한 변경은 마지막 줄을 차지한다", () => {
  const notes = {
    title: "12월 1차 업데이트",
    changes: ["첫 번째. ", "두 번째", "", "세 번째。", "네 번째", "다섯 번째"],
  };
  assert.deepEqual(
    Array.from(update.getReleaseNoteLines(notes), ({ text }) => text),
    ["첫 번째", "두 번째", "세 번째", "네 번째"],
  );
  assert.deepEqual(
    Array.from(
      update.getReleaseNoteLines({ ...notes, minorChange: "그 외 UI 개선." }),
      ({ text, isMinor }) => [text, isMinor],
    ),
    [
      ["첫 번째", false],
      ["두 번째", false],
      ["세 번째", false],
      ["그 외 UI 개선", true],
    ],
  );
});

test("iOS와 Android 스토어 주소를 사용하고 스토어 실행 실패를 반환한다", async () => {
  const opened = [];
  const openURL = async (url) => opened.push(url);
  assert.equal(await update.openUpdateStore("ios", openURL), true);
  assert.equal(await update.openUpdateStore("android", openURL), true);
  assert.equal(await update.openUpdateStore("web", openURL), false);
  assert.deepEqual(opened, [
    "https://apps.apple.com/kr/app/id6821486710",
    "https://play.google.com/store/apps/details?id=com.diggin.app",
  ]);
  assert.equal(
    await update.openUpdateStore("android", async () => {
      throw new Error("Store unavailable");
    }),
    false,
  );
});

const { AppUpdateNotice } = loadUpdateModule("AppUpdateNotice.tsx", {
  "react": {
    useState: (initial) => [initial, () => {}],
    useEffect: () => {},
    useRef: (current) => ({ current }),
  },
  "react-native": {
    Linking: {},
    Platform: { OS: "android" },
    Pressable: "Pressable",
    ScrollView: "ScrollView",
    Text: "Text",
    View: "View",
  },
  "react-native-safe-area-context": {
    SafeAreaView: "SafeAreaView",
    useSafeAreaInsets: () => ({ top: 0, bottom: 34 }),
  },
  "@/components/Button": { Button: "Button" },
  "@/components/modal": { Modal: "Modal" },
  "@/components/ToastText": { ToastText: "ToastText" },
  "@/constants/messages": { TOAST_MESSAGES: {} },
  "./AppUpdateIcon": { AppUpdateIcon: "AppUpdateIcon" },
  "./updateNotice": update,
});

function visibleText(node) {
  if (!React.isValidElement(node)) return typeof node === "string" ? node : "";
  if (typeof node.type === "function") return visibleText(node.type(node.props));
  return React.Children.toArray(node.props.children).map(visibleText).join(" ");
}

test("세 화면에 시안의 버튼과 버전 표기 규칙을 적용한다", () => {
  const notes = { title: "12월 1차 업데이트", changes: ["변경 내용"] };
  const onDismiss = () => {};

  const available = AppUpdateNotice({ kind: "available", notes, onDismiss });
  assert.equal(available.type, "Modal");
  assert.match(visibleText(available), /업데이트하러 가기.*나중에 할게요/);

  const required = AppUpdateNotice({ kind: "required", notes, onDismiss });
  assert.equal(required.type, "SafeAreaView");
  assert.match(visibleText(required), /업데이트하러 가기/);
  assert.doesNotMatch(visibleText(required), /나중에 할게요|확인/);

  const updated = AppUpdateNotice({
    kind: "updated",
    notes,
    onDismiss,
    version: "1.0.3",
    build: "12",
  });
  assert.equal(updated.type, "Modal");
  assert.match(visibleText(updated), /v1\.0\.3\(12\).*12월 1차 업데이트.*확인/);
  assert.doesNotMatch(visibleText(updated), /주요 업데이트 내용|업데이트하러 가기/);
});
