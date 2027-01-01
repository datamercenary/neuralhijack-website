/*
 * Timed arithmetic facts drill, shared by math/<operation>/facts.html.
 * The page sets window.factsConfig; this script builds the lattice and window.pageConfig.
 * All text goes through the shared prompt (js/input.js). The lattice is the page's visualization.
 *
 * factsConfig: { pageId, title, symbol, answer(a, b), min, max, durationMs }
 * (Stepping stone toward the shared study engine described in AGENTS.md.)
 */
(function (global) {
  'use strict';

  const facts = global.factsConfig;
  const TYPE_MS = 12;
  const READY = 'Ready (1 = yes / 0 = no)? ';
  const AGAIN = 'Try again (1 = yes / 0 = no)? ';
  const BASE = [147, 209, 189];
  const RIGHT = [112, 120, 212];
  const WRONG = [212, 112, 112];

  function mix(color, alpha) {
    const channel = i => Math.round(alpha * color[i] + (1 - alpha) * BASE[i]);
    return `rgba(${channel(0)}, ${channel(1)}, ${channel(2)}, ${alpha})`;
  }

  class Question {
    constructor(a, b, element) {
      this.a = a;
      this.b = b;
      this.element = element;
      this.right = 1;
      this.wrong = 1;
      this.maxInfo = 8;
    }

    text() { return `${this.a} ${facts.symbol} ${this.b} = `; }

    isCorrect(value) { return Number(value) === facts.answer(this.a, this.b); }

    record(correct) {
      if (correct) this.right += 1;
      else this.wrong += 1;
      if (this.right + this.wrong > this.maxInfo) {
        if (this.wrong > 0) this.wrong -= 1;
        else this.right -= 1;
      }
      this.paint();
    }

    paint() {
      const balance = this.right - this.wrong;
      const alpha = Math.abs(balance) / Math.max(this.right, this.wrong);
      this.element.style.backgroundColor =
        balance > 0 ? mix(RIGHT, alpha) : balance < 0 ? mix(WRONG, alpha) : `rgba(${BASE.join(', ')}, 0.6)`;
    }
  }

  const size = facts.max - facts.min + 1;
  const lattice = document.getElementById('lattice');
  const grid = [];
  for (let i = 0; i < size; i += 1) {
    const row = document.createElement('div');
    row.className = 'row';
    const line = [];
    for (let j = 0; j < size; j += 1) {
      const square = document.createElement('div');
      square.className = 'sq';
      square.style.width = `${100 / size}%`;
      row.appendChild(square);
      line.push(new Question(facts.min + i, facts.min + j, square));
    }
    lattice.appendChild(row);
    grid.push(line);
  }

  const state = { running: false, question: null, right: 0, wrong: 0, timer: null };

  function prompt() { return global.NeuralHijackPrompt; }

  function ask() {
    const i = Math.floor(Math.random() * size);
    const j = Math.floor(Math.random() * size);
    state.question = grid[i][j];
    prompt().setPrompt(state.question.text(), { typeMs: TYPE_MS });
  }

  function start() {
    state.running = true;
    state.right = 0;
    state.wrong = 0;
    state.timer = setTimeout(finish, facts.durationMs);
    ask();
  }

  function finish() {
    const shell = prompt();
    const pending = shell.getText();
    if (state.question) {
      // Credit a correct answer that was typed but not yet submitted, as the original drill did.
      if (pending && state.question.isCorrect(pending)) {
        state.question.record(true);
        state.right += 1;
      }
      shell.print(`${state.question.text()}${pending || '-'}`, 'dim');
    }
    state.running = false;
    state.question = null;
    const total = state.right + state.wrong;
    const percent = total ? Math.round((1000 * state.right) / total) / 10 : 0;
    shell.print(`Time! Score ${state.right} / ${total} (${percent}%)`);
    shell.setText('');
    shell.setPrompt(AGAIN, { typeMs: TYPE_MS });
  }

  function onCommand(text, context) {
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

    const correct = state.question.isCorrect(text);
    state.question.record(correct);
    if (correct) state.right += 1;
    else state.wrong += 1;
    if (context.row) context.row.classList.add(correct ? 'correct' : 'wrong');
    ask();
    return true;
  }

  global.pageConfig = {
    pageId: facts.pageId,
    title: facts.title,
    about: `${facts.title}: answer as many as you can in ${Math.round(facts.durationMs / 60000)} minutes.`,
    siteRoot: '../../',
    currentDirectory: facts.directory,
    exitTarget: 'home',
    layout: 'docked',
    historyLimit: 6,
    inputFilter: /^[0-9]$/,
    keyboard: { layouts: ['numpad'], default: 'numpad' },
    commands: {},
    onCommand
  };

  global.addEventListener('DOMContentLoaded', () => prompt().setPrompt(READY, { typeMs: TYPE_MS }));
})(window);
