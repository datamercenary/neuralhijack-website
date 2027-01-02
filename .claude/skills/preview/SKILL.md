---
name: preview
description: Serve neuralhijack.net locally and check a change on desktop and mobile, including the on-screen keyboard and the prompt DOM. Use before opening a PR or when asked to run, test, or preview the site.
---

# Preview the site locally

The site is static, so there's nothing to build. Serve the repo root over HTTP (some features break on
`file://`).

## Serve

From the repo root:

```sh
python -m http.server 8000 --bind 0.0.0.0
```

If Python isn't available, `npx --yes http-server -p 8000 -c-1` does the same.
Run it in the background and stop it by its process/task id when you're done.

- Desktop: <http://localhost:8000/>
- Phone on the same Wi-Fi: `http://<computer LAN IP>:8000/` (`ipconfig` on Windows, `ip addr` / `ifconfig` elsewhere).
  On Windows the Wi-Fi profile must be **Private** (a Public profile blocks incoming connections), and
  Windows Firewall may ask to allow Python the first time.
- Desktop: the `keyboard` command shows the on-screen keyboard for testing (`keyboard numpad`, `keyboard off`).

## Check

1. **Prompt contract:** in DevTools, after typing commands and getting output, run
   ```js
   [...document.body.children].map(e => e.id || e.className || e.tagName)
   ```
   No new top-level elements should appear while you use the prompt. All the text should be in
   `#shell > .shell-line`.
2. **Editing:** type, Backspace, Delete, ArrowLeft/Right (the cursor overlay lines up with the
   character), ArrowUp/Down (history), Enter. Try `<`, `&` and spaces; they must show up literally.
3. **Mobile:** turn on DevTools device emulation (about 375×667, touch). The on-screen keyboard shows
   up by itself, the toggle cycles only through the layouts the page allows, the taps reach
   `input(key)`, the active line stays visible above the keyboard, and the page doesn't zoom or
   scroll sideways.
   The page never shows a scrollbar: the shell shows the rows that fit above the bottom of the screen
   (or the keyboard), and wheel / swipe / PageUp reveal older ones.
   On desktop, `fullscreen` toggles fullscreen and browser shortcuts such as Ctrl+R stay blocked.
4. **Real phone** whenever input or layout changed: emulation doesn't catch touch latency,
   double-tap zoom, or the iOS Safari toolbar resizing the viewport.
5. **Paths:** open the changed page directly by URL and check that styles, fonts, favicon and links
   load (no 404s in the Network tab).
6. **Console:** no errors.

Report what you checked and what you couldn't (e.g. "no real phone available").
