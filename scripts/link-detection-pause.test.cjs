/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function load(file, mocks) {
  const compiled = ts.transpileModule(readFileSync(path.join(__dirname, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  runInNewContext(compiled, {
    module,
    exports: module.exports,
    Promise,
    URL,
    require: (name) => mocks[name] ?? require(name),
  });
  return module.exports;
}

function loadDetectedLink(
  pause,
  clipboardText,
  {
    isModalBusy = () => false,
    reads = [],
    pasteboard = null,
    clipboardUrl = null,
    storage = {},
    os = "ios",
    appStateListeners = {},
  } = {},
) {
  const state = [];
  let cursor = 0;
  const effects = [];
  const detected = load("../src/hooks/useDetectedLink.ts", {
    "react": {
      useState: (initial) => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], (value) => (state[index] = value)];
      },
      useRef: (initial) => ({ current: initial }),
      useCallback: (callback) => callback,
      useEffect: (callback) => effects.push(callback),
    },
    "react-native": {
      Platform: { OS: os },
      AppState: {
        currentState: "active",
        addEventListener: (event, listener) => {
          appStateListeners[event] = listener;
          return { remove() {} };
        },
      },
    },
    "expo-clipboard": {
      hasStringAsync: async () => true,
      getStringAsync: async () => {
        // 함수면 읽을 때마다 다른 값을 돌려준다(포커스 전 빈 값 등).
        const text = typeof clipboardText === "function" ? clipboardText() : clipboardText;
        reads.push(text);
        return text;
      },
      getUrlAsync: async () => clipboardUrl,
    },
    "@react-native-async-storage/async-storage": {
      __esModule: true,
      default: {
        getItem: async (key) => storage[key] ?? null,
        setItem: async (key, value) => {
          storage[key] = value;
        },
      },
    },
    "@/hooks/useLinkDetectionPause": pause,
    "@/hooks/useNativeModalVisible": {
      isNativeModalBusy: () => isModalBusy(),
      whenNativeModalIdle: (callback) => {
        callback();
        return () => {};
      },
    },
    "@/utils/itemLink": load("../src/utils/itemLink.ts", {}),
    "../../modules/diggin-pasteboard": { DigginPasteboard: pasteboard },
  });
  const render = () => {
    cursor = 0;
    return detected.useDetectedLink();
  };
  const check = async () => {
    render();
    effects.at(-1)();
    // 진입 확인은 저장소·클립보드를 차례로 기다린다. 끝날 때까지 몇 틱 기다린다.
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    return state[0]?.url ?? null;
  };
  return {
    check,
    render,
    isDetected: () => state[0] !== null,
    markLinkHandled: detected.markLinkHandled,
    needsPasteGuide: () => state[1],
  };
}

test("클립보드 감지에서 옵션의 닫는 괄호와 SKU를 보존한다", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const link = "https://shop.example.com/item?variant=A)B&sku=42";
  assert.equal(await loadDetectedLink(pause, link).check(), link);
});

test("시트가 떠 있는 동안 본 링크는 묻지 않되 기록하지 않아서, 시트를 닫고 돌아오면 다시 묻는다", async () => {
  let effect;
  const pause = load("../src/hooks/useLinkDetectionPause.ts", {
    react: { useEffect: (callback) => (effect = callback) },
  });
  pause.useLinkDetectionPause(true);
  const release = effect();
  const url = "https://zigzag.kr/catalog/products/1";
  const { check } = loadDetectedLink(pause, url);

  assert.equal(await check(), null, "시트가 떠 있는 동안에는 감지 모달을 띄우지 않는다");
  release();
  assert.equal(await check(), url, "시트를 닫은 뒤 앱으로 돌아오면 같은 링크를 다시 묻는다");
});

test("불러오기를 시작한 링크는 같은 앱 실행 동안 다시 묻지 않는다", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const url = "https://zigzag.kr/catalog/products/2";
  const { check, markLinkHandled } = loadDetectedLink(pause, url);
  markLinkHandled(url);
  assert.equal(await check(), null);
});

test("다른 모달이 떠 있거나 닫히는 중이면 클립보드를 읽지 않아 붙여넣기 팝업도 띄우지 않는다", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const url = "https://zigzag.kr/catalog/products/3";
  let isModalBusy = true;
  const reads = [];
  const { check } = loadDetectedLink(pause, url, { isModalBusy: () => isModalBusy, reads });

  assert.equal(await check(), null);
  assert.deepEqual(reads, [], "모달이 떠 있으면 읽지 않는다");
  isModalBusy = false;
  assert.equal(await check(), url, "모달이 닫힌 뒤 돌아오면 묻는다");
});

test("https 링크가 없으면 붙여넣기 안내 조건을 켜지 않는다", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const http = loadDetectedLink(pause, "http://zigzag.kr/catalog/products/4");
  assert.equal(await http.check(), null);
  assert.equal(http.needsPasteGuide(), false);

  const https = loadDetectedLink(pause, "https://zigzag.kr/catalog/products/4");
  assert.equal(await https.check(), "https://zigzag.kr/catalog/products/4");
  assert.equal(https.needsPasteGuide(), false, "읽기에 성공하면(허용 설정) 안내를 띄우지 않는다");
});

function fakePasteboard(value, { delay = 0, hasWebUrl = true } = {}) {
  const pasteboard = {
    changeCount: 1,
    reads: 0,
    value,
    getChangeCount() {
      return this.changeCount;
    },
    hasWebUrlAsync: async () => hasWebUrl,
    // 진입 시 메인 스레드에서 읽는다. '묻기'면 여기서 iOS 팝업이 뜬다.
    readLinkTextAsync: () => {
      pasteboard.reads++;
      return new Promise((resolve) => setTimeout(() => resolve(pasteboard.value), delay));
    },
  };
  return pasteboard;
}

const pauseNone = () =>
  load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });

test("iOS는 진입 시 읽지 않고 감지 모달을 먼저 띄우고, 불러오기를 누를 때 한 번 읽는다(SAVE-017)", async () => {
  const url = "https://zigzag.kr/catalog/products/5";
  const pasteboard = fakePasteboard(url);
  const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard });
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), true);
  assert.equal(pasteboard.reads, 0, "모달보다 iOS 팝업이 먼저 뜨지 않는다");
  assert.deepEqual({ ...(await linkDetection.render().readLink()) }, { link: url });
  assert.equal(pasteboard.reads, 1);
});

test("iOS에서 http 링크는 불러오기 후 안내 토스트 사유를 돌려주고 같은 복사로 다시 묻지 않는다", async () => {
  const pasteboard = fakePasteboard("http://zigzag.kr/catalog/products/6");
  pasteboard.changeCount = 10;
  const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard });
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), true);
  assert.deepEqual(
    { ...(await linkDetection.render().readLink()) },
    { link: null, reason: "not_https" },
  );
  assert.equal(linkDetection.needsPasteGuide(), false);
  linkDetection.render().close();
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), false, "같은 복사는 다시 묻지 않는다");
});

test("iOS에서 웹 링크가 없으면 모달을 띄우지 않는다", async () => {
  const pasteboard = fakePasteboard("메모", { hasWebUrl: false });
  const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard });
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), false);
  assert.equal(pasteboard.reads, 0);
});

test("iOS 붙여넣기를 거부하면 안내 없이 닫고, 이번 실행 동안 다시 묻지 않으며 재실행하면 다시 묻는다", async () => {
  const url = "https://zigzag.kr/catalog/products/10";
  const pasteboard = fakePasteboard("");
  pasteboard.changeCount = 50;
  const storage = {};
  const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard, storage });
  await linkDetection.check();
  assert.deepEqual(
    { ...(await linkDetection.render().readLink()) },
    { link: null, reason: "denied" },
  );
  assert.equal(
    linkDetection.needsPasteGuide(),
    false,
    "거부한 사용자에게만 보이는 안내는 띄우지 않는다",
  );
  linkDetection.render().close();
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), false, "같은 실행에서는 다시 묻지 않는다");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    storage,
    { "link-detection-paste-allowed": "0" },
    "거부한 복사는 남기지 않고, 허용 상태가 아니라는 것만 남긴다",
  );

  pasteboard.value = url;
  const relaunched = loadDetectedLink(pauseNone(), "", { pasteboard, storage });
  await relaunched.check();
  assert.equal(relaunched.isDetected(), true, "앱을 다시 켜면 다시 묻는다");
});

test("iOS에서 답한 복사는 앱을 다시 켜도 묻지 않고, 새로 복사하면 묻는다", async () => {
  const url = "https://zigzag.kr/catalog/products/8";
  const storage = {};
  const pasteboard = fakePasteboard(url);
  pasteboard.changeCount = 30;
  const first = loadDetectedLink(pauseNone(), "", { pasteboard, storage });
  await first.check();
  first.render().handle(null);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const relaunched = loadDetectedLink(pauseNone(), "", { pasteboard, storage });
  await relaunched.check();
  assert.equal(relaunched.isDetected(), false);
  pasteboard.changeCount = 31;
  await relaunched.check();
  assert.equal(relaunched.isDetected(), true);
});

test("묻기 팝업을 거쳐 https를 읽었으면(오래 걸림) 저장 후 안내 조건을 켜고, 허용처럼 바로 읽히면 켜지 않는다", async () => {
  const url = "https://zigzag.kr/catalog/products/11";
  for (const [delay, expected] of [
    [0, false],
    [400, true],
  ]) {
    const pasteboard = fakePasteboard(url, { delay });
    pasteboard.changeCount = 60 + delay;
    const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard });
    await linkDetection.check();
    assert.deepEqual({ ...(await linkDetection.render().readLink()) }, { link: url });
    assert.equal(linkDetection.needsPasteGuide(), expected, `${delay}ms`);
  }
});

test("네이티브 읽기가 없는 빌드는 expo-clipboard로 읽고 URL 형식 복사도 읽는다", async () => {
  const url = "https://zigzag.kr/catalog/products/7";
  const pasteboard = { ...fakePasteboard(url), readLinkTextAsync: undefined };
  pasteboard.changeCount = 20;
  const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard, clipboardUrl: url });
  await linkDetection.check();
  assert.deepEqual({ ...(await linkDetection.render().readLink()) }, { link: url });
});

test("iOS도 다른 모달이 떠 있으면 감지 모달을 띄우지 않는다", async () => {
  let busy = true;
  const pasteboard = fakePasteboard("https://zigzag.kr/catalog/products/13");
  pasteboard.changeCount = 80;
  const linkDetection = loadDetectedLink(pauseNone(), "", { pasteboard, isModalBusy: () => busy });
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), false);
  busy = false;
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), true);
});

test("첫 진입 안내를 확인하는 동안 막은 링크는 안내가 끝나면 앱 복귀 없이 바로 묻는다", async () => {
  let effect;
  const pause = load("../src/hooks/useLinkDetectionPause.ts", {
    react: { useEffect: (callback) => (effect = callback) },
  });
  pause.useLinkDetectionPause(true, true);
  const release = effect();
  const pasteboard = fakePasteboard("https://zigzag.kr/catalog/products/20");
  pasteboard.changeCount = 90;
  const linkDetection = loadDetectedLink(pause, "", { pasteboard });
  await linkDetection.check();
  assert.equal(linkDetection.isDetected(), false, "안내보다 감지 모달이 먼저 뜨지 않는다");
  release();
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(linkDetection.isDetected(), true, "안내가 끝나면 바로 다시 본다");
});

test("다시 보기를 요청하지 않은 멈춤은 풀려도 앱 복귀 전까지 묻지 않는다", async () => {
  let effect;
  const pause = load("../src/hooks/useLinkDetectionPause.ts", {
    react: { useEffect: (callback) => (effect = callback) },
  });
  pause.useLinkDetectionPause(true);
  const release = effect();
  const pasteboard = fakePasteboard("https://zigzag.kr/catalog/products/21");
  pasteboard.changeCount = 91;
  const linkDetection = loadDetectedLink(pause, "", { pasteboard });
  await linkDetection.check();
  release();
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(linkDetection.isDetected(), false);
});

test("BUG-103 붙여넣기 허용으로 확인된 기기는 모달 전에 읽어 http 링크면 감지 모달을 띄우지 않는다", async () => {
  const storage = { "link-detection-paste-allowed": "1" };
  const pasteboard = fakePasteboard("http://example.com/item2");
  const http = loadDetectedLink(pauseNone(), "", { pasteboard, storage });
  await http.check();
  assert.equal(http.isDetected(), false);
  assert.equal(pasteboard.reads, 1);
  await http.check();
  assert.equal(pasteboard.reads, 1, "같은 복사는 다시 읽지 않는다");

  const url = "https://zigzag.kr/catalog/products/10";
  pasteboard.value = url;
  pasteboard.changeCount = 2;
  const https = loadDetectedLink(pauseNone(), "", { pasteboard, storage });
  await https.check();
  assert.equal(https.isDetected(), true);
  assert.deepEqual({ ...(await https.render().readLink()) }, { link: url });
  assert.equal(pasteboard.reads, 2, "불러오기 때 다시 읽지 않는다");

  const unknown = loadDetectedLink(pauseNone(), "", {
    pasteboard: fakePasteboard("http://example.com/item2"),
    storage: {},
  });
  await unknown.check();
  assert.equal(unknown.isDetected(), true, "허용인지 모르면 읽지 않고 모달부터 띄운다");
});

test("Android에서 감지 모달을 취소한 링크는 앱을 다시 켜도 묻지 않고, 새 링크는 묻는다(BUG-266)", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const url = "https://zigzag.kr/catalog/products/21";
  const storage = {};
  const first = loadDetectedLink(pause, url, { os: "android", storage });
  assert.equal(await first.check(), url);
  first.render().handle(null);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const relaunched = loadDetectedLink(pause, url, { os: "android", storage });
  await relaunched.check();
  assert.equal(
    relaunched.isDetected(),
    false,
    "SAVE-017 취소한 링크는 재실행해도 다시 감지하지 않는다",
  );
  const another = loadDetectedLink(pause, "https://zigzag.kr/catalog/products/22", {
    os: "android",
    storage,
  });
  assert.equal(await another.check(), "https://zigzag.kr/catalog/products/22");
});

test("Android는 앱으로 돌아와 화면에 포커스가 온 뒤에 클립보드를 읽는다(BUG-225)", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const reads = [];
  const listeners = {};
  const detector = loadDetectedLink(pause, "https://zigzag.kr/catalog/products/23", {
    os: "android",
    reads,
    appStateListeners: listeners,
  });
  await detector.check();
  detector.render().close();
  reads.length = 0;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  listeners.change("background");
  listeners.change("active");
  await settle();
  assert.deepEqual(reads, [], "포커스 전에는 읽어도 빈 값이라 읽지 않는다");
  listeners.focus();
  await settle();
  assert.equal(reads.length, 1);
  assert.equal(detector.isDetected(), true);
});

test("Android는 앱을 켤 때 포커스 전에 읽어 빈 값이면 첫 포커스 때 다시 읽어 감지한다", async () => {
  const pause = load("../src/hooks/useLinkDetectionPause.ts", { react: { useEffect: () => {} } });
  const url = "https://zigzag.kr/catalog/products/24";
  let hasFocus = false;
  const listeners = {};
  const detector = loadDetectedLink(pause, () => (hasFocus ? url : ""), {
    os: "android",
    appStateListeners: listeners,
  });
  await detector.check();
  assert.equal(detector.isDetected(), false);
  hasFocus = true;
  listeners.focus();
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(detector.isDetected(), true, "빈 값을 붙여넣기 거부로 보고 멈추지 않는다");
});
