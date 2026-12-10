/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function loadUpdateModule(name, mocks = {}) {
  const filename = path.join(__dirname, "../src/screens/app-update", name);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (module) => mocks[module] ?? require(module),
  });
  return exports;
}

const update = loadUpdateModule("updateNotice.ts");
const versionContext = {
  installedVersion: "1.0.2",
  previousVersion: "1.0.2",
  latestVersion: "1.0.10",
  minimumSupportedVersion: "1.0.2",
};

test("최소 지원 버전 미만은 강제, 최소 지원 버전부터 최신 버전 미만까지는 일반 안내", () => {
  assert.equal(
    update.getUpdateNotice({ ...versionContext, installedVersion: "1.0.1" }),
    "required",
  );
  assert.equal(update.getUpdateNotice(versionContext), "available");
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: "1.0.9",
      previousVersion: "1.0.9",
    }),
    "available",
  );
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: "1.0.10",
      previousVersion: "1.0.10",
    }),
    null,
  );
});

test("신규 설치에는 일반 및 업데이트 후 안내를 표시하지 않는다", () => {
  assert.equal(update.getUpdateNotice({ ...versionContext, previousVersion: null }), null);
  assert.equal(
    update.getUpdateNotice({ ...versionContext, installedVersion: "1.0.1", previousVersion: null }),
    "required",
  );
});

test("업데이트 후 최초 실행에만 변경사항을 안내하고 강제 업데이트를 우선한다", () => {
  const afterUpdate = { ...versionContext, installedVersion: "1.0.10" };
  assert.equal(update.getUpdateNotice(afterUpdate), "updated");
  assert.equal(update.getUpdateNotice({ ...afterUpdate, previousVersion: "1.0.10" }), null);
  assert.equal(
    update.getUpdateNotice({
      ...versionContext,
      installedVersion: "1.0.1",
      previousVersion: "1.0.0",
    }),
    "required",
  );
});

test("버전 정보가 누락되거나 정책값이 어긋나면 화면을 차단하지 않는다", () => {
  assert.equal(update.getUpdateNotice({ ...versionContext, installedVersion: "" }), null);
  assert.equal(
    update.getUpdateNotice({ ...versionContext, minimumSupportedVersion: "2.0.0" }),
    null,
  );
  assert.equal(update.getUpdateNotice({ ...versionContext, latestVersion: "unknown" }), null);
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
