// guard.js on the real page, in real engines: WebKit (what WKWebView is) and
// Chromium (what WebView2 is). Not part of `node --test`: it needs Playwright
// and the UI served on localhost, where dev-mock.js stands in for the core.
//
//   cd app/ui && python3 -m http.server 4173 --bind 127.0.0.1 &
//   PLAYWRIGHT=/path/to/node_modules node app/ui/test/guard-live.mjs
//
// Every check does the real thing (presses the key, turns the wheel, clicks
// the button) and then looks at what happened to the page.

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(`${process.env.PLAYWRIGHT ?? process.cwd() + "/node_modules"}/`);
const { webkit, chromium } = require("playwright-core");
const url = process.env.MARKEY_UI ?? "http://localhost:4173/index.html";

/** Listeners after the guard's: what it left of each event. */
const PROBE = () => {
  window.__seen = [];
  window.__loads = (window.__loads ?? 0) + 1;
  for (const type of ["keydown", "wheel", "contextmenu", "mousedown", "auxclick", "dragstart", "drop", "dragover", "click"]) {
    window.addEventListener(type, (event) => window.__seen.push({ type, code: event.code, button: event.button, prevented: event.defaultPrevented }));
  }
};

async function check(engine, name, mac) {
  const browser = await engine.launch();
  const page = await browser.newPage({ viewport: { width: 760, height: 560 } });
  const popups = [];
  page.on("popup", (popup) => popups.push(popup));
  await page.goto(`${url}${mac ? "" : "?windows"}`);
  await page.waitForSelector(".nav-item.active");
  await page.evaluate(PROBE);
  await page.evaluate(() => (window.__marker = "same page"));
  const cmd = mac ? "Meta" : "Control";
  const last = (type) => page.evaluate((t) => window.__seen.filter((e) => e.type === t).at(-1), type);
  const done = [];
  const ok = (what) => done.push(what);

  // Keys, pressed with the focus on the page itself.
  await page.click(".content-header");
  const blocked = ["F5", "Shift+F5", `${cmd}+KeyR`, `${cmd}+Shift+KeyR`, `${cmd}+Equal`, `${cmd}+Minus`, `${cmd}+Digit0`, `${cmd}+KeyP`, `${cmd}+KeyS`, `${cmd}+KeyF`, `${cmd}+KeyG`, `${cmd}+KeyU`, `${cmd}+KeyO`, "F3", "F7", "F12", `${cmd}+Shift+KeyI`, `${cmd}+Shift+KeyJ`, `${cmd}+Shift+KeyC`, `${cmd}+KeyN`, `${cmd}+KeyT`, "Alt+ArrowLeft", "Alt+ArrowRight", `${cmd}+BracketLeft`, "Backspace", `${cmd}+KeyA`];
  for (const keys of blocked) {
    await page.keyboard.press(keys);
    const seen = await last("keydown");
    assert.equal(seen.prevented, true, `${name}: ${keys} got through`);
  }
  assert.equal(await page.evaluate(() => window.__marker), "same page", `${name}: the page was reloaded`);
  assert.equal(await page.evaluate(() => window.__loads), 1);
  assert.equal(await page.evaluate(() => String(getSelection())), "", `${name}: select-all highlighted the interface`);
  assert.equal(await page.evaluate(() => window.visualViewport?.scale ?? 1), 1);
  ok(`${blocked.length} browser keys cancelled, page not reloaded, nothing selected`);

  // Keys that stay: typing and the clipboard in a field, Tab, Escape.
  await page.click("#try-input");
  await page.keyboard.type("ghbdtn");
  for (const keys of [`${cmd}+KeyA`, `${cmd}+KeyC`, `${cmd}+KeyV`, `${cmd}+KeyZ`, "Backspace", "Alt+ArrowLeft", "Tab", "Escape"]) {
    await page.click("#try-input");
    await page.keyboard.press(keys);
    const seen = await last("keydown");
    assert.equal(seen.prevented, false, `${name}: ${keys} was taken from a field`);
  }
  ok("typing, clipboard and caret keys left to the field");

  // Zoom by Ctrl + wheel (a trackpad pinch arrives the same way).
  await page.mouse.move(500, 300);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -240);
  await page.keyboard.up("Control");
  await page.waitForTimeout(100);
  assert.equal((await last("wheel")).prevented, true, `${name}: Ctrl+wheel zooms`);
  await page.mouse.wheel(0, 120);
  // Long enough for a smooth scroll to end: a scroll closes the menu opened next.
  await page.waitForTimeout(600);
  assert.equal((await last("wheel")).prevented, false, `${name}: the plain wheel no longer scrolls`);
  ok("Ctrl+wheel cancelled, plain wheel scrolls");

  // The engine's menu never opens; ours only where there is text to work on.
  for (const selector of [".content-header", ".sidebar", ".hero-title", ".brand-mark", ".nav-item.active"]) {
    await page.click(selector, { button: "right" });
    assert.equal((await last("contextmenu")).prevented, true, `${name}: browser menu on ${selector}`);
    assert.equal(await page.locator(".ctx-menu").count(), 0, `${name}: a menu on ${selector}`);
  }
  await page.fill("#try-input", "ghbdtn");
  await page.click("#try-input", { button: "right" });
  assert.equal((await last("contextmenu")).prevented, true);
  assert.deepEqual(await page.locator(".ctx-menu .ctx-item span:first-child").allTextContents(), ["Вырезать", "Копировать", "Вставить", "Выделить всё"]);
  assert.deepEqual(await page.locator(".ctx-menu .ctx-keys").allTextContents(), mac ? ["⌘X", "⌘C", "⌘V", "⌘A"] : ["Ctrl+X", "Ctrl+C", "Ctrl+V", "Ctrl+A"]);
  const box = await page.locator(".ctx-menu").boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 760 && box.y + box.height <= 560, `${name}: the menu leaves the window`);
  await page.locator(".ctx-item", { hasText: "Выделить всё" }).click();
  assert.equal(await page.locator(".ctx-menu").count(), 0);
  assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.activeElement.selectionStart, document.activeElement.selectionEnd]), ["try-input", 0, 6]);
  await page.click("#try-input", { button: "right" });
  await page.locator(".ctx-item", { hasText: "Вырезать" }).click();
  assert.equal(await page.inputValue("#try-input"), "", `${name}: «Вырезать» did not cut`);
  await page.click("#try-input", { button: "right" });
  assert.deepEqual(await page.locator(".ctx-item").evaluateAll((rows) => rows.map((row) => row.disabled)), [true, true, false, true]);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".ctx-menu").count(), 0, `${name}: Escape leaves the menu open`);
  await page.click("#try-output", { button: "right" });
  assert.deepEqual(await page.locator(".ctx-menu .ctx-item span:first-child").allTextContents(), ["Копировать"]);
  await page.mouse.click(600, 30);
  assert.equal(await page.locator(".ctx-menu").count(), 0, `${name}: a click elsewhere leaves the menu open`);
  ok("no engine menu anywhere; own menu on a field (4 commands, they work) and on copyable text");

  // Mouse buttons 3 / 4 (history) and the wheel button (auto-scroll, new window).
  for (const button of [1, 3, 4]) {
    const prevented = await page.evaluate((b) => {
      const target = document.querySelector(".hero-title");
      const down = new MouseEvent("mousedown", { button: b, bubbles: true, cancelable: true });
      const aux = new MouseEvent("auxclick", { button: b, bubbles: true, cancelable: true });
      target.dispatchEvent(down);
      target.dispatchEvent(aux);
      return down.defaultPrevented && aux.defaultPrevented;
    }, button);
    assert.equal(prevented, true, `${name}: mouse button ${button}`);
  }
  await page.mouse.click(500, 300, { button: "middle" });
  ok("mouse buttons 1, 3, 4 cancelled");

  // Nothing opens a window or leaves the page.
  assert.equal(await page.evaluate(() => window.open("https://example.com")), null);
  const linkPrevented = await page.evaluate(() => {
    const results = [];
    for (const [href, target, init] of [["https://example.com/", "_blank", {}], ["https://example.com/", "", {}], ["#x", "", { ctrlKey: true }], ["#x", "", { metaKey: true }], ["#x", "", { shiftKey: true }]]) {
      const link = document.createElement("a");
      link.href = href;
      if (target) link.target = target;
      link.textContent = "link";
      document.querySelector(".page.is-current").append(link);
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
      link.dispatchEvent(click);
      results.push(click.defaultPrevented);
      link.remove();
    }
    return results;
  });
  assert.deepEqual(linkPrevented, [true, true, true, true, true]);
  await page.waitForTimeout(200);
  assert.equal(popups.length, 0, `${name}: a window opened`);
  assert.ok(page.url().startsWith(url), `${name}: the page navigated to ${page.url()}`);
  ok("window.open, target=_blank, modified clicks and outside links cancelled");

  // Nothing is dragged out, nothing dropped in opens.
  const drags = await page.evaluate(() => {
    const out = [];
    for (const selector of [".brand-mark", ".hero-title", ".nav-item"]) {
      const event = new DragEvent("dragstart", { bubbles: true, cancelable: true });
      document.querySelector(selector).dispatchEvent(event);
      out.push(event.defaultPrevented);
    }
    for (const type of ["dragover", "drop"]) {
      const event = new DragEvent(type, { bubbles: true, cancelable: true });
      document.querySelector(".content").dispatchEvent(event);
      out.push(event.defaultPrevented);
    }
    return out;
  });
  assert.deepEqual(drags, [true, true, true, true, true]);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".brand-mark")).getPropertyValue("-webkit-user-drag")), "none");
  ok("dragstart, dragover, drop cancelled; pictures are not draggable");

  // The interface's words are not selectable; fields and results are.
  // user-select is not inherited: the nearest ancestor that says something decides.
  const select = (selector) => page.evaluate((s) => {
    for (let el = document.querySelector(s); el; el = el.parentElement) {
      const style = getComputedStyle(el);
      const value = style.userSelect || style.getPropertyValue("-webkit-user-select");
      if (value !== "auto") return value;
    }
    return "auto";
  }, selector);
  for (const selector of [".hero-title", ".nav-item", ".row-detail", ".group-header", ".brand-name"]) assert.equal(await select(selector), "none", `${name}: ${selector} is selectable`);
  for (const selector of ["#try-input", "#try-output", "#update-notes"]) assert.equal(await select(selector), "text", `${name}: ${selector} is not selectable`);
  await page.evaluate(() => document.querySelector(".page.is-current").scrollTo(0, 0));
  await page.mouse.move(300, 90);
  await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 5 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => String(getSelection())), "", `${name}: a drag selected the interface`);
  ok("interface text not selectable, fields and results are");

  // No rubber band on whatever scrolls.
  const bouncy = await page.evaluate(() => {
    const out = [];
    for (const el of [document.documentElement, document.body, ...document.querySelectorAll("*")]) {
      const style = getComputedStyle(el);
      const scrolls = el === document.documentElement || el === document.body || /auto|scroll/.test(style.overflowY);
      if (scrolls && style.overscrollBehaviorY !== "none") out.push(el.id || el.className || el.tagName);
    }
    return out;
  });
  assert.deepEqual(bouncy, [], `${name}: these still bounce`);
  ok("overscroll-behavior none on every scroller");

  await browser.close();
  return done;
}

let failed = false;
for (const [engine, name, mac] of [[webkit, "WebKit as macOS", true], [chromium, "Chromium as Windows", false]]) {
  try {
    const done = await check(engine, name, mac);
    console.log(`ok   ${name}`);
    for (const line of done) console.log(`       ${line}`);
  } catch (error) {
    failed = true;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
