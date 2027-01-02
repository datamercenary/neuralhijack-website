/*
 * NeuralHijackKeyboard: the on-screen keyboard for touch devices.
 *
 * An input device only: every key calls NeuralHijackPrompt.input(key) with a KeyboardEvent.key
 * name and never reads or writes #shell. Mounted as <div id="keyboard"> fixed to the bottom of
 * the screen; the prompt fits its rows above it (see AGENTS.md "Viewport").
 *
 * Layouts come from pageConfig.keyboard = { layouts: ['full', 'letters', 'numpad'], default }.
 * Shown automatically on touch devices; a hardware keypress hides it again if it was auto-shown.
 * The prompt's `keyboard` command shows, hides or switches it by hand.
 *
 * Look, following the CRT rule "lit pixels at full brightness, unlit pixels show the monitor's
 * glow": each key is an SVG whose face is filled with the exact seafoam colour, and whose legend
 * is cut out with a mask so it is truly transparent. A faint glow fills the cut-out, like the
 * halation around lit pixels, so it reads as glowing glass rather than black.
 * Load it before js/input.js.
 */
(function (global) {
  'use strict';

  const SHIFT = { action: 'shift', label: '⇧', className: 'kb-special' };
  const TOGGLE = { action: 'toggle', className: 'kb-special' };
  const ESC = { key: 'Escape', label: 'esc', className: 'kb-special' };
  const BKSP = { key: 'Backspace', label: '⌫', className: 'kb-special', repeat: true };
  const ENTER = { key: 'Enter', label: '↵', className: 'kb-special' };
  const SPACE = { key: ' ', label: 'space', className: 'kb-special' };
  const GAP = { gap: true };
  const wide = (spec, width) => ({ ...spec, width });

  const LAYOUTS = {
    full: {
      label: 'a1',
      rows: [
        '1234567890',
        'qwertyuiop',
        'asdfghjkl/',
        [SHIFT, ...'zxcvbnm', '.', BKSP],
        [TOGGLE, ESC, '-', wide(SPACE, 4), '=', wide(ENTER, 2)]
      ]
    },
    letters: {
      label: 'abc',
      rows: [
        'qwertyuiop',
        [wide(GAP, 0.5), ...'asdfghjkl', wide(GAP, 0.5)],
        [wide(SHIFT, 1.5), ...'zxcvbnm', wide(BKSP, 1.5)],
        [TOGGLE, ESC, wide(SPACE, 5), wide(ENTER, 2)]
      ]
    },
    numpad: {
      label: '123',
      rows: [
        ['7', '8', '9', BKSP],
        ['4', '5', '6', '.'],
        ['1', '2', '3', '-'],
        [TOGGLE, ESC, '0', ENTER]
      ]
    }
  };

  const REPEAT_DELAY_MS = 450;
  const REPEAT_EVERY_MS = 70;
  const PRESS_FLASH_MS = 90;

  const pageKeyboard = (global.pageConfig && global.pageConfig.keyboard) || {};
  const allowed = (pageKeyboard.layouts || ['full']).filter(name => LAYOUTS[name]);
  if (!allowed.length) allowed.push('full');
  let layout = allowed.includes(pageKeyboard.default) ? pageKeyboard.default : allowed[0];
  let shift = false;
  let shownBy = null; // 'auto' | 'user' | null (hidden)
  let repeatTimer = null;

  const mount = document.getElementById('keyboard') || document.body.appendChild(document.createElement('div'));
  mount.id = 'keyboard';
  mount.classList.add('nh-keyboard');
  mount.setAttribute('role', 'group');
  mount.setAttribute('aria-label', 'On-screen keyboard');
  mount.hidden = true;

  function prompt() { return global.NeuralHijackPrompt; }

  function send(key) {
    const target = prompt();
    if (target) target.input(key, { shiftKey: shift, virtual: true });
  }

  function nextLayout() {
    return allowed[(allowed.indexOf(layout) + 1) % allowed.length];
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  let maskCount = 0;

  function svg(tag, attributes = {}) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
  }

  /*
   * The key face: an SVG filling the button. The face rect is masked so the legend is a hole;
   * a faint glow copy of the legend sits in the hole (the "unlit pixel" glow).
   */
  function keyFace(label) {
    const id = `nh-kb-mask-${maskCount += 1}`;
    const face = svg('svg', { class: 'kb-face', 'aria-hidden': 'true', focusable: 'false' });
    const mask = svg('mask', { id, maskUnits: 'userSpaceOnUse' });
    mask.appendChild(svg('rect', { width: '100%', height: '100%', fill: '#fff' }));
    const hole = svg('text', { class: 'kb-legend-cut', x: '50%', y: '50%', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    hole.textContent = label;
    mask.appendChild(hole);
    const defs = svg('defs');
    defs.appendChild(mask);
    const glow = svg('text', { class: 'kb-legend-glow', x: '50%', y: '50%', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    glow.textContent = label;
    const rect = svg('rect', { class: 'kb-face-rect', width: '100%', height: '100%', mask: `url(#${id})` });
    face.append(defs, glow, rect);
    return face;
  }

  function specFor(item) {
    return typeof item === 'string' ? { key: item, label: item } : item;
  }

  function render() {
    mount.replaceChildren();
    maskCount = 0;
    mount.dataset.layout = layout;
    for (const row of LAYOUTS[layout].rows) {
      const rowElement = document.createElement('div');
      rowElement.className = 'kb-row';
      for (const item of typeof row === 'string' ? [...row] : row) {
        const spec = specFor(item);
        if (spec.action === 'toggle' && allowed.length < 2) continue;
        const element = document.createElement(spec.gap ? 'span' : 'button');
        element.style.flexGrow = String(spec.width || 1);
        if (spec.gap) {
          element.className = 'kb-gap';
        } else {
          element.type = 'button';
          element.tabIndex = -1;
          element.className = `kb-key ${spec.className || ''}`.trim();
          let label = spec.label;
          if (spec.action === 'toggle') label = LAYOUTS[nextLayout()].label;
          if (spec.action === 'shift' && shift) element.classList.add('kb-on');
          if (shift && /^[a-z]$/.test(label)) label = label.toUpperCase();
          element.dataset.label = label;
          element.appendChild(keyFace(label));
          element.setAttribute('aria-label', spec.action === 'toggle' ? `switch to ${nextLayout()} keyboard` : (spec.key === ' ' ? 'space' : spec.key || spec.action));
          element.addEventListener('pointerdown', event => press(event, spec, element));
        }
        rowElement.appendChild(element);
      }
      mount.appendChild(rowElement);
    }
  }

  function flash(element, pointerId) {
    element.classList.add('down');
    const release = event => {
      if (event.pointerId !== pointerId) return; // another finger; multi-touch typing
      clearTimeout(repeatTimer);
      setTimeout(() => element.classList.remove('down'), PRESS_FLASH_MS);
      global.removeEventListener('pointerup', release);
      global.removeEventListener('pointercancel', release);
    };
    global.addEventListener('pointerup', release);
    global.addEventListener('pointercancel', release);
  }

  function press(event, spec, element) {
    event.preventDefault(); // no focus change, text selection, or emulated mouse events
    if (spec.action === 'toggle') {
      layout = nextLayout();
      shift = false;
      render();
      return;
    }
    if (spec.action === 'shift') {
      shift = !shift;
      render();
      return;
    }
    flash(element, event.pointerId);
    let key = spec.key;
    if (shift && /^[a-z]$/.test(key)) key = key.toUpperCase();
    send(key);
    if (shift && key.length === 1) {
      shift = false; // one-shot shift
      render();
    }
    if (spec.repeat) {
      clearTimeout(repeatTimer);
      const again = () => {
        send(key);
        repeatTimer = setTimeout(again, REPEAT_EVERY_MS);
      };
      repeatTimer = setTimeout(again, REPEAT_DELAY_MS);
    }
  }

  function syncHeight() {
    const height = mount.hidden ? 0 : Math.ceil(mount.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--keyboard-height', `${height}px`);
    const target = prompt();
    if (target && typeof target.refit === 'function') target.refit();
  }

  function show(by = 'user') {
    shownBy = by;
    mount.hidden = false;
    syncHeight();
  }

  function hide() {
    shownBy = null;
    mount.hidden = true;
    syncHeight();
  }

  function setLayout(name) {
    if (!allowed.includes(name)) {
      throw new Error(`layouts on this page: ${allowed.join(', ')}`);
    }
    layout = name;
    shift = false;
    render();
  }

  /* The prompt's `keyboard [layout|on|off]` command. Returns a message for the shell. */
  function command(arg) {
    const choice = (arg || '').toLowerCase();
    if (!choice) {
      if (mount.hidden) show('user');
      else hide();
    } else if (choice === 'off' || choice === 'hide') {
      hide();
    } else if (choice === 'on' || choice === 'show') {
      show('user');
    } else {
      setLayout(choice);
      show('user');
    }
    return mount.hidden ? 'keyboard hidden' : `keyboard: ${layout}${allowed.length > 1 ? ` (also: ${allowed.filter(n => n !== layout).join(', ')})` : ''}`;
  }

  render();
  if (global.ResizeObserver) new ResizeObserver(syncHeight).observe(mount);
  global.addEventListener('resize', syncHeight);

  const touchDevice = global.matchMedia && global.matchMedia('(any-pointer: coarse)').matches;
  if (touchDevice) show('auto');
  else syncHeight();

  // A real key from a hardware keyboard means the on-screen one isn't needed (e.g. iPad + keyboard).
  document.addEventListener('keydown', event => {
    if (event.isTrusted && shownBy === 'auto') hide();
  }, true);

  global.NeuralHijackKeyboard = {
    show: () => show('user'),
    hide,
    setLayout,
    command,
    get layout() { return layout; },
    get layouts() { return allowed.slice(); },
    get visible() { return !mount.hidden; }
  };
})(window);
