/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function load(file, mocks = {}) {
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

function nodes(element, type) {
  if (!React.isValidElement(element)) return [];
  return [
    ...(element.type === type ? [element] : []),
    ...React.Children.toArray(element.props.children).flatMap((child) => nodes(child, type)),
  ];
}

test("소장 카드는 썸네일만 흰색 40%로 덮고 배지·선택 체크·클릭을 유지한다", () => {
  const { Card } = load("../src/components/card/Card.tsx", {
    "react": { useState: () => [undefined, () => {}] },
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "expo-image": { Image: "Image" },
    "nativewind": { cssInterop: (component) => component },
    "@/components/FallbackImg": { FallbackImg: "FallbackImg" },
  });
  let presses = 0;
  const props = { name: "코트", price: 10, onPress: () => presses++, select: "selected" };
  const tree = Card({ ...props, isOwned: true });
  const dim = nodes(tree, "View").find((node) => node.props.className.includes("bg-gray-0/40"));
  assert.ok(dim.props.className.includes("aspect-square"));
  assert.equal(dim.props.pointerEvents, "none");
  assert.equal(nodes(tree, "@/assets/images/icon-basket-check-white.svg")[0].props.width, 12);
  assert.equal(nodes(tree, "@/assets/images/icon-select-check-on.svg").length, 1);
  assert.equal(tree.props.accessibilityLabel, "코트, 나의 소장템");
  tree.props.onPress();
  assert.equal(presses, 1);
  const onLongPress = () => {};
  assert.equal(Card({ ...props, onLongPress }).props.onLongPress, onLongPress);
  assert.equal(nodes(Card(props), "@/assets/images/icon-basket-check-white.svg").length, 0);
});

test("그리드는 소장 여부를 카드에 전달하고, 탭을 다시 누르면 맨 위로 올라가게 연결한다", () => {
  const scrollTargets = [];
  const { WishItemGrid } = load("../src/components/WishItemGrid.tsx", {
    "react": { ...React, useRef: (initial) => ({ current: initial }) },
    "react-native": { FlatList: "FlatList", View: "View" },
    "expo-router": { useScrollToTop: (ref) => scrollTargets.push(ref) },
    "@/components/card": { Card: "Card", CardSkeleton: "CardSkeleton" },
    "@/components/ProductImageFiller": { onVisibleItemsChanged: () => {} },
  });
  const item = { id: "owned", name: "코트", price: 1, isOwned: true };
  const longPressed = [];
  const tree = WishItemGrid({ items: [item], onItemLongPress: (item) => longPressed.push(item) });
  assert.equal(tree.props.renderItem({ item }).props.isOwned, true);
  tree.props.renderItem({ item }).props.onLongPress();
  assert.deepEqual(longPressed, [item]);
  assert.equal(scrollTargets.length, 1);
  assert.equal(tree.props.ref, scrollTargets[0], "목록에 붙인 ref로 맨 위로 올린다");
});

test("소장·해제할 때만 흰 배경이 Figma Ease out으로 움직이고, ? 표시가 늦게 바뀔 때는 움직이지 않는다", () => {
  const transition = (delay = 0) => ({
    duration: (duration) => ({ easing: (easing) => ({ delay, duration, easing }) }),
  });
  let shownOwned;
  const { OwnedToggle } = load("../src/screens/item-detail/components/OwnedToggle.tsx", {
    "react": { useState: () => [shownOwned, () => {}], useEffect: () => {} },
    "react-native": { View: "View", Pressable: "Pressable", Text: "Text" },
    "react-native-reanimated": {
      __esModule: true,
      default: { View: "AnimatedView" },
      LinearTransition: { ...transition(), delay: transition },
      FadeIn: { delay: transition },
      Easing: { bezier: (...points) => points },
    },
    "@/components/Tooltip": { Tooltip: "Tooltip" },
    "@/theme": { colors: { gray: { 0: "white" } } },
  });
  for (const hasHelp of [true, false]) {
    for (const isOwned of [true, false]) {
      // 직전에 그린 소장 상태와 다르면 소장·해제 중이다.
      shownOwned = !isOwned;
      const tree = OwnedToggle({ isOwned, hasHelp });
      const background = React.Children.toArray(tree.props.children)[0];
      assert.equal(background.type, "AnimatedView");
      assert.equal(background.props.style.backgroundColor, "white");
      assert.deepEqual(background.props.layout, {
        delay: isOwned ? 100 : 0,
        duration: 180,
        easing: [0, 0, 0.58, 1],
      });
      assert.equal(background.props.style.left, isOwned ? 0 : 8);
      assert.equal(nodes(tree, "Pressable").length, !isOwned && hasHelp ? 2 : 1);

      shownOwned = isOwned;
      const settled = React.Children.toArray(OwnedToggle({ isOwned, hasHelp }).props.children)[0];
      assert.equal(settled.props.layout, undefined, "? 표시 여부만 바뀌면 바로 그린다(BUG-273)");

      // 디자인 확정(BUG-221): ?가 있으면 바구니·?가 양옆 8까지 나눠 받아 80×48을 덮는다.
      // Android는 부모 밖 hitSlop을 받지 않아 터치 영역 안의 여백이어야 한다.
      const onToggle = () => {};
      const onOpenTooltip = () => {};
      const presses = nodes(
        OwnedToggle({ isOwned, hasHelp, onToggle, onOpenTooltip }),
        "Pressable",
      );
      const isHelpVisible = !isOwned && hasHelp;
      // 첫 말풍선 전후 동작은 화면이 정한다. 바구니는 늘 onToggle, ?는 말풍선 열기다.
      assert.equal(presses[0].props.onPress, onToggle);
      if (isHelpVisible) assert.equal(presses[1].props.onPress, onOpenTooltip);
      if (isHelpVisible) {
        assert.ok(presses[0].props.className.includes("pl-2"));
        assert.ok(presses[1].props.className.includes("pr-2"));
        assert.ok(presses.every((press) => press.props.hitSlop === undefined));
      }
    }
  }
});
