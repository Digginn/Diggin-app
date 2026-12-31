/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function loadWishLevel(stored, screenHeight = 800) {
  const saved = [];
  const module = { exports: {} };
  const compiled = ts.transpileModule(
    readFileSync(path.join(__dirname, "../src/components/WishLevel.tsx"), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText;
  runInNewContext(compiled, {
    module,
    exports: module.exports,
    Promise,
    require: (name) => {
      if (name === "@react-native-async-storage/async-storage")
        return {
          __esModule: true,
          default: {
            getItem: async (key) => stored[key] ?? null,
            setItem: async (key, value) => {
              stored[key] = value;
              saved.push(key);
            },
          },
        };
      if (name === "react-native")
        return {
          Modal: "Modal",
          Pressable: "Pressable",
          StyleSheet: { absoluteFill: {} },
          Text: "Text",
          View: "View",
          useWindowDimensions: () => ({ height: screenHeight }),
        };
      if (name === "nativewind") return { cssInterop: (component) => component };
      if (name === "expo-linear-gradient") return { LinearGradient: "LinearGradient" };
      if (name === "@/hooks/useNativeModalVisible")
        return { useNativeModalVisible: (visible) => visible };
      if (name.startsWith("@/")) return new Proxy({}, { get: (_, key) => key });
      return require(name);
    },
  });

  // 컴포넌트 하나를 그리는 최소 실행기. 상태는 다시 그릴 때 이어진다.
  const state = [];
  let cursor = 0;
  const realUseState = React.useState;
  const realUseRef = React.useRef;
  React.useState = (initial) => {
    const index = cursor++;
    if (!(index in state)) state[index] = initial;
    return [
      state[index],
      (next) => {
        state[index] = typeof next === "function" ? next(state[index]) : next;
      },
    ];
  };
  React.useRef = () => ({ current: { measureInWindow: (callback) => callback(0, 0, 80, 32) } });
  const render = (hint, props = {}) => {
    cursor = 0;
    return module.exports.WishLevel({ levels: { high: 0, medium: 0, low: 0 }, hint, ...props });
  };
  const restore = () => {
    React.useState = realUseState;
    React.useRef = realUseRef;
  };
  return { render, state, saved, restore };
}

function findChip(tree) {
  return tree.props.children.find((child) => child?.props?.accessibilityLabel === "위시 레벨 필터");
}

const isHintOpen = (tree) =>
  JSON.stringify(tree, (_, value) => (typeof value === "function" ? undefined : value)).includes(
    '"arrowPosition":"left"',
  );

test("위시 레벨 툴팁은 처음 펼칠 때 한 번 자동으로 열고 본 것으로 저장한다", async () => {
  const stored = {};
  const first = loadWishLevel(stored);
  try {
    findChip(first.render("설명")).props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(isHintOpen(first.render("설명")), true);
    assert.deepEqual(first.saved, ["wish-level-tooltip-seen:설명"]);
  } finally {
    first.restore();
  }

  // 앱을 다시 켜도 저장된 기록이 있으면 자동으로 열지 않는다.
  const again = loadWishLevel(stored);
  try {
    findChip(again.render("설명")).props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(isHintOpen(again.render("설명")), false);
  } finally {
    again.restore();
  }
});

test("문구 줄바꿈만 바뀐 상세 툴팁은 기존 열람 기록 키로 확인해 다시 열지 않는다", async () => {
  const stored = { "wish-level-tooltip-seen:설명": "1" };
  const detail = loadWishLevel(stored);
  try {
    findChip(detail.render("설\n명", { hintSeenKey: "설명" })).props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      JSON.stringify(detail.render("설\n명", { hintSeenKey: "설명" })).includes('"arrowPosition"'),
      false,
    );
    assert.deepEqual(detail.saved, []);
  } finally {
    detail.restore();
  }
});

test("ALL·검색은 공간이 없어 위로 열려도 상세용 툴팁 배치를 쓰지 않는다", async () => {
  // 칩 아래 공간이 목록 높이보다 작아 자동으로 위로 열리는 화면 높이.
  const all = loadWishLevel({}, 100);
  try {
    const chip = findChip(all.render("설명", { openDirection: "auto" }));
    chip.props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    const tree = JSON.stringify(all.render("설명", { openDirection: "auto" }), (_, v) =>
      typeof v === "function" ? undefined : v,
    );
    assert.equal(tree.includes('"arrowPosition":"bottom"'), false);
    assert.equal(tree.includes('"arrowPosition":"left"'), true);
  } finally {
    all.restore();
  }
});

test("상세에서 위로 펼치면 Figma PDT-02·03처럼 목록은 칩과 8, ?는 첫 칩 바로 위, 말풍선은 ?와 10 떨어진다", async () => {
  const screenHeight = 812;
  const detail = loadWishLevel({}, screenHeight);
  // Figma PDT-03: 보이는 칩 위 468, 레벨 칩 3개 133 + 목록 위아래 여백 20.
  const chipTop = 468;
  const listHeight = 153;
  React.useRef = () => ({
    current: { measureInWindow: (callback) => callback(16, chipTop, 84, 32) },
  });
  try {
    const props = { openDirection: "up", selected: null };
    findChip(detail.render("설명", props)).props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    const all = (element) =>
      React.isValidElement(element)
        ? [element, ...React.Children.toArray(element.props.children).flatMap(all)]
        : [];
    const findList = (tree) => all(tree).find((node) => node.props?.children?.props?.onLayout);
    findList(detail.render("설명", props)).props.children.props.onLayout(listHeight);
    const nodes = all(detail.render("설명", props));
    const list = findList(detail.render("설명", props));
    assert.equal(
      screenHeight - list.props.style.bottom,
      470,
      "목록 여백 10을 빼면 마지막 레벨 칩 아래가 460(칩과 8)",
    );
    const hint = nodes.find((node) => node.props?.accessibilityLabel === "위시 레벨 설명");
    assert.equal(hint.props.style.top, 279);
    assert.equal(hint.props.style.left, 11);
    const bubble = nodes.find((node) => node.props?.children?.props?.arrowPosition === "bottom");
    assert.equal(screenHeight - bubble.props.style.bottom, 269);
    assert.equal(bubble.props.style.left, 16);
  } finally {
    detail.restore();
  }
});
