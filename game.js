/* VEKTOR·13 – Kartenduell auf einer 13er-Leiste */
(() => {
  'use strict';

  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K'];
  const SUITS = ['♠︎', '♥︎', '♦︎', '♣︎'];
  const RED_SUITS = [1, 2];
  const HAND_SIZE = 4;
  const SWAP_COST = 1;
  const ME = 0, OPP = 1;
  const SAVE_KEY = 'v13-save', SET_KEY = 'v13-settings', STATS_KEY = 'v13-stats';
  const OPP_NAMES = { easy: 'REKRUT', normal: 'WÄCHTER', hard: 'ARCHON' };

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* voll oder privat */ } },
    del(k) { try { localStorage.removeItem(k); } catch { } }
  };
  const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch { } };

  let settings = Object.assign({ difficulty: 'normal', rounds: 3, fx: true, music: true, musicVol: 0.6, muted: false }, store.get(SET_KEY, {}));
  delete settings.amb;
  const sfx = new Proxy({}, { get: (_, k) => (...a) => { try { window.Sfx && window.Sfx[k] && window.Sfx[k](...a); } catch { } } });
  let S = null;          // Spielzustand
  let sel = null;        // gewählte Karten-ID
  let selTarget = null;  // gewähltes Feld
  let fresh = null;      // frisch gelegtes Feld (Animation)
  let newCards = new Set();
  let busy = false;      // KI zieht gerade
  let token = 0;         // macht alte Timer ungültig
  const later = (fn, ms) => { const t = token; setTimeout(() => { if (t === token && S) fn(); }, ms); };

  /* ---------------- Regeln ---------------- */
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function makeDeck() {
    const d = []; let id = 0;
    for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) d.push({ id: id++, r, s });
    d.push({ id: id++, r: -1, s: -1 }, { id: id++, r: -1, s: -1 });
    return shuffle(d);
  }
  const isJoker = (c) => c.r === -1;

  function scoreAt(track, i) {
    if (track[i]) return null;
    let L = -1, R = -1;
    for (let j = i - 1; j >= 0; j--) if (track[j]) { L = j; break; }
    for (let j = i + 1; j < 13; j++) if (track[j]) { R = j; break; }
    let pts, kind;
    if (L < 0 && R < 0) { pts = 1; kind = 'first'; }
    else if (L < 0 || R < 0) { pts = 2; kind = 'side'; }
    else if (i - L === R - i) { pts = 7; kind = 'center'; }
    else { pts = 4; kind = 'between'; }
    return { pts, kind, L, R };
  }
  function targetsFor(card, track) {
    if (isJoker(card)) { const t = []; track.forEach((x, i) => { if (!x) t.push(i); }); return t; }
    return track[card.r] ? [] : [card.r];
  }
  const canPlay = (hand, track) => hand.some((c) => targetsFor(c, track).length > 0);

  function drawCard() {
    if (!S.deck.length) {
      if (!S.discard.length) return null;
      S.deck = shuffle(S.discard); S.discard = [];
      S.reshuffled = true;
    }
    return S.deck.pop();
  }
  function refill(p) {
    while (S.hands[p].length < HAND_SIZE) {
      const c = drawCard(); if (!c) break;
      S.hands[p].push(c); if (p === ME) newCards.add(c.id);
    }
  }

  function newGame() {
    S = {
      deck: makeDeck(), discard: [], track: Array(13).fill(null), hands: [[], []],
      scores: [0, 0], roundScores: [], round: 1, rounds: settings.rounds,
      difficulty: settings.difficulty, turn: ME, starter: ME, swapped: false, log: '', over: false, redraws: [[0, 0]]
    };
    S.roundScores.push([0, 0]);
    refill(ME); refill(OPP);
    S.log = 'Neues Duell. Du beginnst.';
    sel = selTarget = null; busy = false; token++;
    save(); show('game'); render(); afterTurnStart();
  }

  function addScore(p, n) {
    S.scores[p] += n; S.roundScores[S.round - 1][p] += n;
  }

  function play(p, cardId, slot) {
    const hand = S.hands[p];
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return false;
    const card = hand[idx];
    if (!targetsFor(card, S.track).includes(slot)) return false;
    const sc = scoreAt(S.track, slot);
    const from = sourceRect(p, cardId);
    hand.splice(idx, 1);
    S.track[slot] = { card, by: p };
    addScore(p, sc.pts);
    fresh = slot;
    refill(p);
    const who = p === ME ? 'Du' : OPP_NAMES[S.difficulty];
    const what = { first: 'Erste Karte', side: 'Randlage', center: 'Exakte Mitte', between: 'Zwischen zwei' }[sc.kind];
    let gaps = '';
    if (sc.kind === 'center' || sc.kind === 'between') gaps = ` (${slot - sc.L}|${sc.R - slot})`;
    S.log = `<b>${who}</b> ${cardText(card)} → ${RANKS[slot]}: ${what}${gaps} <span class="pts${p === OPP ? ' o' : ''}">+${sc.pts}</span>`;
    render();
    sfx.place(sc.pts, p === OPP);
    animatePlay(slot, from, sc.pts, p);
    return true;
  }

  function swapCard(p, cardId) {
    if (S.swapped) return false;
    const hand = S.hands[p];
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return false;
    if (!S.deck.length && !S.discard.length) return false;
    const [old] = hand.splice(idx, 1);
    const c = drawCard();
    S.discard.push(old);
    if (c) { hand.push(c); if (p === ME) newCards.add(c.id); }
    addScore(p, -SWAP_COST);
    S.swapped = true;
    const who = p === ME ? 'Du' : OPP_NAMES[S.difficulty];
    S.log = `<b>${who}</b> ${p === ME ? 'tauschst' : 'tauscht'} ${cardText(old)} <span class="neg">−${SWAP_COST}</span>`;
    render();
    sfx.swap();
    scoreFloater(p, '−' + SWAP_COST);
    bumpScore(p);
    return true;
  }

  function redraw(p) {
    S.discard.push(...S.hands[p]);
    S.hands[p] = [];
    refill(p);
    if (!S.redraws) S.redraws = S.roundScores.map(() => [0, 0]);
    S.redraws[S.round - 1][p]++;
    const who = p === ME ? 'Du' : OPP_NAMES[S.difficulty];
    S.log = `<b>${who}</b> ${p === ME ? 'ziehst' : 'zieht'} eine neue Hand. Zug vorbei.`;
    sfx.shuffle();
  }

  function endTurn() {
    if (S.roundOver || S.over) return;
    sel = selTarget = null;
    if (S.track.every(Boolean)) { endRound(); return; }
    S.turn = 1 - S.turn;
    S.swapped = false;
    if (S.turn === ME) sfx.turn();
    flashBanner();
    save(); render(); afterTurnStart();
  }

  const myTurn = () => !!S && S.turn === ME && !busy && !S.over && !S.roundOver;

  function afterTurnStart() {
    if (S.over || S.roundOver) return;
    if (S.turn === OPP) { busy = true; render(); later(aiTurn, 850); }
  }

  function endRound() {
    const rs = S.roundScores[S.round - 1];
    if (!S.roundOver) {
      S.track.forEach((t) => { if (t) S.discard.push(t.card); });
      S.roundOver = true;
    }
    busy = false; sel = selTarget = null;
    const last = S.round >= S.rounds;
    save(); render();
    later(() => {
      if (last) return endGame();
      sfx.roundEnd();
      modal(`
        <h2>Runde ${S.round} beendet</h2>
        ${resultTable()}
        <div class="sub">${rs[0] > rs[1] ? 'Runde an dich' : rs[0] < rs[1] ? 'Runde an ' + OPP_NAMES[S.difficulty] : 'Runde unentschieden'}</div>
        ${fairnessBlock()}
        <button class="btn primary" data-act="next">Nächste Runde</button>`);
    }, 900);
  }

  function nextRound() {
    if (!S.roundOver) return;
    S.roundOver = false;
    S.round++;
    S.roundScores.push([0, 0]);
    if (!S.redraws) S.redraws = S.roundScores.map(() => [0, 0]); else S.redraws.push([0, 0]);
    S.track = Array(13).fill(null);
    S.starter = 1 - S.starter;
    S.turn = S.starter;
    S.swapped = false;
    S.log = S.turn === ME ? 'Neue Runde. Du beginnst.' : `Neue Runde. ${OPP_NAMES[S.difficulty]} beginnt.`;
    closeModal(); flashBanner(); save(); render(); afterTurnStart();
  }

  function endGame() {
    S.over = true;
    const [me, op] = S.scores;
    const stats = store.get(STATS_KEY, { w: 0, l: 0, d: 0, best: 0 });
    let title;
    let cls = '';
    if (me > op) { stats.w++; title = 'Sieg'; cls = 'win'; buzz([40, 60, 40, 60, 120]); sfx.win(); }
    else if (me < op) { stats.l++; title = 'Niederlage'; cls = 'lose'; sfx.lose(); }
    else { stats.d++; title = 'Remis'; sfx.roundEnd(); }
    stats.best = Math.max(stats.best || 0, me);
    store.set(STATS_KEY, stats);
    store.del(SAVE_KEY);
    modal(`
      <h2>Duell beendet</h2>
      <div class="big ${cls}">${title}</div>
      <div class="sub">${me} : ${op} Punkte</div>
      ${resultTable()}
      ${fairnessBlock()}
      <div class="row">
        <button class="btn" data-act="menu">Menü</button>
        <button class="btn primary" data-act="again">Revanche</button>
      </div>`);
  }

  // Deckt die KI-Hand auf und zeigt, wie oft jede Seite festhing
  function fairnessBlock() {
    const rd = (S.redraws && S.redraws[S.round - 1]) || [0, 0];
    const cards = S.hands[OPP].map((c) => tcardHTML(c, null)).join('');
    return `<div class="reveal">
      <div class="reveal-h">Hand von ${OPP_NAMES[S.difficulty]}</div>
      <div class="reveal-cards">${cards || '<span class="muted">leer</span>'}</div>
      <div class="reveal-h">Neu gezogen diese Runde: Du ${rd[0]}× · ${OPP_NAMES[S.difficulty]} ${rd[1]}×</div>
    </div>`;
  }

  function resultTable() {
    let rows = `<div class="result-grid"><span class="h"></span><span class="h n">Du</span><span class="h n">${OPP_NAMES[S.difficulty]}</span>`;
    S.roundScores.forEach((r, i) => {
      rows += `<span>Runde ${i + 1}</span><span class="n ${r[0] > r[1] ? 'win' : ''}">${r[0]}</span><span class="n">${r[1]}</span>`;
    });
    rows += `<span class="tot">Gesamt</span><span class="n tot">${S.scores[0]}</span><span class="n tot">${S.scores[1]}</span></div>`;
    return rows;
  }

  /* ---------------- KI ---------------- */
  function allMoves(hand, track) {
    const m = [];
    hand.forEach((c) => targetsFor(c, track).forEach((slot) => m.push({ card: c, slot, pts: scoreAt(track, slot).pts })));
    return m;
  }
  function threatAfter(track, slot) {
    const t = track.slice(); t[slot] = { card: null };
    let best = 0;
    for (let i = 0; i < 13; i++) if (!t[i]) best = Math.max(best, scoreAt(t, i).pts);
    return best;
  }
  function evaluate(move, level) {
    let v = move.pts;
    if (isJoker(move.card)) v -= level === 'hard' ? (move.pts === 7 ? 0 : 2.5) : 0.5;
    if (level === 'hard') v -= 0.45 * threatAfter(S.track, move.slot);
    return v + Math.random() * 0.05;
  }
  function pickMove(level) {
    const moves = allMoves(S.hands[OPP], S.track);
    if (!moves.length) return null;
    if (level === 'easy' && Math.random() < 0.6) return moves[Math.floor(Math.random() * moves.length)];
    moves.forEach((m) => { m.v = evaluate(m, level); });
    moves.sort((a, b) => b.v - a.v);
    return moves[0];
  }
  function aiWantsSwap() {
    if (S.difficulty !== 'hard' || S.swapped) return null;
    if (!S.deck.length && !S.discard.length) return null;
    const moves = allMoves(S.hands[OPP], S.track);
    const best = moves.reduce((m, x) => Math.max(m, x.pts), 0);
    const empty = S.track.filter((x) => !x).length;
    if (best >= 4 || empty < 4) return null;
    // gibt es irgendwo eine 7, die die KI nicht spielen kann?
    let sevenSlots = 0;
    for (let i = 0; i < 13; i++) { const s = scoreAt(S.track, i); if (s && s.pts === 7) sevenSlots++; }
    if (!sevenSlots) return null;
    const hand = S.hands[OPP];
    const dead = hand.find((c) => !isJoker(c) && !targetsFor(c, S.track).length);
    if (dead) return dead;
    const weak = hand.filter((c) => !isJoker(c)).sort((a, b) => scoreAt(S.track, a.r).pts - scoreAt(S.track, b.r).pts);
    return weak[0] || null;
  }

  function aiTurn() {
    if (!S || S.over || S.roundOver || S.turn !== OPP) { busy = false; return; }
    const swapC = aiWantsSwap();
    if (swapC) {
      swapCard(OPP, swapC.id);
      later(aiAct, 900);
    } else aiAct();
  }
  function aiAct() {
    const m = pickMove(S.difficulty);
    if (m) play(OPP, m.card.id, m.slot);
    else { redraw(OPP); render(); }
    later(() => { busy = false; endTurn(); }, m ? 750 : 900);
  }

  /* ---------------- Darstellung ---------------- */
  const DIFF_LABEL = { easy: 'Leicht', normal: 'Normal', hard: 'Schwer' };
  const suitSvg = (s, cls = '') => `<svg class="${cls}" viewBox="0 0 100 100"><use href="#suit-${s}"/></svg>`;
  const starSvg = (cls = '') => `<svg class="${cls}" viewBox="0 0 100 100"><use href="#star"/></svg>`;

  function cardText(c) {
    if (isJoker(c)) return `${starSvg('ic')}<b style="color:#d9c4ff">Joker</b>`;
    return `<b>${RANKS[c.r]}</b>${suitSvg(c.s, 'ic')}`;
  }
  function handCardHTML(c) {
    if (isJoker(c)) {
      return `<span class="face"><span class="fr"></span>
        <span class="idx tl"><b>✦</b></span>
        <span class="emblem"><span class="halo"></span>${starSvg()}</span>
        <span class="jl">JOKER</span></span><span class="sheen"></span>`;
    }
    const r = RANKS[c.r], sv = suitSvg(c.s);
    return `<span class="face"><span class="fr"></span>
      <span class="idx tl"><b>${r}</b>${sv}</span>
      <span class="emblem"><span class="halo"></span>${sv}</span>
      <span class="idx br"><b>${r}</b>${sv}</span></span><span class="sheen"></span>`;
  }
  function tcardHTML(c, by) {
    const own = by === ME ? 'by-me' : by === OPP ? 'by-opp' : '';
    const inner = isJoker(c) ? starSvg() : `<span class="r">${RANKS[c.r]}</span>${suitSvg(c.s)}`;
    return `<div class="tcard ${own}${isJoker(c) ? ' joker' : ''}"><div class="tf">${inner}</div>${by != null ? '<i class="own"></i>' : ''}</div>`;
  }

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }

  function buildTrack() {
    const labels = $('#track-labels'), track = $('#track');
    labels.innerHTML = ''; track.innerHTML = '';
    for (let i = 0; i < 13; i++) {
      labels.appendChild(el('div', '', RANKS[i]));
      const s = el('div', 'slot'); s.dataset.i = i; s.dataset.r = RANKS[i];
      track.appendChild(s);
    }
  }
  function buildMotes() {
    const m = $('#motes');
    for (let i = 0; i < 18; i++) {
      const d = el('i');
      d.style.left = (Math.random() * 100) + '%';
      d.style.animationDuration = (14 + Math.random() * 18) + 's';
      d.style.animationDelay = (-Math.random() * 30) + 's';
      d.style.setProperty('--drift', ((Math.random() - .5) * 120) + 'px');
      const sz = 1.5 + Math.random() * 2.5; d.style.width = d.style.height = sz + 'px';
      m.appendChild(d);
    }
  }

  function currentTargets() {
    if (sel == null || !myTurn()) return [];
    const c = S.hands[ME].find((x) => x.id === sel);
    return c ? targetsFor(c, S.track) : [];
  }

  function render() {
    if (!S) return;
    $('#round-label').textContent = `${S.round}/${S.rounds}`;
    $('#opp-name').textContent = OPP_NAMES[S.difficulty];
    $('#opp-sub').textContent = `KI · ${DIFF_LABEL[S.difficulty]}`;
    $('#opp-sigil').setAttribute('href', `#sigil-${S.difficulty}`);
    $('#me-score').textContent = S.scores[ME];
    $('#opp-score').textContent = S.scores[OPP];
    $('#me-bar').classList.toggle('active', S.turn === ME && !S.roundOver);
    $('#opp-bar').classList.toggle('active', S.turn === OPP && !S.roundOver);
    $('#turn-text').textContent = S.roundOver ? 'Runde beendet' : S.turn === ME ? 'Dein Zug' : `${OPP_NAMES[S.difficulty]} am Zug`;
    $('#turn-banner').classList.toggle('opp', S.turn === OPP);

    // Stapel & Ablage
    $('#deck-count').textContent = S.deck.length;
    $('#deck-pile').classList.toggle('empty', !S.deck.length);
    $('#discard-count').textContent = S.discard.length;
    const top = S.discard[S.discard.length - 1];
    $('#discard-top').innerHTML = top ? tcardHTML(top, null) : '';

    // Gegnerhand
    const oh = $('#opp-hand'); oh.innerHTML = '';
    const n = S.hands[OPP].length;
    S.hands[OPP].forEach((_, i) => {
      const b = el('div', 'cback');
      const k = i - (n - 1) / 2;
      b.style.setProperty('--i', k); b.style.setProperty('--a', Math.abs(k));
      oh.appendChild(b);
    });

    // Leiste
    const targets = currentTargets();
    const previews = targets.map((i) => ({ i, ...scoreAt(S.track, i) }));
    if (selTarget == null || !targets.includes(selTarget)) {
      const best = previews.slice().sort((a, b) => b.pts - a.pts)[0];
      selTarget = best ? best.i : null;
    }
    const focus = previews.find((p) => p.i === selTarget);
    document.querySelectorAll('#track-labels div').forEach((d, i) => d.classList.toggle('hot', targets.includes(i)));
    document.querySelectorAll('#track .slot').forEach((s, i) => {
      const t = S.track[i];
      const key = t ? 'c' + t.card.id : 'e';
      if (s.dataset.k !== key) { s.innerHTML = t ? tcardHTML(t.card, t.by) : ''; s.dataset.k = key; s.style.zIndex = ''; }
      s.querySelectorAll('.preview').forEach((x) => x.remove());
      s.className = 'slot';
      if (t) {
        s.classList.add('filled');
        if (focus && (focus.L === i || focus.R === i)) s.classList.add('neighbor');
      }
      const pv = previews.find((p) => p.i === i);
      if (pv) {
        s.classList.add('target');
        if (pv.pts === 7) s.classList.add('p7');
        if (i === selTarget) s.classList.add('best');
        s.appendChild(el('div', 'preview', '+' + pv.pts));
      }
    });
    renderRail(focus);

    // Hand
    const hand = $('#hand');
    hand.classList.toggle('locked', !myTurn());
    const cardCls = (c) => {
      const ok = targetsFor(c, S.track).length > 0;
      const col = isJoker(c) ? '' : RED_SUITS.includes(c.s) ? ' red' : ' ice';
      return `card${col}${isJoker(c) ? ' joker' : ''}${sel === c.id ? ' sel' : ''}${ok ? '' : ' dead'}`;
    };
    const sorted = S.hands[ME].slice().sort((a, b) => (a.r === -1 ? 99 : a.r) - (b.r === -1 ? 99 : b.r));
    const hkey = sorted.map((c) => c.id).join(',');
    if (hand.dataset.k !== hkey) {
      hand.innerHTML = ''; hand.dataset.k = hkey;
      const dealt = [];
      sorted.forEach((c) => {
        const b = el('button', cardCls(c) + (newCards.has(c.id) ? ' new' : ''), handCardHTML(c));
        b.dataset.id = c.id;
        b.setAttribute('aria-label', isJoker(c) ? 'Joker' : RANKS[c.r]);
        hand.appendChild(b);
        if (newCards.has(c.id)) dealt.push(b);
      });
      if (dealt.length) animateDeal(dealt);
    } else {
      sorted.forEach((c) => {
        const b = hand.querySelector(`[data-id="${c.id}"]`);
        if (b) b.className = cardCls(c) + (b.classList.contains('new') ? ' new' : '');
      });
    }
    newCards.clear();

    // Log & Hinweise
    $('#log').innerHTML = (S.log || '') + (S.reshuffled ? '<br><small>Ablage neu gemischt.</small>' : '');
    S.reshuffled = false;
    const mine = myTurn();
    const playable = canPlay(S.hands[ME], S.track);
    let hint = '';
    if (S.roundOver) hint = 'Runde beendet.';
    else if (!mine) hint = 'Warte auf den Gegner …';
    else if (!playable) hint = 'Keine Karte passt. Neu ziehen oder tauschen.';
    else if (sel == null) hint = 'Wähle eine Karte.';
    else hint = targets.length ? 'Tippe ein leuchtendes Feld.' : 'Feld belegt. Tauschen?';
    $('#hint').textContent = hint;

    $('#btn-play').disabled = !mine || sel == null || selTarget == null;
    $('#btn-swap').disabled = !mine || sel == null || S.swapped || (!S.deck.length && !S.discard.length);
    $('#btn-redraw').disabled = !mine || playable;
  }

  function renderRail(focus) {
    const rail = $('#track-rail'); rail.innerHTML = '';
    if (!focus || focus.L < 0 || focus.R < 0) return;
    const slots = document.querySelectorAll('#track .slot');
    const base = $('#track').getBoundingClientRect().left;
    const center = (i) => { const r = slots[i].getBoundingClientRect(); return r.left - base + r.width / 2; };
    const eq = focus.kind === 'center';
    [[focus.L, focus.i], [focus.i, focus.R]].forEach(([a, b]) => {
      const seg = el('div', 'rail-seg' + (eq ? ' eq' : ''), `<span>${b - a}</span>`);
      const x1 = center(a), x2 = center(b);
      seg.style.left = (x1 + 3) + 'px'; seg.style.width = Math.max(0, x2 - x1 - 6) + 'px';
      rail.appendChild(seg);
    });
  }

  /* ---------------- Animationen & Effekte ---------------- */
  const centerOf = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

  function sourceRect(p, cardId) {
    const n = p === ME ? document.querySelector(`#hand .card[data-id="${cardId}"]`) : $('#opp-hand');
    return n ? n.getBoundingClientRect() : null;
  }

  function animatePlay(slot, from, pts, p) {
    const s = document.querySelectorAll('#track .slot')[slot];
    const tc = s && s.querySelector('.tcard');
    const impact = () => {
      if (!s.isConnected) return;
      s.style.zIndex = '';
      const t = s.querySelector('.tcard'); if (t) t.classList.add('landed');
      const c = centerOf(s.getBoundingClientRect());
      const color = p === OPP ? '#f6e0a6' : '#5fe0d2';
      sparks(c.x, c.y, 6 + pts * 3, color, pts === 7 ? 130 : 70);
      if (pts === 7) { shock(c.x, c.y, color); flashAt(c.x, c.y, p); }
      floater(slot, '+' + pts, (p === OPP ? 'gold' : '') + (pts === 7 ? ' big' : ''));
      bumpScore(p);
      buzz(pts === 7 ? [30, 40, 70] : 15);
    };
    if (!tc || !from || !tc.animate) { if (s) impact(); return; }
    const to = tc.getBoundingClientRect();
    const a = centerOf(from), b = centerOf(to);
    const sc = Math.max(0.5, Math.min(3, from.width / to.width));
    s.style.zIndex = 30;
    const startScale = p === ME ? sc : 0.6;
    tc.animate([
      { transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${startScale}) rotate(${p === ME ? -8 : 12}deg)`, opacity: p === ME ? 1 : 0.3 },
      { transform: 'translate(0, -14px) scale(1.35)', opacity: 1, offset: 0.75 },
      { transform: 'none', opacity: 1 }
    ], { duration: 380, easing: 'cubic-bezier(.3,.6,.3,1)' });
    setTimeout(impact, 370);
  }

  function animateDeal(cards) {
    const pile = $('#deck-pile .pile-stack');
    if (!pile || !cards[0].animate) return;
    const a = centerOf(pile.getBoundingClientRect());
    cards.forEach((c, i) => {
      const b = centerOf(c.getBoundingClientRect());
      c.animate([
        { transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(.45) rotate(-20deg)`, opacity: 0 },
        { opacity: 1, offset: 0.3 },
        { transform: 'none', opacity: 1 }
      ], { duration: 420, delay: 120 + i * 70, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
      setTimeout(() => sfx.deal(), 120 + i * 70);
    });
  }

  function sparks(x, y, n, color, dist) {
    for (let i = 0; i < n; i++) {
      const sp = el('div', 'spark');
      const ang = Math.random() * Math.PI * 2, d = dist * (0.4 + Math.random() * 0.8);
      sp.style.left = x + 'px'; sp.style.top = y + 'px';
      sp.style.setProperty('--dx', Math.cos(ang) * d + 'px');
      sp.style.setProperty('--dy', Math.sin(ang) * d + 'px');
      sp.style.setProperty('--t', (0.5 + Math.random() * 0.5) + 's');
      sp.style.setProperty('--c', Math.random() < 0.7 ? color : '#ffffff');
      document.body.appendChild(sp);
      setTimeout(() => sp.remove(), 1100);
    }
  }
  function shock(x, y, color) {
    const r = el('div', 'shock');
    r.style.left = x + 'px'; r.style.top = y + 'px'; r.style.setProperty('--c', color);
    document.body.appendChild(r); setTimeout(() => r.remove(), 800);
  }
  function flashAt(x, y, p) {
    const f = el('div', 'flash');
    f.style.setProperty('--x', x + 'px'); f.style.setProperty('--y', y + 'px');
    if (p === OPP) f.style.background = `radial-gradient(circle at ${x}px ${y}px, rgba(246,224,166,.28), transparent 55%)`;
    document.body.appendChild(f); setTimeout(() => f.remove(), 700);
  }
  function floater(slot, text, cls) {
    const s = document.querySelectorAll('#track .slot')[slot];
    if (!s) return;
    const r = s.getBoundingClientRect();
    const f = el('div', 'floater ' + (cls || ''), text);
    f.style.left = (r.left + r.width / 2) + 'px';
    f.style.top = (r.top - 44) + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 1300);
  }
  function scoreFloater(p, text) {
    const n = $(p === ME ? '#me-score' : '#opp-score');
    const r = n.getBoundingClientRect();
    const f = el('div', 'floater neg', text);
    f.style.left = (r.left + r.width / 2) + 'px'; f.style.top = (r.top - 10) + 'px';
    document.body.appendChild(f); setTimeout(() => f.remove(), 1300);
  }
  function bumpScore(p) {
    const n = $(p === ME ? '#me-score' : '#opp-score');
    n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump');
  }
  function flashBanner() {
    const b = $('#turn-banner');
    b.classList.remove('pop-in'); void b.offsetWidth; b.classList.add('pop-in');
  }

  function modal(html) {
    $('#modal').innerHTML = '<span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>' + html;
    $('#overlay').hidden = false;
  }
  function closeModal() { $('#overlay').hidden = true; }

  /* ---------------- Klang ---------------- */
  function applySound() {
    if (window.Sfx) {
      Sfx.setFx(settings.fx && !settings.muted);
      Sfx.setMusicVolume(settings.musicVol);
      Sfx.setMusic(settings.music && !settings.muted);
    }
    document.body.classList.toggle('muted', settings.muted || (!settings.fx && !settings.music));
  }

  /* ---------------- Eigene Musik (nur lokal auf dem Gerät) ---------------- */
  const idb = {
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('vektor13', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async run(mode, fn) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction('kv', mode), q = fn(tx.objectStore('kv'));
        tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error);
      });
    },
    get(k) { return this.run('readonly', (s) => s.get(k)); },
    set(k, v) { return this.run('readwrite', (s) => s.put(v, k)); },
    del(k) { return this.run('readwrite', (s) => s.delete(k)); }
  };
  let musicName = '', musicExt = '';
  const DEFAULT_NOTE = 'Wähle einen Song von deinem Handy, am besten MP3. Er läuft in Schleife und bleibt nur auf diesem Gerät.';
  function setMusicNote(text, kind) {
    const n = $('#music-note');
    n.textContent = text || DEFAULT_NOTE;
    $('#music-box').classList.toggle('err', kind === 'err');
    $('#music-box').classList.toggle('warn', kind === 'warn');
  }
  if (window.Sfx) Sfx.onMusicStatus((st, info) => {
    if (st === 'error' && info === 'alac') setMusicNote('Apple Lossless (ALAC) kann dieser Browser nicht abspielen. Auf dem iPhone klappt es, sonst den Song als MP3 speichern.', 'err');
    else if (st === 'error' && info === 'broken') setMusicNote('Diese Datei lässt sich nicht abspielen. Sie ist beschädigt oder kopiergeschützt (z. B. aus Apple Music oder Spotify). Nimm eine ungeschützte MP3.', 'err');
    else if (st === 'error') setMusicNote(`Dein Handy kann dieses Format${musicExt ? ' (' + musicExt + ')' : ''} nicht abspielen. Wandle den Song in MP3 um, das läuft überall.`, 'err');
    else if (st === 'loading' && musicName) setMusicNote('Song wird geladen …', 'warn');
    else setMusicNote('', '');
  });
  function renderMusic() {
    $('#music-name').textContent = musicName || 'Musikdatei wählen';
    $('#music-clear').hidden = !musicName;
    $('#music-vol').value = settings.musicVol;
    $('#music-box').classList.toggle('has', !!musicName);
  }
  async function loadStoredMusic() {
    try {
      const m = await idb.get('music');
      if (m && m.blob) { musicName = m.name; musicExt = m.ext || ''; window.Sfx && Sfx.setMusicSource(m.blob); }
    } catch { /* privater Modus o. ä. */ }
    renderMusic(); applySound();
  }

  /* ---------------- Speichern ---------------- */
  function save() { if (S && !S.over) store.set(SAVE_KEY, S); }

  function renderMenu() {
    document.querySelectorAll('#difficulty button').forEach((b) => b.classList.toggle('on', b.dataset.d === settings.difficulty));
    document.querySelectorAll('#rounds button').forEach((b) => b.classList.toggle('on', +b.dataset.r === settings.rounds));
    document.querySelectorAll('#sound-opts button').forEach((b) => b.classList.toggle('on', !settings.muted && !!settings[b.dataset.s]));
    $('#btn-continue').hidden = !store.get(SAVE_KEY, null);
    const st = store.get(STATS_KEY, null);
    $('#stats').innerHTML = st ? `Siege <b>${st.w}</b> · Niederlagen <b>${st.l}</b>${st.d ? ` · Remis <b>${st.d}</b>` : ''} · Rekord <b>${st.best}</b>` : '';
  }

  /* ---------------- Eingaben ---------------- */
  function selectCard(id) {
    if (!myTurn()) return;
    const card = S.hands[ME].find((c) => c.id === id);
    if (!card) return;
    if (sel === id && selTarget != null) return doMyPlay(selTarget);
    sel = id; selTarget = null;
    sfx.select();
    render();
  }
  function doMyPlay(slot) {
    if (sel == null || !myTurn()) return;
    const id = sel;
    sel = selTarget = null; busy = true;
    if (play(ME, id, slot)) {
      save();
      later(() => { busy = false; endTurn(); }, 520);
    } else { busy = false; render(); }
  }

  // Audio darf erst nach einer Berührung starten (iOS/Android)
  const unlockAudio = () => { if (window.Sfx) { Sfx.unlock(); applySound(); } };
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('touchend', unlockAudio, { passive: true });

  document.addEventListener('click', (e) => {
    if (e.target.closest('.btn, .seg button, .icon-btn')) sfx.tap();
  }, true);

  $('#hand').addEventListener('click', (e) => {
    const b = e.target.closest('.card'); if (!b) return;
    selectCard(+b.dataset.id);
  });
  $('#track').addEventListener('click', (e) => {
    const s = e.target.closest('.slot'); if (!s) return;
    const i = +s.dataset.i;
    const tg = currentTargets();
    if (!tg.includes(i)) { if (sel != null && myTurn()) sfx.invalid(); return; }
    if (selTarget === i || tg.length === 1) doMyPlay(i);
    else { selTarget = i; sfx.select(); render(); }
  });
  $('#btn-play').addEventListener('click', () => { if (selTarget != null) doMyPlay(selTarget); });
  $('#btn-swap').addEventListener('click', () => {
    if (sel == null || !myTurn()) return;
    if (swapCard(ME, sel)) { sel = selTarget = null; save(); render(); }
  });
  $('#btn-redraw').addEventListener('click', () => {
    if (!myTurn() || canPlay(S.hands[ME], S.track)) return;
    redraw(ME); endTurn();
  });

  $('#btn-new').addEventListener('click', () => {
    if (store.get(SAVE_KEY, null) && !confirm('Laufendes Duell verwerfen und neu starten?')) return;
    newGame(); flashBanner();
  });
  $('#btn-continue').addEventListener('click', () => {
    S = store.get(SAVE_KEY, null);
    if (!S) return renderMenu();
    sel = selTarget = null; busy = false; token++;
    show('game'); render(); flashBanner();
    if (S.roundOver || S.track.every(Boolean)) endRound(); else afterTurnStart();
  });
  $('#difficulty').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    settings.difficulty = b.dataset.d; store.set(SET_KEY, settings); renderMenu();
  });
  $('#rounds').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    settings.rounds = +b.dataset.r; store.set(SET_KEY, settings); renderMenu();
  });
  $('#sound-opts').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.s;
    if (settings.muted) { settings.muted = false; settings.fx = settings.music = false; }
    settings[k] = !settings[k];
    store.set(SET_KEY, settings); unlockAudio(); renderMenu();
  });
  $('#btn-sound').addEventListener('click', () => {
    settings.muted = !settings.muted;
    if (!settings.muted && !settings.fx && !settings.music) settings.fx = settings.music = true;
    store.set(SET_KEY, settings); applySound();
  });
  $('#music-pick').addEventListener('click', () => $('#music-file').click());
  $('#music-file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    musicName = f.name.replace(/\.[^.]+$/, '');
    musicExt = (f.name.split('.').pop() || '').toUpperCase();
    const blob = window.Sfx ? Sfx.normalizeMusic(f, f.name) : f;
    settings.music = true; settings.muted = false; store.set(SET_KEY, settings);
    renderMusic(); renderMenu();
    if (window.Sfx) { Sfx.unlock(); Sfx.setMusicSource(blob); }
    applySound();
    try { await idb.set('music', { blob, name: musicName, ext: musicExt }); }
    catch { setMusicNote('Konnte nicht dauerhaft gespeichert werden. Der Song läuft bis zum Schließen der App.', 'warn'); }
  });
  $('#music-clear').addEventListener('click', async () => {
    musicName = ''; window.Sfx && Sfx.setMusicSource(null);
    try { await idb.del('music'); } catch { }
    renderMusic(); applySound();
  });
  $('#music-vol').addEventListener('input', (e) => {
    settings.musicVol = +e.target.value; store.set(SET_KEY, settings);
    window.Sfx && Sfx.setMusicVolume(settings.musicVol);
  });

  const openRules = () => { $('#rules').hidden = false; };
  $('#btn-rules').addEventListener('click', openRules);
  $('#btn-help').addEventListener('click', openRules);
  $('#btn-rules-close').addEventListener('click', () => { $('#rules').hidden = true; store.set('v13-seen-rules', true); });
  $('#btn-menu').addEventListener('click', () => {
    modal(`
      <h2>Pause</h2>
      <div class="sub">Das Duell wird automatisch gespeichert.</div>
      <button class="btn primary" data-act="resume"><span>Weiterspielen</span></button>
      <button class="btn" data-act="menu"><span>Zum Menü</span></button>
      <button class="btn ghost" data-act="forfeit"><span>Aufgeben</span></button>`);
  });
  $('#overlay').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'next') nextRound();
    else if (act === 'resume') closeModal();
    else if (act === 'menu') { closeModal(); if (S && !S.over) save(); S = null; busy = false; token++; show('menu'); renderMenu(); }
    else if (act === 'again') { closeModal(); newGame(); }
    else if (act === 'forfeit') {
      closeModal();
      const st = store.get(STATS_KEY, { w: 0, l: 0, d: 0, best: 0 }); st.l++; store.set(STATS_KEY, st);
      store.del(SAVE_KEY); S = null; busy = false; token++; show('menu'); renderMenu();
    }
  });
  window.addEventListener('resize', () => { if (S) render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { save(); sfx.suspend(); } else sfx.resume();
  });

  /* ---------------- Start ---------------- */
  buildTrack();
  buildMotes();
  renderMenu();
  applySound();
  loadStoredMusic();
  if (!store.get('v13-seen-rules', false)) openRules();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
  }

  // für Tests
  window.__v13 = { get state() { return S; }, scoreAt, newGame };
})();
