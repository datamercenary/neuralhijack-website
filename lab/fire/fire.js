/*
 * Campfire: a retro pixel fire in SVG. A self-contained lab app (no shell prompt).
 *
 * The scene is drawn on a low-resolution grid: 180 logical pixels tall, as wide as the screen's
 * aspect ratio needs, with crisp edges and a small palette. Two backgrounds: a stone mantle
 * fireplace, and a night sky with a milky-way band over silhouetted mountains and trees.
 *
 * Logs burn through stages: wood -> burning bark -> glowing charcoal -> broken into coal chunks
 * that fade to ash. Flames and sparks are pooled pixel rects. Drag a log from the pile (bottom
 * left) and toss it onto the fire; "auto" keeps the fire fed for yule-log display.
 *
 * Keys: b = background, a = auto-feed, f = fullscreen, Esc = back to the site.
 */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const BASE_H = 180;                  // logical height in landscape; width follows the screen
  let H = BASE_H;                      // grows on portrait screens (more sky or wall above)
  const LOG_LEN = 30;
  const BURN_SECONDS = 150;            // a log's life in the fire at full heat
  const IGNITE_SECONDS = 5;
  const GRAVITY = 420;                 // logical px / s^2 for tossed logs
  const STACK_MAX = 5;
  const STACK_REFILL_MS = 3000;
  const MAX_FLAMES = 420;
  const MAX_SPARKS = 48;
  const MAX_ASH = 90;
  const AUTO_EVERY_MS = 5000;

  const PAL = {
    flame: ['#fff3b0', '#ffd23f', '#ff9f1c', '#f25c05', '#c1272d', '#6b0f0f'],
    bark: '#5a3a22', barkDark: '#3e2716', barkLight: '#6e4a2c', endGrain: '#a8743f', ring: '#7a5230',
    charcoal: '#1c1a19', ember: '#ff5a1f', emberDeep: '#c1272d',
    ash: ['#6e6a66', '#5a5653', '#4a4745'],
    stone: ['#121416', '#15171a', '#191b1e', '#1d1f22'], grout: '#070808', vein: '#2b2e33',
    shelf: '#24272b', shelfTop: '#363a3f', brick: '#0e0c0c', brickLine: '#060505',
    star: ['#c9d6ff', '#e8ecff', '#aab8e6'], band: '#8e9bc4', haze: '#151b30',
    mountainFar: '#0b0a10', mountainFarHi: '#3b2f4f', mountainNear: '#09090b', mountainNearHi: '#2c2c33',
    tree: '#030705', treeHi: '#123a1f', rock: '#26262b', rockHi: '#3a3a42'
  };

  const svg = document.getElementById('scene');
  const layer = name => document.getElementById(`layer-${name}`);
  const L = {
    bg: layer('bg'), glow: layer('glow'), ash: layer('ash'), fireLogs: layer('fire-logs'), chunks: layer('chunks'),
    flames: layer('flames'), front: layer('front'), sparks: layer('sparks'), stack: layer('stack'),
    loose: layer('loose'), air: layer('air')
  };

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function el(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }

  const state = {
    W: 320,
    scene: loadScene(),
    auto: true,
    geo: null,
    logs: [],          // every log: in the stack, in the fire, on the ground, in the air or dragged
    chunks: [],
    ash: [],
    flames: [],
    sparks: [],
    intensity: 0,
    lastAuto: 0,
    stackRefillAt: 0,
    drag: null,
    glow: null,
    t: 0
  };

  function loadScene() {
    const fromUrl = new URLSearchParams(location.search).get('scene');
    if (fromUrl === 'sky' || fromUrl === 'mantle') return fromUrl;
    try { return localStorage.getItem('nh.fire.scene') === 'sky' ? 'sky' : 'mantle'; } catch (e) { return 'mantle'; }
  }

  // ---------- geometry ----------

  function computeGeometry() {
    const W = state.W;
    const fireX = Math.round(W / 2);
    if (state.scene === 'mantle') {
      const hearthY = H - 26;
      const openW = Math.round(Math.min(150, W * 0.62));
      const openH = 92;
      return {
        fireX, bedY: hearthY - 3, groundY: hearthY - 3, hearthY, openW, openH,
        openX: fireX - Math.round(openW / 2), openY: hearthY - openH,
        zone: [fireX - openW / 2 + 12, fireX + openW / 2 - 12],
        stackX: 6, stackY: hearthY - 4
      };
    }
    const horizonY = H - Math.round(BASE_H * 0.34);
    const bedY = H - 22;
    return {
      fireX, bedY, groundY: bedY + 2, horizonY,
      zone: [fireX - 42, fireX + 42],
      stackX: 6, stackY: H - 8
    };
  }

  // ---------- backgrounds ----------

  function buildBackground() {
    L.bg.replaceChildren();
    L.front.replaceChildren();
    el('rect', { x: 0, y: 0, width: state.W, height: H, fill: '#000' }, L.bg);
    if (state.scene === 'mantle') buildMantle();
    else buildSky();
    state.glow = el('ellipse', { cx: state.geo.fireX, cy: state.geo.bedY - 16, rx: 100, ry: 70, fill: 'url(#fire-light)', opacity: 0 }, null);
    L.glow.replaceChildren(state.glow);
  }

  function buildMantle() {
    const g = state.geo;
    const W = state.W;
    const wall = el('g', { class: 'pixel' }, L.bg);
    const tileW = 36;
    const tileH = 24;
    for (let row = 0, y = -4; y < g.hearthY; row += 1, y += tileH) {
      const offset = row % 2 ? -tileW / 2 : 0;
      for (let x = offset; x < W; x += tileW) {
        el('rect', { x, y, width: tileW, height: tileH, fill: PAL.grout }, wall);
        el('rect', { x: x + 1, y: y + 1, width: tileW - 1, height: tileH - 1, fill: pick(PAL.stone) }, wall);
        // faint marble veins
        const veins = Math.random() < 0.6 ? 1 : 2;
        for (let v = 0; v < veins; v += 1) {
          let vx = x + rnd(2, tileW - 2);
          let vy = y + 2;
          const points = [];
          while (vy < y + tileH - 2) {
            points.push(`${Math.round(vx)},${Math.round(vy)}`);
            vx = clamp(vx + rnd(-4, 4), x + 1, x + tileW - 1);
            vy += rnd(3, 6);
          }
          el('polyline', { points: points.join(' '), fill: 'none', stroke: PAL.vein, 'stroke-width': 1, opacity: rnd(0.35, 0.7) }, wall);
        }
      }
    }
    // firebox opening with a dark brick back wall
    el('rect', { x: g.openX - 3, y: g.openY - 3, width: g.openW + 6, height: g.openH + 3, fill: PAL.grout }, wall);
    el('rect', { x: g.openX, y: g.openY, width: g.openW, height: g.openH, fill: '#000' }, wall);
    for (let y = g.openY + 18, row = 0; y < g.hearthY; y += 8, row += 1) {
      for (let x = g.openX + (row % 2 ? 7 : 0); x < g.openX + g.openW; x += 14) {
        el('rect', { x, y, width: Math.min(13, g.openX + g.openW - x), height: 7, fill: PAL.brick }, wall);
      }
    }
    // mantle shelf
    const shelfW = g.openW + 56;
    const shelfX = g.fireX - Math.round(shelfW / 2);
    const shelfY = g.openY - 17;
    el('rect', { x: shelfX, y: shelfY, width: shelfW, height: 10, fill: PAL.shelf }, wall);
    el('rect', { x: shelfX, y: shelfY, width: shelfW, height: 1, fill: PAL.shelfTop }, wall);
    el('rect', { x: shelfX + 4, y: shelfY + 10, width: shelfW - 8, height: 3, fill: PAL.grout }, wall);
    // hearth slabs
    for (let x = 0, i = 0; x < W; x += 44, i += 1) {
      el('rect', { x, y: g.hearthY, width: 44, height: H - g.hearthY, fill: PAL.grout }, wall);
      el('rect', { x: x + 1, y: g.hearthY + 1, width: 43, height: H - g.hearthY - 1, fill: PAL.stone[(i % 2) + 2] }, wall);
    }
    el('rect', { x: 0, y: g.hearthY, width: W, height: 1, fill: PAL.shelfTop }, wall);
  }

  function buildSky() {
    const g = state.geo;
    const W = state.W;
    const sky = el('g', {}, L.bg);
    ensureBandGradient();
    // milky-way band: haze plus dense faint stars along a line tilted ~20 degrees
    const angle = -20 * Math.PI / 180;
    const cx = W * 0.5;
    const cy = g.horizonY * 0.45;
    const haze = el('g', { transform: `rotate(-20 ${cx} ${cy})` }, sky);
    el('rect', { x: cx - W, y: cy - 22, width: W * 2, height: 44, fill: 'url(#band-haze)' }, haze);
    el('rect', { x: cx - W * 0.4, y: cy - 9, width: W * 1.1, height: 18, fill: 'url(#band-haze)', opacity: 0.7 }, haze);
    const bandStars = el('g', { class: 'pixel' }, sky);
    const count = Math.round(W * 1.4);
    for (let i = 0; i < count; i += 1) {
      const along = rnd(-W * 0.8, W * 0.8);
      const across = (Math.random() + Math.random() + Math.random() - 1.5) * 14;
      const x = Math.round(cx + along * Math.cos(angle) - across * Math.sin(angle));
      const y = Math.round(cy + along * Math.sin(angle) + across * Math.cos(angle));
      if (x < 0 || x >= W || y < 0 || y >= g.horizonY) continue;
      el('rect', { x, y, width: 1, height: 1, fill: PAL.band, opacity: rnd(0.12, 0.4).toFixed(2) }, bandStars);
    }
    // scattered stars, some twinkling
    const stars = el('g', { class: 'pixel' }, sky);
    const starCount = Math.round(W * 0.35 * (H / BASE_H));
    for (let i = 0; i < starCount; i += 1) {
      const star = el('rect', {
        x: Math.floor(rnd(0, W)), y: Math.floor(rnd(0, g.horizonY - 4)),
        width: 1, height: 1, fill: pick(PAL.star), opacity: rnd(0.35, 0.9).toFixed(2)
      }, stars);
      if (Math.random() < 0.35) {
        star.classList.add('twinkle');
        star.style.animationDuration = `${rnd(2.5, 6).toFixed(1)}s`;
        star.style.animationDelay = `${rnd(0, 6).toFixed(1)}s`;
      }
    }
    addTwinkleStyle();
    // far mountains (purple rim light), near mountains (grey), trees (green), ground
    ridge(sky, g.horizonY - 34, g.horizonY, 18, PAL.mountainFar, PAL.mountainFarHi);
    ridge(sky, g.horizonY - 18, g.horizonY, 10, PAL.mountainNear, PAL.mountainNearHi);
    trees(sky, g.horizonY);
    el('rect', { x: 0, y: g.horizonY, width: W, height: H - g.horizonY, fill: '#000' }, sky);
    // ring of stones around the fire (in front of the logs)
    for (let i = 0; i < 9; i += 1) {
      const x = Math.round(g.fireX - 46 + i * 11.5 + rnd(-1, 1));
      const y = g.bedY + 1 + Math.round(Math.abs(i - 4) * -0.6);
      el('rect', { x, y, width: 9, height: 5, fill: PAL.rock }, L.front);
      el('rect', { x: x + 1, y, width: 6, height: 1, fill: PAL.rockHi }, L.front);
    }
  }

  function ensureBandGradient() {
    if (document.getElementById('band-haze')) return;
    const grad = el('linearGradient', { id: 'band-haze', x1: 0, y1: 0, x2: 0, y2: 1 }, svg.querySelector('defs'));
    [[0, 0], [0.5, 0.5], [1, 0]].forEach(([offset, opacity]) => {
      el('stop', { offset, 'stop-color': PAL.haze, 'stop-opacity': opacity }, grad);
    });
  }

  function addTwinkleStyle() {
    if (document.getElementById('twinkle-style')) return;
    const style = document.createElement('style');
    style.id = 'twinkle-style';
    style.textContent = '@keyframes twinkle{0%,100%{opacity:.9}50%{opacity:.15}} .twinkle{animation:twinkle 4s ease-in-out infinite}';
    document.head.appendChild(style);
  }

  /* A jagged ridge (midpoint displacement) with a one-colour highlight on slopes facing the moon (left). */
  function ridge(parent, topY, baseY, roughness, fill, highlight) {
    const W = state.W;
    let points = [[0, topY + rnd(0, 12)], [W, topY + rnd(0, 12)]];
    let spread = roughness;
    while (points[1][0] - points[0][0] > 4) {
      const next = [];
      for (let i = 0; i < points.length - 1; i += 1) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[i + 1];
        next.push(points[i], [(x0 + x1) / 2, clamp((y0 + y1) / 2 + rnd(-spread, spread), topY - 10, baseY - 2)]);
      }
      next.push(points[points.length - 1]);
      points = next;
      spread *= 0.55;
    }
    const rounded = points.map(([x, y]) => [Math.round(x), Math.round(y)]);
    const outline = rounded.map(([x, y]) => `${x},${y}`).join(' ');
    el('polygon', { points: `0,${baseY} ${outline} ${W},${baseY}`, fill }, parent);
    const hi = el('g', { class: 'pixel' }, parent);
    for (let i = 0; i < rounded.length - 1; i += 1) {
      const [x0, y0] = rounded[i];
      const [x1, y1] = rounded[i + 1];
      if (y1 < y0) { // rising to the right = facing left, toward the light
        el('line', { x1: x0, y1: y0 + 1, x2: x1, y2: y1 + 1, stroke: highlight, 'stroke-width': 1 }, hi);
      }
    }
  }

  function trees(parent, baseY) {
    const W = state.W;
    const g = el('g', { class: 'pixel' }, parent);
    let x = rnd(4, 20);
    while (x < W) {
      const cluster = Math.random() < 0.45;
      const count = cluster ? Math.floor(rnd(2, 5)) : 1;
      for (let i = 0; i < count; i += 1) pine(g, Math.round(x + i * rnd(5, 8)), baseY + 1, Math.round(rnd(10, 22)));
      x += rnd(25, 70);
    }
  }

  function pine(parent, cx, baseY, height) {
    const trunk = Math.max(2, Math.round(height * 0.15));
    el('rect', { x: cx - 1, y: baseY - trunk, width: 2, height: trunk, fill: PAL.tree }, parent);
    const tiers = 3;
    for (let t = 0; t < tiers; t += 1) {
      const tierTop = baseY - trunk - height + Math.round((height * t) / tiers) - 1;
      const tierH = Math.round(height / tiers) + 3;
      const half = Math.round((tiers - t) * height * 0.11) + 2;
      for (let row = 0; row < tierH; row += 1) {
        const w = Math.max(1, Math.round((half * (row + 1)) / tierH));
        const y = tierTop + row;
        el('rect', { x: cx - w, y, width: w * 2, height: 1, fill: PAL.tree }, parent);
        el('rect', { x: cx - w, y, width: 1, height: 1, fill: PAL.treeHi }, parent); // left-edge highlight
      }
    }
  }

  // ---------- logs ----------

  let logIds = 0;

  function createLog(where) {
    const g = el('g', {}, null);
    el('rect', { x: -15, y: -3, width: LOG_LEN, height: 7, fill: PAL.bark }, g);
    el('rect', { x: -13, y: -1, width: 10, height: 1, fill: PAL.barkDark }, g);
    el('rect', { x: 1, y: 2, width: 11, height: 1, fill: PAL.barkDark }, g);
    el('rect', { x: -7, y: -3, width: 9, height: 1, fill: PAL.barkLight }, g);
    el('rect', { x: 13, y: -3, width: 3, height: 7, fill: PAL.endGrain }, g);
    el('rect', { x: 14, y: 0, width: 1, height: 1, fill: PAL.ring }, g);
    const char = el('rect', { x: -15, y: -3, width: LOG_LEN + 1, height: 7, fill: PAL.charcoal, opacity: 0 }, g);
    const cracks = [];
    for (let i = 0; i < 6; i += 1) {
      cracks.push(el('rect', {
        x: Math.round(rnd(-13, 11)), y: Math.round(rnd(-2, 3)), width: Math.round(rnd(2, 5)), height: 1,
        fill: PAL.ember, opacity: 0
      }, g));
    }
    const log = { id: (logIds += 1), g, char, cracks, where, x: 0, y: 0, angle: 0, vx: 0, vy: 0, spin: 0, fuel: 1, heat: 0 };
    state.logs.push(log);
    return log;
  }

  function placeLog(log) {
    log.g.setAttribute('transform', `translate(${Math.round(log.x)} ${Math.round(log.y)}) rotate(${log.angle.toFixed(1)})`);
  }

  function moveTo(log, where) {
    log.where = where;
    const parent = { stack: L.stack, fire: L.fireLogs, ground: L.loose, air: L.air, drag: L.air }[where];
    parent.appendChild(log.g);
    log.g.classList.toggle('draggable', where === 'ground');
  }

  function stackLogs() {
    return state.logs.filter(log => log.where === 'stack');
  }

  function layoutStack() {
    const g = state.geo;
    const offsets = [15, 18, 13, 17, 15];
    stackLogs().forEach((log, i) => {
      log.x = g.stackX + offsets[i % offsets.length];
      log.y = g.stackY - i * 7;
      log.angle = [0, -4, 3, -2, 4][i % 5];
      placeLog(log);
    });
  }

  function refillStack(now) {
    const count = stackLogs().length;
    if (count >= STACK_MAX) { state.stackRefillAt = 0; return; }
    if (!state.stackRefillAt) state.stackRefillAt = now + STACK_REFILL_MS;
    if (now >= state.stackRefillAt) {
      moveTo(createLog('stack'), 'stack');
      layoutStack();
      state.stackRefillAt = stackLogs().length < STACK_MAX ? now + STACK_REFILL_MS : 0;
    }
  }

  function fireLogs() {
    return state.logs.filter(log => log.where === 'fire');
  }

  /* Rest a log on the fire: crossing angles, stacked a little higher where logs already lie. */
  function settleInFire(log) {
    const g = state.geo;
    log.x = clamp(log.x, g.zone[0], g.zone[1]);
    const below = fireLogs().filter(other => Math.abs(other.x - log.x) < 20).length;
    log.y = g.bedY - 3 - Math.min(below, 3) * 4;
    log.angle = rnd(-24, 24);
    log.vx = log.vy = log.spin = 0;
    moveTo(log, 'fire');
    placeLog(log);
    if (state.intensity < 0.05 && !glowingCoals() && state.auto) log.heat = 0.2; // auto mode relights
  }

  function landOnGround(log) {
    log.y = state.geo.groundY;
    log.angle = rnd(-6, 6);
    log.vx = log.vy = log.spin = 0;
    log.x = clamp(log.x, 16, state.W - 16);
    moveTo(log, 'ground');
    placeLog(log);
  }

  function toss(log, vx, vy) {
    log.vx = vx;
    log.vy = vy;
    log.spin = clamp(vx * 0.6, -240, 240);
    moveTo(log, 'air');
  }

  /* Throw the top stack log so it lands on the fire (auto-feed). */
  function autoToss() {
    const pile = stackLogs();
    if (!pile.length) return;
    const log = pile[pile.length - 1];
    const g = state.geo;
    const targetX = g.fireX + rnd(-18, 18);
    const targetY = g.bedY - 6;
    const T = 0.95;
    toss(log, (targetX - log.x) / T, (targetY - log.y - 0.5 * GRAVITY * T * T) / T);
    layoutStack();
  }

  function glowingCoals() {
    return state.chunks.some(chunk => chunk.glow > 0.2);
  }

  // ---------- burning ----------

  function updateLogs(dt) {
    const g = state.geo;
    const heatSource = state.intensity > 0.08 || glowingCoals();
    for (const log of state.logs.slice()) {
      if (log.where === 'air') {
        log.vy += GRAVITY * dt;
        log.x += log.vx * dt;
        log.y += log.vy * dt;
        log.angle += log.spin * dt;
        if (log.x < 10 || log.x > state.W - 10) { log.vx *= -0.4; log.x = clamp(log.x, 10, state.W - 10); }
        const inZone = log.x >= g.zone[0] - 6 && log.x <= g.zone[1] + 6;
        if (log.vy > 0 && inZone && log.y >= g.bedY - 8) settleInFire(log);
        else if (log.vy > 0 && log.y >= g.groundY) landOnGround(log);
        else placeLog(log);
        continue;
      }
      if (log.where !== 'fire') continue;
      if (log.heat < 1 && (heatSource || log.heat > 0)) log.heat = Math.min(1, log.heat + dt / IGNITE_SECONDS);
      log.fuel -= (dt * log.heat) / BURN_SECONDS;
      const burnt = 1 - log.fuel;
      log.char.setAttribute('opacity', clamp(burnt * 1.5, 0, 0.93).toFixed(2));
      const flicker = 0.55 + 0.45 * Math.sin(state.t * 9 + log.id * 3.1) * Math.sin(state.t * 4.3 + log.id);
      const charcoalStage = log.fuel < 0.6;
      log.cracks.forEach((crack, i) => {
        const on = log.heat * (charcoalStage ? 0.55 + 0.45 * Math.abs(flicker + Math.sin(state.t * 5 + i)) / 1.5 : 0.35 * Math.abs(flicker));
        crack.setAttribute('opacity', clamp(on, 0, 1).toFixed(2));
        if (charcoalStage && i % 2) crack.setAttribute('fill', PAL.emberDeep);
      });
      if (log.fuel <= 0.2) breakApart(log);
    }
  }

  function breakApart(log) {
    const n = Math.floor(rnd(4, 7));
    const a = (log.angle * Math.PI) / 180;
    for (let i = 0; i < n; i += 1) {
      const u = -13 + (26 * (i + 0.5)) / n + rnd(-2, 2);
      const size = Math.round(rnd(3, 6));
      const chunk = {
        x: log.x + Math.cos(a) * u, y: log.y + Math.sin(a) * u, vy: rnd(-10, 0), vx: rnd(-6, 6),
        size, glow: 1, age: 0, life: rnd(20, 34),
        body: el('rect', { width: size, height: Math.max(2, size - 1), fill: PAL.charcoal }, L.chunks),
        core: el('rect', { width: Math.max(1, size - 2), height: 1, fill: PAL.ember }, L.chunks)
      };
      state.chunks.push(chunk);
    }
    log.g.remove();
    state.logs.splice(state.logs.indexOf(log), 1);
  }

  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    const ch = shift => Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
    return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
  }

  function updateChunks(dt) {
    const bed = state.geo.bedY;
    for (const chunk of state.chunks.slice()) {
      chunk.age += dt;
      chunk.vy += 120 * dt;
      chunk.x += chunk.vx * dt;
      chunk.y = Math.min(bed - chunk.size + 3, chunk.y + chunk.vy * dt);
      chunk.vx *= 0.96;
      const life = chunk.age / chunk.life;
      chunk.glow = clamp(1 - life * 1.25, 0, 1);
      const flicker = 0.6 + 0.4 * Math.sin(state.t * 7 + chunk.x);
      const x = Math.round(chunk.x);
      const y = Math.round(chunk.y);
      chunk.body.setAttribute('x', x);
      chunk.body.setAttribute('y', y);
      chunk.body.setAttribute('fill', life > 0.55 ? mixHex(PAL.charcoal, PAL.ash[0], clamp((life - 0.55) / 0.35, 0, 1)) : PAL.charcoal);
      chunk.core.setAttribute('x', x + 1);
      chunk.core.setAttribute('y', y + 1);
      chunk.core.setAttribute('opacity', (chunk.glow * flicker).toFixed(2));
      if (life > 0.9) chunk.body.setAttribute('opacity', ((1 - life) * 10).toFixed(2));
      if (life >= 1) {
        for (let i = 0; i < 3; i += 1) addAsh(chunk.x + rnd(-2, chunk.size + 2), bed + rnd(-1, 1));
        chunk.body.remove();
        chunk.core.remove();
        state.chunks.splice(state.chunks.indexOf(chunk), 1);
      }
    }
  }

  function addAsh(x, y) {
    if (state.ash.length >= MAX_ASH) {
      const old = state.ash.shift();
      old.node.remove();
    }
    state.ash.push({ age: 0, life: rnd(150, 260), node: el('rect', { x: Math.round(x), y: Math.round(y), width: 2, height: 1, fill: pick(PAL.ash) }, L.ash) });
  }

  function updateAsh(dt) {
    for (const ash of state.ash.slice()) {
      ash.age += dt;
      const left = ash.life - ash.age;
      if (left < 30) ash.node.setAttribute('opacity', clamp(left / 30, 0, 1).toFixed(2));
      if (left <= 0) {
        ash.node.remove();
        state.ash.splice(state.ash.indexOf(ash), 1);
      }
    }
  }

  function flameFactor(log) {
    return log.heat * (log.fuel > 0.35 ? 1 : log.fuel / 0.35);
  }

  function computeIntensity() {
    let sum = 0;
    for (const log of fireLogs()) sum += flameFactor(log);
    for (const chunk of state.chunks) sum += chunk.glow * 0.1;
    return sum;
  }

  // ---------- flames and sparks (pooled pixel rects) ----------

  function makePool(parent, count) {
    const pool = [];
    for (let i = 0; i < count; i += 1) {
      pool.push({ node: el('rect', { width: 1, height: 1, visibility: 'hidden' }, parent), alive: false, bucket: -1 });
    }
    return pool;
  }

  function spawn(pool, init) {
    const p = pool.find(item => !item.alive);
    if (!p) return;
    Object.assign(p, { alive: true, age: 0, bucket: -1, seed: Math.random() * 100 }, init);
    p.node.setAttribute('visibility', 'visible');
    p.node.setAttribute('width', p.size);
    p.node.setAttribute('height', p.size);
  }

  function kill(p) {
    p.alive = false;
    p.node.setAttribute('visibility', 'hidden');
  }

  let flameCarry = 0;
  let sparkCarry = 0;

  function spawnFlames(dt) {
    const lift = 0.75 + 0.3 * Math.min(state.intensity, 2.5);
    for (const log of fireLogs()) {
      const f = flameFactor(log);
      if (f <= 0.02) continue;
      flameCarry += 60 * f * dt;
      const a = (log.angle * Math.PI) / 180;
      while (flameCarry >= 1) {
        flameCarry -= 1;
        const u = rnd(-13, 13);
        spawn(state.flames, {
          x: log.x + Math.cos(a) * u, y: log.y + Math.sin(a) * u - 3,
          vx: rnd(-4, 4), vy: -rnd(14, 26) * lift, life: rnd(0.45, 1.05) * (0.8 + 0.2 * lift), size: Math.random() < 0.6 ? 2 : 3
        });
      }
    }
    for (const chunk of state.chunks) {
      if (chunk.glow < 0.35 || Math.random() > 3 * chunk.glow * dt) continue;
      spawn(state.flames, { x: chunk.x + chunk.size / 2, y: chunk.y - 1, vx: rnd(-2, 2), vy: -rnd(8, 14), life: rnd(0.25, 0.45), size: 1 });
    }
    sparkCarry += 1.1 * state.intensity * dt;
    while (sparkCarry >= 1) {
      sparkCarry -= 1;
      const logs = fireLogs();
      const src = logs.length ? pick(logs) : { x: state.geo.fireX, y: state.geo.bedY };
      spawn(state.sparks, { x: src.x + rnd(-10, 10), y: src.y - 6, vx: rnd(-8, 8), vy: -rnd(26, 48), life: rnd(1.4, 3), size: 1 });
    }
  }

  function updateFlames(dt) {
    const cx = state.geo.fireX;
    for (const p of state.flames) {
      if (!p.alive) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) { kill(p); continue; }
      p.vy -= 12 * dt;                                           // buoyancy
      p.vx += Math.sin(state.t * 3 + p.seed) * 10 * dt;          // sway
      p.vx += (cx - p.x) * 0.35 * dt;                            // taper toward the middle
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const bucket = Math.min(PAL.flame.length - 1, Math.floor(t * PAL.flame.length));
      if (bucket !== p.bucket) {
        p.bucket = bucket;
        p.node.setAttribute('fill', PAL.flame[bucket]);
        if (t > 0.6 && p.size > 1) {
          p.size -= 1;
          p.node.setAttribute('width', p.size);
          p.node.setAttribute('height', p.size);
        }
      }
      p.node.setAttribute('x', Math.round(p.x));
      p.node.setAttribute('y', Math.round(p.y));
    }
    for (const s of state.sparks) {
      if (!s.alive) continue;
      s.age += dt;
      const t = s.age / s.life;
      if (t >= 1) { kill(s); continue; }
      s.vy += 6 * dt;
      s.vx += Math.sin(state.t * 2 + s.seed) * 12 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.bucket < 0) { s.bucket = 0; s.node.setAttribute('fill', Math.random() < 0.5 ? PAL.flame[1] : PAL.flame[2]); }
      s.node.setAttribute('x', Math.round(s.x));
      s.node.setAttribute('y', Math.round(s.y));
      s.node.setAttribute('opacity', ((1 - t) * (Math.random() < 0.15 ? 0.3 : 1)).toFixed(2));
    }
  }

  function updateGlow() {
    const flicker = 0.88 + 0.08 * Math.sin(state.t * 11) + 0.04 * Math.sin(state.t * 23.7);
    const level = clamp(state.intensity * 0.28, 0, 0.9) * flicker;
    state.glow.setAttribute('opacity', level.toFixed(3));
    const size = 80 + 18 * Math.min(state.intensity, 3);
    state.glow.setAttribute('rx', size.toFixed(1));
    state.glow.setAttribute('ry', (size * 0.7).toFixed(1));
  }

  // ---------- input: drag and toss ----------

  function toLogical(event) {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(svg.getScreenCTM().inverse());
  }

  svg.addEventListener('pointerdown', event => {
    event.preventDefault();
    wakeLock();
    const p = toLogical(event);
    let log = null;
    if (L.stack.contains(event.target)) {
      const pile = stackLogs();
      log = pile[pile.length - 1] || null;
    } else {
      log = state.logs.find(item => item.where === 'ground' && item.g.contains(event.target)) || null;
    }
    if (!log) {
      // tapping a cold fire strikes a match
      const g = state.geo;
      if (p.x >= g.zone[0] && p.x <= g.zone[1] && Math.abs(p.y - g.bedY) < 30 && state.intensity < 0.05) {
        for (const l of fireLogs()) l.heat = Math.max(l.heat, 0.25);
        for (let i = 0; i < 12; i += 1) spawn(state.sparks, { x: p.x, y: p.y, vx: rnd(-30, 30), vy: -rnd(10, 40), life: rnd(0.4, 1), size: 1 });
      }
      return;
    }
    svg.setPointerCapture(event.pointerId);
    moveTo(log, 'drag');
    log.angle = 0;
    state.drag = { log, pointerId: event.pointerId, trail: [{ x: p.x, y: p.y, t: performance.now() }] };
    log.x = p.x;
    log.y = p.y;
    placeLog(log);
    layoutStack();
    hideHint();
  });

  svg.addEventListener('pointermove', event => {
    const drag = state.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const p = toLogical(event);
    drag.log.x = clamp(p.x, 0, state.W);
    drag.log.y = clamp(p.y, 0, H);
    drag.trail.push({ x: p.x, y: p.y, t: performance.now() });
    while (drag.trail.length > 2 && performance.now() - drag.trail[0].t > 120) drag.trail.shift();
    const last = drag.trail[drag.trail.length - 1];
    const first = drag.trail[0];
    drag.log.angle = clamp((last.x - first.x) * 0.8, -30, 30);
    placeLog(drag.log);
  });

  function release(event) {
    const drag = state.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    state.drag = null;
    const first = drag.trail[0];
    const last = drag.trail[drag.trail.length - 1];
    const dt = Math.max(0.016, (last.t - first.t) / 1000);
    const vx = clamp((last.x - first.x) / dt, -500, 500);
    const vy = clamp((last.y - first.y) / dt, -500, 500);
    toss(drag.log, vx, vy);
  }

  svg.addEventListener('pointerup', release);
  svg.addEventListener('pointercancel', release);

  // ---------- controls ----------

  function setScene(scene) {
    state.scene = scene;
    try { localStorage.setItem('nh.fire.scene', scene); } catch (e) { /* ignore */ }
    layout(true);
  }

  function toggleAuto() {
    state.auto = !state.auto;
    document.getElementById('btn-auto').textContent = `auto: ${state.auto ? 'on' : 'off'}`;
  }

  function toggleFullscreen() {
    const doc = document;
    const request = doc.documentElement.requestFullscreen || doc.documentElement.webkitRequestFullscreen;
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    if (!request) return;
    const result = (doc.fullscreenElement || doc.webkitFullscreenElement) ? exit.call(doc) : request.call(doc.documentElement);
    if (result && result.catch) result.catch(() => {});
  }

  function exitApp() {
    location.assign(new URL('../../index.html', document.baseURI).href);
  }

  document.getElementById('btn-bg').addEventListener('click', () => setScene(state.scene === 'mantle' ? 'sky' : 'mantle'));
  document.getElementById('btn-auto').addEventListener('click', toggleAuto);
  document.getElementById('btn-full').addEventListener('click', toggleFullscreen);
  document.getElementById('btn-exit').addEventListener('click', exitApp);

  document.addEventListener('keydown', event => {
    event.preventDefault(); // like the rest of the site, the page owns the keyboard
    if ((event.ctrlKey || event.metaKey) && !event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') exitApp();
    else if (key === 'b') setScene(state.scene === 'mantle' ? 'sky' : 'mantle');
    else if (key === 'a') toggleAuto();
    else if (key === 'f') toggleFullscreen();
  }, true);

  let lock = null;
  function wakeLock() {
    if (lock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(l => {
      lock = l;
      lock.addEventListener('release', () => { lock = null; });
    }).catch(() => {});
  }
  document.addEventListener('visibilitychange', wakeLock);

  let hintTimer = null;
  function hideHint() {
    const hint = document.getElementById('hint');
    if (hint) hint.style.opacity = '0';
  }

  // ---------- layout and loop ----------

  function layout(rebuild) {
    const rect = svg.getBoundingClientRect();
    const aspect = rect.width / Math.max(1, rect.height);
    const W = Math.round(clamp(BASE_H * aspect, 150, 420));
    const newH = Math.max(BASE_H, Math.round(W / aspect));
    const old = state.geo;
    if (W === state.W && newH === H && !rebuild && old) return;
    state.W = W;
    H = newH;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    // very wide screens crop the top of the scene rather than showing side bars
    svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    state.geo = computeGeometry();
    buildBackground();
    if (old) {
      // keep the fire where the fire is
      const dx = state.geo.fireX - old.fireX;
      const dy = state.geo.bedY - old.bedY;
      for (const log of state.logs) {
        if (log.where === 'fire' || log.where === 'air') { log.x += dx; log.y += dy; placeLog(log); }
        if (log.where === 'ground') { log.x = clamp(log.x + dx, 16, W - 16); log.y = state.geo.groundY; placeLog(log); }
      }
      for (const chunk of state.chunks) { chunk.x += dx; chunk.y += dy; }
      for (const ash of state.ash) {
        ash.node.setAttribute('x', Number(ash.node.getAttribute('x')) + dx);
        ash.node.setAttribute('y', Number(ash.node.getAttribute('y')) + dy);
      }
    }
    layoutStack();
  }

  function start() {
    state.flames = makePool(L.flames, MAX_FLAMES);
    state.sparks = makePool(L.sparks, MAX_SPARKS);
    layout(true);
    for (let i = 0; i < STACK_MAX; i += 1) moveTo(createLog('stack'), 'stack');
    layoutStack();
    // three logs already burning, at different stages
    [[-12, 1, -18], [10, 0.82, 20], [0, 0.66, -4]].forEach(([dx, fuel, angle]) => {
      const log = createLog('fire');
      log.x = state.geo.fireX + dx;
      log.fuel = fuel;
      log.heat = 1;
      settleInFire(log);
      log.angle = angle;
      placeLog(log);
    });
    hintTimer = setTimeout(hideHint, 9000);
    let last = performance.now();
    const frame = now => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      state.t += dt;
      state.intensity = computeIntensity();
      updateLogs(dt);
      updateChunks(dt);
      updateAsh(dt);
      spawnFlames(dt);
      updateFlames(dt);
      updateGlow();
      refillStack(now);
      if (state.auto && now - state.lastAuto > AUTO_EVERY_MS) {
        const burning = fireLogs().filter(log => log.fuel > 0.45).length;
        if (burning < 2 && !state.logs.some(log => log.where === 'air')) {
          autoToss();
          state.lastAuto = now;
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => layout(false), 150);
  });

  // test hook (read-only view of the simulation)
  window.__campfire = {
    get state() { return state; },
    fireLogs, stackLogs
  };

  start();
})();
