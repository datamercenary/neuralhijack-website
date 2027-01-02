# neuralhijack.net

A website that works like a command prompt: learning tools, games and experiments built from plain
HTML, CSS and JavaScript, so they run in any phone or computer browser. Live at
<https://www.neuralhijack.net> (GitHub Pages, from `main`).

## Using it

Type at the prompt. Look around like a filesystem:

```
help                  list commands (help <name> describes a folder, app or command)
ls                    what's in the current folder
cd math/addition      move around (.., /, relative paths); pwd shows where you are
run facts             launch an app (or run math/addition/facts from anywhere)
fullscreen            toggle fullscreen
clear                 clear the screen
exit / Escape         leave the current page
```

Short aliases also work: `addition`, `multiplication`, `normal`, `rain`.

## What's here

| App | Path | Notes |
|---|---|---|
| Addition facts | `math/addition/facts` | timed drill, 0–12, lattice shows what you know |
| Multiplication facts | `math/multiplication/facts` | same drill, × |
| Normal distribution | `data/distributions/normal/plot` | D3 histogram; `mu=`, `sigma=`, `bins=`, `samples=`, `reset` |
| Alphabet rain | `language/english/rain` | type the falling letters |

## How it's built

- No build step and no dependencies to install. Each page is a static HTML file.
- `js/input.js` is the shared prompt (`NeuralHijackPrompt`). Pages configure it with
  `window.pageConfig`. Physical keys and the (upcoming) on-screen keyboard both feed
  `NeuralHijackPrompt.input(key)`.
- `js/site-map.js` describes the folders and apps that `ls`, `cd`, `run` and `help` use.
- `styles.css` holds the CRT look: seafoam on dark green, scanlines and glare.

Rules and conventions for contributors and coding agents are in [AGENTS.md](AGENTS.md).

## Running locally

```sh
python -m http.server 8000
```

Then open <http://localhost:8000/>. Pages need HTTP, not `file://`.

## Contributing

`main` is production: every merge goes live. Work on a branch (`feature/…`, `fix/…`, `docs/…`),
open a pull request into `main`, and merge after review and the static-validation check pass.
