# Nothing of the browser shows through

MarKey's settings window is a web view (WKWebView on macOS, WebView2 on
Windows). Two layers keep the engine's own behaviour out, the same way as in
MarHub (`src/guard.ts` there is this window's `guard.js`):

- `app/ui/guard.js` — one module, the first script after the theme in
  `index.html`, capture-phase listeners on the document. Works the same in both
  engines.
- `app/src-tauri` — the switches that exist in Tauri 2.11.6 / wry 0.55.1 (read
  in their sources, not from memory): the window's entry in `tauri.conf.json`,
  `build_settings_window` in `src/main.rs` (the window has `"create": false`
  and is built in code, because the new-window and navigation handlers exist
  only on the builder), and WebView2's own settings through `with_webview`,
  which Tauri has no method for.

| What | Page (`guard.js`) | Native |
|---|---|---|
| Engine context menu | `contextmenu` cancelled everywhere; own menu only on text fields (Вырезать / Копировать / Вставить / Выделить всё) and on copyable text (Копировать). The API key field never offers «Вырезать» or «Копировать» | Windows: `AreDefaultContextMenusEnabled(false)` |
| Reload: F5, Ctrl/Cmd+R, Shift variants | `keydown` cancelled (by physical key, so the Russian layout is covered) | Windows: `AreBrowserAcceleratorKeysEnabled(false)` |
| Zoom: Ctrl/Cmd +/−/0, Ctrl+wheel, pinch | keys and `wheel` with Ctrl cancelled, WebKit `gesture*` cancelled | `zoomHotkeysEnabled: false` → WebView2 `IsZoomControlEnabled` and `IsPinchZoomEnabled` off; WKWebView has magnification off by default |
| Back / forward: Alt+arrows, Cmd+[ ], Cmd+arrows, mouse buttons 3/4, Backspace, swipe | keys cancelled outside text fields; `mousedown` / `mouseup` / `auxclick` for buttons 3 and 4 cancelled | wry leaves swipe navigation off on both systems; `on_navigation` admits only the app's own page |
| Print, save, find, view source, open file, downloads | Ctrl/Cmd+P, S, F, G, U, O, J, D, L, E, F3, F7 cancelled | Windows: accelerator keys off |
| Devtools: F12, Ctrl+Shift+I/J/C, Cmd+Alt+I | cancelled | the `devtools` cargo feature is not enabled, so release builds have no inspector (debug builds keep it) |
| New windows: middle click, Ctrl/Shift+click, `target=_blank`, `window.open` | cancelled; `window.open` returns `null` | `on_new_window(Deny)` |
| Dragging pictures, links, text out; dropping files in | `dragstart`, `dragover`, `drop` cancelled outside text fields; `-webkit-user-drag: none` | Tauri's drag-and-drop handler stays on, so a dropped file is an event, not a navigation |
| Selecting the interface's words, Ctrl/Cmd+A | `user-select: none` on the body; only fields, the converted phrase and the release notes are selectable | — |
| Rubber band | `overscroll-behavior: none` on every scroller | — |
| Error page, status bar, password and autofill offers, link previews | — | Windows: `IsBuiltInErrorPageEnabled(false)`, `IsStatusBarEnabled(false)`, `IsPasswordAutosaveEnabled(false)`; `generalAutofillEnabled: false`; macOS: `allowLinkPreview: false` |

Tests:

- `app/ui/test/guard.test.mjs` — which keys, buttons and links are cancelled
  and which are left alone; the menu's items and placement; that the page, the
  stylesheet and the Rust side still hold their half.
- `app/ui/test/guard-live.mjs` — the same on the real page in WebKit and
  Chromium (needs a served `app/ui` and Playwright; not part of CI).
- `cargo test -p rekey-app the_window_only nothing_of_the_browser`.

## To check on a real Windows PC (release build): NOT VERIFIED

**Status: NOT VERIFIED / не проверено.** Nothing below was run on Windows;
every item is open until someone goes through it on a real PC.

The Windows-only Rust block (`no_browser_leftovers`, `cfg(windows)`) and the
two new Windows dependencies (`webview2-com`, `windows-core`) were not compiled
on the Mac: first make sure `cargo build --release -p rekey-app` passes there.

1. The window opens from the tray icon and from the Start menu as before (it is
   now built in code, not by the configuration), with its size, minimum size
   and Mica background.
2. Right click on the page background, the sidebar, a card, the logo, a switch:
   no «Назад / Обновить / Сохранить как / Печать / Другие инструменты»
   anywhere. In «Попробуйте», the word field and the abbreviation fields:
   MarKey's own Вырезать / Копировать / Вставить / Выделить всё, and each one
   works. On the converted phrase and in the update's «Что нового»: only
   «Копировать», and it copies. In the API key field: «Вставить» works,
   «Копировать» is greyed out.
3. F5, Ctrl+R, Ctrl+Shift+R, Ctrl+F5: the window does not reload (the selected
   section and scroll position stay).
4. Ctrl + «+», «−», «0», Ctrl+wheel, pinch on a touchpad or touch screen: the
   page stays at 100 %.
5. Alt+←, Alt+→, Backspace outside a field, the mouse's side buttons, a
   two-finger swipe sideways: nothing navigates.
6. Ctrl+P, Ctrl+S, Ctrl+F, Ctrl+G, F3, Ctrl+U, Ctrl+O, Ctrl+J, Ctrl+H, F7: no
   dialog, bar or window appears.
7. F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C: no devtools.
8. Middle click anywhere (no auto-scroll cursor, no new window), Ctrl+click and
   Shift+click on any button: only the ordinary click's action.
9. Drag the logo or an app's icon out of the window: nothing is picked up. Drop
   a file from Explorer on the window: the page stays.
10. Drag the pointer across titles and descriptions, press Ctrl+A outside a
    field: nothing is highlighted. Inside a field Ctrl+A, C, X, V, Z work, and
    Ctrl+Z in «Попробуйте» still undoes the correction.
11. Wheel past the top and the bottom of every section and list: no bounce, no
    white strip. Scrollbars are still the thin ones without arrows.
12. WebView2's settings are applied right after the window is built, while the
    first page is already loading. If F5 or the browser's menu gets through
    with the keyboard focus outside the page (click the title bar first, then
    press F5), the settings have to be applied before the first navigation.
