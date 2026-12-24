# How MarKey looks

The window follows the Mar house style: an ink capsule for the main action and
the selected item, white surfaces on cool paper, hairline borders, capsule
buttons. Dark theme is the same set of names with other values.

Everything lives in `app/ui/style.css`; the names are at its top.

| What | Value |
|---|---|
| Radii | small 10, control 14, card 20, panel and sheet 26, capsule for buttons and chips |
| Spacing | the kit's 4/8 scale (`--ds-space-*`), nothing in between |
| Titles | Inter 700 (`app/ui/fonts`, licence `Inter-OFL.txt` beside it), body in the system font |
| Motion | 150–250 ms ease-out; off with "reduce motion" |
| Window | 760×560 by default, 680×480 at the smallest; every sheet fits the smallest |

Rules the page keeps:

- A row, a card or a sheet never changes size when its state changes. The line
  under a form is reserved before there is anything to say in it.
- The first page has two faces, the request for access and the page itself;
  only one is shown, and they cross-fade.
- The state plate on the first page holds all four glyphs at once and fades
  between them, so the title never moves.
- Section tiles keep their colour; the selected one turns white on ink.

## States to look at

`app/ui/dev-mock.js` shows each of them on `http://127.0.0.1:4173`
(`python3 -m http.server 4173 --bind 127.0.0.1` in `app/ui`):

| Address | State |
|---|---|
| `/` | working |
| `/?perm=0` | no access to the keyboard (macOS) |
| `/?status=paused`, `starting`, `secure_input`, `unstable` | the other states of the core |
| `/?models=0` | no language models found |
| `/?update` | an update is waiting |
| `/?account=signedIn`, `pending`, `error` | MarMic ID: signed in, waiting for the browser, sign-in failed |
| `/?account=signedIn&sync=syncing`, `sync=error`, `words=1` | cloud sync: running, failed, words included |
| `/?empty` | empty lists |
| `/?notice=1` | a note from the core on start |
| `/?fail=save` | a setting that could not be saved |
| `/?windows` | the Windows skin |

## To check on a real Windows PC: NOT VERIFIED

**Status: NOT VERIFIED / не проверено.** The Windows skin was only looked at in
Chromium on a Mac; every item below is open.

1. Titles are in Inter, the rest in Segoe UI; nothing falls back to a serif.
2. The keys on "Горячие клавиши" stand four in a row and none is cut at 680×480.
3. The page starts below the 44 px title bar and the window can be dragged by it.
4. The thin scrollbar is drawn (the `scrollbar-color: auto` line for WebView2 is still there).
5. Dark theme follows the system and every label is readable.
6. Update sheet at 680×480: all four buttons are on one line.
