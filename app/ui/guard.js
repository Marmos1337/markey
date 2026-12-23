// MarKey is a program, not a web page: nothing the browser engine offers on its
// own may show through. One module for the whole window, loaded before any
// other script: no engine context menu, no reload / zoom / history / print /
// save / find / view-source / devtools keys, no new windows, nothing dragged
// out, no selecting the interface's own words. The native side turns off what
// has a switch (src-tauri/src/main.rs: WebView2 accelerator keys, zoom control,
// default menus, devtools); this file covers WKWebView, which has no such
// switches, and is a second line on Windows. MarHub's src/guard.ts is the same
// module: keep the two in step (docs/browser-leftovers.md).
//
// Text a person may want to take away (a converted phrase, the release notes)
// stays selectable (style.css lists it), and a right click there or in a text
// field opens MarKey's own small menu.
(function () {
  const ZOOM = new Set(["Equal", "Minus", "Digit0", "NumpadAdd", "NumpadSubtract", "Numpad0"]);
  // With the platform's command key: print, save, find, find next, view source, open a file, downloads, bookmark, location bar.
  const PAGE = new Set(["KeyP", "KeyS", "KeyF", "KeyG", "KeyU", "KeyO", "KeyJ", "KeyD", "KeyL", "KeyE"]);
  const WINDOW = new Set(["KeyN", "KeyT"]);
  const DEVTOOLS = new Set(["KeyI", "KeyJ", "KeyC", "KeyK"]);

  /**
   * Whether the engine would do something of its own with this key press, and
   * what. `press` is a KeyboardEvent (or its fields, in tests); the physical
   * key decides, so the answer is the same in the Russian layout. `editable`
   * is true inside a text field, where the caret and clipboard keys belong to
   * the field.
   */
  function blockedKey(press, mac, editable) {
    const code = press.code;
    if (code === "F5") return "reload";
    if (code === "F12") return "devtools";
    // Find next, caret browsing (WebView2 asks to turn it on).
    if (code === "F3" || code === "F7") return "page";
    if (code === "BrowserBack" || code === "BrowserForward" || press.key === "BrowserBack" || press.key === "BrowserForward") return "history";
    if (code === "BrowserRefresh" || press.key === "BrowserRefresh") return "reload";
    // Backspace used to mean «back»; outside a field it means nothing here.
    if (code === "Backspace" && !editable) return "history";

    const command = mac ? press.metaKey : press.ctrlKey;
    // AltGr (Ctrl + Alt on Windows) types letters in a field.
    if (!mac && press.ctrlKey && press.altKey && editable) return null;
    if (!command) {
      // Alt + arrows is «back / forward» on Windows; Option + arrows moves by word in a field on a Mac.
      if (press.altKey && (code === "ArrowLeft" || code === "ArrowRight") && !editable) return "history";
      // Ctrl + wheel is handled apart; Ctrl + keys on a Mac are the field's own (emacs keys), not the browser's.
      return null;
    }

    if (code === "KeyR") return "reload";
    if (ZOOM.has(code)) return "zoom";
    if (press.shiftKey && DEVTOOLS.has(code)) return "devtools";
    if (mac && press.altKey && (DEVTOOLS.has(code) || code === "KeyU")) return "devtools";
    if (PAGE.has(code)) return "page";
    if (WINDOW.has(code)) return "window";
    // Ctrl+H on Windows opens history; ⌘H on a Mac hides the program and stays.
    if (!mac && code === "KeyH") return "history";
    if (code === "BracketLeft" || code === "BracketRight") return "history";
    if (mac && (code === "ArrowLeft" || code === "ArrowRight") && !editable) return "history";
    // «Select all» outside a field would paint the whole interface as selected.
    if (code === "KeyA" && !editable) return "select";
    return null;
  }

  /** Mouse buttons that are not ours: the wheel button (auto-scroll, a link in a new window) and the two history buttons. */
  function blockedButton(button) {
    return button === 1 || button === 3 || button === 4;
  }

  /** A click that would leave the page or open a window: any modifier, any target, any address that is not this page. */
  function blockedLink(href, target, modified) {
    if (href === null || href === undefined) return false;
    if (modified || (target !== null && target !== undefined && target !== "" && target !== "_self")) return true;
    return !href.startsWith("#");
  }

  /** The menu for a place: a text field gets the four editing commands, copyable text only «Копировать», anything else nothing. */
  function menuFor(place, state, mac) {
    if (place === "chrome") return [];
    const keys = (letter) => (mac ? `⌘${letter}` : `Ctrl+${letter}`);
    const copy = { id: "copy", label: "Копировать", keys: keys("C"), disabled: !state.selection || Boolean(state.secret) };
    if (place === "text") return [copy];
    return [
      { id: "cut", label: "Вырезать", keys: keys("X"), disabled: !state.selection || state.readOnly || Boolean(state.secret) },
      copy,
      { id: "paste", label: "Вставить", keys: keys("V"), disabled: state.readOnly },
      { id: "selectAll", label: "Выделить всё", keys: keys("A"), disabled: state.empty },
    ];
  }

  /** Where a menu of `width` × `height` goes for a click at x, y: at the pointer, turned back inside the window near its edges. */
  function placeMenu(x, y, width, height, viewWidth, viewHeight, margin = 8) {
    const left = x + width + margin > viewWidth ? Math.max(margin, x - width) : x;
    const top = y + height + margin > viewHeight ? Math.max(margin, y - height) : y;
    return {
      left: Math.max(margin, Math.min(left, viewWidth - width - margin)),
      top: Math.max(margin, Math.min(top, viewHeight - height - margin)),
    };
  }

  const api = { blockedKey, blockedButton, blockedLink, menuFor, placeMenu, install };
  globalThis.MarKeyGuard = api;

  const TEXT_INPUTS = new Set(["text", "search", "url", "tel", "email", "password", "number"]);

  function fieldOf(target) {
    if (!(target instanceof Element)) return null;
    const field = target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
    if (field instanceof HTMLInputElement) return TEXT_INPUTS.has(field.type) ? field : null;
    return field instanceof HTMLElement ? field : null;
  }

  /**
   * Text the stylesheet leaves selectable (its user-select is the only list
   * there is). The property is not inherited: a line inside a selectable block
   * says «auto», so the nearest ancestor with a say decides.
   */
  function copyableOf(target) {
    for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      const select = style.userSelect || style.getPropertyValue("-webkit-user-select");
      if (select === "text" || select === "all") return el instanceof HTMLElement ? el : null;
      if (select === "none") return null;
    }
    return null;
  }

  const isMac = () => {
    const platform = document.documentElement.dataset.platform;
    // app.js names the platform once the first snapshot is in; until then, the engine does.
    return platform ? platform !== "windows" : !/Windows/.test(navigator.userAgent);
  };

  let menu = null;
  let menuField = null;
  let menuOpenedAt = 0;
  // A right click focuses the field, and the engine may scroll it into view a
  // moment later: that scroll is not the person leaving.
  const SETTLE_MS = 300;

  function closeMenu() {
    menu?.remove();
    menu = null;
    menuField = null;
  }

  function run(id) {
    const field = menuField;
    const isField = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
    if (id === "selectAll") {
      if (isField) field.select();
      else if (field) getSelection()?.selectAllChildren(field);
      return;
    }
    if (id !== "paste") {
      document.execCommand(id);
      return;
    }
    // The engine's own paste where it is allowed; otherwise the clipboard, typed in at the caret.
    if (document.execCommand("paste")) return;
    navigator.clipboard
      ?.readText()
      .then((text) => {
        if (text && field?.isConnected) {
          field.focus();
          document.execCommand("insertText", false, text);
        }
      })
      .catch(() => {});
  }

  function openMenu(x, y, target) {
    closeMenu();
    const field = fieldOf(target);
    const text = field ? null : copyableOf(target);
    if (!field && !text) return;
    if (text && getSelection()?.isCollapsed !== false) getSelection()?.selectAllChildren(text);
    const isField = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
    const selection = isField ? field.selectionStart !== field.selectionEnd : getSelection()?.isCollapsed === false;
    const items = menuFor(
      field ? "field" : "text",
      {
        selection,
        readOnly: isField && (field.readOnly || field.disabled),
        empty: isField ? field.value === "" : false,
        // A key typed into a password field is never handed to the clipboard.
        secret: field instanceof HTMLInputElement && field.type === "password",
      },
      isMac(),
    );
    const node = document.createElement("div");
    node.className = "ctx-menu";
    node.setAttribute("role", "menu");
    for (const item of items) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "ctx-item";
      row.setAttribute("role", "menuitem");
      row.disabled = item.disabled;
      const label = document.createElement("span");
      label.textContent = item.label;
      const keys = document.createElement("span");
      keys.className = "ctx-keys";
      keys.textContent = item.keys;
      row.append(label, keys);
      // The field keeps its focus and selection: the command acts on it.
      row.addEventListener("pointerdown", (event) => event.preventDefault());
      row.addEventListener("mousedown", (event) => event.preventDefault());
      row.addEventListener("click", () => {
        run(item.id);
        closeMenu();
      });
      node.append(row);
    }
    // Inside an open <dialog> the menu has to be in the top layer with it.
    const host = (target instanceof Element && target.closest("dialog[open]")) || document.body;
    host.append(node);
    const at = placeMenu(x, y, node.offsetWidth, node.offsetHeight, innerWidth, innerHeight);
    // The CSP allows no style attribute; the CSSOM is not one.
    node.style.setProperty("left", `${at.left}px`);
    node.style.setProperty("top", `${at.top}px`);
    node.dataset.from = `${at.left < x ? "right" : "left"}-${at.top < y ? "bottom" : "top"}`;
    void node.offsetWidth;
    node.classList.add("is-open");
    menu = node;
    menuField = field;
    menuOpenedAt = performance.now();
  }

  function onMenuKey(event) {
    if (!menu) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    event.stopPropagation();
    const rows = [...menu.querySelectorAll(".ctx-item:not(:disabled)")];
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement);
    const next = event.key === "ArrowDown" ? (at + 1) % rows.length : (at <= 0 ? rows.length : at) - 1;
    rows[next]?.focus();
  }

  /** Installs the guard on this window, once. Capture phase: it answers before any view does. */
  function install() {
    const root = document.documentElement;
    if (root.dataset.guard) return;
    root.dataset.guard = "on";

    addEventListener("blur", closeMenu);
    addEventListener("resize", closeMenu);
    document.addEventListener(
      "scroll",
      () => {
        if (performance.now() - menuOpenedAt > SETTLE_MS) closeMenu();
      },
      true,
    );
    document.addEventListener("wheel", closeMenu, { capture: true, passive: true });
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (menu && !(event.target instanceof Node && menu.contains(event.target))) closeMenu();
      },
      true,
    );
    document.addEventListener("keydown", onMenuKey, true);

    document.addEventListener(
      "contextmenu",
      (event) => {
        event.preventDefault();
        openMenu(event.clientX, event.clientY, event.target);
      },
      true,
    );

    document.addEventListener(
      "keydown",
      (event) => {
        if (blockedKey(event, isMac(), fieldOf(event.target) !== null)) event.preventDefault();
      },
      true,
    );

    // Ctrl + wheel, and a pinch on a trackpad (it arrives as Ctrl + wheel), would zoom the page.
    document.addEventListener(
      "wheel",
      (event) => {
        if (event.ctrlKey) event.preventDefault();
      },
      { capture: true, passive: false },
    );
    for (const gesture of ["gesturestart", "gesturechange", "gestureend"]) {
      document.addEventListener(gesture, (event) => event.preventDefault(), true);
    }

    for (const type of ["mousedown", "mouseup", "auxclick"]) {
      document.addEventListener(
        type,
        (event) => {
          if (blockedButton(event.button)) event.preventDefault();
        },
        true,
      );
    }
    document.addEventListener(
      "click",
      (event) => {
        const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
        if (link && blockedLink(link.getAttribute("href"), link.getAttribute("target"), event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
          event.preventDefault();
        }
      },
      true,
    );
    window.open = () => null;

    // Nothing is dragged out of the window (pictures, links, selected words), and nothing dropped on it opens.
    document.addEventListener(
      "dragstart",
      (event) => {
        if (!fieldOf(event.target)) event.preventDefault();
      },
      true,
    );
    for (const type of ["dragover", "drop"]) {
      document.addEventListener(
        type,
        (event) => {
          if (fieldOf(event.target)) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
        },
        true,
      );
    }
  }

  if (typeof document !== "undefined") install();
})();
