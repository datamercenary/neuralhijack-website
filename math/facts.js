/*
 * Timed arithmetic facts drill, shared by math/<operation>/facts.html, built on the study engine
 * (js/study-engine.js). The page sets window.factsConfig = { pageId, title, directory, content };
 * content is the URL of a JSON set in content/math/. The engine picks questions (weak, slow,
 * overdue and new facts come up more) and records every answer in localStorage, so the lattice
 * shows progress across visits. All text goes through the shared prompt (js/input.js).
 */
(function (global) {
  'use strict';

  const facts = global.factsConfig;
  const Study = global.NeuralHijackStudy;
  const TYPE_MS = 12;
  const READY = 'Ready (1 = yes / 0 = no)? ';
  const AGAIN = 'Try again (1 = yes / 0 = no)? ';
  const BASE = [147, 209, 189];
  const RIGHT = [112, 120, 212];
  const WRONG = [212, 112, 112];
  const DEFAULT_DURATION_MS = 180000;

  const state = { set: null, store: null, session: null, running: false, askedAt: 0, timer: null, squares: new Map() };

  function prompt() { return global.NeuralHijackPrompt; }

  function mix(color, alpha) {
    const channel = i => Math.round(alpha * color[i] + (1 - alpha) * BASE[i]);
    return `rgba(${channel(0)}, ${channel(1)}, ${channel(2)}, ${alpha})`;
  }

  /* Lattice colour from stored stats: blue = known, red = shaky, stronger with more answers. */
  function paint(itemId) {
    const square = state.squares.get(itemId);
    if (!square) return;
    const stats = state.store.stats(itemId);
    if (!stats.n) {
      square.style.backgroundColor = '';
      return;
    }
    const confidence = Math.min(1, stats.n / 4);
    const balance = (Study.accuracy(stats) - 0.5) * 2 * confidence;
    square.style.backgroundColor =
      balance > 0.05 ? mix(RIGHT, balance) : balance < -0.05 ? mix(WRONG, -balance) : `rgba(${BASE.join(', ')}, 0.6)`;
  }

  function buildLattice() {
    const { min, max } = state.set.generator;
    const size = max - min + 1;
    const lattice = document.getElementById('lattice');
    lattice.replaceChildren();
    for (let a = min; a <= max; a += 1) {
      const row = document.createElement('div');
      row.className = 'row';
      for (let b = min; b <= max; b += 1) {
        const square = document.createElement('div');
        square.className = 'sq';
        square.style.width = `${100 / size}%`;
        row.appendChild(square);
        const item = state.set.items.find(i => i.data.a === a && i.data.b === b);
        if (item) state.squares.set(item.id, square);
      }
      lattice.appendChild(row);
    }
    for (const id of state.squares.keys()) paint(id);
  }

  function label(item) {
    return item.prompt.replace(/\s*=\s*$/, '');
  }

  function ask() {
    const item = state.session.next();
    prompt().setPrompt(item.prompt, { typeMs: TYPE_MS });
    state.askedAt = performance.now() + item.prompt.length * TYPE_MS; // time from when it's fully shown
  }

  function start() {
    state.session = Study.createSession({ set: state.set, store: state.store });
    state.running = true;
    state.timer = setTimeout(finish, (state.set.session && state.set.session.durationMs) || DEFAULT_DURATION_MS);
    ask();
  }

  function finish() {
    const shell = prompt();
    const current = state.session.current;
    if (current) {
      const pending = shell.getText();
      // Credit a correct answer typed but not yet submitted; otherwise don't count the question.
      if (pending && Study.checkAnswer(current, pending, state.set.answerType)) {
        state.session.answer(pending, performance.now() - state.askedAt);
        paint(current.id);
      } else {
        state.session.skip();
      }
      shell.print(`${current.prompt}${pending || '-'}`, 'dim');
    }
    state.running = false;
    const summary = state.session.summary();
    shell.print(`Time! Score ${summary.right} / ${summary.total} (${summary.percent}%)`);
    if (summary.weakest.length) shell.print(`Practice these: ${summary.weakest.map(label).join(', ')}`);
    shell.setText('');
    shell.setPrompt(AGAIN, { typeMs: TYPE_MS });
  }

  function onCommand(text, context) {
    if (!state.set) {
      return { message: 'still loading the facts…', error: true };
    }
    if (!state.running) {
      if (text === '1') {
        start();
        return true;
      }
      if (text === '0') {
        context.exit();
        return true;
      }
      context.setPrompt(READY);
      return { message: 'type 1 to start or 0 to leave', error: true };
    }

    const item = state.session.current;
    const result = state.session.answer(text, performance.now() - state.askedAt);
    paint(item.id);
    if (context.row) context.row.classList.add(result.correct ? 'correct' : 'wrong');
    if (!result.correct) context.print(`${label(item)} = ${result.expected}`, 'dim');
    ask();
    return true;
  }

  function welcome() {
    const all = Object.values(state.store.allStats());
    if (!all.length) return;
    const known = all.filter(stats => stats.n >= 3 && Study.accuracy(stats) >= 0.8).length;
    prompt().print(`Welcome back: ${all.length} of ${state.set.items.length} facts practiced, ${known} known.`, 'dim');
  }

  global.pageConfig = {
    pageId: facts.pageId,
    title: facts.title,
    about: `${facts.title}: a timed drill. Facts you miss or answer slowly come up more often, and your progress is saved in this browser.`,
    siteRoot: '../../',
    currentDirectory: facts.directory,
    exitTarget: 'home',
    layout: 'docked',
    inputFilter: /^[0-9]$/,
    keyboard: { layouts: ['numpad'], default: 'numpad' },
    commands: {},
    onCommand
  };

  Study.loadSet(facts.content)
    .then(set => {
      state.set = set;
      state.store = Study.createStore(set.id);
      buildLattice();
      welcome();
      prompt().setPrompt(READY, { typeMs: TYPE_MS });
    })
    .catch(error => {
      prompt().print(`could not load the facts: ${error.message}`, 'wrong');
    });
})(window);
