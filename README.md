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
keyboard              show/hide the on-screen keyboard (keyboard numpad, keyboard off, …)
clear                 clear the screen
exit / Escape         leave the current page
```

Short aliases also work: `addition`, `multiplication`, `normal`, `rain`.

## What's here

| App | Path | Notes |
|---|---|---|
| Addition facts | `math/addition/facts` | timed drill, 0–12; missed and slow facts come up more, progress is saved in your browser and shown on the lattice |
| Multiplication facts | `math/multiplication/facts` | same drill, × |
| Normal distribution | `data/distributions/normal/plot` | D3 histogram; `mu=`, `sigma=`, `bins=`, `samples=`, `reset` |
| Alphabet rain | `language/english/rain` | type the falling letters |

## How it's built

- No build step and no dependencies to install. Each page is a static HTML file.
- `js/input.js` is the shared prompt (`NeuralHijackPrompt`). Pages configure it with
  `window.pageConfig`. Physical keys and the on-screen keyboard (`js/keyboard.js`, shown
  automatically on phones and tablets) both feed `NeuralHijackPrompt.input(key)`.
- `js/site-map.js` describes the folders and apps that `ls`, `cd`, `run` and `help` use.
- `js/study-engine.js` runs the study apps: it loads content from `content/` (JSON), records every
  answer in the browser's `localStorage`, and picks what to ask next. Run its tests with
  `node --test tests/`.
- `styles.css` holds the CRT look: seafoam on dark green, scanlines and glare.

Rules and conventions for contributors and coding agents are in [AGENTS.md](AGENTS.md).

## Running locally

```sh
python -m http.server 8000
```

Then open <http://localhost:8000/>. Pages need HTTP, not `file://`.

### Testing on a phone or tablet

Serve on all network interfaces, then open the computer's LAN address from a device on the same Wi-Fi:

```sh
python -m http.server 8000 --bind 0.0.0.0
```

1. Find the computer's address: `ipconfig` on Windows (the Wi-Fi adapter's IPv4 address, e.g.
   `192.168.1.50`), `ipconfig getifaddr en0` on macOS, `hostname -I` on Linux.
2. On the phone, open `http://<that address>:8000/`.
3. Windows: if the page never loads, set the Wi-Fi network to **Private** (Settings → Network &
   internet → Wi-Fi → your network → Network profile type), and allow Python through Windows Firewall
   on private networks when asked. Public networks block incoming connections.

Changes show up on the next reload. Stop the server with Ctrl+C. It's only reachable on your local
network while it runs.

## Contributing

`main` is production: every merge goes live. Work on a branch (`feature/…`, `fix/…`, `docs/…`),
open a pull request into `main`, and merge after review and the static-validation check pass.
