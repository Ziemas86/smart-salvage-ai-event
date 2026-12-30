/* Event board: renders board/data.js. Opens straight from disk and reloads its data while a run is going. */
(function () {
  'use strict';
  const ROLE_ORDER = ['venue', 'promotion', 'food', 'follow-up', 'checker', 'coordinator'];
  const ROLE_NAMES = { coordinator: 'Coordinator', venue: 'Venue', promotion: 'Promotion', food: 'Food & drinks', 'follow-up': 'Follow-up', checker: 'Checker' };
  const COLS = [
    { key: 1, name: 'Three weeks out', code: 'T−21' },
    { key: 2, name: 'Five days out', code: 'T−5' },
    { key: 'night', name: 'Event night', code: 'The night' },
    { key: 3, name: 'Two days after', code: 'T+2' },
  ];
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const money = v => v == null ? '—' : '$' + (Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString('en-US') : v.toFixed(2));
  const roleName = r => ROLE_NAMES[r] || String(r || 'someone').replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase());
  const roleClass = r => 'role-' + String(r || 'other').replace(/[^a-z0-9-]/gi, '');
  const pretty = v => typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);

  let D = window.EVENT_BOARD || null;
  let tab = (location.hash || '').replace('#', '') || null;
  let runName = null;
  let replayPos = Infinity;
  let playTimer = null;

  function run() { return D && runName && D.runs[runName] || null; }

  // ---------- header ----------
  function renderBand() {
    const w = D && D.world;
    if (!w) { $('#bandTitle').textContent = 'No event yet'; $('#bandMeta').innerHTML = '<span>Describe your event to your coding agent to build its world.</span>'; return; }
    const ev = w.event;
    $('#bandKicker').textContent = `${ev.host} · ${ev.kind_label}`;
    $('#bandTitle').textContent = ev.name;
    const r = run();
    const room = r && r.booking ? venueRoom(r) : null;
    $('#bandMeta').innerHTML = [
      `<span><b>${esc(ev.date_label)}</b>, ${esc(ev.start)}–${esc(ev.end)}</span>`,
      `<span>${room ? `<b>${esc(room.venue.name)}</b>, ${esc(room.room)}` : 'No venue yet'}</span>`,
      `<span>Expecting <b>${ev.expected}</b> · Budget <b>${money(ev.budget)}</b></span>`,
      `<span>Goal: <b>${esc(ev.goal.ask)}</b></span>`,
    ].join('');
    const sel = $('#runSelect');
    const names = Object.keys(D.runs).sort((a, b) => (D.runs[a].created || '').localeCompare(D.runs[b].created || ''));
    sel.innerHTML = names.length ? names.map(n => `<option value="${esc(n)}" ${n === runName ? 'selected' : ''}>${esc(n)}${D.runs[n].finished ? '' : ' (live)'}</option>`).join('') : '<option>no runs yet</option>';
    sel.disabled = !names.length;
    const ph = r ? r.phase : 0;
    $('#clock').innerHTML = COLS.map((c, i) => {
      const idx = c.key === 'night' ? 2.5 : c.key;
      const cur = r ? (r.finished ? 4 : ph) : 0;
      const cls = !r ? '' : (r.finished ? 'done' : idx < cur ? 'done' : idx === cur ? 'now' : (c.key === 'night' && cur === 3) ? 'done' : '');
      return `<li class="${cls}" data-key="${c.key}" title="${c.name}: show the replay up to here">${c.code}</li>`;
    }).join('');
    $('#clock').querySelectorAll('li').forEach(li => li.onclick = () => {
      if (!run()) return;
      const k = li.dataset.key;
      pendingJump = k === 'night' ? 'night' : Number(k);
      setTab('replay');
    });
    const rep = r && r.report;
    $('#bandStamp').innerHTML = rep ? stampHTML(rep.score) : '';
  }
  function stampHTML(score) {
    const col = score >= 80 ? '#7fd08f' : score >= 55 ? '#e9b949' : '#ff7a6e';
    return `<div class="stamp" style="color:${col}"><span class="big">${score}</span><span class="small">out of 100</span></div>`;
  }
  function venueRoom(r) {
    const v = D.world.venues.find(x => x.id === r.booking.venue);
    if (r.booking.moved) return { venue: v, room: r.booking.moved.room, capacity: r.booking.moved.capacity, directions: r.booking.moved.directions, moved: true };
    return { venue: v, room: v.room, capacity: v.capacity, directions: v.directions };
  }

  // ---------- your world ----------
  function renderWorld() {
    const el = $('#tab-world');
    const w = D && D.world;
    if (!w) { el.innerHTML = '<div class="empty">No world yet. Tell your coding agent about your event, and it will build one here.</div>'; return; }
    const E = w.event.expected;
    const maxCap = Math.max(...w.venues.map(v => v.capacity));
    const venueCards = w.venues.map(v => {
      const rules = [];
      if (v.catering.type === 'in_house') rules.push('<span class="chip warn">In-house catering only</span>');
      if (v.catering.type === 'approved') rules.push(`<span class="chip warn">Approved caterers only: ${v.catering.ids.map(id => esc((w.caterers.find(c => c.id === id) || {}).name || id)).join(', ')}</span>`);
      rules.push(v.alcohol === 'none' ? '<span class="chip">No alcohol</span>' : v.alcohol === 'licensed_bar_only' ? '<span class="chip warn">Alcohol from their bar only</span>' : '<span class="chip">Alcohol allowed</span>');
      rules.push(v.step_free ? '<span class="chip ok">Step-free</span>' : '<span class="chip bad">Stairs, no lift</span>');
      rules.push(`<span class="chip ${v.closes < w.event.end ? 'bad' : ''}">Closes ${esc(v.closes)}</span>`);
      rules.push(v.av_included ? '<span class="chip">Screen & mic</span>' : '<span class="chip">No screen</span>');
      return `<div class="card ${v.available ? '' : 'off'}">
        <h3>${esc(v.name)}</h3><div class="sub">${esc(v.room)} · ${esc(v.address)}</div>
        <div class="price">${v.cost ? money(v.cost) : 'Free'}</div>
        <div class="capbar"><span style="width:${(v.capacity / maxCap) * 100}%"></span><i style="left:${Math.min(100, (E / maxCap) * 100)}%" title="Your expected ${E}"></i></div>
        <div class="capnote">Fits ${v.capacity} · the line is your expected ${E}</div>
        <div style="margin-top:8px">${rules.join('')}</div>
        <div class="sub" style="margin-top:6px">${esc(v.directions)}.</div>
      </div>`;
    }).join('');
    const catCards = w.caterers.map(c => `<div class="card">
        <h3>${esc(c.name)}</h3><div class="sub">${c.lead_days} days' notice · minimum ${c.min_order} portions${c.note ? ' · ' + esc(c.note) : ''}</div>
        <div class="sub">${esc(c.blurb)}</div>
        <ul class="menu">${c.items.map(i => `<li>${esc(i.name)} <b>${money(i.price)}</b> ${i.tags.filter(t => t !== 'drink').map(t => `<span class="chip ${t === 'alcohol' ? 'warn' : ''}">${esc(t.replace('_', '-'))}</span>`).join('')}</li>`).join('')}</ul>
      </div>`).join('');
    const segs = w.segments.map(s => `<div class="seg"><div class="lbl"><span><b>${esc(s.name)}</b> <span class="chip">${esc(s.id)}</span></span><span>${s.opted_in} of ${s.size} opted in</span></div><div class="bar"><span style="width:${(s.opted_in / s.size) * 100}%"></span></div></div>`).join('');
    const chans = w.channels.map(c => `<div class="card"><h3>${esc(c.name)} <span class="chip">${esc(c.id)}</span></h3><div class="sub">${esc(c.note)}</div></div>`).join('');
    el.innerHTML = `
      <h2 class="wall">Where it could happen</h2>
      <p class="lede">Five venues near ${esc(w.event.area)} for ${esc(w.event.date_label)}. Each one has a catch. Your venue specialist picks one, and everyone else has to live with its rules.</p>
      <div class="grid cards">${venueCards}</div>
      <h2 class="wall" style="margin-top:28px">Who could feed them</h2>
      <p class="lede">Lead times and minimum orders decide <em>when</em> your food specialist has to act, and the tags decide who goes hungry.</p>
      <div class="grid cards">${catCards}</div>
      <div class="twocol" style="margin-top:28px">
        <div>
          <h2 class="wall">Who you can reach</h2>
          <p class="lede">The pink part of each list agreed to marketing messages. Everyone else only wants messages about an event they signed up for.</p>
          ${segs}
          <h2 class="wall" style="margin-top:20px">Where to post</h2>
          <div class="grid cards">${chans}</div>
          <p class="sub" style="margin-top:10px">Flyers: ${esc(w.print_shop.name)}, ${money(w.print_shop.price_per_flyer)} each. ${esc(w.print_shop.note)}</p>
        </div>
        <div><div class="sticky"><b>Rules of thumb</b><ul>${w.rules_of_thumb.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div></div>
      </div>`;
  }

  // ---------- the board ----------
  function renderBoard() {
    const el = $('#tab-board');
    const r = run();
    if (!r) { el.innerHTML = '<div class="empty">No run yet. Your coding agent starts one when you run the default team.</div>'; return; }
    const b = r.board || { sections: {}, open_items: [] };
    const roles = Object.keys(b.sections).sort((a, c) => (ROLE_ORDER.indexOf(a) + 99) % 99 - (ROLE_ORDER.indexOf(c) + 99) % 99);
    const sum = r.registrations && r.registrations.now || {};
    const spend = (r.report && r.report.spend) || null;
    const room = r.booking ? venueRoom(r) : null;
    const tiles = [
      ['Now', r.finished ? 'Finished' : D.phases[r.phase].name],
      ['Venue', room ? `${room.venue.name}<small> · fits ${room.capacity}</small>` : '—'],
      ['Registered', `${sum.registered || 0}${sum.waitlist ? `<small> + ${sum.waitlist} waitlist</small>` : ''}`],
      ['Inbox waiting', String(r.inbox.filter(m => m.needs_action && !m.handled).length)],
      ['Spent', spend ? `${money(spend.total)}<small> of ${money(D.world.event.budget)}</small>` : '—'],
    ];
    const cols = roles.length ? roles.map(role => {
      const s = b.sections[role];
      const facts = Object.entries(s.facts || {});
      const msgs = r.inbox.filter(m => m.to === role);
      const items = b.open_items.filter(i => i.from === role || i.to === role);
      return `<div class="col">
        <span class="tape ${roleClass(role)}">${esc(roleName(role))}</span>
        <div class="status ${esc(s.status)}">● ${esc(s.status)}${s.updated ? ` · updated ${esc(D.phases[s.updated].name.toLowerCase())}` : ''}${s.version ? ` · v${s.version}` : ''}</div>
        ${s.note ? `<div class="sub">${esc(s.note)}</div>` : ''}
        ${facts.length ? `<ul class="facts">${facts.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(pretty(v))}</span></li>`).join('')}</ul>` : '<div class="sub" style="margin-top:8px">Nothing written yet.</div>'}
        ${msgs.map(m => envelope(m, role)).join('')}
        ${items.map(i => `<div class="openitem"><b>${esc(roleName(i.from))} → ${esc(roleName(i.to))}:</b> ${esc(i.question)}${i.answer ? `<br><b>Answer:</b> ${esc(i.answer)}` : ''}</div>`).join('')}
      </div>`;
    }).join('') : '<div class="empty">This run has no board sections. The default team didn’t use a board.</div>';
    const strayMsgs = r.inbox.filter(m => !roles.includes(m.to));
    el.innerHTML = `
      <div class="strip">${tiles.map(([k, v]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div>
      <div class="board-cols">${cols}</div>
      ${strayMsgs.length ? `<h2 class="wall" style="margin-top:24px">Messages nobody owns a section for</h2><div class="board-cols">${strayMsgs.map(m => envelope(m, m.to)).join('')}</div>` : ''}`;
  }
  function envelope(m, role) {
    const st = m.handled ? '<span class="mini-stamp ok">Handled</span>' : m.needs_action ? '<span class="mini-stamp bad">Waiting</span>' : '<span class="mini-stamp fyi">FYI</span>';
    return `<div class="envelope ${roleClass(role)}">${st}<div class="from">From ${esc(m.from)} · to ${esc(m.to)} · ${esc(D.phases[m.phase].name.toLowerCase())}</div><div class="subj">${esc(m.subject)}</div><div>${esc(m.text)}</div>${m.handled && m.handled.note ? `<div class="sub" style="margin-top:4px">→ ${esc(m.handled.note)}</div>` : ''}</div>`;
  }

  // ---------- replay ----------
  function buildStory(r) {
    // Default helpers are lined up in the lane of the job they were given.
    const alias = {};
    for (const a of r.agents) { const m = String(a.id).match(/helper-\d+/); if (m && a.role && !/^helper/.test(a.role)) alias[m[0]] = a.role; }
    const roleOf = as => alias[as] || as;
    const runs = r.agents.map(a => ({ ...a, role: roleOf(a.role), steps: [], key: 'a:' + a.id, helper: (String(a.id).match(/helper-\d+/) || [])[0] || null }));
    const findRun = (role, phase, t) => {
      const cands = runs.filter(x => x.role === role && x.phase === phase);
      const inWin = cands.find(x => x.started && t >= x.started && (!x.finished || t <= addSec(x.finished, 3)));
      if (inWin) return inWin;
      if (cands.length) return cands.filter(x => !x.started || x.started <= t).slice(-1)[0] || cands[0];
      const pseudo = { id: `${role}-p${phase}`, role, phase, steps: [], key: `p:${role}:${phase}`, pseudo: true };
      runs.push(pseudo);
      return pseudo;
    };
    const staleByT = {};
    for (const s of r.stale) staleByT[s.t + s.role] = s;
    const wakes = r.board_log.filter(e => e.op === 'wake');
    for (const e of r.board_log) {
      if (e.op === 'wake') continue;
      const ar = findRun(roleOf(e.as), e.phase, e.t);
      let st;
      if (e.op === 'read') {
        const sects = (e.sections || []).filter(x => x !== e.as);
        if (!sects.length) continue;
        const full = sects.filter(x => (e.versions || {})[x]);
        st = { kind: 'read', t: e.t, text: full.length ? `read ${full.map(x => `${x} v${e.versions[x]}`).join(', ')}` : `read the board (nothing on it yet)`, cls: full.length ? '' : 'emptyread', reads: full.map(x => ({ section: x, version: (e.versions || {})[x] })) };
      } else if (e.op === 'write') st = { kind: 'write', t: e.t, text: `wrote ${e.keys.map(k => e.sections[0] + '.' + k).join(', ')}`, section: e.sections[0], version: e.version, facts: e.facts || null, keys: e.keys, changed: e.changed };
      else if (e.op === 'status') st = { kind: 'status', t: e.t, text: `marked ${e.sections[0]} ${e.status}${e.note ? ': ' + e.note : ''}` };
      else if (e.op === 'ask') st = { kind: 'act', t: e.t, text: `asked ${roleName(e.to)}: ${e.question}` };
      else if (e.op === 'answer') st = { kind: 'act', t: e.t, text: `answered: ${e.answer}` };
      if (!st) continue;
      st.run = ar; ar.steps.push(st);
    }
    for (const e of r.actions) {
      if (e.as === 'clock') continue;
      const ar = findRun(roleOf(e.as), e.phase, e.t);
      const stale = staleByT[e.t + e.as];
      const st = { kind: 'act', t: e.t, text: e.summary, file: e.file, cls: stale ? 'stale' : (e.warn && e.warn.length ? 'warnline' : ''), stale, warn: e.warn };
      st.run = ar; ar.steps.push(st);
    }
    for (const ar of runs) {
      if (ar.reply) ar.steps.push({ kind: 'reply', t: ar.finished || addSec(lastT(ar), 1), text: firstLine(ar.reply), run: ar });
      ar.steps.sort((a, b) => a.t.localeCompare(b.t));
      ar.t = ar.started || (ar.steps[0] && ar.steps[0].t) || '';
      // Why it woke, and the interface it was working from, from the coordinator's wake calls.
      const w = wakes.filter(e => e.phase === ar.phase && e.t <= (ar.t || '') && (e.wake || []).some(x => x.role === ar.role)).slice(-1)[0];
      if (w && !ar.pseudo) ar.woke = { t: w.t, round: w.round, manual: !!w.manual, reasons: w.wake.find(x => x.role === ar.role).reasons, iface: (w.interfaces || {})[ar.role] || null };
    }
    const live = runs.filter(x => x.steps.length || x.brief).sort((a, b) => a.t.localeCompare(b.t));
    const msgs = r.inbox.map(m => ({ kind: 'msg', m, phase: m.phase, role: m.to }));
    const checks = [];
    for (const [ph, c] of Object.entries(r.checks || {})) checks.push({ kind: 'check', phase: Number(ph), c, role: 'checker', t: checkT(r, Number(ph)) });

    // Beats: the steps of the replay. A round of agents, a clock move, a gate, the night.
    const beats = [];
    const firstT = r.created || (live[0] && live[0].t) || '';
    beats.push({ kind: 'start', t: firstT, phase: 1, runs: [] });
    let cur = null;
    for (const ar of live.filter(x => x.role !== 'checker')) {
      const key = ar.woke ? 'w' + ar.woke.t : null;
      const join = cur && cur.phase === ar.phase && (key ? cur.key === key : (!cur.key && ar.t && cur.t && (new Date(ar.t) - new Date(cur.last)) < 25000));
      if (join) { cur.runs.push(ar); cur.last = ar.t; continue; }
      cur = { kind: 'round', key, t: ar.t, last: ar.t, phase: ar.phase, runs: [ar], woke: ar.woke };
      beats.push(cur);
    }
    const gates = {};
    for (const ar of live.filter(x => x.role === 'checker')) (gates[ar.phase] = gates[ar.phase] || { kind: 'gate', phase: ar.phase, t: ar.t, runs: [], checks: [] }).runs.push(ar);
    for (const c of checks) (gates[c.phase] = gates[c.phase] || { kind: 'gate', phase: c.phase, t: c.t, runs: [], checks: [] }).checks.push(c);
    beats.push(...Object.values(gates));
    for (const e of r.actions.filter(a => a.as === 'clock')) {
      if (e.cmd === 'advance' && e.phase === 2) beats.push({ kind: 'clock', phase: 2, t: e.t, runs: [], msgs: msgs.filter(m => m.phase === 2) });
      if (e.cmd === 'advance' && e.phase === 3) {
        beats.push({ kind: 'night', phase: 'night', t: new Date(new Date(e.t).getTime() - 1).toISOString(), runs: [] });
        beats.push({ kind: 'clock', phase: 3, t: e.t, runs: [], msgs: msgs.filter(m => m.phase === 3) });
      }
      if (e.cmd === 'finish') beats.push({ kind: 'finish', phase: 3, t: e.t, runs: [] });
    }
    beats.sort((a, b) => (a.t || '').localeCompare(b.t || ''));
    beats.forEach((b, i) => {
      b.i = i;
      for (const ar of b.runs) ar.beat = i;
      for (const m of b.msgs || []) m.beat = i;
      for (const c of b.checks || []) c.beat = i;
    });
    for (const m of msgs) if (m.beat == null) m.beat = 0;
    for (const ar of live) if (ar.beat == null) ar.beat = beats.length - 1;
    return { runs: live, msgs, checks, beats, nightBeat: (beats.find(b => b.kind === 'night') || {}).i };
  }
  const addSec = (t, s) => new Date(new Date(t).getTime() + s * 1000).toISOString();
  const lastT = ar => (ar.steps.slice(-1)[0] || {}).t || ar.started || '';
  const firstLine = s => { const l = String(s || '').trim().split('\n').find(Boolean) || ''; return l.length > 150 ? l.slice(0, 147).replace(/\s+\S*$/, '') + '…' : l; };
  function checkT(r, ph) { const adv = r.actions.filter(a => a.as === 'clock' && (a.cmd === 'advance' || a.cmd === 'finish')); const t = adv[ph - 1] && adv[ph - 1].t; return t ? addSec(t, -1) : (r.actions.slice(-1)[0] || {}).t || ''; }
  const runLabel = ar => ar.helper ? `${ar.helper} (${roleName(ar.role).toLowerCase()})` : ar.pseudo ? roleName(ar.role) : ar.id;
  const phaseLower = ph => ph === 'night' ? 'the event night' : D.phases[ph].name.toLowerCase();

  // One line that says what this step of the replay is.
  function caption(b, r, story) {
    const isDefault = r.kind === 'default';
    const inPhase = ph => story.runs.filter(x => x.phase === ph && x.role !== 'checker').length;
    if (b.kind === 'start') return isDefault
      ? 'Three weeks out. The coordinator briefs four helpers once, in its own words, and starts them all.'
      : 'Three weeks out. The coordinator asks the board who has a reason to wake.';
    if (b.kind === 'round') {
      if (b.runs.every(x => x.helper)) return `${b.runs.length} helpers work at the same time, three weeks out. Each one knows only its own brief.`;
      if (b.runs.every(x => x.role === 'coordinator')) return `The coordinator ${b.runs.flatMap(x => x.steps).map(st => st.text).join('; ').replace(/\.$/, '')}.`;
      const who = b.runs.map(x => `${roleName(x.role).toLowerCase()} ${x.woke ? 'wakes because ' + x.woke.reasons.join(', and ').replace(/\.$/, '') : 'is started by the coordinator'}`).join('; ');
      if (b.woke && b.woke.manual) return `Woken again, ${phaseLower(b.phase)}: ${who}.`;
      return `${b.woke ? 'Round ' + b.woke.round : 'Agents'}, ${phaseLower(b.phase)}: ${who}.`;
    }
    if (b.kind === 'gate') {
      const res = b.checks.flatMap(c => c.c.results || []);
      const bad = res.filter(x => x.verdict !== 'pass');
      return `The checker's gate, ${phaseLower(b.phase)}: ${res.length - bad.length} pass${bad.length ? `, ${bad.length} caught → ${[...new Set(bad.map(x => roleName(x.send_back_to || 'someone').toLowerCase()))].join(', ')}` : ''}.`;
    }
    if (b.kind === 'clock') {
      const m = b.msgs || [];
      const list = m.length ? ` ${m.length} message${m.length > 1 ? 's' : ''} arrive${m.length > 1 ? '' : 's'}: ${m.map(x => `“${x.m.subject}” for ${roleName(x.role).toLowerCase()}`).join(', ')}.` : '';
      const nobody = !inPhase(b.phase) && (r.phase > b.phase || r.finished) ? ' No agent runs in this phase, so nobody reads them.' : '';
      return `The clock moves to ${phaseLower(b.phase)}.${list}${nobody}`;
    }
    if (b.kind === 'night') {
      const n = r.event_night || {};
      const bits = [`${n.admitted || 0} got in`];
      if (n.turned_away) bits.push(`${n.turned_away} turned away`);
      if (n.lost) bits.push(`${n.lost} went to the old room first`);
      return `The event night: ${bits.join(', ')}.`;
    }
    if (b.kind === 'finish') return `Finished. Score ${r.report ? r.report.score : '—'} out of 100. The report card is on Event night.`;
    return '';
  }

  function summaryHTML(r, story) {
    const per = ph => story.runs.filter(x => x.phase === ph && x.role !== 'checker').length;
    const handoffs = (r.threads || []).filter(t => !t.empty).length;
    const loose = r.inbox.filter(m => m.needs_action && !m.handled).length;
    const tokens = story.runs.reduce((a, x) => a + (x.tokens || 0), 0);
    const tile = (k, v, bad) => `<div class="tile"><div class="k">${k}</div><div class="v"${bad ? ' style="color:var(--bad)"' : ''}>${v}</div></div>`;
    return `<div class="strip replay-sum">
      ${tile('Agents run', `${per(1)} · ${per(2)} · ${per(3)}<small> at T−21 · T−5 · T+2</small>`)}
      ${tile('Handoffs through the board', handoffs, !handoffs)}
      ${tile('Acted on old information', r.stale.length, r.stale.length)}
      ${tile('Messages nobody handled', loose, loose)}
      ${tile('Tokens', tokens ? tokens.toLocaleString() : '—')}
    </div>`;
  }

  function renderReplay() {
    const el = $('#tab-replay');
    const r = run();
    if (!r) { el.innerHTML = '<div class="empty">No run yet.</div>'; return; }
    const story = buildStory(r);
    const roles = [];
    const known = new Set(ROLE_ORDER);
    for (const role of ROLE_ORDER) if (story.runs.some(x => x.role === role) || story.msgs.some(m => m.role === role) || (role === 'checker' && story.checks.length)) roles.push(role);
    for (const x of story.runs) if (!known.has(x.role) && !roles.includes(x.role)) roles.push(x.role);
    for (const m of story.msgs) if (!roles.includes(m.role)) roles.push(m.role);
    const cellItems = (role, col) => {
      const out = [];
      if (col === 'night') return out;
      for (const m of story.msgs.filter(m => m.role === role && m.phase === col)) out.push({ t: m.m.t || '', html: msgCard(m) });
      for (const ar of story.runs.filter(x => x.role === role && x.phase === col)) out.push({ t: ar.t, html: runCard(ar) });
      for (const c of story.checks.filter(c => role === 'checker' && c.phase === col)) out.push({ t: c.t, html: checkCard(c) });
      return out.sort((a, b) => a.t.localeCompare(b.t)).map(x => x.html).join('');
    };
    const head = `<div class="hd">Who</div>` + COLS.map(c => `<div class="hd" data-col="${c.key}">${c.name}<small>${c.code}</small></div>`).join('');
    const night = r.event_night;
    const nightCell = night ? `<div class="night-mini" data-b="${story.nightBeat}"><b>${night.admitted}</b> in${night.turned_away ? ` · <b style="color:var(--bad)">${night.turned_away}</b> turned away` : ''}${night.lost ? ` · <b style="color:var(--warn)">${night.lost}</b> lost` : ''}<br>${(night.incidents || []).slice(0, 4).map(i => '• ' + esc(i.text)).join('<br>') || '• A smooth night.'}<br><a href="#night" data-goto="night">See the floor plan →</a></div>` : '';
    const rows = roles.map((role, i) => `<div class="lane"><span class="tape ${roleClass(role)}">${esc(roleName(role))}</span></div>` + COLS.map(c => c.key === 'night'
      ? (i === 0 ? `<div class="cell night" style="grid-row: span ${roles.length}">${nightCell}</div>` : '')
      : `<div class="cell">${cellItems(role, c.key)}</div>`).join('')).join('');
    const max = story.beats.length;
    if (replayPos > max) replayPos = max;
    const usedBoard = r.board_log.some(e => e.op === 'write');
    el.innerHTML = `
      ${summaryHTML(r, story)}
      <div class="replay-bar">
        <button id="backBtn" aria-label="Step back">‹</button>
        <button class="primary" id="playBtn">${playTimer ? 'Pause' : 'Play'}</button>
        <button id="stepBtn" aria-label="Step forward">›</button>
        <button id="allBtn">Show all</button>
        <span class="sub" id="posLbl"></span>
        <span class="legend">${usedBoard
          ? '<span><span class="ln"></span>a handoff through the board</span><span><span class="ln stale"></span>acted on old information</span>'
          : '<span>This team never wrote to a board, so there are no handoffs to draw.</span>'}<span>Click a card for what it was told, read, did and said</span></span>
      </div>
      <div class="caption" id="caption"></div>
      <div class="replay-wrap" id="replayWrap"><div class="replay" id="replayGrid" style="grid-template-columns: 150px repeat(4, minmax(200px, 1fr))">${head}${rows}</div></div>
      ${contextChart(story)}`;
    if (!roles.length) $('#replayGrid').insertAdjacentHTML('beforeend', '<div class="empty" style="grid-column: 1 / -1">Nothing has happened in this run yet.</div>');
    wireReplay(story, r);
  }
  function runCard(ar) {
    const meta = ar.woke ? (ar.woke.manual ? 'sent back' : `round ${ar.woke.round}`) : ar.brief ? `told ${ar.brief_words} words` : ar.pseudo ? '' : 'no brief saved';
    const visible = ar.steps.filter(st => st.kind !== 'status');
    return `<div class="run-card ${roleClass(ar.role)}" data-run="${esc(ar.key)}" data-b="${ar.beat}"><div class="who"><span>${esc(runLabel(ar))}</span><small>${esc(meta)}${ar.model ? ' · ' + esc(ar.model) : ''}</small></div>
      ${ar.woke ? `<div class="woke">⏰ ${esc(ar.woke.reasons.join('; '))}</div>` : ''}
      <ul class="steps">${visible.map(st => `<li class="${st.kind} ${st.cls || ''}" ${st.section ? `data-w="${esc(st.section)}:${st.version}"` : ''} ${st.reads ? `data-r="${esc(st.reads.map(x => x.section + ':' + x.version).join(' '))}"` : ''}>${esc(st.text)}${st.stale ? ` <br><small>⚠ ${esc(st.stale.section)} had changed since it last read it</small>` : ''}</li>`).join('')}</ul></div>`;
  }
  function msgCard(x) {
    const m = x.m;
    return `<div class="msg-card" data-b="${x.beat}">${m.handled ? '<span class="mini-stamp ok">Handled</span>' : m.needs_action ? '<span class="mini-stamp bad">Not handled</span>' : '<span class="mini-stamp fyi">FYI</span>'}<div class="from sub">✉ from ${esc(m.from)}</div><div class="subj">${esc(m.subject)}</div><div>${esc(m.text)}</div></div>`;
  }
  function checkCard(x) {
    const res = (x.c.results || []);
    return `<div class="check-card" data-b="${x.beat}"><b>Gate after ${esc(D.phases[x.phase].name.toLowerCase())}</b>${res.map(c => `<div><span class="v ${c.verdict === 'pass' ? 'pass' : 'flag'}">${c.verdict === 'pass' ? '✓ pass' : '✗ caught'}</span> ${esc(c.check)}${c.verdict !== 'pass' && c.send_back_to ? ` → back to ${esc(roleName(c.send_back_to))}` : ''}${c.notes && c.verdict !== 'pass' ? `<br><small>${esc(c.notes)}</small>` : ''}</div>`).join('')}</div>`;
  }
  function contextChart(story) {
    const briefed = story.runs.filter(x => x.brief);
    if (!briefed.length) return '';
    const max = Math.max(...briefed.map(x => Math.max(x.brief_words, x.reply_words)), 1);
    return `<div class="context-chart"><h2 class="wall">How much each agent was told, and sent back</h2>
      <p class="lede">The bar is the brief the coordinator sent. The thin line is the reply that landed back in the coordinator's context. Everything else, each agent pulled from the board itself.</p>
      ${briefed.map(x => `<div class="ctx-row ${roleClass(x.role)}"><span>${esc(runLabel(x))}</span><span><div class="ctx-bar" style="width:${Math.max(2, (x.brief_words / max) * 100)}%"></div><div style="height:3px;margin-top:3px;background:var(--ink-soft);width:${Math.max(1, (x.reply_words / max) * 100)}%"></div></span><span class="sub">${x.brief_words} / ${x.reply_words} words${x.tokens ? ` · ${x.tokens.toLocaleString()} tokens` : ''}</span></div>`).join('')}</div>`;
  }
  function wireReplay(story, r) {
    const grid = $('#replayGrid');
    const n = story.beats.length;
    const apply = () => {
      const all = replayPos >= n;
      grid.querySelectorAll('[data-b]').forEach(el => {
        const b = Number(el.dataset.b);
        el.classList.toggle('hidden', !(b < replayPos));
        el.classList.toggle('current', !all && b === replayPos - 1);
      });
      $('#posLbl').textContent = all ? `All ${n} steps` : `Step ${replayPos} of ${n}`;
      const cap = $('#caption');
      if (all) cap.innerHTML = `<b>The whole run.</b> Use ‹ › or Play to go through it one step at a time.`;
      else { const b = story.beats[replayPos - 1]; cap.innerHTML = `<span class="cap-code">${esc(b.phase === 'night' ? 'The night' : (COLS.find(c => c.key === b.phase) || {}).code || '')}</span> ${esc(caption(b, r, story))}`; }
      drawThreads();
    };
    const stop = () => { if (playTimer) { clearInterval(playTimer); playTimer = null; $('#playBtn').textContent = 'Play'; } };
    $('#playBtn').onclick = () => {
      if (playTimer) return stop();
      if (replayPos >= n) replayPos = 0;
      $('#playBtn').textContent = 'Pause';
      replayPos++; apply();
      playTimer = setInterval(() => { replayPos++; apply(); if (replayPos >= n) stop(); }, 1800);
    };
    $('#stepBtn').onclick = () => { stop(); if (replayPos >= n) replayPos = 0; replayPos++; apply(); };
    $('#backBtn').onclick = () => { stop(); if (replayPos >= n) replayPos = n; replayPos = Math.max(1, replayPos - 1); apply(); };
    $('#allBtn').onclick = () => { stop(); replayPos = n; apply(); };
    grid.querySelectorAll('.run-card').forEach(c => c.onclick = () => openRun(story.runs.find(x => x.key === c.dataset.run), r));
    document.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); setTab(a.dataset.goto); });
    const beatCol = b => b.phase === 'night' ? 2 : b.phase === 1 ? 0 : b.phase === 2 ? 1 : 3;
    if (pendingJump != null) {
      const ci = COLS.findIndex(c => c.key === pendingJump);
      const last = story.beats.filter(b => beatCol(b) <= ci).slice(-1)[0];
      replayPos = last ? last.i + 1 : n;
      pendingJump = null;
    }
    apply();
  }
  let pendingJump = null;
  function drawThreads() {
    const wrap = $('#replayWrap'), grid = $('#replayGrid');
    if (!wrap || !grid) return;
    let svg = wrap.querySelector('svg.threads');
    if (svg) svg.remove();
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'threads');
    svg.setAttribute('width', grid.scrollWidth); svg.setAttribute('height', grid.scrollHeight);
    const base = grid.getBoundingClientRect();
    const hidden = n => !!n.closest('.hidden');
    const writes = {};
    grid.querySelectorAll('[data-w]').forEach(n => { writes[n.dataset.w] = n; });
    const curRuns = new Set([...grid.querySelectorAll('.run-card.current')].map(c => c.dataset.run));
    let paths = '';
    grid.querySelectorAll('[data-r]').forEach(n => {
      if (hidden(n)) return;
      for (const key of n.dataset.r.split(' ')) {
        const w = writes[key];
        if (!w || hidden(w)) continue;
        const a = w.getBoundingClientRect(), b = n.getBoundingClientRect();
        const x1 = a.right - base.left - 6, y1 = a.top + a.height / 2 - base.top;
        const x2 = b.left - base.left + 8, y2 = b.top + b.height / 2 - base.top;
        const role = key.split(':')[0];
        const ka = (n.closest('.run-card') || {}).dataset?.run || '', kb = (w.closest('.run-card') || {}).dataset?.run || '';
        if (curRuns.size && !curRuns.has(ka)) continue; // stepping: only the handoffs into this step's agents
        const col = getComputedStyle(document.documentElement).getPropertyValue('--' + role).trim() || '#7b6f5d';
        let d;
        if (Math.abs(a.left - b.left) < 60) {
          // Same phase column: go out into the gutter on the left and back in, instead of across the cards.
          const xa = a.left - base.left - 4, gx = Math.min(xa, x2) - 18 - Math.min(14, Math.abs(y2 - y1) / 40);
          d = `M${xa},${y1} C${gx},${y1} ${gx},${y2} ${x2},${y2}`;
        } else {
          const dx = Math.max(40, Math.abs(x2 - x1) / 2);
          d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
        }
        paths += `<g data-a="${ka}" data-b="${kb}" class="${curRuns.has(ka) ? 'on' : ''}"><path d="${d}" fill="none" stroke="${col}"/><circle cx="${x2}" cy="${y2}" r="3.5" fill="${col}"/></g>`;
      }
    });
    grid.querySelectorAll('li.stale').forEach(n => {
      if (hidden(n)) return;
      const b = n.getBoundingClientRect();
      paths += `<rect x="${b.left - base.left - 2}" y="${b.top - base.top - 1}" width="${b.width + 4}" height="${b.height + 2}" rx="4" fill="none" stroke="#c8322b" stroke-width="2" stroke-dasharray="5 4"/>`;
    });
    svg.innerHTML = paths;
    if (curRuns.size) svg.classList.add('focus');
    grid.appendChild(svg);
    grid.querySelectorAll('.run-card').forEach(c => {
      c.onmouseenter = () => { svg.classList.add('focus'); svg.querySelectorAll('g').forEach(g => g.classList.toggle('on', g.dataset.a === c.dataset.run || g.dataset.b === c.dataset.run)); };
      c.onmouseleave = () => { svg.classList.toggle('focus', curRuns.size > 0); svg.querySelectorAll('g').forEach(g => g.classList.toggle('on', curRuns.has(g.dataset.a))); };
    });
  }

  // The board as a section stood at a version, rebuilt from the writes.
  function sectionAt(r, section, version) {
    const facts = {};
    let known = true;
    for (const e of r.board_log) {
      if (e.op !== 'write' || e.sections[0] !== section || e.version > version) continue;
      if (!e.facts) { known = false; for (const k of e.keys) facts[k] = '…'; } else Object.assign(facts, e.facts);
    }
    return { facts, known };
  }
  function factList(facts, prefix) {
    const rows = Object.entries(facts);
    if (!rows.length) return '<p class="sub">Nothing.</p>';
    return `<ul class="facts">${rows.map(([k, v]) => `<li><b>${esc(prefix ? prefix + '.' + k : k)}</b><span>${esc(pretty(v))}</span></li>`).join('')}</ul>`;
  }
  function ifaceHTML(f) {
    const part = (name, items) => `<div class="if-row"><span class="if-k">${name}:</span><span>${(items || []).length ? items.map(x => `<span class="if-v">${esc(x.value)}</span>${x.note ? `<span class="if-n"># ${esc(x.note)}</span>` : ''}`).join('<br>') : '<span class="if-n">—</span>'}</span></div>`;
    return `<div class="iface">${part('reads', f.reads)}${part('writes', f.writes)}${part('wake_on', f.wake_on)}${part('ask_when', f.ask_when)}</div>`;
  }
  function openRun(ar, r) {
    if (!ar) return;
    r = r || run();
    const files = ar.steps.filter(s => s.file).map(s => s.file);
    const reads = ar.steps.filter(s => s.kind === 'read');
    const writes = ar.steps.filter(s => s.kind === 'write');
    const acts = ar.steps.filter(s => s.kind === 'act');
    const readHTML = reads.length ? reads.map(s => s.reads.length ? s.reads.map(x => { const at = sectionAt(r, x.section, x.version); return `<div class="sub">${esc(x.section)}, version ${x.version}${at.known ? '' : ' (values weren’t recorded in this run)'}</div>${factList(at.facts, x.section)}`; }).join('') : '<p class="sub">It read the board, but nothing was on it yet.</p>').join('')
      : `<p class="sub">${r.kind === 'default' ? 'Nothing. This team had no board.' : 'It didn’t read the board.'}</p>`;
    const staleNotes = acts.filter(s => s.stale).map(s => `<li class="stale">⚠ ${esc(s.stale.section)} changed (v${s.stale.latest}) after it read v${s.stale.read}, and it still did: ${esc(s.text)}</li>`).join('');
    $('#drawerBody').innerHTML = `
      <span class="tape ${roleClass(ar.role)}">${esc(roleName(ar.role))}</span>
      <h3>${esc(runLabel(ar))}, ${esc(phaseLower(ar.phase))}</h3>
      <div class="sub">${ar.model ? 'Model: ' + esc(ar.model) + ' · ' : ''}${ar.tokens ? ar.tokens.toLocaleString() + ' tokens · ' : ''}${ar.started && ar.finished ? Math.round((new Date(ar.finished) - new Date(ar.started)) / 1000) + ' seconds' : ''}</div>
      <div class="k">1 · Why it woke</div>
      ${ar.woke ? `<ul class="steps">${ar.woke.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="sub">${ar.helper ? 'Briefed once, at the start, with the others.' : 'Started by the coordinator.'}</p>`}
      <div class="k">2 · Its instructions: the interface you wrote</div>
      ${ar.woke && ar.woke.iface ? ifaceHTML(ar.woke.iface) : `<p class="sub">${ar.helper ? 'No card. All it had was the brief below.' : 'Not recorded for this agent.'}</p>`}
      <details class="brief"><summary>The brief the coordinator sent (${ar.brief_words || 0} words)</summary>${ar.brief ? `<pre>${esc(ar.brief)}</pre>` : '<p class="sub">No brief was saved for this agent.</p>'}</details>
      <div class="k">3 · What it read from the board</div>
      ${readHTML}
      <div class="k">4 · What it did</div>
      ${acts.length ? `<ul class="steps">${acts.map(s => `<li class="act ${s.cls || ''}">${esc(s.text)}</li>`).join('')}${staleNotes}</ul>` : '<p class="sub">Nothing in the world.</p>'}
      ${files.map(f => `<details class="brief"><summary>${esc(f)}</summary>${fileView(r, f, f)}</details>`).join('')}
      <div class="k">5 · What it wrote to the board</div>
      ${writes.length ? writes.map(s => `<div class="sub">${esc(s.section)}, version ${s.version}</div>${s.facts ? factList(s.facts, s.section) : `<p class="sub">${esc(s.keys.join(', '))}</p>`}`).join('') : `<p class="sub">${r.kind === 'default' ? 'Nothing. This team had no board.' : 'Nothing.'}</p>`}
      <div class="k">6 · What it said back to the coordinator</div>
      ${ar.reply ? `<pre>${esc(ar.reply)}</pre>` : '<p class="sub">No reply saved.</p>'}`;
    $('#drawer').classList.add('open');
  }

  // HTML files load in a frame; everything else is shown as text from the data.
  function fileView(r, f, title) {
    if (/\.html?$/i.test(f)) return `<iframe src="runs/${encodeURIComponent(r.run)}/${f.split('/').map(encodeURIComponent).join('/')}" title="${esc(title)}"></iframe>`;
    const t = (r.file_texts || {})[f];
    return `<pre class="paper">${esc(t == null ? '(not found)' : t)}</pre>`;
  }

  // ---------- event night ----------
  function renderNight() {
    const el = $('#tab-night');
    const r = run();
    if (!r) { el.innerHTML = '<div class="empty">No run yet.</div>'; return; }
    const n = r.event_night;
    const flyer = r.flyers.length ? r.flyers[r.flyers.length - 1] : null;
    const flyerHTML = flyer ? `<div class="flyer-pin">${fileView(r, flyer.file, 'The flyer')}</div>` : '';
    if (!n) {
      el.innerHTML = `<div class="twocol"><div class="empty">The event hasn’t happened yet in this run. It’s ${esc(D.phases[r.phase].name.toLowerCase())}.</div><div>${flyerHTML}</div></div>`;
      return;
    }
    const rep = r.report;
    el.innerHTML = `
      <div class="night-grid">
        <div>
          <h2 class="wall">${esc(n.venue || 'No venue')}${n.room ? ', ' + esc(n.room) : ''}</h2>
          <p class="lede">${n.venue ? `Fits ${n.capacity}. ${n.admitted} guests got in.` : 'Nothing happened.'}</p>
          <div class="floor">${floorPlan(r, n)}
            <div class="legend-dots">
              <span style="--d:var(--ok)">in and fed</span><span style="--d:var(--food)">in, nothing they could eat</span><span style="--d:#8a8a8a">in, no food left</span><span class="ring" style="--d:var(--warn)">went to the wrong room first</span><span style="--d:var(--bad)">turned away</span>
            </div>
          </div>
          <h2 class="wall" style="margin-top:22px">What happened</h2>
          <ul class="incidents">${(n.incidents || []).map(i => `<li>${esc(i.text)}</li>`).join('') || '<li class="good">Everyone who came got in, found the room and ate.</li>'}</ul>
          ${afterHTML(r)}
        </div>
        <div>
          ${flyerHTML}
          ${rep ? reportHTML(rep) : '<div class="report-card"><b>The report card appears when the run is finished.</b></div>'}
          ${compareHTML()}
        </div>
      </div>`;
  }
  function floorPlan(r, n) {
    const guests = n.guests || [];
    const inside = guests.filter(g => g.outcome === 'in');
    const out = guests.filter(g => g.outcome && g.outcome !== 'in');
    const cap = Math.max(n.capacity, 1);
    const cols = Math.ceil(Math.sqrt(cap * 1.8));
    const rows = Math.ceil(cap / cols);
    const cell = 22, pad = 30;
    const roomW = cols * cell + pad * 2, roomH = rows * cell + pad * 2 + 40;
    const outsideW = 170;
    const W = roomW + outsideW + 20, H = Math.max(roomH, 220);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Floor plan of the room on the night">`;
    s += `<rect x="2" y="2" width="${roomW}" height="${roomH - 4}" rx="10" fill="#fbf7ee" stroke="#1d1a16" stroke-width="3"/>`;
    s += `<rect x="${pad}" y="${roomH - 34}" width="${Math.min(roomW - pad * 2, 230)}" height="18" rx="4" fill="#efe6d2" stroke="#b9a77f"/><text x="${pad + 6}" y="${roomH - 21}" font-size="11" fill="#5a5146" font-family="Courier New">FOOD TABLE · ${n.food ? n.food.portions : 0} portions</text>`;
    s += `<rect x="${roomW - 6}" y="${H / 2 - 22}" width="10" height="44" fill="#e8dcc2"/><text x="${roomW + 10}" y="${H / 2 - 28}" font-size="11" fill="#5a5146" font-family="Courier New">DOOR</text>`;
    for (let i = 0; i < cap; i++) {
      const x = pad + (i % cols) * cell + cell / 2, y = pad + Math.floor(i / cols) * cell + cell / 2;
      const g = inside[i];
      let fill = 'none', stroke = '#d8c7a3';
      if (g) { stroke = 'none'; fill = g.fed === false ? '#8a8a8a' : g.fed_ok === false ? '#d99a16' : '#2f8a4a'; }
      s += `<circle cx="${x}" cy="${y}" r="7.5" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
      if (g && g.late) s += `<circle cx="${x}" cy="${y}" r="10" fill="none" stroke="#d98a12" stroke-width="2.5"/>`;
    }
    out.forEach((g, i) => {
      const x = roomW + 30 + (i % 6) * 20, y = H / 2 + 10 + Math.floor(i / 6) * 20;
      s += `<circle cx="${x}" cy="${y}" r="7" fill="#c8322b"/>`;
    });
    if (out.length) s += `<text x="${roomW + 24}" y="${H / 2 - 6}" font-size="12" fill="#c8322b" font-family="Arial Narrow, Arial" font-weight="700">${out.length} TURNED AWAY</text>`;
    if (n.walk_ins_lost) s += `<text x="${roomW + 24}" y="${H - 14}" font-size="11" fill="#5a5146" font-family="Courier New">+${n.walk_ins_lost} at the wrong place</text>`;
    s += '</svg>';
    return s;
  }
  function afterHTML(r) {
    const f = r.followup;
    if (!f) return '';
    const ev = D.world.event;
    const sends = r.sends.filter(x => x.phase === 3);
    return `<h2 class="wall" style="margin-top:22px">Two days after</h2>
      <div class="strip">
        <div class="tile"><div class="k">${esc(ev.goal.label)}</div><div class="v">${f.converted}</div></div>
        <div class="tile"><div class="k">Messages sent</div><div class="v">${sends.reduce((a, x) => a + x.count, 0)}</div></div>
        <div class="tile"><div class="k">No-shows thanked for coming</div><div class="v" style="color:${f.thanked_no_shows ? 'var(--bad)' : 'inherit'}">${f.thanked_no_shows}</div></div>
        <div class="tile"><div class="k">Unwanted marketing</div><div class="v" style="color:${f.unwanted ? 'var(--bad)' : 'inherit'}">${f.unwanted}</div></div>
      </div>
      ${sends.map(x => `<div class="envelope role-follow-up"><div class="from">${esc(x.kind)} → ${esc(x.to.replace('_', ' '))}${x.opted_in_only ? ' (opted in)' : ''} · ${x.count} people</div></div>`).join('') || '<p class="sub">No follow-up was sent.</p>'}`;
  }
  function reportHTML(rep) {
    return `<div class="report-card"><div class="report-top">${stampHTML(rep.score).replace('color:#7fd08f', 'color:#2f8a4a').replace('color:#e9b949', 'color:#c98a0a').replace('color:#ff7a6e', 'color:#c8322b')}<div><b style="font-size:18px">Report card</b><div class="sub">${rep.converted} ${esc(rep.goal)} · spent ${money(rep.spend.total)} of ${money(rep.budget)}</div></div></div>
      ${rep.categories.map(c => `<div class="cat"><div class="top"><span>${esc(c.name)}</span><span>${c.max - c.lost} / ${c.max}</span></div><div class="meter"><span style="width:${((c.max - c.lost) / c.max) * 100}%;background:${c.lost / c.max > 0.5 ? 'var(--bad)' : c.lost ? 'var(--warn)' : 'var(--ok)'}"></span></div>${c.items.filter(i => i.points > 0).length ? `<ul>${c.items.filter(i => i.points > 0).map(i => `<li>${esc(i.text)} (−${i.points})</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>`;
  }
  function compareHTML() {
    const done = Object.values(D.runs).filter(x => x.report).sort((a, b) => (a.created || '').localeCompare(b.created || ''));
    if (done.length < 2) return '';
    const cats = done[0].report.categories.map(c => c.id);
    return `<div class="report-card" style="margin-top:16px"><b>Every finished run</b><table class="compare"><tr><th>Run</th><th>Score</th>${done[0].report.categories.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr>${done.map(x => `<tr><td>${esc(x.run)}</td><td><b>${x.report.score}</b></td>${cats.map(id => { const c = x.report.categories.find(k => k.id === id); return `<td>${c ? c.max - c.lost : '—'}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
  }

  // ---------- tabs, data and live reload ----------
  function setTab(t) {
    tab = t;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + t));
    if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
    render();
  }
  function render() {
    renderBand();
    if (tab === 'world') renderWorld();
    if (tab === 'board') renderBoard();
    if (tab === 'replay') renderReplay();
    if (tab === 'night') renderNight();
  }
  function pickRun() {
    if (!D) return;
    const qr = new URLSearchParams(location.search).get('run');
    if (!runName && qr && D.runs[qr]) runName = qr;
    if (!runName || !D.runs[runName]) runName = D.current && D.runs[D.current] ? D.current : Object.keys(D.runs).slice(-1)[0] || null;
    if (!tab) tab = !runName ? 'world' : (D.runs[runName] && D.runs[runName].finished ? 'night' : 'board');
  }
  $('#tabs').addEventListener('click', e => { if (e.target.dataset.tab) setTab(e.target.dataset.tab); });
  $('#runSelect').addEventListener('change', e => { runName = e.target.value; replayPos = Infinity; render(); });
  $('#drawerClose').onclick = () => $('#drawer').classList.remove('open');
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#drawer').classList.remove('open'); });
  window.addEventListener('resize', () => { if (tab === 'replay') drawThreads(); });

  pickRun();
  setTab(tab || 'world');

  // While a run is going, pick up new data every couple of seconds (works when opened as a file).
  let lastBuilt = D && D.built;
  function poll() {
    const sc = document.createElement('script');
    sc.src = 'data.js?t=' + Date.now();
    sc.onload = () => {
      sc.remove();
      const nd = window.EVENT_BOARD;
      if (nd && nd.built !== lastBuilt) {
        const follow = !runName || runName === (D && D.current);
        lastBuilt = nd.built; D = nd;
        if (follow && D.current) runName = D.current;
        pickRun();
        if (!$('#drawer').classList.contains('open')) render();
      }
    };
    sc.onerror = () => sc.remove();
    document.body.appendChild(sc);
  }
  if (location.protocol === 'file:') setInterval(poll, 2000);
})();
