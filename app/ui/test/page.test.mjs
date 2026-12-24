// The page and its script are edited apart; this keeps them talking about the
// same elements.
//
//   node --test "app/ui/test/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const html = read("index.html");
const js = read("app.js");
const css = read("style.css");
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

test("every element the script asks for by id is on the page", () => {
  const asked = new Set([...js.matchAll(/\$\("([a-z0-9-]+)"\)/g)].map((m) => m[1]));
  assert.ok(asked.size > 60, "the script's lookups were not found");
  const missing = [...asked].filter((id) => !ids.has(id));
  assert.deepEqual(missing, []);
});

test("no id is used twice", () => {
  const all = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), []);
});

test("the first page has two faces: asking for access, and the page itself", () => {
  const general = html.slice(html.indexOf('<section class="page mk-layer" data-page="general">'), html.indexOf("<!-- Hotkeys -->"));
  const faces = [...general.matchAll(/<div class="page-face[^"]*" id="([^"]+)"( hidden)?>/g)].map((m) => [m[1], Boolean(m[2])]);
  // The request is hidden until the core says access is missing.
  assert.deepEqual(faces, [["permission", true], ["general-main", false]]);
  const asking = general.slice(0, general.indexOf('id="general-main"'));
  for (const id of ["open-settings", "grant"]) assert.ok(asking.includes(`id="${id}"`), id);
  assert.match(js, /\$\("permission"\)\.hidden = !asking;\s*\$\("general-main"\)\.hidden = asking;/);
});

test("every state of the core has its words and its glyph", () => {
  const states = ["ready", "paused", "permission", "starting", "secure_input", "unstable"];
  const status = js.slice(js.indexOf("const STATUS = {"), js.indexOf("};", js.indexOf("const STATUS = {")));
  for (const state of states) {
    assert.match(status, new RegExp(`\\b${state}: \\[`), `no words for ${state}`);
    assert.ok(css.includes(`[data-state="${state}"]`), `no look for ${state}`);
  }
  // The line under the title keeps two lines; a state's words fit them at the smallest window.
  for (const [, detail] of status.matchAll(/\[\s*"[^"]*",\s*"([^"]*)"\s*\]/g)) {
    assert.ok(detail.length <= 56, `too long for two lines: ${detail}`);
  }
});

test("the stylesheet uses only the names it defines", () => {
  const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  // The kit's own names, and the colour its tiles carry (vendor/mar-ui/patterns.css).
  const kit = /^--(ds-|mar-|tile$)/;
  const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((name) => !kit.test(name) && !defined.has(name)), []);
});
