# AGENTS.md — neuralhijack.net

Guidance for any coding agent (Claude Code, Copilot, Codex, Cursor, …) working in this repo.
Read it all before changing anything. Rules marked **MUST** are not negotiable without the owner's say-so.
Where this file and the code disagree, say so to the owner instead of quietly picking one.

## Vision

neuralhijack.net is a website that behaves like a **command prompt**, built only from HTML, CSS and
JavaScript that runs in any phone or computer browser. No installs, no accounts, no build step.

- **Primary content:** learning/study tools and games: math, language, and later science, biology
  and other subjects, plus data explorations.
- **Learning engine (long-term):** subjects share one drill/study engine that loads content from data
  files, records speed and accuracy, works out what the user knows, and adapts what it shows next to
  improve learning and retention.
- **Testbed:** a home for other projects, starting with a hex-war strategy game developed in a
  separate repo and served from `lab/hexwar/`.
- **A filesystem to explore:** users move around the site with a few shell commands (`ls`, `cd`,
  `run`, `help`) and `help` describes every folder and app.
- **Mobile:** touch devices get an **on-screen keyboard made in HTML/CSS/JS**, never the OS keyboard.
- **Look:** a green CRT terminal (scanlines, glow, Share Tech Mono).

When a choice comes up, pick the one that keeps the site static, fast on cheap phones, and terminal-like.

## Hard rules

1. **MUST keep prompt I/O inside the prompt hierarchy.** When a page shows the prompt, echoed
   commands, output, errors, questions, scores and help text all go in as `.shell-line` rows inside
   `#shell`. Long output pages through the shell's row window (see "Viewport"). Never add overlays, modals, toasts, pagers or
   `document.body` children to show prompt text. This rule has been broken before (a full-screen
   "screen viewer" for `help`/`ls`); check for it in every change. See "Prompt layouts" for what a
   page may change.
2. **MUST keep the custom prompt.** The prompt is a hand-built editor. Do not replace it with
   `<input>`, `<textarea>`, `contenteditable`, or a hidden focused input to bring up the OS keyboard.
3. **MUST send every keystroke through one input function,** `NeuralHijackPrompt.input(key)`.
   Physical `keydown` and on-screen keyboard taps both call it with standard
   [`KeyboardEvent.key`](https://developer.mozilla.org/en-US/docs/Web/API/UI_Events/Keyboard_event_key_values)
   names (`"a"`, `"Enter"`, `"Backspace"`, `"ArrowLeft"`, …). Pages hook in through `pageConfig`
   and never keep a second text buffer or add their own `keydown` listener.
4. **MUST stay static.** Plain files served by GitHub Pages. No bundler, no framework, no server code,
   no `npm install` needed to run the site. A CDN `<script>` (e.g. D3 v7) is fine if it earns its place.
5. **MUST use relative links and asset paths.** No leading `/`, and never hardcode
   `www.neuralhijack.net` or the GitHub repo path. Resolve site-map destinations with
   `new URL(href, siteRoot)`. The site has to work from a local static server and from Pages.
   (`file://` isn't required, because loading data files needs HTTP.)
6. **MUST NOT commit to `main`.** `main` is production (see "Workflow").
7. Put user-typed text and loaded content into the DOM with `textContent`, never `innerHTML`.
8. Don't execute arbitrary path input. `run` only launches apps registered in the site map.

## The shell

### DOM contract

`#shell` is the prompt root. On the home page it is `<cell id="shell">` (custom tag, styled in
`styles.css`); keep the id and the structure even if the tag changes.

```html
<cell id="shell">                         <!-- prompt root: everything the prompt shows lives here -->
  <div class="shell-line">                <!-- echoed command or output row; `hidden` when outside the window -->
    <p><span>&gt; </span><span>ls</span></p>
  </div>
  <div class="shell-line">                <!-- the newest line is the active line -->
    <p>
      <span>&gt; </span>                  <!-- prefix -->
      <span>typed text</span>             <!-- the buffer: the only place the input text lives -->
    </p>
    <p class="cursor-line">               <!-- cursor overlay, moved to each new active line -->
      <span class="hide">__</span>        <!-- invisible spacer, prefix width -->
      <span id="cursor-position" class="hide">____</span> <!-- invisible, one char per char before the cursor -->
      <span class="blink">█</span>
    </p>
  </div>
</cell>
```

The text stays in one `<span>` and the cursor is a second `<p>` positioned over it. Invisible spacer
characters push the block cursor to the right column, which works because the font is monospace.
This overlay cursor is the owner's design: keep it. (The refactored engine on
`feature/first-data-plot` splits the text into before/under/after-cursor spans; port its features
onto this structure instead.)

### Prompt layouts

Every page picks one of these. The rules inside `#shell` stay the same in all of them; what changes
is where `#shell` sits and how many lines it shows.

| Layout | Used by | What's allowed |
|---|---|---|
| **standard** | home prompt, first versions of study apps | `#shell` is the main content and shows as many rows as fit on screen. |
| **docked** | data plot, apps with a visualization | The visualization comes first and `#shell` is docked below it (above the on-screen keyboard on mobile). The page caps the rows with `historyLimit` (the plot uses 3) and may turn off command echo. |
| **headless** | rain game, advanced games | `#shell` isn't shown. The app draws its own UI (HUD, start/pause screens) and handles keys in `pageConfig.onKey`. Input still goes through `NeuralHijackPrompt.input`; `Escape` still leaves. |

Simple apps start as **standard** and may move to **docked** or **headless** as they grow. Their own
visuals and game UI live outside `#shell`. Anything worded like prompt output (command results,
errors, help) still goes in `#shell`, or isn't shown at all on a headless page. Don't invent a fourth
place for it.

### Viewport (no scrollbars)

- The page MUST NOT get a scrollbar from the prompt, and `#shell` is not a scroll box. `js/input.js`
  shows only the rows that fit, counting up from the newest. Rows outside that window stay in `#shell`
  with the `hidden` attribute.
- The window ends at the bottom of the visible viewport (`visualViewport`), or at the top of
  `#keyboard` when the on-screen keyboard is showing. The engine watches `#keyboard` with a
  ResizeObserver; if a page changes the layout some other way, call `NeuralHijackPrompt.refit()`.
- `historyLimit` is an optional cap on the row count. Leave it unset to fill the screen.
- Mouse wheel, a vertical swipe on `#shell`, and PageUp/PageDown move the window back through older
  rows. Typing or new output jumps back to the newest.
- Elements marked `data-nh-pwd` (the home `<h1>`) show `neuralhijack/<current folder>` and update on
  `cd`.

### Commands and the site map

- `js/site-map.js` is the one registry of directories, pages and apps. Every directory and app has a
  `description`, which is what `help` and `ls` display. An app is a file-like entry in its folder:
  `path` is `<parent>/<name>` (e.g. `math/addition/facts`), matching its HTML file.
- Built-ins (shared by every page, handled in `js/input.js`):
  - `help [name]`: commands available here; with a name, describes that folder, app or command.
  - `about`: the current page.
  - `ls [path]`: the folders and apps at a location.
  - `cd <path>`: move around (`..`, `/`, relative and absolute paths). `pwd` shows where you are.
  - `run <app>`: launch a registered app by path (`run math/addition/facts`, or `run facts` inside
    `math/addition`) or alias. Paths resolve from the current folder first, then from the root.
  - `exit` or `Escape`: go to the page's exit target.
  - `clear` / `cls`: empty `#shell`.
  - `fullscreen`: toggle the browser's fullscreen mode (desktop and laptop).
  - `keyboard [layout|on|off]`: show, hide or switch the on-screen keyboard.
- Short aliases (`addition`, `rain`, …) are fine as long as they're listed in the site map.
- Pages configure the prompt with `window.pageConfig` before loading `js/input.js`: `pageId`,
  `siteRoot` (relative, e.g. `'../../'`), `currentDirectory`, `exitTarget`, `layout`
  (`standard` | `docked` | `headless`), `promptPrefix`, `historyLimit` (optional cap on visible
  rows), `echoCommands`, `silentErrors`, `inputFilter` (RegExp or function for allowed characters),
  `keyboard` (see below), `commands` (help text plus optional `run` handlers),
  `onCommand(text, ctx)` for a page's own grammar (`mu=2`), and `onKey(key)` for headless apps.
- Pages talk to the prompt only through `NeuralHijackPrompt`: `print(text, className)` writes rows
  above the active line, `setPrompt(prefix, { typeMs })` puts a question in the active line's prefix,
  `getText()` / `setText()` read and replace the buffer, `clear()`, and `input(key)`. The `ctx`
  passed to `onCommand` has the same helpers plus `row` (the echoed line, e.g. to mark it `.correct`)
  and `exit()`.
- Keep `help` text in sync with the commands a page actually accepts.
- Share behaviour through `js/`; don't copy the prompt into pages. Study apps use the study engine
  (below); the math drills share `math/facts.js` on top of it.

### Keyboard handling

- The keydown listener **deliberately blocks browser defaults**, including shortcuts, so the page
  behaves like a terminal. Browser features the user needs come back as prompt commands (`fullscreen`
  first). Some shortcuts can't be blocked at all (Ctrl/Cmd+W, Ctrl+T, Ctrl+N in most browsers), so
  don't build on top of them.
- Keys handled by the editor: printable characters, `Backspace`, `Delete`, `Enter`, `ArrowLeft/Right`,
  `Home`/`End`, and `ArrowUp/Down` for history. Pages can restrict the allowed characters (digits only
  on arithmetic drills).

## On-screen keyboard

`js/keyboard.js` (`NeuralHijackKeyboard`), loaded on every page before `js/input.js`.

- **Layouts:** `full` (numbers, letters, `/ . - =`), `letters`, and `numpad` (digits, `. -`). All
  three have `esc`, backspace (hold to repeat) and enter. `full` and `letters` have one-shot shift.
- A **toggle key** cycles through the layouts the page allows (its label names the next one:
  `abc`, `123`, `a1`). The home prompt defaults to `full`. A page restricts its layouts with
  `pageConfig.keyboard`, e.g. `{ layouts: ['numpad'], default: 'numpad' }` for arithmetic drills; the
  toggle is hidden when only one layout is allowed.
- **`esc` is required:** on a phone it is the only way out of a drill or game.
- **Shown automatically on touch devices** (`(any-pointer: coarse)`). A real hardware keypress hides
  an auto-shown keyboard (e.g. an iPad with a keyboard case). The prompt's `keyboard [layout|on|off]`
  command shows, hides or switches it by hand (and that choice sticks). Use it to test on desktop.
- **CRT rule for keys: lit pixels at full brightness, unlit pixels show the monitor's glow.** Each key
  is an inline SVG built in `js/keyboard.js`. The face rect is filled with the exact seafoam, and the
  legend is cut out of it with an SVG `<mask>`, so the hole is truly transparent. A faint glow copy of
  the legend (`--kb-off-glow`) sits in the hole, like halation around lit pixels. Don't use blend
  modes: they brighten the lit pixels and fail on phones that give fixed elements their own layer.
  Don't give `#keyboard` an opaque background. Legend size, faux-bold stroke (`--kb-legend-weight`;
  Share Tech Mono has one weight) and glow strength are CSS variables on `#keyboard`. Find keys by
  `data-label`, because their `textContent` holds the legend twice. The old SVG files in `keys/` are
  no longer used.
- Each key calls `NeuralHijackPrompt.input(key)` and nothing else: the keyboard never reads or
  writes `#shell`.
- It mounts as `<div id="keyboard">`, fixed to the bottom, and sets `--keyboard-height` on `<html>`
  (`0px` when hidden). The prompt fits above it automatically (see "Viewport"). Full-height pages
  (plot, rain) subtract `var(--keyboard-height, 0px)` from their height.
- Keys use `pointerdown` (with `preventDefault`), `touch-action: none`, `user-select: none`, and
  heights of 40–54 px.

## Study content and the learning engine

`js/study-engine.js` (`NeuralHijackStudy`) is shared by every study app. It has no DOM code: pages
drive the prompt and their own visuals. The math drills (`math/facts.js`) are the first users.

- **Content is data.** Sets live in `content/<subject>/<set>.json` and are loaded with
  `NeuralHijackStudy.loadSet(url)`. A set has an `id` (also its storage key, so don't rename it once
  people have progress), `title`, `answerType` (`number` or `text`), optional `session` settings
  (`durationMs`), and either explicit `items` (`{ id, prompt, answers: [...] or answer, data }`) or a
  `generator` (`{ type: 'arithmetic', op, symbol, min, max }`). Adding a subject means adding data
  plus a thin page, not copying a page. New generator types go in `GENERATORS` in the engine.
- **Every attempt is recorded** (`createStore(setId)`): item id, right/wrong, response time and
  timestamp, plus per-item aggregates (`n`, `right`, `streak`, `lastAt`, `emaMs`). It lives in
  `localStorage` under `nh.study.v1:<set id>` (last 2,000 attempts), with an in-memory fallback when
  storage is blocked. Keep storage behind this module so it can move to a backend later.
- **Scheduling is separate from rendering** (`pickNext`, `weights`, tunable in `TUNING`). Unseen
  items, low estimated accuracy (with a prior, so one lucky answer isn't mastery), slow answers versus
  the set's median, and overdue reviews (the interval doubles with each correct answer in a row) all
  raise an item's weight. The last few items asked are held back.
- **Sessions** (`createSession({ set, store })`): `next()`, `answer(text, ms)`, `skip()`,
  `summary()` (score plus up to three missed, not-yet-solid items). Measure `ms` from when the
  question is fully shown.
- **Tests:** `node --test tests/` (node's built-in runner, no install). CI runs them and checks every
  `content/**/*.json` parses. Add tests for new generators and scheduler changes.

## Repo layout

```
index.html, styles.css                home prompt + shared CRT style
js/input.js                           prompt engine (NeuralHijackPrompt)
js/site-map.js                        directories, pages, apps, descriptions, aliases
js/keyboard.js                        on-screen keyboard (NeuralHijackKeyboard)
math/<topic>/<app>.html               arithmetic drills (addition, multiplication facts)
math/facts.js                         timed facts drill (math pages) on the study engine
js/study-engine.js                    study engine: content, attempt storage, scheduling (NeuralHijackStudy)
language/<lang>/<app>.html            language apps (english/rain.html)
data/<area>/<app>.html                data explorations (distributions/normal/plot.html)
content/<subject>/*.json              study/drill content sets (content/math/addition.json, …)
tests/                                unit tests: node --test tests/
lab/hexwar/                           hex-war testbed, self-contained (planned)
examples/                             experiments and references; public on the live site, not linked
CNAME                                 custom domain for GitHub Pages, MUST NOT be edited or deleted
favicon.svg, cursor.*                 site icons and the CRT mouse cursor
```

New apps follow the `new-app` skill (`.claude/skills/new-app/SKILL.md`), which registers them in the site map.

**lab/hexwar/**: a self-contained static copy of the hex-war game, with relative paths, launched
with `run lab/hexwar`. No `<iframe>`, and no build step in this repo. Record which source commit it
came from in `lab/hexwar/SOURCE.md`. The game keeps the site's look and blocks browser defaults the
same way, but owns its own UI like any headless app.

## Design language

| Role | Value |
|---|---|
| background | `rgb(33, 40, 37)` + radial `#glare` |
| text / key face | `rgb(147, 209, 182)` with `text-shadow: 0 0 4px rgb(114, 243, 187)` |
| correct | `rgb(112, 120, 212)` (`.correct`) |
| wrong | `rgb(212, 112, 112)` (`.wrong`) |
| font | Share Tech Mono (Google Fonts), monospace fallback |
| overlays | `#interlaced` scanlines (z-index 10, `pointer-events: none`) and `#glare` (z-index -1) |

Reuse these values and the existing classes in `styles.css`; don't bring in new palettes, fonts or UI
kits. Visualizations use transparent backgrounds so the CRT glow shows through. Use responsive CSS
(orientation and aspect-ratio queries) so every page works from a phone to a desktop.

## Workflow and deployment

GitHub Pages publishes `main` to <https://www.neuralhijack.net>. Every push to `main` goes live.

1. Branch from an up-to-date `main`: `feature/<topic>`, `fix/<topic>`, `docs/<topic>`,
   `experiment/<topic>`. One topic per branch.
2. Make small, focused commits with imperative messages ("add numpad layout", not "save all changes").
3. Test locally (the `preview` skill), including at a phone-sized width and on a real phone when
   input or layout changed.
4. Push the branch and open a PR into `main`. Describe what changed and how it was tested.
5. Merge only after review; delete the branch afterwards. Agents never merge or push to `main`.

Don't commit: secrets, `node_modules/`, build output, large binaries, or editor/OS files. Don't add a
doc file per change; update this file or the README when a lasting convention changes.

## Done checklist

- [ ] Prompt text is only in `#shell` as `.shell-line` rows (or not shown on a headless page); nothing
      new was added to `document.body` for it.
- [ ] Physical keys and on-screen keys both go through `NeuralHijackPrompt.input(key)`.
- [ ] New apps and folders are in `js/site-map.js` with descriptions; `help` matches what they accept.
- [ ] All links and assets are relative; the page works from a local static server.
- [ ] Checked at desktop width and at about 375 px wide; touch input works if input changed.
- [ ] No console errors; the CRT overlays still render and don't block taps.
- [ ] Work is on a topic branch, not `main`.
