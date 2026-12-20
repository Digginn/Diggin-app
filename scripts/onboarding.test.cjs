/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function loadLoginIntent() {
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "../src/lib/loginIntent.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    { module, exports: module.exports },
  );
  return module.exports;
}
const loginIntent = loadLoginIntent();

test("온보딩 일러스트는 Figma 타임라인·모션 줄이기·원본 에셋을 유지한다", () => {
  const file = "../src/screens/onboarding/components/OnboardingIllustration.tsx";
  const source = readFileSync(path.join(__dirname, file), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const componentModule = { exports: {} };
  const time = { value: 0 };
  const timings = [];
  const repeats = [];
  const styledAnimatedTargets = [];
  let isReducedMotion = false;
  let effect;
  let effectDependencies;
  let cancellations = 0;
  runInNewContext(
    compiled +
      "\nexports.AppCell=AppCell; exports.APP_ICONS=APP_ICONS; exports.PhoneIllustration=PhoneIllustration; exports.ItemTile=ItemTile; exports.ITEMS=ITEMS; exports.VoteResult=VoteResult; exports.FolderIllustration=FolderIllustration; exports.CsvIllustration=CsvIllustration;",
    {
      exports: componentModule.exports,
      module: componentModule,
      require: (name) => {
        if (name === "react")
          return {
            useEffect: (callback, dependencies) => {
              effect = callback;
              effectDependencies = dependencies;
            },
          };
        if (name === "react-native") return { Image: "Image", Text: "Text", View: "View" };
        if (name === "expo-linear-gradient") return { LinearGradient: "Gradient" };
        if (name === "expo-image") return { Image: "Image" };
        if (name === "nativewind") return { cssInterop: (component) => component };
        if (name === "react-native-reanimated")
          return {
            __esModule: true,
            default: {
              View: "Animated.View",
              Text: "Animated.Text",
              createAnimatedComponent: (component) => {
                styledAnimatedTargets.push(component);
                return `Animated.${component}`;
              },
            },
            Easing: { bezierFn: () => (value) => value, linear: (value) => value },
            useAnimatedStyle: (callback) => callback(),
            useSharedValue: () => time,
            useReducedMotion: () => isReducedMotion,
            withTiming: (to, options) => {
              timings.push({ to, options, from: time.value });
              return to;
            },
            withRepeat: (animation, count, reverse) => {
              repeats.push({ count, reverse });
              return animation;
            },
            cancelAnimation: () => {
              cancellations++;
            },
          };
        if (name === "@/assets/images/my")
          return { IconMySupport: "SupportSvg", IconMyChevron: "ChevronSvg" };
        if (name.startsWith("@/assets/")) {
          assert.ok(readFileSync(path.join(__dirname, "..", name.slice(2))).length > 0);
          return name.endsWith(".svg") ? { default: () => React.createElement("Svg") } : name;
        }
        if (name === "@/lib/loginIntent") return loginIntent;
        return require(name);
      },
    },
  );
  const { OnboardingIllustration, AppCell, ItemTile, ITEMS, VoteResult, FolderIllustration } =
    componentModule.exports;
  const initial = OnboardingIllustration({ page: 0 });
  assert.deepEqual(
    styledAnimatedTargets,
    ["View", "Text"],
    "기본 뷰의 NativeWind 스타일을 처리한 뒤 애니메이션으로 감싸야 실기기 배치가 유지된다.",
  );
  assert.ok(initial.props.className.includes("h-[396px]"));
  assert.ok(initial.props.className.includes("rounded-3xl"));
  assert.equal(
    initial.props.className.includes("bg-gray-100"),
    false,
    "스와이프하는 일러스트에 회색 배경을 포함하지 않는다",
  );
  const { APP_ICONS, PhoneIllustration } = componentModule.exports;
  assert.equal(APP_ICONS.length, 9, "최신 목업은 중복 없는 3×3 앱 아이콘이다");
  assert.equal(new Set(APP_ICONS).size, 9);
  const phone = PhoneIllustration({ time });
  assert.ok(phone.props.className.includes("left-[13px]"));
  assert.equal(phone.props.style?.transform, undefined, "목업을 비트맵 크기보다 확대하지 않는다");
  assert.ok(phone.props.className.includes("w-[270px]"));
  assert.ok(phone.props.className.includes("h-[600px]"));
  const cleanup = effect();
  assert.equal(timings[0].options.duration, 3600);
  assert.equal(repeats[0].count, -1);
  assert.equal(repeats[0].reverse, false);
  cleanup();
  assert.equal(cancellations, 1);
  time.value = 0;
  let cell = React.Children.toArray(AppCell({ index: 0, time }).props.children);
  assert.equal(cell[0].props.style.opacity, 0);
  assert.equal(cell[0].props.style.transform[0].scale, 0.4);
  time.value = 500;
  cell = React.Children.toArray(AppCell({ index: 0, time }).props.children);
  assert.equal(cell[0].props.style.opacity, 1);
  assert.equal(cell[0].props.style.transform[0].scale, 1);
  const svg = cell[0].props.children.props.children;
  assert.equal(
    svg.props.width,
    82.5,
    "SVG는 최종 표시 크기로 렌더링한 뒤 축소 애니메이션만 적용한다",
  );
  assert.equal(svg.props.height, 82.5);
  for (const item of ITEMS) {
    time.value = item.delay;
    const tile = ItemTile({ item, time });
    assert.equal(tile.props.style[1].transform[0].translateY, -150);
    time.value = item.delay + 600;
    assert.equal(Math.abs(ItemTile({ item, time }).props.style[1].transform[0].translateY), 0);
  }
  time.value = 1400;
  assert.equal(FolderIllustration({ time }).props.style.transform[0].scaleX, 1.04);
  time.value = 1650;
  assert.equal(FolderIllustration({ time }).props.style.transform[0].scaleX, 1);
  for (const [isBuy, width] of [
    [true, 216],
    [false, 96],
  ]) {
    time.value = 2000;
    const children = React.Children.toArray(VoteResult({ isBuy, time }).props.children);
    assert.equal(children[0].props.style.width, width);
    time.value = 1050;
    assert.equal(
      React.Children.toArray(VoteResult({ isBuy, time }).props.children)[0].props.style.width,
      1,
    );
  }
  isReducedMotion = true;
  OnboardingIllustration({ page: 2 });
  effect();
  assert.equal(time.value, 3600);
  assert.equal(timings.length, 1, "모션 줄이기에서는 반복 애니메이션을 시작하지 않는다.");
  OnboardingIllustration({ page: 3 });
  effect();
  assert.equal(
    time.value,
    1700,
    "CSV 장은 모션 줄이기에서 파일과 앱 아이콘이 보이는 상태로 유지한다.",
  );
  const csv = () =>
    React.Children.toArray(componentModule.exports.CsvIllustration({ time }).props.children);
  assert.equal(csv()[0].props.style[1].opacity, 1);
  assert.equal(csv()[2].props.style[1].opacity, 1);
  time.value = 2680;
  assert.equal(csv()[0].props.style[1].opacity, 0);
  assert.equal(csv()[0].props.style[1].transform[2].scale, 0.12);
  time.value = 4750;
  assert.equal(csv()[1].props.style.opacity, 1);
  isReducedMotion = false;
  OnboardingIllustration({ page: 3 });
  effect();
  assert.equal(timings.at(-1).options.duration, 4750);
  const startedTimelines = timings.length;
  OnboardingIllustration({ page: 0, isActive: false });
  effect();
  const inactiveDependencies = effectDependencies;
  assert.equal(
    timings.length,
    startedTimelines,
    "비활성 페이지에서는 반복 타임라인을 시작하지 않는다",
  );
  time.value = 1800;
  OnboardingIllustration({ page: 0, isActive: true });
  const replayCleanup = effect();
  assert.ok(
    effectDependencies.some((value, index) => value !== inactiveDependencies[index]),
    "페이지 선택 상태가 바뀌면 재생 효과를 다시 실행한다",
  );
  assert.equal(timings.at(-1).from, 0, "페이지 재진입 시 중간 프레임 대신 처음부터 재생한다");
  replayCleanup();
  OnboardingIllustration({ page: 0, isActive: false });
  effect();
  time.value = 2400;
  OnboardingIllustration({ page: 0, isActive: true });
  effect();
  assert.equal(timings.at(-1).from, 0, "여러 번 돌아와도 매번 처음부터 재생한다");
});

test("공통 캐러셀이 Figma의 296px 간격으로 스와이프·점 선택·접근성 이동을 처리한다", () => {
  let activeIndex = 0;
  const scrollCalls = [];
  const pageChanges = [];
  const source = readFileSync(
    path.join(__dirname, "../src/components/carousel/SwipeCarousel.tsx"),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const componentModule = { exports: {} };
  runInNewContext(compiled, {
    exports: componentModule.exports,
    module: componentModule,
    require: (name) => {
      if (name === "react") {
        return {
          Children: React.Children,
          isValidElement: React.isValidElement,
          useState: (initial) =>
            initial === false ? [false, () => {}] : [activeIndex, (index) => (activeIndex = index)],
          useCallback: (callback) => callback,
          useEffect: () => {},
          useRef: (initial) => ({
            current:
              initial === null ? { scrollTo: (options) => scrollCalls.push(options) } : initial,
          }),
        };
      }
      if (name === "react-native") {
        return {
          Pressable: "Pressable",
          ScrollView: "ScrollView",
          Text: "Text",
          View: "View",
        };
      }
      if (name === "react-native-reanimated") return { useReducedMotion: () => false };
      if (name === "./BtnCarousel") return { BtnCarousel: "BtnCarousel" };
      if (name === "@/lib/loginIntent") return loginIntent;
      return require(name);
    },
  });
  function render() {
    const root = componentModule.exports.SwipeCarousel({
      children: ["1", "2", "3", "4"].map((key) => React.createElement("CardCarousel", { key })),
      accessibilityLabel: "서비스 소개",
      onPageChange: (index) => pageChanges.push(index),
    });
    const [scroll, indicators] = React.Children.toArray(root.props.children);
    return { root, scroll, dots: React.Children.toArray(indicators.props.children) };
  }
  let tree = render();
  assert.ok(tree.root.props.className.includes("w-[295px]"));
  assert.ok(tree.root.props.className.includes("h-[600px]"));
  assert.ok(
    React.Children.toArray(tree.root.props.children)[1].props.className.includes("top-[561px]"),
  );
  assert.equal(Array.from(tree.scroll.props.snapToOffsets).join(","), "0,296,592,888");
  assert.equal(React.Children.count(tree.scroll.props.children), 4);
  assert.equal(tree.dots.length, 4);
  assert.equal(tree.dots[0].props.isActive, true);
  assert.equal(typeof tree.scroll.props.onScroll, "function");
  assert.equal(tree.scroll.props.scrollEventThrottle, 16);
  tree.scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 180 } } });
  assert.equal(pageChanges.at(-1), 1, "스와이프가 끝나기 전에 실제 위치로 페이지를 갱신한다");
  tree = render();
  assert.equal(tree.dots[1].props.isActive, true);
  tree.scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 888 } } });
  tree = render();
  assert.equal(tree.dots[3].props.isActive, true);
  tree.scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 0 } } });
  tree = render();
  assert.equal(tree.dots[0].props.isActive, true, "빠른 역방향 이동도 종료 이벤트 없이 반영한다");
  tree.scroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 296 } } });
  assert.equal(pageChanges.at(-1), 1);
  tree = render();
  assert.equal(tree.dots[1].props.isActive, true);
  tree.dots[2].props.onPress();
  assert.equal(activeIndex, 1, "점 선택도 화면이 이동하기 전에 다음 장으로 바꾸지 않는다");
  assert.equal(scrollCalls.at(-1).x, 592);
  tree.scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 592 } } });
  assert.equal(pageChanges.at(-1), 2);
  tree = render();
  tree.scroll.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  tree.scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 888 } } });
  assert.equal(activeIndex, 3);
  tree = render();
  assert.equal(tree.dots[3].props.isActive, true);
  tree.scroll.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  assert.equal(activeIndex, 3);
  tree.scroll.props.onAccessibilityAction({ nativeEvent: { actionName: "decrement" } });
  tree.scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 592 } } });
  assert.equal(activeIndex, 2);
  tree = render();
  tree.scroll.props.onLayout();
  assert.equal(scrollCalls.at(-1).x, 592);
  tree.scroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: -296 } } });
  assert.equal(activeIndex, 0);
  tree.scroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 9999 } } });
  assert.equal(activeIndex, 3);
  assert.equal(componentModule.exports.SwipeCarousel({ children: null }), null);
});

function carouselHarness() {
  const source = readFileSync(
    path.join(__dirname, "../src/components/carousel/SwipeCarousel.tsx"),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const componentModule = { exports: {} };
  const state = [0, false];
  const timers = new Map();
  const scrollCalls = [];
  const refs = [];
  let hookIndex = 0;
  let refIndex = 0;
  let effect;
  let cleanup;
  let isReducedMotion = false;
  runInNewContext(compiled, {
    exports: componentModule.exports,
    module: componentModule,
    setTimeout: (callback, delay) => {
      const timer = { callback, delay };
      timers.set(timer, timer);
      return timer;
    },
    clearTimeout: (timer) => timers.delete(timer),
    require: (name) => {
      if (name === "react")
        return {
          Children: React.Children,
          isValidElement: React.isValidElement,
          useCallback: (callback) => callback,
          useEffect: (callback) => {
            effect = callback;
          },
          useRef: (initial) => {
            const slot = refIndex++;
            refs[slot] ??= {
              current:
                initial === null ? { scrollTo: (options) => scrollCalls.push(options) } : initial,
            };
            return refs[slot];
          },
          useState: () => {
            const slot = hookIndex++;
            return [
              state[slot],
              (value) => {
                state[slot] = value;
              },
            ];
          },
        };
      if (name === "react-native") return { View: "View", ScrollView: "ScrollView" };
      if (name === "react-native-reanimated") return { useReducedMotion: () => isReducedMotion };
      if (name === "./BtnCarousel") return { BtnCarousel: "BtnCarousel" };
      if (name === "@/lib/loginIntent") return loginIntent;
      return require(name);
    },
  });
  function render(autoAdvanceDelays = [3000, 3000]) {
    cleanup?.();
    hookIndex = 0;
    refIndex = 0;
    const root = componentModule.exports.SwipeCarousel({
      children: ["1", "2", "3"].map((key) => React.createElement("CardCarousel", { key })),
      autoAdvanceDelays,
    });
    cleanup = effect();
    const [scroll, indicators] = React.Children.toArray(root.props.children);
    return { scroll, dots: React.Children.toArray(indicators.props.children) };
  }
  return {
    render,
    state,
    timers,
    scrollCalls,
    setReducedMotion: (value) => {
      isReducedMotion = value;
    },
    unmount: () => cleanup?.(),
  };
}

test("자동 전환은 3초 뒤 시작하고 마지막·모션 줄이기·언마운트에서 멈춘다", () => {
  const { render, state, timers, scrollCalls, setReducedMotion, unmount } = carouselHarness();
  render();
  assert.equal(timers.values().next().value.delay, 3000);
  timers.values().next().value.callback();
  assert.equal(state[0], 0, "자동 이동도 실제 스크롤 위치를 기다린다");
  render().scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 296 } } });
  assert.equal(state[0], 1);
  assert.equal(scrollCalls.at(-1).x, 296);
  render();
  assert.equal(timers.values().next().value.delay, 3000);
  timers.values().next().value.callback();
  render().scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 592 } } });
  assert.equal(state[0], 2);
  assert.equal(scrollCalls.at(-1).x, 592);
  render();
  assert.equal(timers.size, 0);

  state[0] = 0;
  render().scroll.props.onMomentumScrollBegin();
  render();
  assert.equal(timers.size, 0);
  render().scroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 296 } } });
  render();
  assert.equal(
    timers.values().next().value.delay,
    3000,
    "자동 스크롤의 관성 이벤트는 수동 탐색으로 오인하지 않는다",
  );

  setReducedMotion(true);
  render();
  assert.equal(timers.size, 0);
  setReducedMotion(false);
  render([]);
  assert.equal(timers.size, 0);
  render();
  unmount();
  assert.equal(timers.size, 0);
});

test("스와이프·점 선택·접근성 이동 이후에는 자동 전환이 다시 시작되지 않는다", () => {
  for (const action of ["swipe", "dot", "current-dot", "accessibility"]) {
    const { render, timers, scrollCalls } = carouselHarness();
    const tree = render();
    const pendingTimer = timers.values().next().value;
    if (action === "swipe") tree.scroll.props.onScrollBeginDrag();
    else if (action === "accessibility")
      tree.scroll.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
    else tree.dots[action === "dot" ? 1 : 0].props.onPress();
    assert.equal(timers.size, 0, `${action}: 사용자 입력 즉시 예약된 자동 이동을 취소한다`);
    const manualCalls = scrollCalls.length;
    pendingTimer.callback();
    assert.equal(scrollCalls.length, manualCalls, "이미 큐에 들어간 자동 이동 콜백도 무시한다");
    render().scroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 296 } } });
    render();
    assert.equal(timers.size, 0, `${action}: 다른 페이지로 이동해도 자동 넘김이 재개되지 않는다`);
    render().dots[0].props.onPress();
    render().scroll.props.onScroll({ nativeEvent: { contentOffset: { x: 0 } } });
    render();
    assert.equal(timers.size, 0, "이전 페이지로 돌아와도 직접 읽을 수 있게 유지한다");
  }
});

test("카드 문구·이미지를 사용처에서 받고, 페이지 버튼의 터치 영역은 겹치지 않는다", () => {
  function load(name) {
    const source = readFileSync(
      path.join(__dirname, `../src/components/carousel/${name}.tsx`),
      "utf8",
    );
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const componentModule = { exports: {} };
    runInNewContext(compiled, {
      exports: componentModule.exports,
      module: componentModule,
      require: (moduleName) => {
        if (moduleName === "react-native")
          return { View: "View", Text: "Text", Pressable: "Pressable" };
        if (moduleName.endsWith(".svg")) return { default: moduleName };
        return require(moduleName);
      },
    });
    return componentModule.exports;
  }
  const { CardCarousel, EmptyCarousel } = load("CardCarousel");
  const image = React.createElement("Image");
  const props = { mainCopy: "제목", subCopy: "설명", children: image };
  const card = CardCarousel(props);
  assert.ok(card.props.className.includes("w-[296px]"));
  assert.ok(card.props.className.includes("h-[600px]"));
  const content = EmptyCarousel(card.props.children.props);
  const [imageSlot, textWrap] = React.Children.toArray(content.props.children);
  assert.ok(imageSlot.props.className.includes("h-[396px]"));
  assert.equal(imageSlot.props.children, image);
  const copy = React.Children.toArray(textWrap.props.children);
  assert.equal(copy[0].props.children, props.mainCopy);
  assert.equal(copy[1].props.children, props.subCopy);
  const { BtnCarousel } = load("BtnCarousel");
  const onPress = () => {};
  const dot = BtnCarousel({ isActive: true, onPress, accessibilityLabel: "1페이지" });
  assert.equal(dot.props.onPress, onPress);
  assert.equal(dot.props.accessibilityState.selected, true);
  assert.equal(dot.props.hitSlop, undefined);
  assert.ok(dot.props.className.includes("h-12 w-4"));
});

test("마지막 온보딩 장에만 시작하기 버튼을 표시하고 로그인으로 이동한다", () => {
  let activeIndex = 0;
  const routes = [];
  let completions = 0;
  const source = readFileSync(
    path.join(__dirname, "../src/screens/onboarding/OnboardingScreen.tsx"),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const componentModule = { exports: {} };
  runInNewContext(compiled, {
    exports: componentModule.exports,
    module: componentModule,
    require: (name) => {
      if (name === "react")
        return { useState: () => [activeIndex, (index) => (activeIndex = index)] };
      if (name === "expo-router")
        return { useRouter: () => ({ replace: (route) => routes.push(route) }) };
      if (name === "expo-status-bar") return { StatusBar: "StatusBar" };
      if (name === "react-native-safe-area-context")
        return { useSafeAreaInsets: () => ({ top: 50, bottom: 34 }) };
      if (name === "react-native")
        return {
          ScrollView: "ScrollView",
          View: "View",
          useWindowDimensions: () => ({ height: 812 }),
        };
      if (name === "@/components/Button") return { Button: "Button" };
      if (name === "@/components/carousel")
        return { CardCarousel: "CardCarousel", SwipeCarousel: "SwipeCarousel" };
      if (name === "@/theme") return { baseFrame: { height: 812 } };
      if (name === "./components/OnboardingIllustration")
        return { OnboardingIllustration: "OnboardingIllustration" };
      if (name === "@/lib/loginIntent") return loginIntent;
      if (name === "./hooks/useOnboardingCompleted")
        return { completeOnboarding: () => completions++ };
      return require(name);
    },
  });

  function render() {
    const root = componentModule.exports.OnboardingScreen();
    const scroll = React.Children.toArray(root.props.children)[1];
    return React.Children.toArray(scroll.props.children);
  }

  const firstPage = render();
  assert.equal(firstPage.length, 1);
  const [background, carousel] = React.Children.toArray(firstPage[0].props.children);
  assert.equal(background.type, "View", "배경은 가로 스크롤의 바깥 형제에 고정한다");
  assert.equal(background.props.pointerEvents, "none", "고정 배경은 스와이프 터치를 막지 않는다");
  for (const className of [
    "absolute",
    "top-0",
    "h-[396px]",
    "w-[295px]",
    "rounded-3xl",
    "bg-gray-100",
  ])
    assert.ok(background.props.className.includes(className));
  assert.equal(carousel.type, "SwipeCarousel");
  assert.equal(Array.from(carousel.props.autoAdvanceDelays).join(","), "3000,3000,3000");
  const cards = React.Children.toArray(carousel.props.children);
  assert.equal(cards.length, 4);
  assert.equal(cards[3].props.mainCopy, "기존에 모아둔 아이템,\n그대로 옮겨 오세요.");
  assert.equal(carousel.props.media, undefined);
  for (const [index, card] of cards.entries()) {
    assert.equal(card.props.children.type, "OnboardingIllustration");
    assert.equal(card.props.children.props.isActive, index === 0);
    assert.equal(
      card.props.children.props.page,
      index,
      "이미지는 해당 문구와 같은 슬라이드 안에 둔다",
    );
  }
  carousel.props.onPageChange(2);
  assert.equal(render().length, 1, "세 번째 장에는 시작하기 버튼이 없다.");
  const thirdCarousel = React.Children.toArray(render()[0].props.children)[1];
  assert.deepEqual(
    React.Children.toArray(thirdCarousel.props.children).map(
      (card) => card.props.children.props.isActive,
    ),
    [false, false, true, false],
  );
  carousel.props.onPageChange(3);
  const lastPage = render();
  assert.equal(lastPage.length, 2);
  const lastCarousel = React.Children.toArray(lastPage[0].props.children)[1];
  assert.equal(React.Children.toArray(lastCarousel.props.children)[3].props.children.props.page, 3);
  const button = lastPage[1].props.children;
  assert.equal(button.props.children, "시작하기");
  button.props.onPress();
  assert.equal(routes.at(-1), "/login");
  assert.equal(completions, 1, "시작하기를 누르면 이 기기에서 캐러셀을 마친 것으로 남긴다");
});

test("캐러셀을 마친 기기는 로그아웃 상태여도 온보딩 대신 로그인으로 보낸다(BUG-171)", async () => {
  const storage = new Map();
  const hooks = { states: [], cursor: 0, effects: [] };
  const react = {
    useState: (initial) => {
      const index = hooks.cursor++;
      if (!(index in hooks.states)) hooks.states[index] = initial;
      return [hooks.states[index], (next) => (hooks.states[index] = next)];
    },
    useEffect: (effect) => hooks.effects.push(effect),
  };
  const loadModule = (file, mocks) => {
    const module = { exports: {} };
    runInNewContext(
      ts.transpileModule(readFileSync(path.join(__dirname, file), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      }).outputText,
      { module, exports: module.exports, require: (name) => mocks[name] ?? require(name) },
    );
    return module.exports;
  };
  const completion = () =>
    loadModule("../src/screens/onboarding/hooks/useOnboardingCompleted.ts", {
      "react": react,
      "@react-native-async-storage/async-storage": {
        getItem: async (key) => storage.get(key) ?? null,
        setItem: async (key, value) => void storage.set(key, value),
      },
    });
  const route = (hook) =>
    loadModule("../src/app/index.tsx", {
      "react": react,
      "expo-router": { Redirect: "Redirect" },
      "@/contexts/AuthContext": { useAuth: () => ({ session: null }) },
      "@/screens/onboarding/hooks/useOnboardingCompleted": hook,
      "@/screens/onboarding/OnboardingScreen": { OnboardingScreen: "OnboardingScreen" },
    }).default;
  const render = async (hook) => {
    hooks.cursor = 0;
    hooks.effects = [];
    const first = route(hook)();
    for (const effect of hooks.effects) effect();
    await new Promise((resolve) => setImmediate(resolve));
    hooks.cursor = 0;
    return [first, route(hook)()];
  };

  // 처음 실행한 기기는 읽는 동안 아무것도 그리지 않고 캐러셀을 보여 준다.
  let hook = completion();
  const [loading, fresh] = await render(hook);
  assert.equal(loading, null);
  assert.equal(fresh.type, "OnboardingScreen");

  hook.completeOnboarding();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(storage.get("onboarding-completed"), "true");

  // 앱을 다시 실행해 로그아웃 상태로 시작해도 저장된 기록으로 로그인 화면에 간다.
  hooks.states = [];
  hook = completion();
  const [, returning] = await render(hook);
  assert.equal(returning.type, "Redirect");
  assert.equal(returning.props.href, "/login");
});

test("둘러보기 안내와 가입 완료 화면은 같은 아트워크를 쓰고 각 버튼이 올바르게 이동한다", () => {
  const routes = [];
  const browsingModes = [];
  const source = readFileSync(
    path.join(__dirname, "../src/screens/onboarding/OnboardingFinishScreen.tsx"),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const componentModule = { exports: {} };
  runInNewContext(compiled, {
    exports: componentModule.exports,
    module: componentModule,
    require: (name) => {
      if (name === "expo-router")
        return { useRouter: () => ({ replace: (route) => routes.push(route) }) };
      if (name === "@/contexts/BrowsingModeContext")
        return {
          useBrowsingMode: () => ({ setIsGuest: (isGuest) => browsingModes.push(isGuest) }),
        };
      if (name === "expo-status-bar") return { StatusBar: "StatusBar" };
      if (name === "react-native-safe-area-context")
        return { useSafeAreaInsets: () => ({ top: 50, bottom: 34 }) };
      if (name === "react-native")
        return {
          Image: "Image",
          Pressable: "Pressable",
          ScrollView: "ScrollView",
          Text: "Text",
          View: "View",
          useWindowDimensions: () => ({ height: 812 }),
        };
      if (name === "@/components/Button") return { Button: "Button" };
      if (name === "@/lib/loginIntent") return loginIntent;
      return require(name);
    },
  });
  const { OnboardingFinishScreen } = componentModule.exports;
  function descendants(root) {
    const result = [];
    function visit(node) {
      if (!React.isValidElement(node)) return;
      result.push(node);
      React.Children.forEach(node.props.children, visit);
    }
    visit(root);
    return result;
  }

  const guest = descendants(OnboardingFinishScreen({ mode: "guest" }));
  assert.ok(
    guest.some(
      (node) => node.type === "Text" && node.props.children === "마음껏 Diggin을\n둘러보세요.",
    ),
  );
  const guestButton = guest.find((node) => node.type === "Button");
  assert.equal(guestButton.props.children, "둘러보기");
  guestButton.props.onPress();
  assert.equal(browsingModes.at(-1), true);
  assert.equal(routes.at(-1), "/(tabs)/all");
  guest.find((node) => node.type === "Pressable").props.onPress();
  assert.equal(routes.at(-1), "/login");

  const complete = descendants(OnboardingFinishScreen({ mode: "signed-up" }));
  assert.ok(
    complete.some(
      (node) =>
        node.type === "Text" && node.props.children === "Diggin을 사용할\n준비가 완료되었어요.",
    ),
  );
  assert.equal(complete.find((node) => node.type === "Button").props.children, "시작하기");
  complete.find((node) => node.type === "Button").props.onPress();
  assert.equal(browsingModes.at(-1), false);
  assert.equal(complete.filter((node) => node.type === "Pressable").length, 0);
  complete.find((node) => node.type === "Button").props.onPress();
  assert.equal(routes.at(-1), "/(tabs)/all");
});
