/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { QueryClient } = require("@tanstack/react-query");
const React = require("react");
const ts = require("typescript");

const source = readFileSync(
  join(__dirname, "../src/screens/item-detail/ItemMemoScreen.tsx"),
  "utf8",
);
const { outputText } = ts.transpileModule(source + "\nexport { MemoEditor };", {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function nodes(node, type) {
  if (!React.isValidElement(node)) return [];
  return [
    ...(node.type === type ? [node] : []),
    ...React.Children.toArray(node.props.children).flatMap((child) => nodes(child, type)),
  ];
}

function editor() {
  const client = new QueryClient();
  const memoKey = (viewer) => ["products", "memo", "1", viewer];
  client.setQueryData(memoKey("A"), "previous memo");
  const responses = { save: deferred(), delete: deferred() };
  const cleanups = [];
  const toasts = [];
  let session = { viewer: "A", generation: 1 };
  let focused = true;
  function effect(setup) {
    const cleanup = setup();
    if (cleanup) cleanups.push(cleanup);
  }
  const mocks = {
    "react": {
      useEffect: effect,
      useLayoutEffect: effect,
      useRef: (value) => ({ current: value }),
      useState: (value) => [typeof value === "function" ? value() : value, () => {}],
    },
    "@tanstack/react-query": { useQueryClient: () => client },
    "expo-router": { useNavigation: () => ({ isFocused: () => focused }), useRouter: () => ({}) },
    "expo-router/react-navigation": { usePreventRemove: () => {} },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
    "react-native": {
      Animated: {
        Value: class {
          setValue() {}
          stopAnimation() {}
        },
      },
      Keyboard: { addListener: () => ({ remove() {} }), dismiss() {}, isVisible: () => false },
      KeyboardAvoidingView: "KeyboardAvoidingView",
      Platform: { OS: "android" },
      TextInput: "TextInput",
      View: "View",
    },
    "@/api/products": {
      productKeys: {
        memo: (id, viewer) => {
          assert.equal(id, "1");
          assert.equal(viewer, "A");
          return memoKey(viewer);
        },
      },
      saveProductMemo: () => responses.save.promise,
      deleteProductMemo: () => responses.delete.promise,
    },
    "@/components/Button": { Button: "Button" },
    "@/constants/messages": { TOAST_MESSAGES: {} },
    "@/contexts/AuthContext": {
      useAuth: () => ({
        getSessionGeneration: (viewer) => (session.viewer === viewer ? session.generation : null),
      }),
    },
    "@/hooks/useTextLimit": { useTextLimit: (text) => ({ count: text.length }) },
    "@/hooks/useToast": { useToast: () => (_message, type) => toasts.push(type) },
    "@/theme": { colors: { gray: { 400: "#aaa" } } },
    "@/utils/text": { normalizeText: (text) => text },
    "./domain/productMemo": { PRODUCT_MEMO_LIMIT: 500 },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (name) => mocks[name] ?? (name === "react/jsx-runtime" ? require(name) : {}),
  });
  const tree = exports.MemoEditor({ productId: "1", viewer: "A", initialMemo: "previous memo" });
  const [removeButton, saveButton] = nodes(tree, "Button");
  return {
    client,
    memoKey,
    responses,
    toasts,
    submit: (action) => (action === "save" ? saveButton : removeButton).props.onPress(),
    unmount: () => cleanups.forEach((cleanup) => cleanup()),
    blur: () => (focused = false),
    switchAccount: (viewer) => {
      session = { viewer, generation: session.generation + 1 };
      client.clear();
    },
  };
}

const settle = () => new Promise(setImmediate);
for (const action of ["save", "delete"]) {
  test(`${action} publishes the result only to the active account's memo cache`, async () => {
    const screen = editor();
    screen.submit(action);
    const result = action === "save" ? "updated memo" : null;
    screen.responses[action].resolve(result);
    await settle();
    assert.equal(screen.client.getQueryData(screen.memoKey("A")), result);
    assert.equal(screen.client.getQueryData(screen.memoKey("B")), undefined);
    assert.deepEqual(screen.toasts, ["success"]);
  });

  test(`${action} does not repopulate old cache or show a toast after unmount and sign-out`, async () => {
    const screen = editor();
    screen.submit(action);
    screen.switchAccount(null);
    screen.unmount();
    screen.responses[action].resolve(action === "save" ? "late memo" : null);
    await settle();
    assert.equal(screen.client.getQueryState(screen.memoKey("A")), undefined);
    assert.deepEqual(screen.toasts, []);
  });

  test(`${action} does not show a stale error after switching accounts`, async () => {
    const screen = editor();
    screen.submit(action);
    screen.switchAccount("B");
    screen.responses[action].reject(new Error("late error"));
    await settle();
    assert.deepEqual(screen.toasts, []);
  });
}

test("a session switch during query cancellation cannot repopulate cache, even for the same user", async () => {
  const screen = editor();
  const cancel = deferred();
  let cancelCalled = false;
  screen.client.cancelQueries = () => {
    cancelCalled = true;
    return cancel.promise;
  };
  screen.submit("save");
  screen.responses.save.resolve("late memo");
  await settle();
  assert.equal(cancelCalled, true);
  screen.switchAccount(null);
  screen.switchAccount("A");
  cancel.resolve();
  await settle();
  assert.equal(screen.client.getQueryState(screen.memoKey("A")), undefined);
  assert.deepEqual(screen.toasts, []);
});

for (const leave of ["blur", "unmount"]) {
  test(`leaving the memo screen (${leave}) skips mutation side effects for the same account`, async () => {
    const screen = editor();
    screen.submit("save");
    screen[leave]();
    screen.responses.save.resolve("late memo");
    await settle();
    assert.equal(screen.client.getQueryData(screen.memoKey("A")), "previous memo");
    assert.deepEqual(screen.toasts, []);
  });
}
