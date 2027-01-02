/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function loadHook(load, toasts) {
  const state = [];
  const refs = [];
  let cursor = 0;
  let refCursor = 0;
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, "../src/hooks/useFilterAfterLoad.ts"), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    {
      module,
      exports: module.exports,
      require: (name) =>
        ({
          "react": {
            useState: (initial) => {
              const index = cursor++;
              if (!(index in state)) state[index] = initial;
              return [state[index], (next) => (state[index] = next)];
            },
            useRef: (initial) => {
              const index = refCursor++;
              if (!(index in refs)) refs[index] = { current: initial };
              return refs[index];
            },
            useCallback: (callback) => callback,
          },
          "@/constants/messages": { TOAST_MESSAGES: { SYS_001: "SYS_001" } },
          "@/hooks/useToast": { useToast: () => (message) => toasts.push(message) },
        })[name],
    },
  );
  return () => {
    cursor = 0;
    refCursor = 0;
    return module.exports.useFilterAfterLoad("latest", load);
  };
}

test("새 조건을 불러오지 못하면 조건을 바꾸지 않고 MSG-SYS-001만 띄운다(BUG-233, ALL-001)", async () => {
  const toasts = [];
  const render = loadHook(async () => {
    throw new Error("network_offline");
  }, toasts);
  await render()[1]("oldest");
  assert.equal(render()[0], "latest", "기존 목록과 정렬이 그대로 남는다");
  assert.deepEqual(toasts, ["SYS_001"]);
});

test("새 조건을 불러온 뒤에야 바꾸고, 연달아 바꾸면 마지막 요청만 반영한다", async () => {
  const toasts = [];
  const pending = {};
  const render = loadHook(
    (next) => new Promise((resolve, reject) => (pending[next] = { resolve, reject })),
    toasts,
  );
  const first = render()[1]("oldest");
  const second = render()[1]("latest-high");
  assert.equal(render()[0], "latest", "불러오는 동안에는 바꾸지 않는다");
  pending["latest-high"].resolve();
  await second;
  pending.oldest.reject(new Error("늦게 실패"));
  await first;
  assert.equal(render()[0], "latest-high");
  assert.deepEqual(toasts, [], "이미 지난 요청의 실패는 알리지 않는다");
});
