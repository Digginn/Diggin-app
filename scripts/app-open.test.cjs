/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function setup() {
  const events = [];
  const timers = [];
  let listener;
  let now = 0;
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "../src/lib/appOpen.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      module,
      exports: module.exports,
      Date: { now: () => now },
      setTimeout: (callback) => timers.push(callback),
      require: (name) =>
        ({
          "react-native": {
            AppState: { addEventListener: (_, callback) => (listener = callback) },
          },
          "@/lib/analytics": { trackAppOpen: (properties) => events.push(properties) },
        })[name],
    },
  );
  const flush = () => timers.splice(0).forEach((callback) => callback());
  const at = (ms) => (now = ms);
  return { app: module.exports, events, flush, at, change: (state) => listener(state) };
}

test("app_open은 실행 시 cold, 5분 넘게 백그라운드에 있다 돌아오면 warm으로 한 번씩 보낸다(ISS-146)", () => {
  const { app, events, flush, at, change } = setup();
  app.startAppOpenTracking();
  app.startAppOpenTracking();
  app.noteAppOpenSource("push");
  flush();
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [{ launch_type: "cold", source: "push" }]);

  change("background");
  at(5 * 60 * 1000);
  change("active");
  flush();
  assert.equal(events.length, 1, "5분 이내 복귀는 보내지 않는다");

  change("background");
  at(5 * 60 * 1000 + 5 * 60 * 1000 + 1);
  change("inactive");
  change("active");
  app.noteAppOpenSource("share");
  flush();
  assert.deepEqual(JSON.parse(JSON.stringify(events[1])), { launch_type: "warm", source: "share" });

  // 실행 중에 누른 알림 표시가 다음 실행의 경로로 남지 않는다.
  app.noteAppOpenSource("push");
  change("background");
  at(20 * 60 * 1000);
  change("active");
  flush();
  assert.deepEqual(JSON.parse(JSON.stringify(events[2])), {
    launch_type: "warm",
    source: "direct",
  });
});
