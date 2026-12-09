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
const limitProductMemoEdit = (previous, next) =>
  text.limitTextEdit(previous, next, PRODUCT_MEMO_LIMIT, productMemoLength);

test("counts combined characters once and excludes CRLF, CR and LF", () => {
  assert.equal(productMemoLength("가\r\n👩‍👩‍👦\n\ne\u0301\r🇰🇷"), 4);
  assert.equal(productMemoLength("가\n \n나"), 3);
});

test("keeps the existing end of the memo when typing in the middle at 500", () => {
  const left = "가".repeat(499);
  const memo = left + "😀";
  assert.equal(limitProductMemoEdit(memo, left + "나😀"), memo);
  assert.equal(limitProductMemoEdit(memo, left + "\n😀"), left + "\n😀");
});

test("clips only the pasted part and does not split emoji", () => {
  const left = "가".repeat(498);
  assert.equal(limitProductMemoEdit(left + "나", left + "👩‍👩‍👦\n나머지나"), left + "👩‍👩‍👦\n나");
});
