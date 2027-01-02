/*
 * NeuralHijackPrompt: the shared command prompt.
 *
 * DOM contract (see AGENTS.md): everything the prompt shows lives in #shell as .shell-line rows.
 * The active row has the text in one span and a .cursor-line overlay whose invisible spacers
 * (same characters as the prefix and the text before the cursor) place the block cursor.
 *
 * Pages configure it with window.pageConfig before this script loads, and js/site-map.js
 * provides window.siteMap. Physical keys and on-screen keys both call NeuralHijackPrompt.input(key).
 */
(function (global) {
  'use strict';

  const CURSOR = '\u2588';
  const SCROLLBACK_LIMIT = 200;
  const BOTTOM_GAP_PX = 4;
  const WHEEL_PX_PER_ROW = 40;

  const history = [];
  let historyIndex = 0;
  let historyDraft = '';
  let config;
  let siteMap;
  let siteRoot;
  let mount;
  let active = null;
  let typingTimer = null;

  // Viewport window over the rows in #shell: rows outside it are `hidden`, never a scrollbar.
  let scrollOffset = 0;        // rows hidden below the window (0 = showing the newest rows)
  let windowAtTop = true;      // the oldest row is visible, so there is nothing further back
  let shownCount = 0;
  let activeHeight = 0;
  let wheelCarry = 0;

  // ---------- DOM helpers ----------

  function makeElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function rows() {
    return Array.from(mount.children).filter(child => child.classList.contains('shell-line'));
  }

  /* Jump the window back to the newest rows (after typing or new output). */
  function scrollToEnd() {
    scrollOffset = 0;
    refit();
  }

  function trimScrollback() {
    const all = rows();
    const excess = all.length - SCROLLBACK_LIMIT;
    for (let i = 0; i < excess; i += 1) {
      if (active && all[i] === active.row) continue;
      all[i].remove();
    }
  }

  /*
   * The lowest y (in viewport px) the shell may reach: the bottom of the visible viewport, minus
   * the on-screen keyboard (#keyboard) when it is showing, minus the body's bottom margin.
   */
  function bottomLimit() {
    const root = document.documentElement;
    let bottom = root.clientHeight;
    if (global.visualViewport) bottom = Math.min(bottom, global.visualViewport.height);
    const keyboard = document.getElementById('keyboard');
    if (keyboard && !keyboard.hidden && keyboard.getClientRects().length > 0) {
      bottom = Math.min(bottom, keyboard.getBoundingClientRect().top);
    }
    const bodyMargin = parseFloat(getComputedStyle(document.body).marginBottom) || 0;
    return bottom - bodyMargin - BOTTOM_GAP_PX;
  }

  /*
   * Show as many rows as fit, counting up from the bottom of the window. The window's newest row
   * is always shown, even if it alone is too tall. pageConfig.historyLimit optionally caps the
   * row count (the docked plot uses 3).
   */
  function refit() {
    if (!mount || mount.hidden) return;
    const all = rows();
    scrollOffset = Math.max(0, Math.min(scrollOffset, all.length - 1));
    const end = all.length - 1 - scrollOffset;
    const cap = Number.isInteger(config.historyLimit) && config.historyLimit > 0 ? config.historyLimit : Infinity;
    const limit = bottomLimit();

    for (const row of all) row.hidden = true;
    shownCount = 0;
    windowAtTop = true;
    for (let i = end; i >= 0; i -= 1) {
      if (shownCount >= cap) {
        windowAtTop = false;
        break;
      }
      all[i].hidden = false;
      if (shownCount > 0 && mount.getBoundingClientRect().bottom > limit) {
        all[i].hidden = true;
        windowAtTop = false;
        break;
      }
      shownCount += 1;
    }
    // Scrolled all the way back with room to spare: fill downward with newer rows, so the
    // window stays full and scrollOffset never overshoots the oldest row.
    if (windowAtTop) {
      let next = end + 1;
      while (scrollOffset > 0 && next < all.length && shownCount < cap) {
        all[next].hidden = false;
        if (mount.getBoundingClientRect().bottom > limit) {
          all[next].hidden = true;
          break;
        }
        scrollOffset -= 1;
        shownCount += 1;
        next += 1;
      }
    }
    if (active) activeHeight = active.row.offsetHeight;
  }

  /* Move the window: positive = back to older rows, negative = toward the newest. */
  function scrollRows(delta) {
    if (delta > 0 && windowAtTop) return;
    const next = Math.max(0, scrollOffset + delta);
    if (next === scrollOffset) return;
    scrollOffset = next;
    refit();
  }

  /* Refit only when the active line's height changed (it wrapped or unwrapped). */
  function refitIfActiveResized() {
    if (active && active.row.offsetHeight !== activeHeight) refit();
  }

  function onWheel(event) {
    if (mount.hidden) return;
    const px = event.deltaMode === 1 ? event.deltaY * 20 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
    wheelCarry += px;
    const steps = Math.trunc(wheelCarry / WHEEL_PX_PER_ROW);
    if (steps) {
      wheelCarry -= steps * WHEEL_PX_PER_ROW;
      scrollRows(-steps);
    }
  }

  function enableTouchScroll() {
    let lastY = null;
    let carry = 0;
    mount.addEventListener('touchstart', event => {
      lastY = event.touches[0].clientY;
      carry = 0;
    }, { passive: true });
    mount.addEventListener('touchmove', event => {
      if (lastY === null) return;
      event.preventDefault();
      const y = event.touches[0].clientY;
      carry += y - lastY;
      lastY = y;
      const rowHeight = (active ? active.row.offsetHeight : 0) || 30;
      const steps = Math.trunc(carry / rowHeight);
      if (steps) {
        carry -= steps * rowHeight;
        scrollRows(steps); // dragging down reveals older rows, like a terminal on a phone
      }
    }, { passive: false });
    mount.addEventListener('touchend', () => { lastY = null; }, { passive: true });
  }

  /* Elements marked data-nh-pwd show the current folder, e.g. "neuralhijack/math/addition". */
  function updatePwdDisplays() {
    const path = currentDirectory() === 'root' ? '' : currentDirectory();
    const parts = `neuralhijack/${path}`.split(/(?<=\/)/); // keep each '/' on the part before it
    for (const element of document.querySelectorAll('[data-nh-pwd]')) {
      // Allow line breaks after each '/' so long paths wrap on phones (<wbr>, no innerHTML).
      element.replaceChildren(...parts.flatMap((part, i) => (i ? [document.createElement('wbr'), part] : [part])));
    }
  }

  // ---------- active line ----------

  function makeActiveLine(prefix = config.promptPrefix) {
    const row = makeElement('div', 'shell-line prompt-line');
    const line = makeElement('p');
    const prefixSpan = makeElement('span', 'prompt-prefix', prefix);
    const textSpan = makeElement('span', 'prompt-text');
    line.append(prefixSpan, textSpan);

    const overlay = makeElement('p', 'cursor-line');
    overlay.setAttribute('aria-hidden', 'true');
    const prefixSpacer = makeElement('span', 'hide', prefix);
    const cursorSpacer = makeElement('span', 'hide');
    cursorSpacer.id = 'cursor-position';
    const cursor = makeElement('span', 'blink', CURSOR);
    overlay.append(prefixSpacer, cursorSpacer, cursor);

    row.append(line, overlay);
    mount.appendChild(row);
    active = { row, prefixSpan, textSpan, prefixSpacer, cursorSpacer, overlay, value: '', position: 0 };
    scrollToEnd();
    return active;
  }

  function render() {
    if (!active) return;
    active.textSpan.textContent = active.value;
    active.cursorSpacer.textContent = active.value.slice(0, active.position);
    refitIfActiveResized();
  }

  function setText(value, position = value.length) {
    if (!active) return;
    active.value = value;
    active.position = Math.max(0, Math.min(position, value.length));
    render();
  }

  function setPrefix(prefix) {
    active.prefixSpan.textContent = prefix;
    active.prefixSpacer.textContent = prefix;
    refitIfActiveResized();
  }

  /* Replace the active line's prefix, e.g. with a drill question. typeMs > 0 types it out. */
  function setPrompt(prefix, { typeMs = 0 } = {}) {
    if (!active) makeActiveLine('');
    clearTimeout(typingTimer);
    if (!typeMs) {
      setPrefix(prefix);
      return;
    }
    const line = active;
    let shown = 0;
    setPrefix('');
    const step = () => {
      if (active !== line) return;
      shown += 1;
      setPrefix(prefix.slice(0, shown));
      if (shown < prefix.length) typingTimer = setTimeout(step, typeMs);
    };
    step();
  }

  function commitActiveLine() {
    const line = active;
    active = null;
    clearTimeout(typingTimer);
    if (config.echoCommands === false) {
      line.row.remove();
      return null;
    }
    line.overlay.remove();
    line.row.classList.remove('prompt-line');
    return line.row;
  }

  // ---------- output ----------

  /*
   * Write output rows into #shell, above the active line. className: 'wrong', 'correct', …
   * message is a string (split on newlines) or an array of lines, where a line may be a
   * [key, description] pair: those render as two columns that stack on narrow screens.
   */
  function print(message, className = '') {
    if (message === undefined || message === null || message === '') return;
    const lines = Array.isArray(message) ? message : String(message).split('\n');
    for (const line of lines) {
      const row = makeElement('div', 'shell-line');
      if (Array.isArray(line)) {
        const paragraph = makeElement('p', `cols ${className}`.trim());
        paragraph.append(makeElement('span', 'col-key', line[0]), makeElement('span', 'col-desc', line[1] || ''));
        row.appendChild(paragraph);
      } else {
        row.appendChild(makeElement('p', className, line));
      }
      if (active) mount.insertBefore(row, active.row);
      else mount.appendChild(row);
    }
    trimScrollback();
    scrollToEnd();
  }

  function printError(message) {
    if (!config.silentErrors) print(message, 'wrong');
  }

  function clearShell() {
    for (const row of rows()) {
      if (!active || row !== active.row) row.remove();
    }
    scrollToEnd();
  }

  // ---------- site map and paths ----------

  function currentDirectory() {
    return config.currentDirectory || 'root';
  }

  function displayPath(path) {
    return path === 'root' ? '/' : `/${path}`;
  }

  function normalizePath(inputPath, basePath = currentDirectory()) {
    const pathParts = inputPath.split('/');
    const startsAtRoot = inputPath.startsWith('/') || pathParts[0] === 'root' || pathParts[0] === '~';
    const parts = startsAtRoot || basePath === 'root' ? [] : basePath.split('/').filter(Boolean);
    for (const part of pathParts) {
      if (!part || part === '.' || part === '~') continue;
      if (part === 'root' && parts.length === 0) continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    return parts.join('/') || 'root';
  }

  function directory(path) {
    return siteMap.directories[path];
  }

  function appList() {
    return Object.values(siteMap.apps);
  }

  /* Relative to the current folder first, then from the root (forgiving), then by alias. */
  function findApp(name) {
    const relative = normalizePath(name);
    const absolute = normalizePath(name, 'root');
    return appList().find(app => app.path === relative) ||
      appList().find(app => app.path === absolute) ||
      appList().find(app => (app.aliases || []).includes(name.toLowerCase()));
  }

  function launchApp(app) {
    global.location.assign(new URL(app.href, siteRoot).href);
    return true;
  }

  function exitPage() {
    const targetId = config.exitTarget || siteMap.homePage;
    const target = siteMap.pages[targetId];
    if (!target) throw new Error(`exit target is not configured: ${targetId}`);
    if (config.pageId === targetId) {
      print('already at the site root');
      return false;
    }
    global.location.assign(new URL(target.href, siteRoot).href);
    return true;
  }

  function listDirectory(path) {
    const entry = directory(path);
    if (!entry) throw new Error(`not a directory: ${path}`);
    const lines = [];
    for (const child of entry.children || []) {
      const name = `${child.split('/').pop()}/`;
      lines.push([name, (directory(child) || {}).description || '']);
    }
    for (const app of appList().filter(item => item.parent === path)) {
      lines.push([app.path.split('/').pop(), app.description || '']);
    }
    return lines.length ? lines : '(empty)';
  }

  // ---------- commands ----------

  const builtIns = {
    help: { usage: 'help [name]', description: 'list commands, or describe a command, folder or app' },
    about: { usage: 'about', description: 'describe this page' },
    ls: { usage: 'ls [path]', description: 'list folders and apps' },
    cd: { usage: 'cd <path>', description: 'change folder (.., /, relative paths)' },
    pwd: { usage: 'pwd', description: 'show the current folder' },
    run: { usage: 'run <app>', description: 'launch an app, e.g. run math/addition/facts' },
    fullscreen: { usage: 'fullscreen', description: 'toggle fullscreen' },
    keyboard: { usage: 'keyboard [layout]', description: 'show/hide the on-screen keyboard, or pick a layout' },
    clear: { usage: 'clear', description: 'clear the screen (also: cls)' },
    exit: { usage: 'exit', description: 'leave this page (also: Escape)' }
  };

  function pageCommands() {
    return Object.entries(config.commands || {}).map(([name, command]) => {
      const details = typeof command === 'function' ? {} : command;
      return { name, usage: details.usage || name, description: details.description || '' };
    });
  }

  function showHelp(topic) {
    if (!topic) {
      const lines = Object.values(builtIns).map(c => [c.usage, c.description]);
      const page = pageCommands();
      if (page.length) {
        lines.push('', 'on this page:');
        for (const c of page) lines.push([c.usage, c.description]);
      }
      lines.push('', 'ls shows what is here; help <name> describes it.');
      print(lines);
      return;
    }

    const name = topic.toLowerCase();
    const command = builtIns[name === 'cls' ? 'clear' : name] ||
      pageCommands().find(c => c.name.toLowerCase() === name);
    if (command) {
      print(`${command.usage}\n  ${command.description}`.trimEnd());
      return;
    }
    const dirPath = normalizePath(topic);
    const dir = directory(dirPath);
    if (dir) {
      print(`${displayPath(dirPath)}/\n  ${dir.description || 'a folder'}\n  cd ${topic} · ls ${topic}`);
      return;
    }
    const app = findApp(topic);
    if (app) {
      const aliases = app.aliases && app.aliases.length ? `\n  aliases: ${app.aliases.join(', ')}` : '';
      print(`${displayPath(app.path)}\n  ${app.description || 'an app'}\n  run ${app.path}${aliases}`);
      return;
    }
    throw new Error(`no help for ${topic}`);
  }

  function toggleFullscreen() {
    const doc = document;
    const element = doc.documentElement;
    const isFull = doc.fullscreenElement || doc.webkitFullscreenElement;
    const request = element.requestFullscreen || element.webkitRequestFullscreen;
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    if (!request) throw new Error('fullscreen is not supported in this browser');
    const result = isFull ? exit.call(doc) : request.call(element);
    if (result && typeof result.catch === 'function') {
      result.catch(() => printError('fullscreen was blocked by the browser'));
    }
  }

  function handleResult(result) {
    if (typeof result === 'string') print(result);
    else if (result && typeof result === 'object' && result.message) {
      print(result.message, result.error ? 'wrong' : result.className || '');
    }
  }

  function dispatch(raw, echoedRow) {
    const [verb, ...args] = raw.split(/\s+/);
    const lowerVerb = verb.toLowerCase();
    const context = {
      raw, args, row: echoedRow, config, siteMap,
      print, setPrompt, launchApp, exit: exitPage,
      writeMessage: (message, isError) => print(message, isError ? 'wrong' : '')
    };

    switch (lowerVerb) {
      case 'help': return showHelp(args[0]);
      case 'about': return print(config.about || config.title || 'No page description configured.');
      case 'ls': return print(listDirectory(args[0] ? normalizePath(args[0]) : currentDirectory()));
      case 'pwd': return print(displayPath(currentDirectory()));
      case 'cd': {
        const destination = normalizePath(args[0] || '/');
        if (!directory(destination)) throw new Error(`not a directory: ${args[0]}`);
        config.currentDirectory = destination;
        updatePwdDisplays();
        return print(displayPath(destination));
      }
      case 'run': {
        if (!args.length) throw new Error('usage: run <app>');
        const app = findApp(args[0]);
        if (!app) throw new Error(`app not found: ${args[0]}`);
        return launchApp(app);
      }
      case 'fullscreen': return toggleFullscreen();
      case 'keyboard': {
        if (!global.NeuralHijackKeyboard) throw new Error('no on-screen keyboard on this page');
        return print(global.NeuralHijackKeyboard.command(args[0]));
      }
      case 'clear':
      case 'cls': return clearShell();
      case 'exit': return exitPage();
      default: break;
    }

    if (typeof config.onCommand === 'function') {
      const result = config.onCommand(raw, context);
      if (result !== undefined && result !== false) return handleResult(result);
    }

    const commandName = raw.match(/^([\w-]+)(?:=|\s|$)/)?.[1]?.toLowerCase();
    const definition = config.commands && config.commands[commandName];
    const handler = typeof definition === 'function' ? definition : definition?.run;
    if (typeof handler === 'function') return handleResult(handler(context));

    const shorthand = args.length === 0 && (findApp(lowerVerb));
    if (shorthand) return launchApp(shorthand);

    throw new Error(`command not found: ${verb} (type help)`);
  }

  function submit() {
    if (!active) return;
    const command = active.value;
    if (!command.trim()) return;
    history.push(command);
    historyIndex = history.length;
    historyDraft = '';

    const echoedRow = commitActiveLine();
    makeActiveLine();
    try {
      dispatch(command.trim(), echoedRow);
    } catch (error) {
      printError(error.message);
    }
    trimScrollback();
    scrollToEnd();
  }

  // ---------- keys ----------

  function allowed(key) {
    const filter = config.inputFilter;
    if (!filter) return true;
    if (filter instanceof RegExp) return filter.test(key);
    if (typeof filter === 'function') return filter(key);
    return true;
  }

  /* The single entry point for every keystroke, physical or on-screen (KeyboardEvent.key names). */
  function input(key, options = {}) {
    if (typeof config.onKey === 'function' && config.onKey(key, options)) return;
    if (key === 'PageUp' || key === 'PageDown') {
      const page = Math.max(1, shownCount - 1);
      scrollRows(key === 'PageUp' ? page : -page);
      return;
    }
    if (!active) return;
    if (scrollOffset) scrollToEnd();
    const { value, position } = active;

    try {
      if (key === 'Escape') exitPage();
      else if (key === 'Enter') submit();
      else if (key === 'Backspace') {
        if (position > 0) setText(value.slice(0, position - 1) + value.slice(position), position - 1);
      } else if (key === 'Delete') {
        if (position < value.length) setText(value.slice(0, position) + value.slice(position + 1), position);
      } else if (key === 'ArrowLeft') setText(value, position - 1);
      else if (key === 'ArrowRight') setText(value, position + 1);
      else if (key === 'Home') setText(value, 0);
      else if (key === 'End') setText(value, value.length);
      else if (key === 'ArrowUp') {
        if (historyIndex === history.length) historyDraft = value;
        historyIndex = Math.max(0, historyIndex - 1);
        setText(history[historyIndex] || '');
      } else if (key === 'ArrowDown') {
        historyIndex = Math.min(history.length, historyIndex + 1);
        setText((historyIndex === history.length ? historyDraft : history[historyIndex]) || '');
      } else if (Array.from(key).length === 1 && key !== '\n' && key !== '\r' && allowed(key)) {
        setText(value.slice(0, position) + key + value.slice(position), position + key.length);
      }
    } catch (error) {
      printError(error.message);
    }
  }

  function onKeyDown(event) {
    // Browser defaults are blocked on purpose: the page behaves like a terminal.
    event.preventDefault();
    if (event.isComposing) return;
    // Ctrl/Cmd shortcuts are swallowed, not typed. (Ctrl+Alt is AltGr on some layouts.)
    if ((event.ctrlKey || event.metaKey) && !event.altKey) return;
    input(event.key, { shiftKey: event.shiftKey });
  }

  // ---------- setup ----------

  function initialize(pageConfig, configuredSiteMap) {
    config = pageConfig;
    siteMap = configuredSiteMap;
    if (!siteMap || !siteMap.pages || !siteMap.directories || !siteMap.apps) {
      throw new Error('siteMap must define pages, directories, and apps');
    }
    config.promptPrefix = config.promptPrefix ?? '> ';
    mount = document.querySelector(config.promptSelector || '#shell');
    if (!mount) throw new Error(`prompt mount not found: ${config.promptSelector || '#shell'}`);
    mount.dataset.layout = config.layout || 'standard';
    if (config.layout === 'headless') mount.hidden = true;
    mount.setAttribute('aria-live', 'polite');
    siteRoot = new URL(config.siteRoot || './', document.baseURI);

    updatePwdDisplays();
    makeActiveLine();
    global.addEventListener('resize', refit);
    if (global.visualViewport) global.visualViewport.addEventListener('resize', refit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
    const keyboard = document.getElementById('keyboard');
    if (keyboard && global.ResizeObserver) new ResizeObserver(refit).observe(keyboard);
    document.addEventListener('wheel', onWheel, { passive: true });
    enableTouchScroll();
    document.addEventListener('keydown', onKeyDown, true);
  }

  global.NeuralHijackPrompt = {
    initialize,
    input,
    submit,
    print,
    setPrompt,
    clear: clearShell,
    refit,
    getText: () => (active ? active.value : ''),
    setText: value => setText(String(value))
  };

  if (global.pageConfig && global.siteMap) {
    initialize(global.pageConfig, global.siteMap);
  }
})(window);
