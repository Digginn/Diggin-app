/* global __dirname */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function load(path, mocks = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(join(__dirname, "..", path), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  runInNewContext(outputText, { exports, require: (name) => mocks[name] ?? require(name) });
  return exports;
}

const text = load("src/utils/text.ts");

function createTextLimitHarness() {
  const slots = [];
  const animations = [];
  let cursor = 0;
  const native = {
    Text: "Text",
    Platform: { OS: "android" },
    Easing: { bezier: (...points) => points },
    Animated: {
      View: "AnimatedView",
      Value: class {
        setValue() {}
      },
      timing: (_value, config) => config,
      sequence(steps) {
        const animation = {
          steps,
          start(complete) {
            this.complete = complete;
          },
          stop() {
            this.complete({ finished: false });
          },
        };
        animations.push(animation);
        return animation;
      },
    },
  };
  const react = {
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof initial === "function" ? initial() : initial;
      return [slots[slot], (value) => (slots[slot] = value)];
    },
    useRef(initial) {
      const slot = cursor++;
      return (slots[slot] ??= { current: initial });
    },
    useCallback: (callback) => callback,
    useEffect() {},
    useLayoutEffect: (callback) => callback(),
  };
  const { useTextLimit } = load("src/hooks/useTextLimit.ts", {
    react,
    "react-native": native,
    "@/utils/text": text,
  });
  const { TextLimitCounter } = load("src/components/TextLimitCounter.tsx", {
    "react-native": native,
  });
  return {
    animations,
    mocks: {
      "@/utils/text": text,
      "@/hooks/useTextLimit": {
        useTextLimit(...args) {
          cursor = 0;
          return useTextLimit(...args);
        },
      },
      "@/components/TextLimitCounter": { TextLimitCounter },
    },
    counter(tree) {
      if (!React.isValidElement(tree)) return undefined;
      if (tree.type === TextLimitCounter) {
        return TextLimitCounter(tree.props).props.children;
      }
      return React.Children.toArray(tree.props.children)
        .map((child) => this.counter(child))
        .find(Boolean);
    },
  };
}

module.exports = { createTextLimitHarness };
