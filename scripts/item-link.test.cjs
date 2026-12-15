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

test("주소 내부의 괄호, 쉼표, 쿼리의 중첩 URL과 프래그먼트는 보존한다", () => {
  for (const link of [
    "https://shop.example.com/products/가방(소)",
    "https://shop.example.com/p?a=1,2&next=https://other.example.com/path#info",
    "https://shop.example.com?color=블루&size=1",
  ]) {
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
