/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function loadModule(path, resolve = require) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(join(__dirname, "..", path), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, { exports, require: resolve });
  return exports;
}

const text = loadModule("src/utils/text.ts");
const { PRODUCT_MEMO_LIMIT, productMemoLength } = loadModule(
  "src/screens/item-detail/domain/productMemo.ts",
  (id) => (id === "@/utils/text" ? text : require(id)),
);
const limitProductMemoEdit = (previous, next, selection) =>
  text.limitTextEdit(previous, next, PRODUCT_MEMO_LIMIT, productMemoLength, selection);

test("counts combined characters once and excludes CRLF, CR and LF", () => {
  assert.equal(productMemoLength("가\r\n👩‍👩‍👦\n\ne\u0301\r🇰🇷"), 4);
  assert.equal(productMemoLength("가\n \n나"), 3);
});

test("keeps the existing end of the memo when typing in the middle at 500", () => {
  const left = "가".repeat(499);
  const memo = left + "😀";
  const caret = { start: left.length, end: left.length };
  assert.equal(limitProductMemoEdit(memo, left + "나😀", caret), memo);
  assert.equal(limitProductMemoEdit(memo, left + "\n😀", caret), left + "\n😀");
});

test("clips only the pasted part and does not split emoji", () => {
  const left = "가".repeat(498);
  const caret = { start: left.length, end: left.length };
  assert.equal(limitProductMemoEdit(left + "나", left + "👩‍👩‍👦\n나머지나", caret), left + "👩‍👩‍👦\n나");
});

test("uses native UTF-16 selection offsets and keeps the existing prefix and suffix", () => {
  const previous = "👍🏽가나🇰🇷";
  const input = "👍🏽e\u0301👩‍👩‍👦다라🇰🇷";
  const selection = { start: "👍🏽".length, end: "👍🏽가나".length };
  assert.equal(text.limitTextEdit(previous, input, 4, text.textLength, selection), "👍🏽e\u0301👩‍👩‍👦🇰🇷");
  assert.equal(
    text.limitTextEdit(previous, input, 4, text.textLength, { start: 1, end: 2 }),
    previous,
  );
  assert.equal(
    text.limitTextEdit(previous, input, 4, text.textLength, { start: 0, end: 0 }),
    previous,
  );
  assert.equal(text.limitTextEdit(previous, input, 4, text.textLength, null), previous);
});
