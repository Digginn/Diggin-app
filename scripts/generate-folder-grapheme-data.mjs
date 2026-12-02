import { Buffer } from "node:buffer";
import { readFile, writeFile } from "node:fs/promises";

const segmenterUrl = new URL(import.meta.resolve("unicode-segmenter/grapheme"));
const segmenterDirectory = new URL("./", segmenterUrl);
const { version } = JSON.parse(await readFile(new URL("package.json", segmenterDirectory), "utf8"));
const segmenter = await readFile(segmenterUrl, "utf8");

// Read the installed, pinned segmenter's exact category lookup, including
// overrides not present in its compressed range data.
const source = segmenter.replaceAll("from './", `from '${segmenterDirectory.href}`);
const moduleUrl = `data:text/javascript;base64,${Buffer.from(
  `${source}\nexport { cat, PAIR, isLinker };`,
).toString("base64")}`;
const { cat, PAIR, isLinker } = await import(moduleUrl);

const transitions = [];
const linkers = [];
let previous = -1;
for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
  // The SQL function derives Hangul LV/LVT directly, as the segmenter does.
  const category = codePoint >= 0xac00 && codePoint <= 0xd7a3 ? 0 : cat(codePoint);
  if (category !== previous) {
    transitions.push((codePoint << 4) | category);
    previous = category;
  }
  if (isLinker(codePoint)) linkers.push(codePoint);
}

const dataLines = [];
for (let start = 0; start < transitions.length; start += 12) {
  dataLines.push(`    ${transitions.slice(start, start + 12).join(", ")}`);
}
const data = [
  "  -- BEGIN GENERATED GRAPHEME DATA",
  `  -- unicode-segmenter ${version}. Regenerate with node scripts/generate-folder-grapheme-data.mjs.`,
  "  category_transitions constant integer[] := array[",
  dataLines.join(",\n"),
  "  ];",
  `  boundary_masks constant text := '${Array.from(PAIR).join("")}';`,
  `  indic_linkers constant integer[] := array[${linkers.join(", ")}];`,
  "  -- END GENERATED GRAPHEME DATA",
].join("\n");

const schemaUrl = new URL("../supabase/schemas/folders.sql", import.meta.url);
const schema = (await readFile(schemaUrl, "utf8")).replaceAll("\r\n", "\n");
const section = /^  -- BEGIN GENERATED GRAPHEME DATA\n[\s\S]*?^  -- END GENERATED GRAPHEME DATA$/m;
if (!section.test(schema)) throw new Error("Generated grapheme data markers are missing");
const generated = schema.replace(section, data);
if (process.argv.includes("--check")) {
  if (generated !== schema) throw new Error("Folder grapheme data is out of date");
} else {
  await writeFile(schemaUrl, generated);
}
