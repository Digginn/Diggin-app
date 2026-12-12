/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function setup(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const events = [];
  let listener;
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(readFileSync(path.join(__dirname, "../src/lib/appOpen.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      module,
      exports: module.exports,
      Date,
      setTimeout,
      clearTimeout,
      require: (name) =>
        ({
          "react-native": {
            AppState: { addEventListener: (_, callback) => (listener = callback) },
          },
          "@/lib/analytics": { trackAppOpen: (properties) => events.push(properties) },
        })[name],
    },
  );
  return { app: module.exports, events, change: (state) => listener(state) };
}

test("app_open은 실행 시 cold, 5분 넘게 백그라운드에 있다 돌아오면 warm으로 한 번씩 보낸다(ISS-146)", (t) => {
  const { app, events, change } = setup(t);
  app.startAppOpenTracking();
  app.startAppOpenTracking();
  change("inactive");
  t.mock.timers.tick(1200);
  change("active");
  assert.equal(events.length, 0);
  app.noteAppOpenSource("push");
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [{ launch_type: "cold", source: "push" }]);

  change("background");
  t.mock.timers.tick(5 * 60 * 1000);
  change("active");
  t.mock.timers.tick(1000);
  assert.equal(events.length, 1, "5분 이내 복귀는 보내지 않는다");

  change("background");
  t.mock.timers.tick(5 * 60 * 1000 + 1);
  change("inactive");
  change("active");
  app.noteAppOpenSource("share");
  t.mock.timers.tick(1000);
  assert.deepEqual(JSON.parse(JSON.stringify(events[1])), { launch_type: "warm", source: "share" });

  // 실행 중에 누른 알림 표시가 다음 실행의 경로로 남지 않는다.
  app.noteAppOpenSource("push");
  change("background");
  t.mock.timers.tick(6 * 60 * 1000);
  change("active");
  t.mock.timers.tick(1000);
  assert.deepEqual(JSON.parse(JSON.stringify(events[2])), {
    launch_type: "warm",
    source: "direct",
  });
});

test("직접 실행 2초 뒤 백그라운드로 가고 3초에 푸시로 복귀하면 cold/direct만 기록한다", (t) => {
  const { app, events, change } = setup(t);
  app.startAppOpenTracking();
  t.mock.timers.tick(2000);
  change("background");
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [{ launch_type: "cold", source: "direct" }]);

  t.mock.timers.tick(1000);
  change("active");
  app.noteAppOpenSource("push");
  t.mock.timers.tick(5000);
  assert.equal(events.length, 1);
});

test("직접 실행 뒤 5분 넘게 백그라운드에 있으면 복귀 푸시는 warm/push로 기록한다", (t) => {
  const { app, events, change } = setup(t);
  app.startAppOpenTracking();
  change("background");
  t.mock.timers.tick(5 * 60 * 1000 + 1);
  app.noteAppOpenSource("push");
  change("active");
  t.mock.timers.tick(1000);
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [
    { launch_type: "cold", source: "direct" },
    { launch_type: "warm", source: "push" },
  ]);
});

test("출처가 없으면 5초에 direct를 한 번만 보내고 이후 알림으로 다시 보내지 않는다", (t) => {
  const { app, events } = setup(t);
  app.startAppOpenTracking();
  t.mock.timers.tick(4999);
  assert.equal(events.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [{ launch_type: "cold", source: "direct" }]);
  app.noteAppOpenSource("push");
  t.mock.timers.tick(5000);
  assert.equal(events.length, 1);
});

test("실행 직전에 확인된 공유도 cold/share로 한 번만 보낸다", (t) => {
  const { app, events } = setup(t);
  app.noteAppOpenSource("share");
  t.mock.timers.tick(300);
  app.startAppOpenTracking();
  t.mock.timers.tick(5000);
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [{ launch_type: "cold", source: "share" }]);
});
