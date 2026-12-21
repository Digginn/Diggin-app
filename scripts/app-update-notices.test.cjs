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

const firstRunKey = "@diggin/app-update/last-run-version";
const lastShownKey = "@diggin/app-update/last-shown-version";
const defaultNotes = { title: "업데이트", changes: ["변경"] };

function createStartupCheck({
  installed,
  storage = new Map(),
  readStorage = async (key) => storage.get(key) ?? null,
  fetchPolicy,
  fetchNotes = async () => defaultNotes,
}) {
  const effects = [];
  const timers = new Set();
  const previous = { current: null };
  let onAppStateChange;
  let state;
  const { useAppUpdateNotice: renderUpdateNotice } = loadUpdateModule(
    "hooks/useAppUpdateNotice.ts",
    {
      "@react-native-async-storage/async-storage": {
        getItem: readStorage,
        setItem: async (key, value) => {
          storage.set(key, value);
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
        fetchAppReleaseNotes: fetchNotes,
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
    dismiss: () => render().dismiss(),
    markUpdateShown: () => render().markUpdateShown(),
    expire: () => [...timers].forEach((callback) => callback()),
    resume: () => onAppStateChange?.("active"),
    stop: stopStartup,
  };
}

const flushCheck = () => new Promise((resolve) => setImmediate(resolve));

test("처음 설치한 기기는 오프라인이어도 비교 기준을 기록한다", async () => {
  const installed = versionContext.latestVersion;
  const storage = new Map();
  const check = createStartupCheck({
    installed,
    storage,
    fetchPolicy: async () => {
      throw new Error("network unavailable");
    },
  });
  await flushCheck();
  assert.equal(check.state.isReady, true);
  assert.equal(check.state.notice, null);
  assert.equal(storage.get(firstRunKey), JSON.stringify(installed));
  assert.equal(storage.has(lastShownKey), false);
  check.stop();

  const online = createStartupCheck({
    installed,
    storage,
    fetchPolicy: async () => versionContext,
  });
  await flushCheck();
  assert.equal(online.state.notice, null);
  online.stop();
});

test("업데이트 후 정책 또는 변경사항 조회 실패는 표시 기록을 남기지 않아 재시도할 수 있다", async () => {
  const installed = versionContext.latestVersion;
  const previous = JSON.stringify(versionContext.previousVersion);
  const storage = new Map([[firstRunKey, previous]]);
  const offline = async () => {
    throw new Error("network unavailable");
  };
  const fetchPolicy = async () => versionContext;

  for (const options of [
    { fetchPolicy: offline },
    { fetchPolicy, fetchNotes: offline },
    { fetchPolicy, fetchNotes: async () => null },
    { fetchPolicy, fetchNotes: () => new Promise(() => {}) },
  ]) {
    const check = createStartupCheck({ installed, storage, ...options });
    await flushCheck();
    check.expire();
    assert.equal(check.state.isReady, true);
    assert.equal(check.state.notice, null);
    assert.equal(storage.get(firstRunKey), previous);
    assert.equal(storage.has(lastShownKey), false);
    check.stop();
  }

  const beforeDisplay = createStartupCheck({ installed, storage, fetchPolicy });
  await flushCheck();
  assert.equal(beforeDisplay.state.notice.kind, "updated");
  assert.equal(storage.has(lastShownKey), false);
  beforeDisplay.stop();

  const displayed = createStartupCheck({ installed, storage, fetchPolicy });
  await flushCheck();
  assert.equal(displayed.state.notice.kind, "updated");
  displayed.markUpdateShown();
  await flushCheck();
  assert.equal(storage.get(lastShownKey), JSON.stringify(installed));
  displayed.stop();

  const afterDisplay = createStartupCheck({ installed, storage, fetchPolicy });
  await flushCheck();
  assert.equal(afterDisplay.state.notice, null);
  afterDisplay.stop();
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

test("확인된 강제 업데이트는 변경사항이 누락되거나 조회가 실패해도 유지한다", async () => {
  for (const fetchNotes of [
    async () => null,
    async () => {
      throw new Error("notes unavailable");
    },
  ]) {
    const check = createStartupCheck({
      installed: version("1.0.1"),
      fetchPolicy: async () => versionContext,
      fetchNotes,
    });
    await flushCheck();
    assert.equal(check.state.isReady, true);
    assert.equal(check.state.notice, update.REQUIRED_UPDATE_FALLBACK);
    check.stop();
  }
});

test("강제 정책 확인 즉시 기본 화면을 열고 변경사항이 도착하면 문구를 갱신한다", async () => {
  const notes = Promise.withResolvers();
  const check = createStartupCheck({
    installed: version("1.0.1"),
    readStorage: () => new Promise(() => {}),
    fetchPolicy: async () => versionContext,
    fetchNotes: () => notes.promise,
  });
  await flushCheck();
  assert.equal(check.state.isReady, true);
  assert.equal(check.state.notice, update.REQUIRED_UPDATE_FALLBACK);
  notes.resolve(defaultNotes);
  await flushCheck();
  assert.equal(check.state.notice.kind, "required");
  assert.equal(check.state.notice.notes, defaultNotes);
  check.stop();
});

test("일반·업데이트 후 안내는 저장된 버전과 문구를 기다리는 동안에도 앱 진입을 허용한다", async () => {
  for (const [installed, kind] of [
    [versionContext.installedVersion, "available"],
    [versionContext.latestVersion, "updated"],
  ]) {
    const stored = Promise.withResolvers();
    const notes = Promise.withResolvers();
    const check = createStartupCheck({
      installed,
      readStorage: () => stored.promise,
      fetchPolicy: async () => versionContext,
      fetchNotes: () => notes.promise,
    });
    await flushCheck();
    assert.equal(check.state.isReady, true);
    assert.equal(check.state.notice, null);
    stored.resolve(JSON.stringify(versionContext.previousVersion));
    await flushCheck();
    assert.equal(check.state.notice, null);
    notes.resolve(defaultNotes);
    await flushCheck();
    assert.equal(check.state.notice.kind, kind);
    check.stop();
  }
});

test("스토어 복귀 후 차단 해제와 일반 안내가 이전 요청의 늦은 문구에 덮이지 않는다", async () => {
  let policy = versionContext;
  const requiredNotes = Promise.withResolvers();
  const availableNotes = Promise.withResolvers();
  let notes = requiredNotes;
  const check = createStartupCheck({
    installed: version("1.0.1"),
    fetchPolicy: async () => policy,
    fetchNotes: () => notes.promise,
  });
  await flushCheck();
  assert.equal(check.state.notice, update.REQUIRED_UPDATE_FALLBACK);
  policy = { ...versionContext, minimumSupportedVersion: null };
  notes = availableNotes;
  check.resume();
  await flushCheck();
  assert.equal(check.state.notice, null);
  availableNotes.resolve(defaultNotes);
  await flushCheck();
  assert.equal(check.state.notice.kind, "available");
  check.dismiss();
  requiredNotes.resolve(defaultNotes);
  await flushCheck();
  assert.equal(check.state.notice, null);
  check.stop();
});

test("스토어 복귀 후 정책이 실패하거나 유효하지 않으면 이미 표시된 강제 화면을 유지한다", async () => {
  let fetchPolicy = async () => versionContext;
  let fetchNotes = async () => defaultNotes;
  const check = createStartupCheck({
    installed: version("1.0.1"),
    fetchPolicy: (...args) => fetchPolicy(...args),
    fetchNotes: (...args) => fetchNotes(...args),
  });
  await flushCheck();
  const required = check.state.notice;
  assert.equal(required.kind, "required");
  for (const unsuccessful of [
    async () => {
      throw new Error("policy unavailable");
    },
    async () => null,
    async () => ({ ...versionContext, minimumSupportedVersion: version("2.0.0") }),
    () => new Promise(() => {}),
  ]) {
    fetchPolicy = unsuccessful;
    check.resume();
    await flushCheck();
    check.expire();
    assert.equal(check.state.notice, required);
  }
  fetchPolicy = async () => ({ ...versionContext, minimumSupportedVersion: null });
  fetchNotes = async () => {
    throw new Error("notes unavailable");
  };
  check.resume();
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
  check.resume();
  await flushCheck();
  assert.equal(check.state.notice.kind, "required");
  minimumSupportedVersion = null;
  check.resume();
  await flushCheck();
  assert.equal(check.state.notice.kind, "available");
  check.dismiss();
  assert.equal(check.state.notice, null);
  check.stop();
});

test("강제 업데이트는 화면을 차단하고, 업데이트 후 안내만 실제 표시를 기록한다", () => {
  let onBack;
  let cleanup;
  let isModalReady = false;
  let recorded = 0;
  const { AppUpdateGate } = loadUpdateModule("AppUpdateGate.tsx", {
    "expo-status-bar": { StatusBar: "StatusBar" },
    "react": {
      useState: (value) => [isModalReady || value, () => {}],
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
    "@/hooks/useNativeModalVisible": { whenNativeModalIdle: () => {} },
    "./AppUpdateNotice": { AppUpdateNotice: "AppUpdateNotice" },
  });
  const children = React.createElement("NavigationStack");
  const required = AppUpdateGate({
    notice: { kind: "required", notes: { title: "업데이트", changes: ["변경"] } },
    dismiss: () => {},
    markUpdateShown: () => {},
    children,
  });
  assert.deepEqual(
    React.Children.toArray(required.props.children).map((child) => child.type),
    ["StatusBar", "AppUpdateNotice"],
  );
  assert.equal(onBack(), true);
  cleanup();
  assert.equal(onBack, undefined);

  const renderModal = (notice) => {
    const gate = AppUpdateGate({
      notice,
      dismiss: () => {},
      markUpdateShown: () => {
        recorded += 1;
      },
      children,
    });
    const modal = gate.props.children[1];
    return modal.type(modal.props);
  };
  const updated = { kind: "updated", notes: defaultNotes, ...versionContext.latestVersion };
  assert.equal(renderModal(updated), null);
  isModalReady = true;
  assert.equal(renderModal({ kind: "available", notes: defaultNotes }).props.onShown, undefined);
  const opened = renderModal(updated);
  assert.equal(recorded, 0);
  opened.props.onShown();
  assert.equal(recorded, 1);
});

test("주요 변경사항은 최대 네 개이며 보조 항목은 마지막에 추가한다", () => {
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
      ["네 번째", false],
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
    onShown: onDismiss,
    version: "1.0.3",
    build: "12",
  });
  assert.equal(updated.type, "Modal");
  assert.equal(updated.props.onShow, onDismiss);
  assert.match(visibleText(updated), /v1\.0\.3\(12\).*12월 1차 업데이트.*확인/);
  assert.doesNotMatch(visibleText(updated), /주요 업데이트 내용|업데이트하러 가기/);
});
