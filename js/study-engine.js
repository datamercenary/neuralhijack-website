/*
 * NeuralHijackStudy: the shared study/drill engine (see AGENTS.md "Study content and the learning
 * engine"). No DOM in here: pages drive the prompt and their own visuals, the engine handles
 *
 *   content  loadSet(url) / expandSet(json): JSON sets, with explicit items or a generator
 *   storage  createStore(setId): every attempt (item, right/wrong, ms, time) in localStorage
 *   schedule pickNext(items, stats, options): weighted choice favouring weak, slow, due and new items
 *   checking checkAnswer(item, text)
 *   sessions createSession({ set, store }): next() / answer() / summary()
 *
 * Works in the browser (window.NeuralHijackStudy) and in node (module.exports) for tests.
 */
(function (global) {
  'use strict';

  const STORAGE_PREFIX = 'nh.study.v1:';
  const MAX_ATTEMPTS_KEPT = 2000;

  // Scheduler tuning. Weights are relative; see pickNext.
  const TUNING = {
    unseenWeight: 2.5,       // never-answered items
    baseWeight: 0.15,        // floor so mastered items still come up now and then
    weaknessWeight: 2.0,     // scales (1 - estimated accuracy)
    slowCap: 2.0,            // slowness factor range [1 / slowCap, slowCap]
    dueBoost: 1.6,           // item's review interval has passed
    baseIntervalMs: 60000,   // review interval doubles with each correct answer in a row
    recentPenalty: 0.03,     // multiplier for the last few items asked this session
    recentWindow: 3,
    emaAlpha: 0.3            // response-time moving average
  };

  // ---------- content ----------

  const GENERATORS = {
    /* { type: 'arithmetic', op: '+'|'-'|'*', symbol, min, max } -> one item per (a, b) pair */
    arithmetic(spec) {
      const ops = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b };
      const compute = ops[spec.op];
      if (!compute) throw new Error(`unknown arithmetic op: ${spec.op}`);
      const symbol = spec.symbol || spec.op;
      const items = [];
      for (let a = spec.min; a <= spec.max; a += 1) {
        for (let b = spec.min; b <= spec.max; b += 1) {
          items.push({
            id: `${a}${spec.op}${b}`,
            prompt: `${a} ${symbol} ${b} = `,
            answers: [String(compute(a, b))],
            data: { a, b }
          });
        }
      }
      return items;
    }
  };

  /* Turn a content JSON object into { id, title, answerType, items: [{ id, prompt, answers, data }] }. */
  function expandSet(json) {
    if (!json || !json.id) throw new Error('study set needs an id');
    let items;
    if (Array.isArray(json.items)) {
      items = json.items.map(item => ({
        id: String(item.id),
        prompt: item.prompt,
        answers: (Array.isArray(item.answers) ? item.answers : [item.answer]).map(String),
        data: item.data || {}
      }));
    } else if (json.generator) {
      const generate = GENERATORS[json.generator.type];
      if (!generate) throw new Error(`unknown generator: ${json.generator.type}`);
      items = generate(json.generator);
    } else {
      throw new Error(`study set ${json.id} has no items or generator`);
    }
    const ids = new Set();
    for (const item of items) {
      if (ids.has(item.id)) throw new Error(`duplicate item id ${item.id} in ${json.id}`);
      ids.add(item.id);
    }
    return {
      id: json.id,
      title: json.title || json.id,
      answerType: json.answerType || 'text',
      generator: json.generator || null,
      session: json.session || {},
      items
    };
  }

  async function loadSet(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`could not load ${url} (${response.status})`);
    return expandSet(await response.json());
  }

  // ---------- storage ----------

  function memoryStorage() {
    const data = new Map();
    return {
      getItem: key => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key)
    };
  }

  function defaultStorage() {
    try {
      const storage = global.localStorage;
      const probe = `${STORAGE_PREFIX}probe`;
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      return storage;
    } catch (error) {
      return memoryStorage(); // private browsing, or node: progress lasts for this visit only
    }
  }

  function emptyStats() {
    return { n: 0, right: 0, streak: 0, lastAt: 0, emaMs: 0 };
  }

  /*
   * Per-set progress: aggregate stats per item plus the raw attempt log (capped).
   * Stored as one JSON value under nh.study.v1:<setId>.
   */
  function createStore(setId, storage = defaultStorage()) {
    const key = STORAGE_PREFIX + setId;
    let state;
    try {
      state = JSON.parse(storage.getItem(key)) || null;
    } catch (error) {
      state = null;
    }
    if (!state || typeof state !== 'object' || !state.items) state = { items: {}, attempts: [] };

    function save() {
      try {
        storage.setItem(key, JSON.stringify(state));
      } catch (error) {
        // storage full or unavailable: keep going in memory
      }
    }

    return {
      setId,
      stats(itemId) {
        return state.items[itemId] || emptyStats();
      },
      allStats() {
        return state.items;
      },
      attempts() {
        return state.attempts.slice();
      },
      /* Record one answer: { itemId, correct, ms, at } */
      record({ itemId, correct, ms, at = Date.now() }) {
        const stats = { ...emptyStats(), ...state.items[itemId] };
        stats.n += 1;
        if (correct) {
          stats.right += 1;
          stats.streak += 1;
        } else {
          stats.streak = 0;
        }
        if (Number.isFinite(ms) && ms > 0) {
          stats.emaMs = stats.emaMs ? Math.round(stats.emaMs + TUNING.emaAlpha * (ms - stats.emaMs)) : Math.round(ms);
        }
        stats.lastAt = at;
        state.items[itemId] = stats;
        state.attempts.push({ id: itemId, ok: correct ? 1 : 0, ms: Math.round(ms || 0), at });
        if (state.attempts.length > MAX_ATTEMPTS_KEPT) state.attempts.splice(0, state.attempts.length - MAX_ATTEMPTS_KEPT);
        save();
        return stats;
      },
      reset() {
        state = { items: {}, attempts: [] };
        try { storage.removeItem(key); } catch (error) { /* ignore */ }
      }
    };
  }

  // ---------- scheduling ----------

  /* Estimated accuracy with a weak prior, so one lucky answer doesn't count as mastery. */
  function accuracy(stats) {
    return (stats.right + 1) / (stats.n + 2);
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((x, y) => x - y);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /*
   * Relative weight of each item:
   *   unseen items: unseenWeight
   *   seen items:   baseWeight + weaknessWeight * (1 - accuracy) * slowness
   *                 x dueBoost when the item's review interval has passed
   *   any item asked in the last few turns: x recentPenalty
   */
  function weights(items, getStats, { now = Date.now(), recent = [] } = {}) {
    const times = items.map(item => getStats(item.id).emaMs).filter(ms => ms > 0);
    const typical = median(times);
    return items.map(item => {
      const stats = getStats(item.id);
      let weight;
      if (!stats.n) {
        weight = TUNING.unseenWeight;
      } else {
        let slowness = 1;
        if (typical > 0 && stats.emaMs > 0) {
          slowness = Math.min(TUNING.slowCap, Math.max(1 / TUNING.slowCap, stats.emaMs / typical));
        }
        weight = TUNING.baseWeight + TUNING.weaknessWeight * (1 - accuracy(stats)) * slowness;
        const interval = TUNING.baseIntervalMs * 2 ** Math.min(stats.streak, 12);
        if (now - stats.lastAt > interval) weight *= TUNING.dueBoost;
      }
      if (recent.includes(item.id)) weight *= TUNING.recentPenalty;
      return weight;
    });
  }

  /* Weighted random choice. getStats(id) -> stats; options: { now, recent: [ids], random } */
  function pickNext(items, getStats, options = {}) {
    if (!items.length) return null;
    const random = options.random || Math.random;
    const itemWeights = weights(items, getStats, options);
    const total = itemWeights.reduce((sum, w) => sum + w, 0);
    let roll = random() * total;
    for (let i = 0; i < items.length; i += 1) {
      roll -= itemWeights[i];
      if (roll < 0) return items[i];
    }
    return items[items.length - 1];
  }

  // ---------- checking ----------

  function normalize(text) {
    return String(text).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function checkAnswer(item, text, answerType = 'text') {
    if (answerType === 'number') {
      const value = Number(String(text).trim());
      return String(text).trim() !== '' && item.answers.some(answer => Number(answer) === value);
    }
    const given = normalize(text);
    return given !== '' && item.answers.some(answer => normalize(answer) === given);
  }

  // ---------- sessions ----------

  /*
   * A run through a set: next() picks and returns an item, answer(text, ms) grades and records it,
   * summary() reports the session's score and its weakest items.
   */
  function createSession({ set, store, now = () => Date.now(), random = Math.random }) {
    const recent = [];
    const results = [];
    let current = null;

    return {
      get current() { return current; },
      next() {
        current = pickNext(set.items, id => store.stats(id), { now: now(), recent, random });
        recent.push(current.id);
        if (recent.length > TUNING.recentWindow) recent.shift();
        return current;
      },
      answer(text, ms) {
        if (!current) throw new Error('no question has been asked');
        const correct = checkAnswer(current, text, set.answerType);
        const stats = store.record({ itemId: current.id, correct, ms, at: now() });
        const result = { item: current, correct, expected: current.answers[0], stats };
        results.push(result);
        current = null;
        return result;
      },
      skip() {
        current = null;
      },
      summary() {
        const right = results.filter(r => r.correct).length;
        const total = results.length;
        const weakest = set.items
          .map(item => ({ item, stats: store.stats(item.id) }))
          .filter(entry => entry.stats.right < entry.stats.n && accuracy(entry.stats) < 0.75) // missed, not yet solid
          .sort((x, y) => accuracy(x.stats) - accuracy(y.stats) || y.stats.emaMs - x.stats.emaMs)
          .slice(0, 3)
          .map(entry => entry.item);
        return { right, total, percent: total ? Math.round((1000 * right) / total) / 10 : 0, weakest };
      }
    };
  }

  const api = {
    TUNING, expandSet, loadSet, createStore, memoryStorage, accuracy, weights, pickNext,
    checkAnswer, createSession
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.NeuralHijackStudy = api;
})(typeof window !== 'undefined' ? window : globalThis);
