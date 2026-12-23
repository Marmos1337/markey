// The page's half of «nothing of the browser shows through» (guard.js), and
// that the stylesheet, the page and the Rust side still hold theirs.
//
//   node --test "app/ui/test/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const scope = {};
vm.runInNewContext(read("guard.js"), scope);
const { blockedKey, blockedButton, blockedLink } = scope.MarKeyGuard;
// Objects made in the vm's realm are not deepEqual to ours; plain copies are.
const plain = (value) => JSON.parse(JSON.stringify(value));
const menuFor = (...args) => plain(scope.MarKeyGuard.menuFor(...args));
const placeMenu = (...args) => plain(scope.MarKeyGuard.placeMenu(...args));

const press = (code, mods = "") => ({
  code,
  key: code,
  ctrlKey: mods.includes("ctrl"),
  metaKey: mods.includes("meta"),
  altKey: mods.includes("alt"),
  shiftKey: mods.includes("shift"),
});

test("reload, zoom, print, save, find, view source and devtools keys are cancelled on both systems", () => {
  for (const [mac, cmd] of [[true, "meta"], [false, "ctrl"]]) {
    for (const editable of [false, true]) {
      assert.equal(blockedKey(press("F5"), mac, editable), "reload");
      assert.equal(blockedKey(press("F5", "shift"), mac, editable), "reload");
      assert.equal(blockedKey(press("F5", cmd), mac, editable), "reload");
      assert.equal(blockedKey(press("KeyR", cmd), mac, editable), "reload");
      assert.equal(blockedKey(press("KeyR", `${cmd} shift`), mac, editable), "reload");
      for (const code of ["Equal", "Minus", "Digit0", "NumpadAdd", "NumpadSubtract", "Numpad0"]) {
        assert.equal(blockedKey(press(code, cmd), mac, editable), "zoom", code);
        assert.equal(blockedKey(press(code, `${cmd} shift`), mac, editable), "zoom", code);
      }
      for (const code of ["KeyP", "KeyS", "KeyF", "KeyG", "KeyU", "KeyO", "KeyJ", "KeyD", "KeyL", "KeyE"]) {
        assert.equal(blockedKey(press(code, cmd), mac, editable), "page", code);
      }
      assert.equal(blockedKey(press("F3"), mac, editable), "page");
      assert.equal(blockedKey(press("F7"), mac, editable), "page");
      assert.equal(blockedKey(press("F12"), mac, editable), "devtools");
      for (const code of ["KeyI", "KeyJ", "KeyC"]) {
        assert.equal(blockedKey(press(code, `${cmd} shift`), mac, editable), "devtools", code);
      }
      assert.equal(blockedKey(press("KeyN", cmd), mac, editable), "window");
      assert.equal(blockedKey(press("KeyT", cmd), mac, editable), "window");
      assert.equal(blockedKey(press("BracketLeft", cmd), mac, editable), "history");
      assert.equal(blockedKey(press("BrowserBack"), mac, editable), "history");
    }
  }
  assert.equal(blockedKey(press("KeyI", "meta alt"), true, false), "devtools");
  assert.equal(blockedKey(press("KeyH", "ctrl"), false, false), "history");
});

test("back and forward keys are cancelled outside a field and left to the caret inside one", () => {
  assert.equal(blockedKey(press("ArrowLeft", "alt"), false, false), "history");
  assert.equal(blockedKey(press("ArrowRight", "alt"), false, false), "history");
  assert.equal(blockedKey(press("ArrowLeft", "alt"), false, true), null);
  assert.equal(blockedKey(press("ArrowLeft", "meta"), true, false), "history");
  assert.equal(blockedKey(press("ArrowLeft", "meta"), true, true), null);
  assert.equal(blockedKey(press("Backspace"), true, false), "history");
  assert.equal(blockedKey(press("Backspace"), true, true), null);
});

test("typing, the clipboard, undo and the window's own keys are left alone", () => {
  for (const [mac, cmd] of [[true, "meta"], [false, "ctrl"]]) {
    for (const code of ["KeyC", "KeyV", "KeyX", "KeyZ", "KeyA"]) {
      assert.equal(blockedKey(press(code, cmd), mac, true), null, code);
    }
    assert.equal(blockedKey(press("KeyZ", `${cmd} shift`), mac, true), null);
    for (const code of ["Tab", "Enter", "Escape", "Space", "ArrowDown", "ArrowLeft", "KeyR", "Digit0", "F1"]) {
      assert.equal(blockedKey(press(code), mac, false), null, code);
    }
    // «Select all» outside a field would highlight the whole interface.
    assert.equal(blockedKey(press("KeyA", cmd), mac, false), "select");
  }
  // ⌘H hides, ⌘Q quits, ⌘W closes, ⌘M minimises: the system's, not the browser's.
  for (const code of ["KeyH", "KeyQ", "KeyW", "KeyM"]) assert.equal(blockedKey(press(code, "meta"), true, false), null, code);
  // Ctrl on a Mac is not the command key; AltGr types letters on Windows.
  assert.equal(blockedKey(press("KeyR", "ctrl"), true, false), null);
  assert.equal(blockedKey(press("KeyE", "ctrl alt"), false, true), null);
});

test("the wheel button and the history buttons are not ours; left and right are", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(blockedButton), [false, true, false, true, true]);
});

test("a link never leaves the page or opens a window", () => {
  assert.equal(blockedLink("https://github.com/Marmos1337/MarKey", null, false), true);
  assert.equal(blockedLink("#notes", "_blank", false), true);
  assert.equal(blockedLink("#notes", null, true), true);
  assert.equal(blockedLink("#notes", null, false), false);
  assert.equal(blockedLink("#notes", "_self", false), false);
  assert.equal(blockedLink(null, null, true), false);
});

test("the menu: four commands in a field, «Копировать» on copyable text, nothing on the interface", () => {
  assert.deepEqual(menuFor("chrome", { selection: true, readOnly: false, empty: false }, true), []);
  const field = menuFor("field", { selection: true, readOnly: false, empty: false }, true);
  assert.deepEqual(field.map((i) => i.label), ["Вырезать", "Копировать", "Вставить", "Выделить всё"]);
  assert.deepEqual(field.map((i) => i.keys), ["⌘X", "⌘C", "⌘V", "⌘A"]);
  assert.ok(field.every((i) => !i.disabled));
  assert.deepEqual(menuFor("field", { selection: true, readOnly: false, empty: false }, false).map((i) => i.keys), ["Ctrl+X", "Ctrl+C", "Ctrl+V", "Ctrl+A"]);
  const empty = menuFor("field", { selection: false, readOnly: false, empty: true }, true);
  assert.deepEqual(empty.map((i) => i.disabled), [true, true, false, true]);
  const readOnly = menuFor("field", { selection: true, readOnly: true, empty: false }, true);
  assert.deepEqual(readOnly.map((i) => i.disabled), [true, false, true, false]);
  // The API key field: it can be replaced, never copied out.
  const secret = menuFor("field", { selection: true, readOnly: false, empty: false, secret: true }, true);
  assert.deepEqual(secret.map((i) => i.disabled), [true, true, false, false]);
  const text = menuFor("text", { selection: true, readOnly: false, empty: false }, true);
  assert.deepEqual(text.map((i) => i.label), ["Копировать"]);
});

test("the menu opens at the pointer and turns back inside the window", () => {
  assert.deepEqual(placeMenu(100, 100, 200, 140, 760, 560), { left: 100, top: 100 });
  assert.deepEqual(placeMenu(700, 500, 200, 140, 760, 560), { left: 500, top: 360 });
  assert.deepEqual(placeMenu(4, 4, 200, 140, 760, 560), { left: 8, top: 8 });
  const tiny = placeMenu(100, 100, 200, 140, 180, 120);
  assert.ok(tiny.left >= 8 || tiny.top >= 8);
});

test("the page loads the guard before every other script but the theme", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts.slice(0, 2), ["theme.js", "guard.js"]);
  assert.doesNotMatch(html, /target\s*=\s*"_blank"/);
});

test("the stylesheet keeps the interface unselectable, undraggable and without a rubber band", () => {
  const css = read("style.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /body\.ds-desktop\s*{[^}]*user-select:\s*none/);
  assert.match(css, /img,\s*a,\s*svg\s*{[^}]*-webkit-user-drag:\s*none/);
  const rubber = css.match(/([^{}]+){\s*overscroll-behavior:\s*none;?\s*}/);
  assert.ok(rubber, "no overscroll rule");
  for (const scroller of ["html", "body", ".sidebar", ".page", ".app-list", ".abbr-list", ".update-notes", ".account-menu-body"]) {
    assert.ok(rubber[1].split(",").map((s) => s.trim()).includes(scroller), scroller);
  }
  // Whatever scrolls is on that list.
  const scrollers = [...css.matchAll(/([^{}]+){[^{}]*overflow(?:-y)?:\s*(?:auto|scroll)/g)].map((m) => m[1].trim());
  assert.ok(scrollers.length >= 5);
});

test("the native side holds its half", () => {
  const rust = read("../src-tauri/src/main.rs");
  for (const piece of [
    "NewWindowResponse::Deny",
    ".on_navigation(is_own_page)",
    "SetAreDefaultContextMenusEnabled(false)",
    "SetAreBrowserAcceleratorKeysEnabled(false)",
    "SetIsBuiltInErrorPageEnabled(false)",
    "SetIsPasswordAutosaveEnabled(false)",
  ]) {
    assert.ok(rust.includes(piece), piece);
  }
  const conf = JSON.parse(read("../src-tauri/tauri.conf.json"));
  const [win] = conf.app.windows;
  assert.equal(win.create, false);
  assert.equal(win.zoomHotkeysEnabled, false);
  assert.notEqual(win.devtools, true);
  assert.doesNotMatch(read("../src-tauri/Cargo.toml").match(/^tauri = .*$/m)[0], /devtools/);
});
