// Run with: node --test tests/   (node 18+, no dependencies)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Study = require('../js/study-engine.js');

const content = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'math', name), 'utf8'));

function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

test('arithmetic generator expands the math content sets', () => {
  const addition = Study.expandSet(content('addition.json'));
  assert.equal(addition.items.length, 13 * 13);
  assert.equal(addition.answerType, 'number');
  const item = addition.items.find(i => i.id === '7+8');
  assert.equal(item.prompt, '7 + 8 = ');
  assert.deepEqual(item.answers, ['15']);
  assert.deepEqual(item.data, { a: 7, b: 8 });

  const multiplication = Study.expandSet(content('multiplication.json'));
  assert.equal(multiplication.items.find(i => i.id === '6*9').prompt, '6 × 9 = ');
  assert.deepEqual(multiplication.items.find(i => i.id === '6*9').answers, ['54']);
  assert.equal(multiplication.session.durationMs, 300000);
});

test('explicit item sets, with answer lists and validation', () => {
  const set = Study.expandSet({
    id: 'korean/greetings',
    items: [
      { id: 'annyeong', prompt: '안녕하세요 = ', answers: ['hello', 'hi'] },
      { id: 'gamsa', prompt: '감사합니다 = ', answer: 'thank you' }
    ]
  });
  assert.equal(set.items.length, 2);
  assert.deepEqual(set.items[1].answers, ['thank you']);
  assert.throws(() => Study.expandSet({ id: 'x', items: [{ id: 'a', answer: 1 }, { id: 'a', answer: 2 }] }), /duplicate/);
  assert.throws(() => Study.expandSet({ id: 'x' }), /no items or generator/);
  assert.throws(() => Study.expandSet({ items: [] }), /needs an id/);
});

test('checkAnswer: numbers and normalized text', () => {
  const n = { answers: ['15'] };
  assert.equal(Study.checkAnswer(n, '15', 'number'), true);
  assert.equal(Study.checkAnswer(n, ' 015 ', 'number'), true);
  assert.equal(Study.checkAnswer(n, '16', 'number'), false);
  assert.equal(Study.checkAnswer(n, '', 'number'), false);
  const t = { answers: ['Thank you', 'thanks'] };
  assert.equal(Study.checkAnswer(t, '  thank   YOU '), true);
  assert.equal(Study.checkAnswer(t, 'thanks'), true);
  assert.equal(Study.checkAnswer(t, 'thank'), false);
  assert.equal(Study.checkAnswer(t, '   '), false);
});

test('store records attempts, streaks and response times, and persists', () => {
  const storage = Study.memoryStorage();
  const store = Study.createStore('set', storage);
  store.record({ itemId: 'a', correct: true, ms: 1000, at: 1 });
  store.record({ itemId: 'a', correct: true, ms: 2000, at: 2 });
  let stats = store.record({ itemId: 'a', correct: false, ms: 3000, at: 3 });
  assert.deepEqual({ n: stats.n, right: stats.right, streak: stats.streak, lastAt: stats.lastAt }, { n: 3, right: 2, streak: 0, lastAt: 3 });
  assert.equal(stats.emaMs, Math.round(1300 + 0.3 * (3000 - 1300)));
  assert.equal(store.attempts().length, 3);
  assert.deepEqual(store.attempts()[2], { id: 'a', ok: 0, ms: 3000, at: 3 });

  const reopened = Study.createStore('set', storage);
  assert.equal(reopened.stats('a').n, 3);
  assert.equal(reopened.stats('unknown').n, 0);
  reopened.reset();
  assert.equal(Study.createStore('set', storage).stats('a').n, 0);
});

test('summary never lists a fact that was only answered correctly', () => {
  const set = Study.expandSet({ id: 's', answerType: 'number', items: [{ id: 'a', answer: 1 }, { id: 'b', answer: 2 }] });
  const store = Study.createStore('s', Study.memoryStorage());
  const session = Study.createSession({ set, store, random: seeded(3) });
  for (let i = 0; i < 4; i++) {
    const item = session.next();
    session.answer(item.id === 'a' ? '1' : '0', 1000);
  }
  assert.deepEqual(session.summary().weakest.map(i => i.id), ['b']);
});

test('store survives corrupted storage and caps the attempt log', () => {
  const storage = Study.memoryStorage();
  storage.setItem('nh.study.v1:bad', '{not json');
  const store = Study.createStore('bad', storage);
  for (let i = 0; i < 2100; i++) store.record({ itemId: `i${i % 5}`, correct: true, ms: 500, at: i });
  assert.equal(store.attempts().length, 2000);
  assert.equal(store.attempts()[0].at, 100);
});

test('weights: unseen and weak items outrank mastered ones; slow > fast; recent penalized', () => {
  const now = 10_000_000;
  const stats = {
    mastered: { n: 20, right: 20, streak: 20, lastAt: now - 1000, emaMs: 1000 },
    weak: { n: 10, right: 3, streak: 0, lastAt: now - 1000, emaMs: 1000 },
    weakSlow: { n: 10, right: 3, streak: 0, lastAt: now - 1000, emaMs: 4000 },
    fresh: { n: 0, right: 0, streak: 0, lastAt: 0, emaMs: 0 }
  };
  const items = Object.keys(stats).map(id => ({ id }));
  const get = id => stats[id];
  const [mastered, weak, weakSlow, fresh] = Study.weights(items, get, { now });
  assert.ok(weak > mastered * 5, `weak ${weak} vs mastered ${mastered}`);
  assert.ok(weakSlow > weak, 'slow answers weigh more');
  assert.ok(fresh > mastered, 'new items come up');
  const [, weakRecent] = Study.weights(items, get, { now, recent: ['weak'] });
  assert.ok(weakRecent < weak * 0.1, 'just-asked items are held back');
});

test('weights: overdue items get a boost', () => {
  const item = [{ id: 'x' }];
  const recentStats = { n: 4, right: 3, streak: 1, lastAt: 1_000_000, emaMs: 900 };
  const [justSeen] = Study.weights(item, () => recentStats, { now: 1_000_000 + 1000 });
  const [overdue] = Study.weights(item, () => recentStats, { now: 1_000_000 + 10 * 60_000 });
  assert.ok(overdue > justSeen);
});

test('pickNext favours weak items over many draws', () => {
  const stats = { strong: { n: 30, right: 30, streak: 30, lastAt: Date.now(), emaMs: 800 }, weak: { n: 30, right: 10, streak: 0, lastAt: Date.now(), emaMs: 800 } };
  const items = [{ id: 'strong' }, { id: 'weak' }];
  const random = seeded(42);
  const counts = { strong: 0, weak: 0 };
  for (let i = 0; i < 5000; i++) counts[Study.pickNext(items, id => stats[id], { random }).id] += 1;
  assert.ok(counts.weak > counts.strong * 4, JSON.stringify(counts));
  assert.equal(Study.pickNext([], () => ({})), null);
});

test('session: asks, grades, records, avoids immediate repeats, summarizes', () => {
  const set = Study.expandSet(content('addition.json'));
  const store = Study.createStore(set.id, Study.memoryStorage());
  let clock = 1_000_000;
  const session = Study.createSession({ set, store, now: () => clock, random: seeded(7) });
  const asked = [];
  for (let i = 0; i < 30; i++) {
    const item = session.next();
    asked.push(item.id);
    const correct = i % 3 !== 0;
    session.answer(correct ? item.answers[0] : '999', 1500);
    clock += 2000;
  }
  for (let i = 1; i < asked.length; i++) assert.notEqual(asked[i], asked[i - 1], 'no back-to-back repeats (very likely)');
  const summary = session.summary();
  assert.equal(summary.total, 30);
  assert.equal(summary.right, 20);
  assert.equal(summary.percent, 66.7);
  assert.ok(summary.weakest.length >= 1 && summary.weakest.length <= 3);
  for (const item of summary.weakest) assert.ok(store.stats(item.id).right < store.stats(item.id).n, `${item.id} was missed`);
  assert.equal(store.attempts().length, 30);
  assert.throws(() => session.answer('1', 10), /no question/);
});
