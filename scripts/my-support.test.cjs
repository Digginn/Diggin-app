/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const React = require("react");
const ts = require("typescript");

const CHANNEL_URL = "https://pf.kakao.com/_zIxnrX";
const SUPPORT_EMAIL = "diggin.app@gmail.com";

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

function setup(
  screenName,
  application = { nativeApplicationVersion: "1.0.0", nativeBuildVersion: "5" },
) {
  const toasts = [],
    routes = [],
    opened = [],
    copied = [];
  let hasLinkFailure = false,
    copyResult = true,
    mailAvailable = false,
    mailFailure = false;
  let readNickname = async () => ({ data: { nickname: "디기" } });
  const auth = { session: { user: { id: "viewer" } } };
  const composed = [];
  const states = [],
    refs = [];
  let cursor = 0,
    refCursor = 0;
  const screen = { exports: {} };
  runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, `../src/screens/my/${screenName}.tsx`), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
    ).outputText,
    {
      module: screen,
      exports: screen.exports,
      __DEV__: true,
      setTimeout: (...args) => setTimeout(...args),
      require: function mockedRequire(name) {
        if (name === "expo-application")
          return {
            ...application,
          };
        if (name === "expo-device")
          return {
            osName: "Android",
            osVersion: "13",
            platformApiLevel: 33,
            modelName: "SM-N981N",
            manufacturer: "samsung",
          };
        if (name === "@/lib/supabase")
          return {
            supabase: {
              from: () => ({
                select: () => ({
                  eq: () => ({ single: () => readNickname() }),
                }),
              }),
            },
          };
        if (name === "./utils/supportEmail") {
          const email = { exports: {} };
          runInNewContext(
            ts.transpileModule(
              readFileSync(path.join(__dirname, "../src/screens/my/utils/supportEmail.ts"), "utf8"),
              { compilerOptions: { module: ts.ModuleKind.CommonJS } },
            ).outputText,
            { module: email, exports: email.exports },
          );
          return email.exports;
        }
        if (name === "react")
          return {
            ...React,
            useState: (initial) => {
              const index = cursor++;
              if (!(index in states)) states[index] = initial;
              return [
                states[index],
                (value) => {
                  states[index] = value;
                },
              ];
            },
            useRef: (initial) => refs[refCursor++] ?? (refs[refCursor - 1] = { current: initial }),
            useEffect: () => {},
          };
        if (name === "react-native")
          return {
            View: "View",
            Text: "Text",
            Pressable: "Pressable",
            ScrollView: "ScrollView",
            StyleSheet: { absoluteFill: {} },
            FlatList: "FlatList",
            TextInput: "TextInput",
            Keyboard: {
              isVisible: () => false,
              dismiss() {},
              addListener: () => ({ remove() {} }),
            },
            Platform: { OS: "android" },
            Linking: {
              openURL: async (url) => {
                opened.push(url);
                if (hasLinkFailure) throw new Error("link failure");
              },
            },
          };
        if (name === "expo-linear-gradient") return { LinearGradient: "LinearGradient" };
        if (name === "expo-clipboard")
          return {
            setStringAsync: async (text) => {
              copied.push(text);
              if (copyResult instanceof Error) throw copyResult;
              return copyResult;
            },
          };
        if (name === "expo-status-bar") return { StatusBar: "StatusBar" };
        if (name === "expo-mail-composer")
          return {
            isAvailableAsync: async () => mailAvailable,
            composeAsync: async (options) => {
              composed.push(options);
              if (mailFailure) throw new Error("composer failure");
              return { status: "sent" };
            },
          };
        if (name === "expo-router")
          return {
            useIsFocused: () => true,
            useRouter: () => ({ push: (route) => routes.push(route) }),
          };
        if (name === "react-native-safe-area-context")
          return { useSafeAreaInsets: () => ({ bottom: 34 }) };
        if (name === "@/hooks/useToast") return { useToast: () => (text) => toasts.push(text) };
        if (name === "@/contexts/AuthContext")
          return { useAuth: () => ({ session: auth.session, isRestoring: false }) };
        if (name === "@/components/app-bar") return { AppBar: "AppBar" };
        if (name === "@/components/ConsentBar") return { ConsentBar: "ConsentBar" };
        if (name === "./components/AnalyticsConsentBar")
          return { AnalyticsConsentBar: "AnalyticsConsentBar" };
        if (name === "@/components/Button") return { Button: "Button" };
        if (name === "@/components/modal") return { Modal: "Modal", ActionModal: "ActionModal" };
        if (name === "@/components/BottomSheet") return { BottomSheet: "BottomSheet" };
        if (name === "@/components/ToastText") return { ToastText: "ToastText" };
        if (name === "@/theme") return { colors: { gray: { 0: "#FFFFFF", 900: "#1E1E1E" } } };
        if (name.endsWith("icon-withdrawal-check-on.svg")) return "CheckOn";
        if (name.endsWith("icon-withdrawal-check-off.svg")) return "CheckOff";
        if (name === "./AccountWithdrawalSurvey")
          return { AccountWithdrawalSurvey: "AccountWithdrawalSurvey" };
        if (name === "./components/LogoutModal") return { LogoutModal: "LogoutModal" };
        if (name === "./components/MyMenuList") return { MyMenuList: "MyMenuList" };
        if (name === "./components/AccountWithdrawalModal")
          return { AccountWithdrawalModal: "AccountWithdrawalModal" };
        if (name === "@/assets/images/my")
          return {
            ImageSupportApp: "ImageSupportApp",
            IconSupportKakaoBadge: "IconSupportKakaoBadge",
            IconMyChevron: "IconMyChevron",
          };
        if (name === "./constants/supportChannel")
          return { SUPPORT_CHANNEL_URL: CHANNEL_URL, SUPPORT_EMAIL };
        if (name === "@/constants/messages")
          return {
            TOAST_MESSAGES: {
              SYS_002: "요청을 처리하지 못했습니다. 다시 시도해 주세요.",
              EXT_001: "외부 페이지를 열지 못했습니다.",
            },
          };
        if (name === "@/constants/policyDocuments.json")
          return require("../src/constants/policyDocuments.json");
        if (name === "@/components/PolicyDocumentContent") {
          const content = { exports: {} };
          runInNewContext(
            ts.transpileModule(
              readFileSync(
                path.join(__dirname, "../src/components/PolicyDocumentContent.tsx"),
                "utf8",
              ),
              { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
            ).outputText,
            { module: content, exports: content.exports, require: mockedRequire },
          );
          return content.exports;
        }
        if (name === "./constants/openSourceLicenses.json")
          return require("../src/screens/my/constants/openSourceLicenses.json");
        if (name === "@/lib/loginIntent") return loginIntent;
        return require(name);
      },
    },
  );
  return {
    Screen: (props) => {
      cursor = 0;
      refCursor = 0;
      return screen.exports[path.basename(screenName)](props);
    },
    toasts,
    routes,
    opened,
    copied,
    composed,
    setMail: (available, failure = false) => {
      mailAvailable = available;
      mailFailure = failure;
    },
    failLink: () => {
      hasLinkFailure = true;
    },
    setCopyResult: (value) => {
      copyResult = value;
    },
    setReadNickname: (read) => {
      readNickname = read;
    },
    auth,
  };
}

function descendants(element) {
  if (!React.isValidElement(element)) return [];
  return [element, ...React.Children.toArray(element.props.children).flatMap(descendants)];
}

test("앱 정보는 설치된 앱의 버전·빌드 번호를 표시하고 없으면 추측하지 않는다", () => {
  for (const [version, build, expected] of [
    ["1.0.0", "5", "1.0.0(5)"],
    ["1.0.0", "3", "1.0.0(3)"],
    ["2.1.0", "42", "2.1.0(42)"],
    ["1.0.0", null, "1.0.0"],
    [null, null, "버전 정보 없음"],
  ]) {
    for (const isGuest of [false, true]) {
      const context = setup("MyScreen", {
        nativeApplicationVersion: version,
        nativeBuildVersion: build,
      });
      const support = descendants(context.Screen({ isGuest })).find(
        (node) => node.props.title === "고객지원",
      );
      const row = support.props.rows.find((row) => row.label === "앱 정보");
      assert.equal(row.value, expected);
      assert.equal(row.hasChevron, false);
    }
  }
});

test("MY는 활동을 프로필의 2depth로 옮기고 CSV를 고객지원에 배치한다", () => {
  const context = setup("MyScreen");
  const nodes = descendants(context.Screen());
  const sections = nodes.filter((node) => node.props.rows && node.props.title);
  assert.deepEqual(
    sections.map((node) => node.props.title),
    ["프로필", "고객지원", "설정"],
  );
  const profile = nodes.find((node) => node.props.title === "프로필");
  assert.deepEqual(
    Array.from(profile.props.rows, (row) => row.label),
    ["프로필 수정", "내 활동"],
  );
  profile.props.rows[1].onPress();
  assert.equal(context.routes[0], "/my-activity");
  const support = nodes.find((node) => node.props.title === "고객지원");
  const csv = support.props.rows.find((row) => row.label === "CSV 파일로 위시 아이템 불러오기");
  csv.onPress();
  assert.equal(context.routes[1], "/csv-import");
});

test("비로그인 MY는 로그인과 고객지원만 제공한다", async () => {
  const context = setup("MyScreen");
  const nodes = descendants(context.Screen({ isGuest: true }));
  const sections = nodes.filter((node) => node.props.rows && node.props.title);
  assert.deepEqual(
    sections.map((node) => node.props.title),
    ["프로필", "고객지원"],
  );
  const profileRows = sections[0].props.rows;
  assert.deepEqual(
    Array.from(profileRows, (row) => row.label),
    ["로그인"],
  );
  profileRows[0].onPress();
  assert.equal(context.routes.at(-1), "/login");
  const supportRows = sections[1].props.rows;
  assert.deepEqual(
    Array.from(supportRows, (row) => row.label),
    ["1:1 문의", "약관 및 정책", "앱 정보"],
  );
  supportRows[0].onPress();
  assert.equal(context.routes.at(-1), "/customer-support");
  supportRows[1].onPress();
  assert.equal(context.routes.at(-1), "/terms");
  assert.equal(supportRows[2].hasChevron, false);
  assert.equal(
    nodes.some((node) => node.props.isVisible),
    false,
  );
});

test("내 활동은 쓴 글과 좋아요한 글만 표시하고 쓴 글 목록으로 이동한다", () => {
  const context = setup("MyActivityScreen");
  const nodes = descendants(context.Screen());
  assert.equal(nodes.find((node) => node.type === "AppBar").props.title, "내 활동");
  const rows = nodes.find((node) => node.type === "MyMenuList").props.rows;
  assert.deepEqual(
    Array.from(rows, (row) => row.label),
    ["내가 쓴 글", "내가 좋아요한 글"],
  );
  rows[0].onPress();
  assert.equal(context.routes[0], "/my-posts");
  rows[1].onPress();
  assert.equal(context.routes[1], "/my-liked-posts");
  assert.deepEqual(context.toasts, []);
});

test("MY 1:1 문의는 고객지원 화면으로 이동한다", () => {
  const context = setup("MyScreen");
  const section = descendants(context.Screen()).find((node) => node.props.title === "고객지원");
  section.props.rows.find((row) => row.label === "1:1 문의").onPress();
  assert.deepEqual(context.opened, []);
  assert.deepEqual(context.routes, ["/customer-support"]);
  section.props.rows.find((row) => row.label === "약관 및 정책").onPress();
  assert.equal(context.routes[1], "/terms");
});

test("로그아웃 확인 창을 열고 취소하며, 콜백 성공 때만 닫고 실패 시 유지한다", async () => {
  for (const hasFailure of [false, true]) {
    const context = setup("MyScreen");
    let calls = 0;
    const props = {
      onLogout: async () => {
        calls++;
        if (hasFailure) throw new Error("logout failure");
      },
    };
    const nodes = () => descendants(context.Screen(props));
    const modal = () => nodes().find((node) => node.type === "LogoutModal").props;
    const open = () =>
      nodes()
        .find((node) => node.props.title === "설정")
        .props.rows.find((row) => row.label === "로그아웃")
        .onPress();
    open();
    assert.equal(modal().isVisible, true);
    modal().onClose();
    assert.equal(modal().isVisible, false);
    open();
    await modal().onConfirm();
    assert.equal(calls, 1);
    assert.equal(modal().isVisible, hasFailure);
    assert.equal(modal().isLoggingOut, false);
    assert.equal(
      modal().toastMessage,
      hasFailure ? "로그아웃하지 못했습니다. 다시 시도해 주세요." : undefined,
    );
    assert.deepEqual(context.toasts, []);
  }
});

test("로그아웃 미연결은 성공을 가장하지 않고, 진행 중 연타·닫기를 막는다", async () => {
  const context = setup("MyScreen");
  const modal = (props) =>
    descendants(context.Screen(props)).find((node) => node.type === "LogoutModal").props;
  await modal().onConfirm();
  assert.equal(modal().toastMessage, "로그아웃 기능은 준비 중입니다.");
  assert.deepEqual(context.toasts, []);
  let finish,
    calls = 0;
  const props = {
    onLogout: () => {
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  };
  descendants(context.Screen(props))
    .find((node) => node.props.title === "설정")
    .props.rows.find((row) => row.label === "로그아웃")
    .onPress();
  const pending = modal(props).onConfirm();
  assert.equal(modal(props).isLoggingOut, true);
  await modal(props).onConfirm();
  modal(props).onClose();
  assert.equal(calls, 1);
  assert.equal(modal(props).isVisible, true);
  finish();
  await pending;
  assert.equal(modal(props).isVisible, false);
});

test("로그아웃 모달은 공용 ActionModal로 Figma 문구·36% scrim·로그아웃 좌측·취소 우측을 쓴다", () => {
  const { Screen } = setup("components/LogoutModal");
  const confirmed = [];
  const tree = Screen({
    isVisible: true,
    isLoggingOut: false,
    onClose: () => confirmed.push("close"),
    onConfirm: () => confirmed.push("logout"),
  });
  assert.equal(tree.type, "ActionModal");
  assert.equal(tree.props.type, "2Btn");
  assert.equal(tree.props.scrimOpacity, 0.36);
  assert.equal(tree.props.title, "로그아웃하시겠습니까?");
  assert.equal(tree.props.description, "저장된 정보는 안전하게 보관됩니다.");
  assert.equal(tree.props.secondaryAction.label, "로그아웃", "왼쪽 회색 버튼");
  assert.equal(tree.props.primaryAction.label, "취소", "오른쪽 검정 버튼");
  tree.props.secondaryAction.onPress();
  tree.props.primaryAction.onPress();
  assert.deepEqual(confirmed, ["logout", "close"]);
});

test("고객지원은 카카오톡 채널과 이메일을 열고, 열기 요청이 실패하면 SYS-002를 안내한다", async () => {
  const context = setup("CustomerSupportScreen");
  const nodes = descendants(context.Screen());
  assert.ok(nodes.some((node) => node.type === "ImageSupportApp"));
  assert.ok(nodes.some((node) => node.type === "IconSupportKakaoBadge"));
  assert.ok(nodes.some((node) => node.props.children === "@archive_diggin"));
  const button = (label) =>
    nodes.find((node) => node.type === "Button" && node.props.children === label);
  await button("카카오톡 채널 열기").props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  button("이메일 보내기").props.onPress();
  await settle();
  await settle();
  assert.equal(context.opened[0], CHANNEL_URL);
  const mail = new URL(context.opened[1]);
  assert.equal(`${mail.protocol}${mail.pathname}`, `mailto:${SUPPORT_EMAIL}`);
  assert.equal(mail.searchParams.get("subject"), "[DIGGIN] 디기님의 메일입니다.");
  const body = mail.searchParams.get("body");
  assert.ok(body.startsWith("문의, 피드백, 버그, 제안을 남겨 주세요."));
  assert.ok(body.includes("\n\n\nName: 디기\nApp Version: 1.0.0\nBuild Number: 5\nApiLevel: 33"));
  assert.ok(body.endsWith("Model: SM-N981N (samsung)"));
  assert.deepEqual(context.toasts, []);
  // 기본 메일 계정이 있으면 앱 안 작성 시트, 시트가 실패하면 메일 링크로 연다.
  context.setMail(true);
  button("이메일 보내기").props.onPress();
  await settle();
  await settle();
  assert.deepEqual(Array.from(context.composed[0].recipients), [SUPPORT_EMAIL]);
  assert.equal(context.composed[0].subject, "[DIGGIN] 디기님의 메일입니다.");
  assert.equal(context.composed[0].body, body);
  assert.equal(context.opened.length, 2);
  context.setMail(true, true);
  button("이메일 보내기").props.onPress();
  await settle();
  await settle();
  assert.equal(context.opened.at(-1), context.opened[1]);
  context.failLink();
  await button("카카오톡 채널 열기").props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(context.toasts.pop(), "요청을 처리하지 못했습니다. 다시 시도해 주세요.");
});

test("닉네임 조회가 늦어도 1.5초 뒤 메일을 열고, 회원을 비회원으로 적지 않는다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const context = setup("CustomerSupportScreen");
  context.setReadNickname(() => new Promise(() => {}));
  const nodes = descendants(context.Screen());
  const send = nodes.find(
    (node) => node.type === "Button" && node.props.children === "이메일 보내기",
  );
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  send.props.onPress();
  await settle();
  t.mock.timers.tick(1499);
  await settle();
  assert.equal(context.opened.length, 0);
  t.mock.timers.tick(1);
  await settle();
  await settle();
  const mail = new URL(context.opened[0]);
  assert.equal(mail.searchParams.get("subject"), "[DIGGIN] -님의 메일입니다.");
  assert.ok(mail.searchParams.get("body").includes("\n\n\nName: -\n"));
});

test("약관 목록은 48px 행·safe area를 적용하고 문서 종류를 사용처에 전달한다", () => {
  const context = setup("TermsScreen");
  const selected = [];
  const nodes = descendants(context.Screen({ onPressDocument: (key) => selected.push(key) }));
  const rows = nodes.filter((node) => node.type === "Pressable");
  assert.deepEqual(
    rows.map((node) => node.props.accessibilityLabel),
    [
      "이용약관",
      "개인정보 처리방침",
      "커뮤니티 이용정책",
      "(선택) 서비스 이용 기록 분석 동의",
      "(선택) 이용 기록의 국외 이전 동의",
      "오픈소스 라이센스",
    ],
  );
  assert.ok(rows.every((row) => row.props.className.includes("h-12")));
  assert.equal(
    nodes.find((node) => node.type === "ScrollView").props.contentContainerStyle.paddingBottom,
    58,
  );
  rows.forEach((row) => row.props.onPress());
  assert.deepEqual(selected, [
    "terms",
    "privacy",
    "community",
    "usage-analysis",
    "overseas-transfer",
    "licenses",
  ]);
  assert.equal(nodes.find((node) => node.type === "AppBar").props.title, "약관 및 정책");
  descendants(context.Screen())
    .filter((node) => node.type === "Pressable")
    .forEach((node) => node.props.onPress());
  assert.deepEqual(context.routes, [
    "/policies/terms",
    "/policies/privacy",
    "/policies/community",
    "/policies/usage-analysis",
    "/policies/overseas-transfer",
    "/policies/licenses",
  ]);
  assert.deepEqual(context.toasts, []);
});

function expand(element) {
  if (!React.isValidElement(element)) return [];
  if (typeof element.type === "function") return expand(element.type(element.props));
  return [element, ...React.Children.toArray(element.props.children).flatMap(expand)];
}

test("약관 상세는 세 문서 전체를 스크롤 영역 안에 표시한다", () => {
  const context = setup("PolicyDocumentScreen");
  for (const [document, title, lastText] of [
    ["terms", "이용약관", "이전 버전 확인하기: v1.0 (2026.11.18)"],
    ["privacy", "개인정보 처리방침", "이전 버전 확인하기: v1.0 (2026.11.18)"],
    ["terms-v1.0", "이용약관", "고객지원: diggin.app@gmail.com"],
    ["privacy-v1.0", "개인정보 처리방침", "개인정보 관련 문의처: diggin.app@gmail.com"],
    [
      "community",
      "커뮤니티 이용정책",
      "게시글을 등록하면 Diggin 커뮤니티 이용정책을 확인하고 준수하는 것으로 안내됩니다.",
    ],
  ]) {
    const nodes = expand(context.Screen({ document }));
    assert.equal(nodes.find((node) => node.type === "AppBar").props.title, title);
    assert.ok(nodes.some((node) => node.type === "ScrollView"));
    const textNodes = nodes.filter((node) => node.type === "Text");
    const displayedText = textNodes
      .filter((node) => typeof node.props.children === "string")
      .map((node) => node.props.children)
      .join("");
    assert.ok(displayedText.endsWith(lastText));
    assert.ok(textNodes.every((node) => node.props.selectable));
    assert.ok(textNodes.every((node) => node.props.className));
  }
});

test("이용약관·개인정보 처리방침 하단 v1.0 링크는 이전 버전 전문으로 이동한다", () => {
  const context = setup("PolicyDocumentScreen");
  for (const document of ["terms", "privacy"]) {
    const link = expand(context.Screen({ document })).find(
      (node) => node.props.accessibilityRole === "link",
    );
    assert.equal(link.props.children, "v1.0 (2026.11.18)");
    link.props.onPress();
  }
  assert.deepEqual(context.routes, ["/policies/terms-v1.0", "/policies/privacy-v1.0"]);
  const text = (document) =>
    expand(context.Screen({ document }))
      .filter((node) => typeof node.props.children === "string")
      .map((node) => node.props.children)
      .join("\n");
  assert.ok(text("terms").includes("본 약관은 2026년 11월 25일부터 시행합니다."));
  assert.ok(text("terms-v1.0").includes("본 약관은 2026년 11월 18일부터 시행합니다."));
  assert.ok(!text("terms-v1.0").includes("이전 버전 확인하기"));
});

test("두 선택 동의 전문의 이메일은 회원·비회원 모두 메일 작성 링크로 열린다", async () => {
  const context = setup("PolicyDocumentScreen");
  for (const session of [{ user: { id: "viewer" } }, null]) {
    context.auth.session = session;
    for (const document of ["usage-analysis", "overseas-transfer"]) {
      const links = expand(context.Screen({ document })).filter(
        (node) => node.props.accessibilityRole === "link",
      );
      assert.equal(links.length, 1);
      assert.equal(links[0].props.children, SUPPORT_EMAIL);
      assert.match(links[0].props.className, /text-semantic-link/);
      assert.match(links[0].props.className, /underline/);
      await links[0].props.onPress();
    }
  }
  assert.deepEqual(context.opened, Array(4).fill(`mailto:${SUPPORT_EMAIL}`));
  assert.deepEqual(context.routes, [], "메일 주소를 앱 내부 경로로 열지 않는다");
});

test("약관 이메일을 열지 못하면 오류를 안내하고 내부 경로로 이동하지 않는다", async () => {
  const context = setup("PolicyDocumentScreen");
  context.failLink();
  const link = expand(context.Screen({ document: "overseas-transfer" })).find(
    (node) => node.props.accessibilityRole === "link",
  );
  assert.ok(link);
  await link.props.onPress();
  assert.deepEqual(context.toasts, ["외부 페이지를 열지 못했습니다."]);
  assert.deepEqual(context.routes, []);
});

test("약관 상세 체크박스는 회원에게만 하단에 띄우고, 필수 약관은 누를 수 없는 회색으로 둔다", () => {
  const context = setup("PolicyDocumentScreen");
  const bar = (document) =>
    expand(context.Screen({ document })).find(
      (node) => node.type === "ConsentBar" || node.type === "AnalyticsConsentBar",
    );
  assert.deepEqual({ ...bar("terms").props }, { label: "(필수) 이용약관 동의", state: "disabled" });
  assert.equal(bar("privacy").props.label, "(필수) 개인정보 처리방침 동의");
  assert.equal(bar("community"), undefined, "커뮤니티 이용정책은 체크박스가 없다");
  assert.equal(bar("usage-analysis").props.document, "usage-analysis");
  assert.equal(bar("overseas-transfer").props.userId, "viewer");
  const hasFade = (document) =>
    expand(context.Screen({ document })).some((node) => node.type === "LinearGradient");
  assert.equal(hasFade("terms"), true, "MY-09 동의 바 위 ScrollFade");
  assert.equal(hasFade("community"), false);
  context.auth.session = null;
  for (const document of ["terms", "privacy", "usage-analysis", "overseas-transfer"]) {
    assert.equal(bar(document), undefined, `비회원 ${document}는 전문만 보여 준다`);
    assert.equal(hasFade(document), false);
  }
});

test("커뮤니티 이용정책 마지막 두 문단은 바텀시트에서만 띄운다", () => {
  const content = { exports: {} };
  runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, "../src/components/PolicyDocumentContent.tsx"), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
    ).outputText,
    {
      module: content,
      exports: content.exports,
      require: (name) =>
        name === "expo-router"
          ? { useRouter: () => ({ push() {} }) }
          : name === "@/hooks/useToast"
            ? { useToast: () => () => {} }
            : name === "@/constants/messages"
              ? { TOAST_MESSAGES: {} }
              : name === "react-native"
                ? { View: "View", Text: "Text" }
                : name === "@/constants/policyDocuments.json"
                  ? require("../src/constants/policyDocuments.json")
                  : require(name),
    },
  );
  const lastGroup = (isSheet) => {
    const root = content.exports.PolicyDocumentContent({ document: "community", isSheet });
    const top = root.type(root.props);
    const children = React.Children.toArray(top.props.children);
    return children.at(-1).type(children.at(-1).props).props.className.trim();
  };
  // BUG-082 DGL-05 시트는 20px 간격, MY-09 전문은 간격 없이 이어진다.
  assert.equal(lastGroup(true), "gap-5");
  assert.equal(lastGroup(false), "gap-0");
});

test("개인정보 목록은 항목명과 설명을 한 문단으로 묶고 항목명만 굵게 표시한다", () => {
  const context = setup("PolicyDocumentScreen");
  const nodes = expand(context.Screen({ document: "privacy" }));
  const item = nodes.find(
    (node) =>
      node.type === "Text" &&
      React.Children.toArray(node.props.children).some(
        (child) => React.isValidElement(child) && child.props.children === "소셜 로그인:",
      ),
  );
  assert.ok(item);
  assert.match(item.props.className, /flex-1/);
  const segments = React.Children.toArray(item.props.children);
  assert.equal(segments[0].props.className, "font-pretendard-semibold");
  assert.equal(segments[1].props.className, "font-pretendard");
  assert.equal(segments[1].props.children, " 소셜 로그인 제공자, 제공자별 회원 식별정보");
  assert.ok(nodes.some((node) => node.type === "Text" && node.props.children === "\u2022"));
});

test("MY 회원탈퇴 메뉴가 확인 창을 열고 취소하며 콜백을 전달한다", () => {
  const { Screen } = setup("MyScreen");
  const onWithdraw = async () => {};
  const onWithdrawComplete = () => {};
  const nodes = () => descendants(Screen({ onWithdraw, onWithdrawComplete }));
  const modal = () => nodes().find((node) => node.type === "AccountWithdrawalModal")?.props;
  nodes()
    .find((node) => node.props.title === "설정")
    .props.rows.find((row) => row.label === "회원 탈퇴")
    .onPress();
  assert.equal(modal().isVisible, true);
  assert.equal(modal().onWithdraw, onWithdraw);
  assert.equal(modal().onComplete, onWithdrawComplete);
  modal().onClose();
  assert.equal(modal(), undefined);
});

test("탈퇴 확인 → 설문 제출 성공 후에만 완료를 표시하고 실패 시 설문을 유지한다", async () => {
  for (const hasFailure of [false, true]) {
    const { Screen, toasts } = setup("components/AccountWithdrawalModal");
    let calls = 0,
      closes = 0,
      completes = 0;
    const props = {
      isVisible: true,
      onClose: () => closes++,
      onComplete: () => completes++,
      onWithdraw: async () => {
        calls++;
        if (hasFailure) throw new Error("withdrawal failure");
      },
    };
    const tree = () => Screen(props);
    const buttons = () => descendants(tree()).filter((node) => node.type === "Button");
    assert.ok(
      descendants(tree()).some((node) => node.props.children === "회원 탈퇴를 진행하시겠습니까?"),
    );
    assert.equal(buttons()[0].props.variant, "secondary");
    assert.equal(buttons()[0].props.children.props.children, "탈퇴하기");
    assert.match(buttons()[0].props.children.props.className, /text-semantic-error/);
    assert.equal(buttons()[1].props.children, "취소");
    buttons()[0].props.onPress();
    assert.equal(calls, 0);
    assert.equal(tree().type, "AccountWithdrawalSurvey");
    await tree().props.onSubmit({ reasons: ["자주 사용하지 않아요."], detail: "" });
    assert.equal(calls, 1);
    assert.equal(closes, 0);
    if (hasFailure) {
      assert.equal(tree().type, "AccountWithdrawalSurvey");
      assert.equal(
        tree().props.toastMessage,
        "회원탈퇴를 완료하지 못했습니다. 다시 시도해 주세요.",
      );
      assert.deepEqual(toasts, []);
      continue;
    }
    assert.equal(tree().props.backdropClassName, "bg-gray-0");
    assert.ok(
      descendants(tree()).some((node) => node.props.children === "회원 탈퇴가 완료되었습니다."),
    );
    assert.ok(
      !descendants(tree()).some((node) => node.props.accessibilityRole === "button"),
      "시안처럼 완료 창에는 닫기 버튼이 없다",
    );
    assert.equal(buttons()[0].props.children, "확인");
    await buttons()[0].props.onPress();
    assert.equal(calls, 1, "완료 확인은 탈퇴 요청을 반복하지 않는다.");
    assert.equal(closes, 1);
    assert.equal(completes, 1, "확인하면 앱 처음으로 보낸다");
    assert.deepEqual(toasts, []);
  }
});

test("미연결 탈퇴는 성공 처리하지 않고, 설문 취소·요청 연타·닫기를 안전하게 처리한다", async () => {
  const { Screen, toasts } = setup("components/AccountWithdrawalModal");
  let calls = 0,
    closes = 0,
    finish;
  const props = { isVisible: true, onClose: () => closes++ };
  const tree = () => Screen(props);
  const buttons = () => descendants(tree()).filter((node) => node.type === "Button");
  buttons()[0].props.onPress();
  const survey = { reasons: ["자주 사용하지 않아요."], detail: "" };
  await tree().props.onSubmit(survey);
  assert.equal(tree().props.toastMessage, "회원탈퇴 기능은 준비 중입니다.");
  assert.deepEqual(toasts, []);
  assert.equal(tree().type, "AccountWithdrawalSurvey");
  props.onWithdraw = () => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  tree().props.onClose();
  assert.equal(closes, 1);
  assert.equal(calls, 0);
  buttons()[0].props.onPress();
  const pending = tree().props.onSubmit(survey);
  assert.equal(tree().props.isSubmitting, true);
  tree().props.onClose();
  await tree().props.onSubmit(survey);
  assert.equal(closes, 1);
  assert.equal(calls, 1);
  finish();
  await pending;
  assert.equal(closes, 1);
  tree().props.onRequestClose();
  assert.equal(closes, 2, "완료 창은 뒤로 가기로 닫아도 확인과 같다");
});

test("탈퇴 설문은 사유가 있어야 제출하고, 복수 선택·해제, 직접 작성 30자 제한, 빈 입력 방지와 payload를 처리한다", () => {
  const { Screen } = setup("components/AccountWithdrawalSurvey");
  const submitted = [];
  const props = { isSubmitting: false, onClose() {}, onSubmit: (value) => submitted.push(value) };
  const tree = () => Screen(props);
  const nodes = () => descendants(tree());
  const row = (label) => nodes().find((node) => node.props.accessibilityLabel === label);
  const submit = () => nodes().filter((node) => node.type === "Button")[1];
  assert.equal(
    submit().props.isDisabled,
    true,
    "MY-006 사유를 고르지 않으면 탈퇴할 수 없다(BUG-257).",
  );
  submit().props.onPress();
  assert.equal(submitted.length, 0);
  row("자주 사용하지 않아요.").props.onPress();
  row("원하는 기능이 없어요.").props.onPress();
  assert.equal(row("자주 사용하지 않아요.").props.accessibilityState.checked, true);
  assert.equal(row("원하는 기능이 없어요.").props.accessibilityState.checked, true);
  submit().props.onPress();
  assert.deepEqual(Array.from(submitted[0].reasons), [
    "자주 사용하지 않아요.",
    "원하는 기능이 없어요.",
  ]);
  row("자주 사용하지 않아요.").props.onPress();
  assert.equal(row("자주 사용하지 않아요.").props.accessibilityState.checked, false);
  row("직접 작성").props.onPress();
  assert.equal(
    submit().props.isDisabled,
    true,
    "직접 작성을 골랐다면 다른 사유가 있어도 1자 이상 써야 한다.",
  );
  row("원하는 기능이 없어요.").props.onPress();
  assert.equal(submit().props.isDisabled, true);
  const input = () => row("탈퇴 이유 직접 작성");
  input().props.onChangeText("   ");
  assert.equal(submit().props.isDisabled, true);
  input().props.onChangeText("😀".repeat(31));
  assert.equal(input().props.value, "😀".repeat(30));
  submit().props.onPress();
  assert.equal(submitted[1].detail, "😀".repeat(30));
  row("원하는 기능이 없어요.").props.onPress();
  row("직접 작성").props.onPress();
  assert.equal(input(), undefined);
  submit().props.onPress();
  assert.equal(submitted[2].detail, "", "선택 해제한 직접 작성 문구는 제출하지 않는다.");
  props.isSubmitting = true;
  assert.equal(submit().props.isDisabled, true);
  assert.ok(
    nodes()
      .filter((node) => node.props.accessibilityRole === "checkbox")
      .every((node) => node.props.disabled),
  );
});

test("MY 정책과 작성 동의·보기는 동일한 커뮤니티 전문을 표시하고 확인·취소를 유지한다", () => {
  const policy = setup("PolicyDocumentScreen");
  const sheet = setup("../diggle/components/CommunityPolicySheet");
  const texts = (tree) =>
    expand(tree)
      .filter((node) => node.type === "Text" && node.props.selectable)
      .map((node) => node.props.children);
  const expected = texts(policy.Screen({ document: "community" }));
  assert.ok(expected.some((value) => value.includes("다중 계정")));
  for (const isRequired of [true, false]) {
    let confirmed = 0,
      closed = 0;
    const tree = sheet.Screen({
      visible: true,
      isRequired,
      isBusy: false,
      error: "",
      onConfirm: () => confirmed++,
      onClose: () => closed++,
      onErrorDismiss() {},
    });
    assert.deepEqual(texts(tree), expected);
    const buttons = expand(tree).filter((node) => node.type === "Button");
    assert.deepEqual(
      buttons.map((button) => button.props.children),
      isRequired ? ["취소", "동의하고 작성하기"] : ["확인"],
    );
    buttons.at(-1).props.onPress();
    assert.equal(confirmed, 1);
    if (isRequired) {
      buttons[0].props.onPress();
      assert.equal(closed, 1);
    }
  }
});

test("탈퇴 설문 문구를 DB 사유 값으로 보내고, 실패는 알리되 이미 지워진 계정은 성공으로 본다", async () => {
  const sent = [];
  let failure = null,
    userError = null,
    provider = "kakao";
  const appleResults = [];
  const apple = {
    signInAsync: async (options) => {
      assert.deepEqual(JSON.parse(JSON.stringify(options)), { requestedScopes: [] });
      const result = appleResults.shift();
      if (result instanceof Error) throw result;
      return { authorizationCode: result };
    },
  };
  const module = { exports: {} };
  runInNewContext(
    ts.transpileModule(
      readFileSync(path.join(__dirname, "../src/screens/my/api/withdrawal.ts"), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    {
      module,
      exports: module.exports,
      // 취소 오류를 instanceof Error로 가려서 테스트와 같은 Error를 쓴다.
      Error,
      require: (name) => {
        if (name === "expo-apple-authentication") return apple;
        if (name === "react-native") return { Platform: { OS: "ios" } };
        if (name === "@/lib/supabase")
          return {
            supabase: {
              auth: {
                getUser: async () => ({
                  data: { user: { identities: [{ provider }] } },
                  error: userError,
                }),
              },
              functions: {
                invoke: async (fn, options) => {
                  sent.push([fn, options.body]);
                  return { error: failure };
                },
              },
            },
          };
        throw new Error(`unexpected require ${name}`);
      },
    },
  );
  const { withdrawAccount } = module.exports;
  await withdrawAccount({
    reasons: ["자주 사용하지 않아요.", "오류가 자주 생겨요.", "직접 작성"],
    detail: "그냥요",
  });
  await withdrawAccount({ reasons: ["다른 서비스를 이용해요."], detail: "" });
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
    ["account-withdrawal", { reasons: ["rarely_used", "frequent_error"], custom_text: "그냥요" }],
    ["account-withdrawal", { reasons: ["other_service"], custom_text: null }],
  ]);
  failure = new Error("withdrawal_failed");
  await assert.rejects(withdrawAccount({ reasons: ["자주 사용하지 않아요."], detail: "" }));
  userError = { code: "user_not_found" };
  await withdrawAccount({ reasons: ["자주 사용하지 않아요."], detail: "" });

  // 애플 가입자는 다시 인증한 코드를 같이 보내고, 취소하면 요청하지 않는다.
  failure = null;
  userError = null;
  provider = "apple";
  sent.length = 0;
  appleResults.push("apple-code");
  assert.equal(
    await withdrawAccount({ reasons: ["자주 사용하지 않아요."], detail: "" }),
    "withdrawn",
  );
  assert.deepEqual(
    sent.map(([, body]) => body.apple_authorization_code),
    ["apple-code"],
  );
  appleResults.push(Object.assign(new Error("canceled"), { code: "ERR_REQUEST_CANCELED" }));
  assert.equal(
    await withdrawAccount({ reasons: ["자주 사용하지 않아요."], detail: "" }),
    "cancelled",
  );
  assert.equal(sent.length, 1);
  appleResults.push(Object.assign(new Error("apple failed"), { code: "ERR_REQUEST_FAILED" }));
  await assert.rejects(withdrawAccount({ reasons: ["자주 사용하지 않아요."], detail: "" }));
  assert.equal(sent.length, 1);
});
