/* VEKTOR·13 – Kartenduell auf einer 13er-Leiste */
(() => {
  'use strict';

  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K'];
  const SUITS = ['♠︎', '♥︎', '♦︎', '♣︎'];
  const RED_SUITS = [1, 2];
  const HAND_SIZE = 5;
  const SWAP_COST = 2;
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

  let settings = Object.assign({ difficulty: 'normal', rounds: 3 }, store.get(SET_KEY, {}));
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
      difficulty: settings.difficulty, turn: ME, starter: ME, swapped: false, log: '', over: false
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
    floater(slot, '+' + sc.pts, p === OPP ? 'gold' : '');
    bumpScore(p);
    buzz(sc.pts === 7 ? [30, 40, 70] : 18);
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
    S.log = `<b>${who}</b> tauscht ${p === ME ? cardText(old) : 'eine Karte'} <span class="pts" style="color:var(--red)">−${SWAP_COST}</span>`;
    render();
    bumpScore(p);
    return true;
  }

  function redraw(p) {
    S.discard.push(...S.hands[p]);
    S.hands[p] = [];
    refill(p);
    const who = p === ME ? 'Du' : OPP_NAMES[S.difficulty];
    S.log = `<b>${who}</b> ${p === ME ? 'ziehst' : 'zieht'} eine neue Hand. Zug vorbei.`;
  }

  function endTurn() {
    if (S.roundOver || S.over) return;
    sel = selTarget = null;
    if (S.track.every(Boolean)) { endRound(); return; }
    S.turn = 1 - S.turn;
    S.swapped = false;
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
      modal(`
        <h2>Runde ${S.round} beendet</h2>
        ${resultTable()}
        <div class="sub">${rs[0] > rs[1] ? 'Runde an dich' : rs[0] < rs[1] ? 'Runde an ' + OPP_NAMES[S.difficulty] : 'Runde unentschieden'}</div>
        <button class="btn primary" data-act="next">Nächste Runde</button>`);
    }, 900);
  }

  function nextRound() {
    if (!S.roundOver) return;
    S.roundOver = false;
    S.round++;
    S.roundScores.push([0, 0]);
    S.track = Array(13).fill(null);
    S.starter = 1 - S.starter;
    S.turn = S.starter;
    S.swapped = false;
    S.log = S.turn === ME ? 'Neue Runde. Du beginnst.' : `Neue Runde. ${OPP_NAMES[S.difficulty]} beginnt.`;
    closeModal(); save(); render(); afterTurnStart();
  }

  function endGame() {
    S.over = true;
    const [me, op] = S.scores;
    const stats = store.get(STATS_KEY, { w: 0, l: 0, d: 0, best: 0 });
    let title;
    if (me > op) { stats.w++; title = 'Sieg'; buzz([40, 60, 40, 60, 120]); }
    else if (me < op) { stats.l++; title = 'Niederlage'; }
    else { stats.d++; title = 'Unentschieden'; }
    stats.best = Math.max(stats.best || 0, me);
    store.set(STATS_KEY, stats);
    store.del(SAVE_KEY);
    modal(`
      <h2>Duell beendet</h2>
      <div class="big ${me > op ? 'win' : ''}">${title}</div>
      ${resultTable()}
      <div class="row">
        <button class="btn" data-act="menu">Menü</button>
        <button class="btn primary" data-act="again">Revanche</button>
      </div>`);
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
    if (isJoker(move.card)) v -= level === 'hard' ? (move.pts === 7 ? 0 : 2.5) : 1.2;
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
  function cardText(c) {
    if (isJoker(c)) return '<span style="color:#c9a6ff">✦ Joker</span>';
    return `${RANKS[c.r]}<span class="${RED_SUITS.includes(c.s) ? 's-red' : 's-cold'}">${SUITS[c.s]}</span>`;
  }
  function cardFace(c) {
    if (isJoker(c)) return '<span class="r">✦</span><span class="s" style="color:#c9a6ff;font-size:11px;letter-spacing:.2em">JOKER</span>';
    return `<span class="r">${RANKS[c.r]}</span><span class="s ${RED_SUITS.includes(c.s) ? 's-red' : 's-cold'}">${SUITS[c.s]}</span>`;
  }

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }

  function buildTrack() {
    const labels = $('#track-labels'), track = $('#track');
    labels.innerHTML = ''; track.innerHTML = '';
    for (let i = 0; i < 13; i++) {
      labels.appendChild(el('div', '', RANKS[i]));
      const s = el('div', 'slot'); s.dataset.i = i;
      track.appendChild(s);
    }
  }

  function currentTargets() {
    if (sel == null || !myTurn()) return [];
    const c = S.hands[ME].find((x) => x.id === sel);
    return c ? targetsFor(c, S.track) : [];
  }

  function render() {
    if (!S) return;
    $('#round-label').textContent = `Runde ${S.round}/${S.rounds}`;
    $('#deck-label').textContent = `Stapel ${S.deck.length} · Ablage ${S.discard.length}`;
    $('#opp-name').textContent = OPP_NAMES[S.difficulty];
    $('#me-score').textContent = S.scores[ME];
    $('#opp-score').textContent = S.scores[OPP];
    $('#me-bar').classList.toggle('active', S.turn === ME);
    $('#opp-bar').classList.toggle('active', S.turn === OPP);
    const banner = $('#turn-banner');
    banner.textContent = S.turn === ME ? 'Dein Zug' : `${OPP_NAMES[S.difficulty]} am Zug`;
    banner.classList.toggle('opp', S.turn === OPP);

    // Gegnerhand
    const oh = $('#opp-hand'); oh.innerHTML = '';
    S.hands[OPP].forEach(() => oh.appendChild(el('div', 'back')));

    // Leiste
    const targets = currentTargets();
    const previews = targets.map((i) => ({ i, ...scoreAt(S.track, i) }));
    if (selTarget == null || !targets.includes(selTarget)) {
      const best = previews.slice().sort((a, b) => b.pts - a.pts)[0];
      selTarget = best ? best.i : null;
    }
    const focus = previews.find((p) => p.i === selTarget);
    document.querySelectorAll('#track .slot').forEach((s, i) => {
      const t = S.track[i];
      s.className = 'slot'; s.innerHTML = '';
      if (t) {
        const tc = el('div', `tcard ${t.by === ME ? 'by-me' : 'by-opp'}${isJoker(t.card) ? ' joker' : ''}${fresh === i ? ' fresh' : ''}`,
          isJoker(t.card) ? '<span class="r">✦</span>' : `<span class="r">${RANKS[t.card.r]}</span><span class="s ${RED_SUITS.includes(t.card.s) ? 's-red' : 's-cold'}">${SUITS[t.card.s]}</span>`);
        s.appendChild(tc);
        if (focus && (focus.L === i || focus.R === i)) s.classList.add('neighbor');
      }
      const pv = previews.find((p) => p.i === i);
      if (pv) {
        s.classList.add('target');
        if (i === selTarget) s.classList.add('best');
        s.appendChild(el('div', 'preview', '+' + pv.pts));
      }
    });
    fresh = null;
    renderRail(focus);

    // Hand
    const hand = $('#hand'); hand.innerHTML = '';
    hand.classList.toggle('locked', !myTurn());
    S.hands[ME].slice().sort((a, b) => (a.r === -1 ? 99 : a.r) - (b.r === -1 ? 99 : b.r)).forEach((c) => {
      const ok = targetsFor(c, S.track).length > 0;
      const b = el('button', `card${isJoker(c) ? ' joker' : ''}${sel === c.id ? ' sel' : ''}${ok ? '' : ' dead'}${newCards.has(c.id) ? ' new' : ''}`, cardFace(c));
      b.dataset.id = c.id;
      b.setAttribute('aria-label', isJoker(c) ? 'Joker' : RANKS[c.r]);
      hand.appendChild(b);
    });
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
    else hint = targets.length ? 'Tippe ein leuchtendes Feld.' : 'Dieses Feld ist belegt.';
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
      const seg = el('div', 'rail-seg' + (eq ? ' eq' : ''));
      const x1 = center(a), x2 = center(b);
      seg.style.left = (x1 + 4) + 'px'; seg.style.width = Math.max(0, x2 - x1 - 8) + 'px';
      seg.dataset.d = b - a;
      rail.appendChild(seg);
    });
  }

  function floater(slot, text, cls) {
    const s = document.querySelectorAll('#track .slot')[slot];
    if (!s) return;
    const r = s.getBoundingClientRect();
    const f = el('div', 'floater ' + (cls || ''), text);
    f.style.left = (r.left + r.width / 2) + 'px';
    f.style.top = (r.top - 36) + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 1200);
  }
  function bumpScore(p) {
    const n = $(p === ME ? '#me-score' : '#opp-score');
    n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump');
  }

  function modal(html) {
    $('#modal').innerHTML = html;
    $('#overlay').hidden = false;
  }
  function closeModal() { $('#overlay').hidden = true; }

  /* ---------------- Speichern ---------------- */
  function save() { if (S && !S.over) store.set(SAVE_KEY, S); }

  function renderMenu() {
    document.querySelectorAll('#difficulty button').forEach((b) => b.classList.toggle('on', b.dataset.d === settings.difficulty));
    document.querySelectorAll('#rounds button').forEach((b) => b.classList.toggle('on', +b.dataset.r === settings.rounds));
    $('#btn-continue').hidden = !store.get(SAVE_KEY, null);
    const st = store.get(STATS_KEY, null);
    $('#stats').innerHTML = st ? `Siege <b>${st.w}</b> · Niederlagen <b>${st.l}</b>${st.d ? ` · Remis <b>${st.d}</b>` : ''} · Rekord <b>${st.best}</b> Pkt` : '';
  }

  /* ---------------- Eingaben ---------------- */
  function selectCard(id) {
    if (!myTurn()) return;
    const card = S.hands[ME].find((c) => c.id === id);
    if (!card) return;
    if (sel === id) {
      // zweites Antippen: direkt legen
      if (selTarget != null) return doMyPlay(selTarget);
    }
    sel = id; selTarget = null;
    render();
  }
  function doMyPlay(slot) {
    if (sel == null || !myTurn()) return;
    if (play(ME, sel, slot)) {
      sel = selTarget = null; busy = true; save(); render();
      later(() => { busy = false; endTurn(); }, 450);
    }
  }

  $('#hand').addEventListener('click', (e) => {
    const b = e.target.closest('.card'); if (!b) return;
    selectCard(+b.dataset.id);
  });
  $('#track').addEventListener('click', (e) => {
    const s = e.target.closest('.slot'); if (!s) return;
    const i = +s.dataset.i;
    if (!currentTargets().includes(i)) return;
    if (selTarget === i || currentTargets().length === 1) doMyPlay(i);
    else { selTarget = i; render(); }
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
    newGame();
  });
  $('#btn-continue').addEventListener('click', () => {
    S = store.get(SAVE_KEY, null);
    if (!S) return renderMenu();
    sel = selTarget = null; busy = false; token++;
    show('game'); render();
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
  const openRules = () => { $('#rules').hidden = false; };
  $('#btn-rules').addEventListener('click', openRules);
  $('#btn-help').addEventListener('click', openRules);
  $('#btn-rules-close').addEventListener('click', () => { $('#rules').hidden = true; store.set('v13-seen-rules', true); });
  $('#btn-menu').addEventListener('click', () => {
    modal(`
      <h2>Pause</h2>
      <div class="sub">Das Duell wird automatisch gespeichert.</div>
      <button class="btn primary" data-act="resume">Weiterspielen</button>
      <button class="btn" data-act="menu">Zum Menü</button>
      <button class="btn ghost" data-act="forfeit">Aufgeben</button>`);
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
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  /* ---------------- Start ---------------- */
  buildTrack();
  renderMenu();
  if (!store.get('v13-seen-rules', false)) openRules();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
  }

  // für Tests
  window.__v13 = { get state() { return S; }, scoreAt, newGame };
})();
