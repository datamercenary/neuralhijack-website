---
name: new-app
description: Add a new learning tool, game, or testbed page to neuralhijack.net that uses the command-prompt interface. Use when creating a page under math/, language/, data/, science/, games/ or lab/, or when bringing in an outside project such as the hex-war game.
---

# Add an app page

Read `AGENTS.md` first. This skill is the procedure; that file has the rules.

## 1. Decide the basics

- **Path:** `<topic>/<subtopic>/<app>.html`, e.g. `math/subtraction/facts.html`,
  `language/english/rain.html`. Testbed projects go under `lab/<project>/`.
- **Prompt layout:** `standard`, `docked` or `headless` (see "Prompt layouts" in `AGENTS.md`).
  Start with `standard` unless the app has a visualization (`docked`) or is a real-time game
  (`headless`).
- **Keyboard layouts:** which of `letters`, `numpad`, `full` the app allows, and which one is the
  default.
- **Content:** if it's a study/drill app, the content goes in `content/<subject>/<set>.json`, not in the
  page, and the page uses `js/study-engine.js` (`loadSet`, `createStore`, `createSession`) the way
  `math/facts.js` does. Give the set a stable `id`: it is the key progress is saved under.
- **siteRoot:** the relative path back to the repo root (`'../../'` for two levels deep).

## 2. Page skeleton

Copy the `<head>` from an existing page so the font, `styles.css`, favicon and CRT overlays match.
Every path is relative.

```html
<body>
  <pre><h1>App Title</h1></pre>
  <!-- docked/headless only: the app's visualization or game area, outside the prompt -->
  <cell id="shell"></cell>                 <!-- the prompt; all prompt text goes here -->
  <div id="interlaced"></div>
  <div id="glare"></div>
  <script>
    window.pageConfig = {
      pageId: 'subtractionFacts',
      siteRoot: '../../',
      currentDirectory: 'math/subtraction',
      exitTarget: 'home',
      layout: 'standard',          // or 'docked' / 'headless'
      // historyLimit: 3,          // optional row cap; unset = fill the screen
      // inputFilter: /^[0-9]$/,   // allowed characters
      keyboard: { layouts: ['numpad'], default: 'numpad' },
      commands: { /* name: { usage, description, run } */ },
      // onCommand(text, ctx) { ... }   for a page's own grammar
      // onKey(key) { ... }             headless apps only
    };
  </script>
  <script src="../../js/site-map.js"></script>
  <script src="../../js/keyboard.js"></script>   <!-- on-screen keyboard; before input.js -->
  <script src="../../js/input.js"></script>
</body>
```

A headless page still contains `#shell`, just hidden. Questions, feedback, scores and errors are
`.shell-line` rows in `#shell`, written with `NeuralHijackPrompt.print()` / `setPrompt()` or returned
from `onCommand`; use `.correct` / `.wrong` when that helps. `math/facts.js` is a worked example. Don't add a `keydown`
listener; use `pageConfig` hooks.

## 3. Register it

Add the app to `js/site-map.js`: `path` (`<parent>/<name>`, e.g. `math/subtraction/facts`),
`parent`, `pageId`, `href` (relative, no leading `/`), `aliases`, and a one-line `description`. Add a
`pages` entry with the same id, and any new directories with their `description` (listed in their
parent's `children`). Then check that `ls`, `cd`, `help <name>` and `run <path>` all find it from the
home prompt.

## 4. Testbed projects (e.g. lab/hexwar/)

- Copy a self-contained static build into `lab/<project>/` with relative paths. Don't use an
  `<iframe>`, and don't add a build step here.
- Write `lab/<project>/SOURCE.md` with the source repo and the commit or tag it came from, and
  mention it in the PR.
- Register it in the site map so `run lab/<project>` launches it. It owns its own UI, like a headless
  app, but keeps the CRT look and `Escape` back to the site root where possible.

## 5. Verify

Use the `preview` skill, then work through the "Done checklist" in `AGENTS.md`.
