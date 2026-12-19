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
    ts.transpileModule(readFileSync(path.join(__dirname, file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (name) => mocks[name] ?? (name.startsWith("@/assets/") ? name : require(name)),
    },
  );
  return module.exports;
}

const nodes = (node) =>
  !React.isValidElement(node)
    ? []
    : [node, ...React.Children.toArray(node.props.children).flatMap(nodes)];

test("댓글 좋아요 0이면 숫자 없이 48 영역 가운데에 하트를 둔다(BUG-154)", () => {
  const { CommentLikeButton } = load("../src/components/CommentLikeButton.tsx", {
    "react": { useEffect: () => {}, useRef: (initial) => ({ current: initial }) },
    "react-native": { Pressable: "Pressable", Text: "Text", View: "View" },
    "react-native-reanimated": {
      __esModule: true,
      default: { View: "Animated.View" },
      cancelAnimation() {},
      Easing: { bezier: () => {} },
      interpolate: () => 0,
      useAnimatedStyle: () => ({}),
      useSharedValue: (value) => ({ value, set() {} }),
      withDelay: () => {},
      withSequence: () => {},
      withTiming: () => {},
    },
  });
  const render = (likeCount) => nodes(CommentLikeButton({ isLiked: false, likeCount }));

  const empty = render(0);
  // 좌우 16 + 하트 16 + 16 = 48. ⋮(48) 가운데와 같은 세로줄에 온다.
  assert.match(empty[0].props.className, /\bpx-4\b/);
  assert.equal(empty.filter((node) => node.type === "Text").length, 0);
  // 하트 애니메이션도 옮긴 하트 위치에서 시작한다.
  assert.equal(empty.find((node) => node.props.className?.includes("w-12")).props.style.left, 6);

  const counted = render(3);
  assert.match(counted[0].props.className, /\bpx-2\.5\b/);
  assert.equal(counted.find((node) => node.type === "Text").props.children, 3);
  assert.equal(counted.find((node) => node.props.className?.includes("w-12")).props.style.left, 0);
});
