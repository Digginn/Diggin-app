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
const messages = {};
runInNewContext(
  ts.transpileModule(readFileSync(join(__dirname, "../src/constants/messages.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
  { exports: messages },
);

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

function editor(initialMemo = "previous memo") {
  const client = new QueryClient();
  const memoKey = (viewer) => ["products", "memo", "1", viewer];
  client.setQueryData(memoKey("A"), initialMemo);
  const responses = { save: deferred(), delete: deferred() };
  const hooks = [];
  const effects = [];
  const toasts = [];
  const toastMessages = [];
  const routes = [];
  const router = { canGoBack: () => true, back: () => routes.push("back") };
  let cursor = 0;
  let deleteCalls = 0;
  let session = { viewer: "A", generation: 1 };
  let focused = true;

  function hook(initial) {
    return (hooks[cursor++] ??= initial());
  }

  function effect(setup, deps) {
    const slot = hook(() => ({}));
    if (slot.deps?.every((value, index) => Object.is(value, deps[index]))) return;
    effects.push(() => {
      slot.cleanup?.();
      slot.deps = deps;
      slot.cleanup = setup();
    });
  }
  const mocks = {
    "react": {
      useEffect: effect,
      useLayoutEffect: effect,
      useRef: (value) => hook(() => ({ current: value })),
      useState: (initial) => {
        const slot = hook(() => ({ value: typeof initial === "function" ? initial() : initial }));
        return [slot.value, (value) => (slot.value = value)];
      },
    },
    "@tanstack/react-query": { useQueryClient: () => client },
    "expo-router": { useNavigation: () => ({ isFocused: () => focused }), useRouter: () => router },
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
      deleteProductMemo: () => {
        deleteCalls += 1;
        return responses.delete.promise;
      },
    },
    "@/components/Button": { Button: "Button" },
    "@/components/modal": { ActionModal: "ActionModal" },
    "@/constants/messages": messages,
    "@/contexts/AuthContext": {
      useAuth: () => ({
        getSessionGeneration: (viewer) => (session.viewer === viewer ? session.generation : null),
      }),
    },
    "@/hooks/useTextLimit": {
      useTextLimit: (text) => ({ count: text.length, limitInput: (next) => next }),
    },
    "@/hooks/useToast": {
      useToast: () => (message, type) => {
        toasts.push(type);
        toastMessages.push(message);
      },
    },
    "@/theme": { colors: { gray: { 400: "#aaa" } } },
    "@/utils/text": { normalizeText: (text) => text },
    "./domain/productMemo": { PRODUCT_MEMO_LIMIT: 500 },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (name) => mocks[name] ?? (name === "react/jsx-runtime" ? require(name) : {}),
  });
  function render() {
    cursor = 0;
    const tree = exports.MemoEditor({ productId: "1", viewer: "A", initialMemo });
    effects.splice(0).forEach((run) => run());
    return tree;
  }
  const button = (label) => nodes(render(), "Button").find((node) => node.props.children === label);
  const deleteModal = () =>
    nodes(render(), "ActionModal").find((node) => node.props.title === "메모를 삭제하시겠습니까?")
      ?.props;
  return {
    client,
    memoKey,
    responses,
    toasts,
    toastMessages,
    routes,
    button,
    deleteModal,
    deleteCalls: () => deleteCalls,
    input: () => nodes(render(), "TextInput")[0].props,
    submit(action) {
      if (action === "save") button("저장").props.onPress();
      else {
        button("삭제").props.onPress();
        deleteModal().secondaryAction.onPress();
      }
    },
    unmount: () => hooks.forEach((slot) => slot.cleanup?.()),
    blur: () => (focused = false),
    switchAccount: (viewer) => {
      session = { viewer, generation: session.generation + 1 };
      client.clear();
    },
  };
}

const settle = () => new Promise(setImmediate);

test("deletion requires confirmation, and cancel keeps the draft without a request", () => {
  const screen = editor();
  screen.input().onChangeText("draft");
  screen.button("삭제").props.onPress();
  const modal = screen.deleteModal();
  assert.equal(modal.visible, true);
  assert.equal(modal.description, "삭제한 메모는 복구할 수 없습니다.");
  assert.equal(modal.secondaryAction.label, "삭제하기");
  assert.equal(modal.primaryAction.label, "취소");
  assert.equal(screen.deleteCalls(), 0);

  modal.primaryAction.onPress();
  assert.equal(screen.deleteModal().visible, false);
  assert.equal(screen.input().value, "draft");
  assert.equal(screen.deleteCalls(), 0);
  assert.deepEqual(screen.routes, []);
  assert.equal(editor(null).button("삭제"), undefined);
});

test("double confirmation sends one deletion and failure keeps the draft with PDT-015", async () => {
  const screen = editor();
  screen.input().onChangeText("draft");
  screen.button("삭제").props.onPress();
  const confirm = screen.deleteModal().secondaryAction.onPress;
  confirm();
  confirm();
  assert.equal(screen.deleteCalls(), 1);
  assert.equal(screen.deleteModal().visible, false);
  assert.equal(screen.input().editable, false);

  screen.responses.delete.reject(new Error("delete failed"));
  await settle();
  assert.equal(screen.input().value, "draft");
  assert.equal(screen.input().editable, true);
  assert.equal(screen.client.getQueryData(screen.memoKey("A")), "previous memo");
  assert.deepEqual(screen.toastMessages, [messages.TOAST_MESSAGES.PDT_015]);
  assert.deepEqual(screen.toasts, ["error"]);
  assert.deepEqual(screen.routes, []);
});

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
    if (action === "delete") {
      assert.deepEqual(screen.toastMessages, [messages.TOAST_MESSAGES.PDT_014]);
      assert.equal(screen.deleteModal().visible, false);
      assert.deepEqual(screen.routes, ["back"]);
    }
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
