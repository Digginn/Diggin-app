/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

function nodes(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(nodes)];
}

test("폴더 관리와 추가 모드에서 소장템 선택을 각각 처리한다", async () => {
  const state = [];
  let cursor = 0;
  const completed = [];
  const component = { exports: {} };
  const mocks = {
    "react": {
      useRef: () => ({ current: null }),
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [
          state[index],
          (next) => {
            state[index] = typeof next === "function" ? next(state[index]) : next;
          },
        ];
      },
    },
    "react-native": {
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      Text: "Text",
      View: "View",
    },
    "@/components/BottomSheet": { BottomSheet: "BottomSheet" },
    "@/components/Button": { Button: "Button" },
    "@/components/modal": { ActionModal: "ActionModal" },
    "@/screens/folder/components/FolderNameModal": { FolderNameModal: "FolderNameModal" },
    "@/screens/folder/components/FolderToast": { FolderToast: "FolderToast" },
    "@/screens/folder/constants/folderMessages": { FOLDER_MESSAGES: {} },
  };
  runInNewContext(
    ts.transpileModule(
      readFileSync(
        path.join(__dirname, "../src/screens/item-detail/components/FolderManageSheet.tsx"),
        "utf8",
      ),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      },
    ).outputText,
    {
      module: component,
      exports: component.exports,
      require: (name) => mocks[name] ?? (name.startsWith("@/assets/") ? name : require(name)),
    },
  );
  let initialSelected = ["pants"];
  let mode = "manage";
  const folders = [
    { id: "owned", name: "나의 소장템", isOwnedItems: true },
    { id: "pants", name: "바지" },
  ];
  let save = (ids) => completed.push(Array.from(ids));
  const render = () => {
    cursor = 0;
    return component.exports.FolderManageSheet({
      folders,
      selectedFolderIds: initialSelected,
      mode,
      onComplete: save,
      onCreateFolder: async (name) => {
        const folder = { id: "new", name };
        folders.unshift(folder);
        return folder;
      },
      onClose() {},
    });
  };
  const row = (name) => nodes(render()).find((node) => node.props.accessibilityLabel === name);
  const modal = () => render().props.overlay.props;
  const finish = () =>
    nodes(render())
      .find((node) => node.type === "Button")
      .props.onPress();
  assert.equal(modal().visible, false);
  row("나의 소장템").props.onPress();
  assert.equal(modal().visible, true);
  assert.equal(completed.length, 0);
  modal().secondaryAction.onPress();
  finish();
  assert.deepEqual(completed.pop(), ["pants", "owned"]);
  row("나의 소장템").props.onPress();
  assert.equal(modal().visible, false, "선택 해제 시 모달 없음");
  row("나의 소장템").props.onPress();
  modal().onRequestClose();
  assert.equal(row("나의 소장템").props.accessibilityState.checked, false);
  assert.equal(row("바지").props.accessibilityState.checked, true);
  row("나의 소장템").props.onPress();
  modal().primaryAction.onPress();
  assert.equal(row("바지").props.accessibilityState.checked, false);
  finish();
  assert.deepEqual(completed.pop(), ["owned"]);

  // 담긴 일반 폴더가 없으면 뺄 폴더가 없으니 묻지 않는다.
  state.length = 0;
  initialSelected = [];
  row("나의 소장템").props.onPress();
  assert.equal(modal().visible, false);
  finish();
  assert.deepEqual(completed.pop(), ["owned"]);

  // ALL에서 폴더에 추가할 때는 선택할 폴더가 필요하며 기존 소속은 변경하지 않는다.
  state.length = 0;
  mode = "add-items";
  initialSelected = [];
  assert.equal(render().props.isScrimClosable, false);
  assert.equal(nodes(render()).find((node) => node.type === "Button").props.isDisabled, true);
  row("바지").props.onPress();
  row("나의 소장템").props.onPress();
  assert.equal(modal().visible, false);
  finish();
  assert.deepEqual(completed.pop(), ["pants", "owned"]);

  row("새 폴더 만들기").props.onPress();
  const createDialog = render().props.overlay.props;
  assert.equal(await createDialog.onSubmit("신발"), true);
  createDialog.onClose();
  assert.equal(row("신발").props.accessibilityState.checked, true);

  const originalSave = save;
  save = async () => {
    throw new Error("일시적인 저장 실패");
  };
  await finish();
  assert.equal(row("바지").props.accessibilityState.checked, true, "실패해도 선택은 유지된다");
  assert.equal(row("신발").props.accessibilityState.checked, true);
  save = originalSave;
  folders.splice(
    folders.findIndex((folder) => folder.id === "pants"),
    1,
  );
  await finish();
  assert.deepEqual(completed.pop(), ["owned", "new"], "삭제된 폴더는 재시도에서 제외된다");
});
