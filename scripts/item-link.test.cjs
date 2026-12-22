/* global __dirname */
const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const ts = require("typescript");
const { runInNewContext } = require("node:vm");
const source = readFileSync(path.join(__dirname, "../src/utils/itemLink.ts"), "utf8");
const loaded = { exports: {} };
runInNewContext(
  ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { module: loaded, exports: loaded.exports, URL },
);
const { classifyItemLink, findItemLink, isItemLink } = loaded.exports;

test("아이템 추가에서 한 글자씩 입력할 때 원문을 유지하고 제목과 함께 붙여넣어도 제출한다", async () => {
  const React = require("react");
  const state = [];
  const refs = [];
  let cursor = 0;
  let refCursor = 0;
  const mocks = {
    "react": {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], (next) => (state[index] = next)];
      },
      useRef: (initial) => (refs[refCursor++] ??= { current: initial }),
    },
    "expo-network": { getNetworkStateAsync: () => networkCheck() },
    "react-native": { ScrollView: "ScrollView", Text: "Text", View: "View" },
    "@/components/BottomSheet": { BottomSheet: "BottomSheet" },
    "@/components/Button": { Button: "Button" },
    "@/components/Field": { TextField: "TextField", HelperText: "HelperText" },
    "@/constants/messages": { TOAST_MESSAGES: { SYS_001: "연결 확인" } },
    "@/utils/itemLink": loaded.exports,
  };
  let network = { isConnected: true, isInternetReachable: true };
  let networkCheck = async () => network;
  const sheet = { exports: {} };
  const code = readFileSync(
    path.join(__dirname, "../src/screens/save/components/ItemLinkSheet.tsx"),
    "utf8",
  );
  runInNewContext(
    ts.transpileModule(code, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    { module: sheet, exports: sheet.exports, require: (name) => mocks[name] ?? require(name) },
  );
  const submitted = [];
  function render() {
    cursor = 0;
    refCursor = 0;
    const controls = {};
    function visit(node) {
      if (!React.isValidElement(node)) return;
      if (node.type === "BottomSheet") controls.toast = node.props.toastMessage;
      if (node.type === "TextField") controls.field = node.props;
      if (node.type === "Button" && node.props.children === "불러오기")
        controls.submit = node.props.onPress;
      if (node.type === "Button" && node.props.children === "취소")
        controls.cancel = node.props.onPress;
      React.Children.forEach(node.props.children, visit);
    }
    visit(
      sheet.exports.ItemLinkSheet({
        visible: true,
        onSubmit: (url) => submitted.push(url),
        onRequestClose() {},
      }),
    );
    return controls;
  }
  const link = "https://www.musinsa.com/products/123";
  for (const char of link) {
    const { field } = render();
    const next = field.value + char;
    field.onChangeText(next);
    assert.equal(render().field.value, next);
  }
  await render().submit();
  render().field.onChangeText(`좋은 상품 (${link})`);
  await render().submit();
  render().field.onChangeText(`${link},https://shop.example.com/other`);
  await render().submit();
  render().field.onChangeText("https://shop,.example.com/item");
  await render().submit();
  assert.deepEqual(submitted, [link, link, link]);
  assert.equal(render().field.isError, true);

  // BUG-178 오프라인이면 불러오지 않고 입력한 링크를 남긴 채 MSG-SYS-001을 띄운다.
  network = { isConnected: false, isInternetReachable: false };
  render().field.onChangeText(link);
  await render().submit();
  assert.deepEqual(submitted, [link, link, link]);
  assert.equal(render().field.value, link);
  assert.equal(render().toast, "연결 확인");

  // 연결을 확인하는 사이 취소하거나 링크를 바꾸면 늦게 온 결과로 예전 링크를 불러오지 않는다.
  network = { isConnected: true, isInternetReachable: true };
  for (const interrupt of [
    () => render().cancel(),
    () => render().field.onChangeText("https://a.com/x"),
  ]) {
    let resolveCheck;
    networkCheck = () => new Promise((resolve) => (resolveCheck = () => resolve(network)));
    render().field.onChangeText(link);
    const pending = render().submit();
    interrupt();
    resolveCheck();
    await pending;
  }
  assert.deepEqual(submitted, [link, link, link]);

  const nextLink = "https://shop.example.com/new";
  const checks = [];
  networkCheck = () => new Promise((resolve) => checks.push(resolve));
  render().field.onChangeText(link);
  const first = render().submit();
  render().field.onChangeText(nextLink);
  const second = render().submit();
  assert.equal(checks.length, 2, "변경한 링크는 첫 확인 중에도 바로 제출할 수 있다");
  checks[0](network);
  await first;
  assert.deepEqual(submitted, [link, link, link]);
  await render().submit();
  assert.equal(checks.length, 2, "첫 응답이 도착해도 새 링크의 중복 제출은 막는다");
  checks[1](network);
  await second;
  assert.deepEqual(submitted, [link, link, link, nextLink]);
});

test("유효한 포트는 그대로 두고 잘못된 호스트와 포트는 건너뛴다", () => {
  const first = "https://shop.example.com:443/item/42";
  const second = "https://second.example.com/item";
  assert.equal(findItemLink(`${first} ${second}`), first);
  assert.ok(isItemLink(first));
  for (const invalid of [
    "shop,.example.com",
    "shop..example.com",
    "-shop.example.com",
    "shop.example.com:65536",
    "shop.example.com:abc",
  ]) {
    const bad = `https://${invalid}/item`;
    assert.equal(isItemLink(bad), false);
    assert.equal(findItemLink(`${bad} ${second}`), second);
  }
});

test("쇼핑몰 주소는 통과하고 호스트가 성립하지 않는 값은 걸러진다", () => {
  for (const ok of [
    "https://www.musinsa.com/products/123",
    "https://m.29cm.co.kr/a/1",
    "https://ohou.se/productions/123",
  ])
    assert.ok(isItemLink(ok), ok);

  for (const no of [
    "http://www.musinsa.com/products/123",
    "https://ㅁㄴㅇㄹ",
    "https://.",
    "https://abc",
    "https://",
    "그냥 텍스트",
  ])
    assert.ok(!isItemLink(no), no);
});

test("제목과 함께 복사해도 첫 링크를 뽑는다", () => {
  const text = "엄청 좋은 바지\nhttps://www.musinsa.com/products/123";
  assert.equal(findItemLink(text), "https://www.musinsa.com/products/123");
  assert.equal(isItemLink(text), false);
});

test("공유 문장에서는 유효하지 않은 주소를 건너뛰고 첫 HTTPS 주소만 추출한다", () => {
  const first = "https://www.example.com/first-url";
  const second = "https://shop.example.com/second";
  for (const text of [
    `좋은 상품 ${first} 추천`,
    `좋은 상품 (${first}). 다음 상품 ${second}`,
    `“${first}”\n${second}`,
    `${first},${second}`,
    `${first}\u200b${second}`,
    `http://other.example.com https://bad https://bad..com ${first}`,
    `https://invalid?next=foo.com ${first}`,
  ]) {
    assert.equal(findItemLink(text), first, text);
    assert.equal(classifyItemLink(text), null);
  }
});

test("바깥 괄호 뒤에 붙은 문장과 다음 링크는 제외하고 주소 안의 괄호는 보존한다", () => {
  const first = "https://shop.example.com/item/42";
  const second = "https://shop.example.com/item/99";
  for (const [input, expected] of [
    [`추천 (${first})입니다.`, first],
    [`추천 (${first}) 입니다.`, first],
    [`(${first})(${second})`, first],
    [`(https://bad..com)(${second})`, second],
    [`추천 (${first}(소))입니다.`, `${first}(소)`],
    [`추천 [${first}(소)]입니다.`, `${first}(소)`],
    [`추천 （${first}）입니다.`, first],
    [`(${first}?variant=A)B&sku=42)입니다.`, `${first}?variant=A)B&sku=42`],
  ]) {
    assert.equal(findItemLink(input), expected, input);
  }
});

test("괄호로 감싼 링크 사이에 공백 없이 구분자가 있어도 첫 유효 주소를 선택한다", () => {
  const url = "https://shop.example.com/item/42?colors=red,blue";
  for (const separator of [",", ";", "，", "、"]) {
    assert.equal(findItemLink(`(https://bad..com)${separator}(${url})`), url);
    assert.equal(findItemLink(`(${url})${separator}(https://second.example.com)`), url);
    assert.equal(findItemLink(`https://bad..com${separator}[${url}]`), url);
  }
});

test("옵션의 여는 괄호는 남기고 SKU 뒤의 바깥 괄호와 문장만 제거한다", () => {
  const url = "https://shop.example.com/item/42?variant=A(B&sku=42";
  assert.equal(findItemLink(url), url);
  assert.equal(findItemLink(`(${url})`), url);
  assert.equal(findItemLink(`추천 (${url})입니다.`), url);
  assert.equal(findItemLink(`(${url}),(https://second.example.com)`), url);
});

test("주소 내부의 괄호, 쉼표, 쿼리의 중첩 URL과 프래그먼트는 보존한다", () => {
  for (const link of [
    "https://shop.example.com/products/가방(소)",
    "https://shop.example.com/item?variant=A)B&sku=42",
    "https://shop.example.com/item?variant=A)",
    "https://shop.example.com/p?a=1,2&next=https://other.example.com/path#info",
    "https://shop.example.com?color=블루&size=1",
  ]) {
    assert.equal(findItemLink(link), link);
    assert.equal(findItemLink(`추천 (${link})`), link);
    assert.ok(isItemLink(link));
  }
});

test("링크 없는 긴 공유 텍스트도 앱 주소 검사가 오래 걸리지 않는다", () => {
  // 공유 확장은 긴 글도 받는다. 예전 정규식은 이 입력에서 수 초씩 멈췄다.
  const started = Date.now();
  assert.equal(classifyItemLink("a.".repeat(60000)), "no_url");
  assert.ok(Date.now() - started < 300, `${Date.now() - started}ms`);
  assert.equal(classifyItemLink("이거 봐 musinsa://product/1"), "deeplink");
  assert.equal(classifyItemLink("x.musinsa://y"), "deeplink");
  assert.equal(classifyItemLink("https://ㅁㄴㅇㄹ"), "invalid_format");
  assert.equal(classifyItemLink("링크 없는 글"), "no_url");
});
