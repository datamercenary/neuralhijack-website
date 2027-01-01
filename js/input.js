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
  const DEFAULT_VISIBLE_LINES = 6;

  const history = [];
  let historyIndex = 0;
  let historyDraft = '';
  let config;
  let siteMap;
  let siteRoot;
  let mount;
  let active = null;
  let typingTimer = null;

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

  function scrollToEnd() {
    mount.scrollTop = mount.scrollHeight;
  }

  function trimScrollback() {
    const all = rows();
    const excess = all.length - SCROLLBACK_LIMIT;
    for (let i = 0; i < excess; i += 1) {
      if (active && all[i] === active.row) continue;
      all[i].remove();
    }
  }

  function fitViewport() {
    const lines = Number.isInteger(config.historyLimit) ? config.historyLimit : DEFAULT_VISIBLE_LINES;
    const sample = mount.querySelector('.shell-line');
    if (!sample || lines <= 0) {
      mount.style.maxHeight = '';
      return;
    }
    const rowStyle = getComputedStyle(sample);
    const lineStyle = getComputedStyle(sample.firstElementChild || sample);
    const lineHeight = parseFloat(lineStyle.lineHeight) || parseFloat(lineStyle.fontSize) * 1.25;
    const rowHeight = lineHeight + (parseFloat(rowStyle.marginTop) || 0) + (parseFloat(rowStyle.marginBottom) || 0);
    mount.style.maxHeight = `${Math.ceil(rowHeight * lines + 2)}px`;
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

  /* Write output rows into #shell, above the active line. className: 'wrong', 'correct', … */
  function print(message, className = '') {
    if (message === undefined || message === null || message === '') return;
    for (const text of String(message).split('\n')) {
      const row = makeElement('div', 'shell-line');
      row.appendChild(makeElement('p', className, text));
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

  function column(text, width) {
    return text.length >= width ? `${text}  ` : text.padEnd(width);
  }

  function listDirectory(path) {
    const entry = directory(path);
    if (!entry) throw new Error(`not a directory: ${path}`);
    const lines = [];
    for (const child of entry.children || []) {
      const name = `${child.split('/').pop()}/`;
      lines.push(`${column(name, 18)}${(directory(child) || {}).description || ''}`.trimEnd());
    }
    for (const app of appList().filter(item => item.parent === path)) {
      lines.push(`${column(app.path.split('/').pop(), 18)}${app.description || ''}`.trimEnd());
    }
    return lines.length ? lines.join('\n') : '(empty)';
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
      const lines = Object.values(builtIns).map(c => `${column(c.usage, 18)}${c.description}`);
      const page = pageCommands();
      if (page.length) {
        lines.push('', 'on this page:');
        for (const c of page) lines.push(`${column(c.usage, 18)}${c.description}`.trimEnd());
      }
      lines.push('', 'ls shows what is here; help <name> describes it.');
      print(lines.join('\n'));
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
        return print(displayPath(destination));
      }
      case 'run': {
        if (!args.length) throw new Error('usage: run <app>');
        const app = findApp(args[0]);
        if (!app) throw new Error(`app not found: ${args[0]}`);
        return launchApp(app);
      }
      case 'fullscreen': return toggleFullscreen();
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
      mount.scrollTop += (key === 'PageUp' ? -1 : 1) * mount.clientHeight * 0.9;
      return;
    }
    if (!active) return;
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
    if (active) scrollToEnd();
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

    makeActiveLine();
    fitViewport();
    global.addEventListener('resize', fitViewport);
    document.addEventListener('keydown', onKeyDown, true);
  }

  global.NeuralHijackPrompt = {
    initialize,
    input,
    submit,
    print,
    setPrompt,
    clear: clearShell,
    getText: () => (active ? active.value : ''),
    setText: value => setText(String(value))
  };

  if (global.pageConfig && global.siteMap) {
    initialize(global.pageConfig, global.siteMap);
  }
})(window);
