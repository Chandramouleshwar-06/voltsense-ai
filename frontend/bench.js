/* VoltSense AI v2 — the pop-out demo (/demo).
   "Beat the AI": a real held-out household month is loaded, its final 24 hours are hidden,
   the presenter guesses the total, the LSTM forecasts it from the hours before, then the real day is revealed.
   "?mode=upload" (or the link on step 1) analyses the user's own CSV instead. */
(() => {
'use strict';
const { $, $$, RM, N, esc, parseD, hr, api, toast, seg, sleep, lines, usageChart } = VS;
const screen = $('#screen');
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('voltsense') : null;
const G = { sets: [], data: {}, set: null, round: 1, guess: null, known: null, hidden: null, result: null, file: null };

/* ---------- window chrome + score ---------- */
if (window.opener) $('#close').hidden = false;
$('#close').addEventListener('click', () => window.close());
// Browsers ignore opener.focus() from a pop-up, so: tell the workspace which result to show, then close
// this window (which reveals the workspace behind it). Without a workspace window, go to /app directly.
function toWorkspace() {
  const id = G.lastId, url = '/app' + (id ? '?show=' + id : '');
  if (window.opener && !window.opener.closed) {
    try { window.opener.postMessage({ type: 'show', upload_id: id }, location.origin); } catch { /* cross-window access blocked */ }
    window.close();
    setTimeout(() => { if (!window.closed) location.href = url; }, 250); // close() refused: navigate instead
    return;
  }
  location.href = url;
}
$('#toWs').addEventListener('click', toWorkspace);
const score = JSON.parse(sessionStorage.getItem('vs_score') || '{"you":0,"ai":0}');
function drawScore(boot = false) { seg($('#sYou'), String(score.you), { width: 2, boot }); seg($('#sAi'), String(score.ai), { width: 2, boot }); }
drawScore();
function step(name) {
  const order = ['pick', 'guess', 'run', 'reveal'], i = order.indexOf(name);
  $$('#dots span').forEach((s, j) => { s.classList.toggle('now', j === i); s.classList.toggle('done', j < i); });
}
function show(html) { screen.innerHTML = html; screen.style.animation = 'none'; void screen.offsetWidth; screen.style.animation = ''; scrollTo(0, 0); }
function announce(id) { if (chan) chan.postMessage({ type: 'analysis', upload_id: id }); else if (window.opener) window.opener.postMessage({ type: 'analysis', upload_id: id }, location.origin); }

/* ---------- data helpers ---------- */
function parseHourly(text) {
  return text.trim().split(/\r?\n/).slice(1).map(l => { const [t, v] = l.split(','); return { t, v: +v }; }).filter(r => r.t && !isNaN(r.v));
}
const toCSV = rows => 'timestamp,consumption_kwh\n' + rows.map(r => `${r.t},${r.v}`).join('\n');
const sum = a => a.reduce((s, x) => s + x, 0);
const r_isMidnight = r => / 00:00:00$/.test(r.t);
const dayLabel = ts => parseD(ts.replace(' ', 'T')).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
function sparkSVG(vals) {
  const w = 300, h = 60, max = Math.max(...vals), min = Math.min(...vals);
  const pts = vals.map((v, i) => [i * w / (vals.length - 1), h - 4 - (v - min) / ((max - min) || 1) * (h - 10)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d}L${w} ${h}L0 ${h}Z" fill="rgba(47,168,224,.16)"/><path d="${d}" fill="none" stroke="var(--s1)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

/* ---------- the AI board (used while the model runs) ---------- */
function boardSVG() {
  const ins = [60, 120, 180].map((y, i) => `M60 ${y}H120L150 ${100 + i * 20}H250`);
  const out = 'M450 120H560';
  let s = `<svg viewBox="0 0 700 240" aria-hidden="true">`;
  [...ins, out].forEach(d => { s += `<path class="tr" d="${d}"/>`; });
  [...ins, out].forEach((d, i) => { s += `<path class="cur" d="${d}" style="animation-delay:${-i * .3}s"/>`; });
  [60, 120, 180].forEach(y => { s += `<circle class="pad" cx="50" cy="${y}" r="10"/>`; });
  s += `<text class="silk" x="20" y="222">Readings</text><rect class="chipbody" x="250" y="40" width="200" height="160" rx="12"/><text class="silk" x="350" y="66" text-anchor="middle">LSTM forecaster</text>`;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) s += `<rect class="cell" x="${268 + c * 24}" y="${80 + r * 26}" width="19" height="20" rx="3" style="--dl:${(Math.random() * 2.4).toFixed(2)}s"/>`;
  s += `<rect x="560" y="85" width="120" height="70" rx="8" fill="#070908" stroke="#1f2721"/><text class="silk" x="620" y="178" text-anchor="middle">Forecast</text>`;
  ins.forEach((d, i) => { s += `<circle class="packet" r="5"><animateMotion dur="${1.4 + i * .25}s" begin="${i * .3}s" repeatCount="indefinite" path="${d}"/></circle>`; });
  return s + `<circle class="packet" r="5"><animateMotion dur=".9s" begin=".3s" repeatCount="indefinite" path="${out}"/></circle></svg>`;
}
/** Runs the analysis behind an animated board. Resolves with the API result. */
async function runOnBoard(file, captions, { title, lead }) {
  step('run');
  show(`<h1 class="center">${title}</h1><p class="lead center" style="margin:0 auto 26px">${lead}</p>
    <div class="run-board"><div class="board" id="rb">${boardSVG()}</div>
    <button class="bigswitch" id="flip"><span class="toggle" id="tg"></span><span>Flip to run the AI</span></button><div class="caption" id="cap"></div></div>`);
  await new Promise(res => $('#flip').addEventListener('click', res, { once: true }));
  $('#flip').disabled = true; $('#tg').classList.add('on'); $('#rb').classList.add('on');
  const fd = new FormData(); fd.append('file', file); fd.append('rate_per_kwh', localStorage.getItem('voltsense_rate') || '6');
  const req = api('/api/analyze', { method: 'POST', body: fd });
  for (const c of captions) { $('#cap').textContent = c; await sleep(RM ? 0 : 750); }
  const r = await req;
  $('#cap').textContent = `Done in ${N(r.latency_ms, 1)} ms of model time.`;
  await sleep(RM ? 0 : 500);
  G.lastId = r.upload_id;
  announce(r.upload_id);
  return r;
}

/* ================= Step 1: pick a home ================= */
function pick() {
  step('pick'); $('#dots').hidden = false; $('#title').textContent = 'Beat the AI'; $('#score').style.display = '';
  const cards = G.sets.map(d => {
    const rows = G.data[d.id], days = [];
    for (let i = 0; i + 24 <= rows.length; i += 24) days.push(sum(rows.slice(i, i + 24).map(r => r.v)));
    return `<button class="month" data-id="${esc(d.id)}"><span class="kicker" style="margin:0">${esc(d.start.slice(0, 7))}</span><h3>${esc(d.name)}</h3>
      <div class="spark">${sparkSVG(days)}</div><p>${esc(d.description.split('. ')[0])}.</p></button>`;
  }).join('');
  show(`<h1>Pick a home</h1><p class="lead">Real electricity readings from a house in France. We'll hide one day. You guess how much electricity it used, the AI predicts it, and then we reveal the truth.</p>
    <div class="months">${cards}</div><p class="alt">Have your own meter data? <button id="toUpload">Analyse your own CSV instead</button></p>`);
  $$('.month').forEach(b => b.addEventListener('click', () => { G.set = G.sets.find(s => s.id === b.dataset.id); G.round = 1; guess(); }));
  $('#toUpload').addEventListener('click', upload);
}

/* ================= Step 2: your guess ================= */
function guess() {
  step('guess');
  // Hide a whole calendar day: the last complete midnight-to-midnight day, one day earlier per round.
  const rows = G.data[G.set.id];
  const starts = rows.map((r, i) => i).filter(i => r_isMidnight(rows[i]) && i + 24 <= rows.length);
  const at = starts[Math.max(0, starts.length - G.round)];
  G.known = rows.slice(0, at);
  G.hidden = rows.slice(at, at + 24);
  const last3 = G.known.slice(-72), yday = sum(G.known.slice(-24).map(r => r.v));
  const maxDay = Math.max(yday, sum(G.known.slice(-48, -24).map(r => r.v)), sum(G.known.slice(-72, -48).map(r => r.v)));
  const top = Math.ceil(maxDay * 1.8 / 5) * 5, start = Math.round(top / 2);
  show(`<h1>How much on ${esc(dayLabel(G.hidden[0].t))}?</h1>
    <p class="lead">Here are the three days before it. Slide to guess how many kWh the house used that whole day.</p>
    <div class="guess-wrap">
      <div class="card"><div class="legend"><span><i class="sw"></i>kWh each hour</span></div><div class="chart h-day" id="ctx"></div>
        <p class="hint" style="margin-top:12px">Hint: the day before, they used <b>${N(yday, 1)} kWh</b>.</p></div>
      <div class="card guess-panel"><span class="kicker" style="margin:0">Your guess · kWh</span><div class="seg amber" id="gSeg"></div>
        <input class="slider" id="gIn" type="range" min="0" max="${top}" step="0.5" value="${start}" aria-label="Your guess in kWh">
        <button class="btn btn-gold btn-xl" id="lock">Lock in my guess<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
    </div>`);
  const hours = last3.map(r => parseD(r.t.replace(' ', 'T')));
  lines($('#ctx'), [{ vals: last3.map(r => r.v), cls: 's1', name: 'kWh' }], {
    xLabel: (i, full) => full ? hours[i].toLocaleString('en-IN', { weekday: 'short', hour: 'numeric' }) : hours[i].toLocaleDateString('en-IN', { weekday: 'short' }), every: 24, unit: ' kWh'
  });
  const inp = $('#gIn');
  const upd = (boot = false) => { inp.style.setProperty('--p', (inp.value / inp.max * 100) + '%'); seg($('#gSeg'), (+inp.value).toFixed(1), { width: 5, boot }); };
  inp.addEventListener('input', () => upd(false)); upd(true);
  $('#lock').addEventListener('click', () => { G.guess = +inp.value; aiTurn(); });
}

/* ================= Step 3: the AI's turn ================= */
async function aiTurn() {
  const day = G.hidden[0].t.slice(0, 10);
  G.file = new File([toCSV(G.known)], `${G.set.id}-game-${day}.csv`, { type: 'text/csv' });
  try {
    G.result = await runOnBoard(G.file, ['Sending the readings…', 'Cleaning gaps and resampling…', 'Reading the last 48 hours…', 'Predicting the next 24 hours…'],
      { title: "Now it's the AI's turn", lead: `It sees only the readings before ${esc(dayLabel(G.hidden[0].t))}. You locked in <b>${N(G.guess, 1)} kWh</b>.` });
    reveal();
  } catch (e) { toast(e.message, true); guess(); }
}

/* ================= Step 4: reveal ================= */
async function reveal() {
  step('reveal');
  const fc = G.result.forecast.map(p => p.consumption_kwh);
  const actual = G.hidden.map(r => r.v), aiTot = sum(fc), realTot = sum(actual);
  const eYou = Math.abs(G.guess - realTot), eAi = Math.abs(aiTot - realTot);
  const winner = Math.abs(eYou - eAi) < 0.05 ? 'tie' : eYou < eAi ? 'you' : 'ai';
  const mae = sum(fc.map((v, i) => Math.abs(v - actual[i]))) / fc.length;
  show(`<h1 class="center">The reveal</h1><p class="lead center" style="margin:0 auto 30px">${esc(dayLabel(G.hidden[0].t))}: who got closest?</p>
    <div class="reveal3">
      <div class="who" id="wYou"><span class="name">You</span><div class="seg amber" id="vYou"></div><span class="off" id="oYou"></span></div>
      <div class="who" id="wAi"><span class="name">The AI</span><div class="seg green" id="vAi"></div><span class="off" id="oAi"></span></div>
      <div class="who" id="wReal"><span class="name">What really happened</span><div class="seg copper" id="vReal"></div><span class="off">kWh used</span></div>
    </div>
    <div class="verdict" id="verdict"></div><p class="verdict-sub" id="vsub"></p>
    <div class="card" id="dayCard" style="opacity:0;transition:opacity .8s"><div class="card-h"><div><h3>Hour by hour</h3><p class="small">On average the AI was off by ${N(mae, 2)} kWh per hour.</p></div>
      <div class="legend"><span><i class="sw"></i>What really happened</span><span><i class="sw s2"></i>AI forecast</span></div></div><div class="chart h-day" id="dayChart"></div></div>
    <div class="row-acts" id="acts" style="opacity:0;transition:opacity .8s">
      ${G.round < 6 ? '<button class="btn btn-gold" id="again">Play another day</button>' : ''}<button class="btn btn-line" id="other">Pick another home</button><button class="btn btn-line" id="ws">See it in the workspace</button></div>`);
  ['#vYou', '#vAi', '#vReal'].forEach(id => seg($(id), '     ', { width: 5, boot: false }));
  const t = RM ? 0 : 1;
  $('#wYou').classList.add('show'); seg($('#vYou'), N(G.guess, 1), { width: 5 }); await sleep(900 * t);
  $('#wAi').classList.add('show'); seg($('#vAi'), N(aiTot, 1), { width: 5 }); await sleep(1100 * t);
  $('#wReal').classList.add('show');
  for (let k = 0; k < 10 && t; k++) { seg($('#vReal'), String(Math.random() * 40).slice(0, 4), { width: 5, boot: false }); await sleep(90); } // drum roll
  seg($('#vReal'), N(realTot, 1), { width: 5 }); await sleep(600 * t);
  $('#oYou').textContent = `off by ${N(eYou, 1)} kWh`; $('#oAi').textContent = `off by ${N(eAi, 1)} kWh`;
  if (winner !== 'ai') $('#wYou').classList.add('win');
  if (winner !== 'you') $('#wAi').classList.add('win');
  $('#verdict').innerHTML = winner === 'you' ? 'You <em>beat the AI!</em>' : winner === 'ai' ? 'The <em>AI wins</em> this round' : "It's a <em>tie!</em>";
  $('#vsub').textContent = winner === 'you' ? 'Nicely done. Over thousands of days, though, the AI is right more often than guessing.' : winner === 'ai' ? `It was ${N(Math.abs(eYou - eAi), 1)} kWh closer than you.` : 'Great minds think alike.';
  $('#verdict').classList.add('show');
  if (winner === 'you' || winner === 'tie') score.you++;
  if (winner === 'ai' || winner === 'tie') score.ai++;
  sessionStorage.setItem('vs_score', JSON.stringify(score)); drawScore(true);
  sparks(winner === 'you' ? 160 : 90);
  $('#dayCard').style.opacity = 1;
  const hours = G.hidden.map(r => parseD(r.t.replace(' ', 'T')).getHours());
  lines($('#dayChart'), [{ vals: actual, cls: 's1', name: 'Actual' }, { vals: fc, cls: 's2', name: 'AI', dashed: true }],
    { xLabel: (i, full) => full ? hr(hours[i]) : hr(hours[i]).replace(' ', ''), every: 3, unit: ' kWh' });
  $('#acts').style.opacity = 1;
  if ($('#again')) $('#again').addEventListener('click', () => { G.round++; guess(); });
  $('#other').addEventListener('click', pick);
  $('#ws').addEventListener('click', toWorkspace);
}

/* ================= Upload mode: analyse your own CSV ================= */
function upload() {
  $('#dots').hidden = true; $('#title').textContent = 'Analyse your readings'; $('#score').style.display = 'none';
  show(`<h1>Analyse your own readings</h1><p class="lead">Drop a CSV with <code>timestamp, consumption_kwh</code> (or UCI minute data with <code>Global_active_power</code>). At least 3 days, up to 10 MB.</p>
    <div class="drop" id="drop" tabindex="0" role="button" aria-label="Choose a CSV file"><input type="file" id="file" accept=".csv,text/csv" hidden>
      <strong>Drop your CSV here</strong><span>or <u>browse your files</u></span></div>
    <p class="alt"><button id="back">← Back to Beat the AI</button></p>`);
  const drop = $('#drop'), fi = $('#file');
  const go = f => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.csv')) return toast('Please choose a CSV file.', true);
    if (f.size > 10 * 1024 * 1024) return toast('File exceeds the 10 MB limit.', true);
    analyseUpload(f);
  };
  drop.addEventListener('click', () => fi.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
  fi.addEventListener('change', () => go(fi.files[0]));
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', e => go(e.dataTransfer.files[0]));
  $('#back').addEventListener('click', pick);
}
async function analyseUpload(file) {
  let r;
  try { r = await runOnBoard(file, ['Uploading…', 'Cleaning gaps and resampling…', 'Reading the last 48 hours…', 'Screening every day…'], { title: 'Ready when you are', lead: `${esc(file.name)} is loaded.` }); }
  catch (e) { toast(e.message, true); upload(); return; }
  $$('#dots span').forEach(s => s.classList.remove('now'));
  const fc = r.forecast, vals = fc.map(p => p.consumption_kwh), pk = vals.indexOf(Math.max(...vals)), ph = parseD(fc[pk].timestamp).getHours();
  const flagged = r.anomalies.filter(a => a.is_anomaly_candidate);
  show(`<h1>Your results</h1><p class="lead">${N(r.data_summary.hours)} hours of readings analysed. ${flagged.length ? `${flagged.length} of ${r.anomalies.length} days look unusual.` : `All ${r.anomalies.length} complete days look normal.`}</p>
    <div class="readouts">
      <div class="card ro"><div class="label">Next 24 hours</div><div class="seg green" id="u1"></div><div class="note">kWh forecast</div></div>
      <div class="card ro"><div class="label">Busiest hour</div><div class="seg amber" id="u2"></div><div class="note">${hr(ph)}</div></div>
      <div class="card ro"><div class="label">Estimated cost</div><div class="seg green" id="u3"></div><div class="note">₹ for the next 24 hours</div></div>
    </div>
    <div class="card"><div class="legend"><span><i class="sw"></i>Actual usage</span><span><i class="sw s2"></i>AI forecast</span></div><div class="chart h-usage" id="uc"></div></div>
    <div class="row-acts"><button class="btn btn-gold" id="ws">See it in the workspace</button><button class="btn btn-line" id="more">Analyse another file</button></div>`);
  seg($('#u1'), N(r.forecast_total_kwh, 1), { width: 5 }); seg($('#u2'), `${String(ph).padStart(2, '0')}.00`, { width: 5 }); seg($('#u3'), N(r.bill_estimate.estimated_total, 0).replace(/,/g, ''), { width: 5 });
  requestAnimationFrame(() => usageChart($('#uc'), r, 96));
  $('#ws').addEventListener('click', toWorkspace);
  $('#more').addEventListener('click', upload);
}

/* ---------- celebration sparks ---------- */
function sparks(n) {
  if (RM) return;
  const cv = $('#sparks'), ctx = cv.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cols = ['#3ec6ff', '#ffc145', '#eafaff', '#7fdcff'];
  const ps = Array.from({ length: n }, () => ({ x: innerWidth / 2, y: innerHeight * .42, vx: (Math.random() - .5) * 16, vy: -Math.random() * 13 - 4, life: 1, c: cols[(Math.random() * 4) | 0], s: 2 + Math.random() * 3 }));
  (function f() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = 0;
    for (const p of ps) {
      if (p.life <= 0) continue; alive++;
      p.x += p.vx; p.y += p.vy; p.vy += .42; p.vx *= .985; p.life -= .012;
      ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.shadowColor = p.c; ctx.shadowBlur = 10;
      ctx.fillRect(p.x, p.y, p.s, p.s * 2.2);
    }
    if (alive) requestAnimationFrame(f); else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })();
}

/* ---------- boot ---------- */
(async () => {
  try {
    await api('/api/auth/me');
    G.sets = (await api('/api/datasets')).filter(d => d.format.startsWith('hourly'));
    await Promise.all(G.sets.map(async d => { G.data[d.id] = parseHourly(await fetch(`/api/datasets/${encodeURIComponent(d.id)}.csv`).then(r => r.text())); }));
  } catch (e) { toast(e.message, true); }
  const qs = new URLSearchParams(location.search), want = qs.get('dataset');
  if (want && G.sets.some(s => s.id === want)) { G.set = G.sets.find(s => s.id === want); G.round = 1; step('pick'); guess(); }
  else if (want) {
    // A non-hourly dataset (e.g. the raw minute export): analyse it directly.
    upload();
    try { const d = (await api('/api/datasets')).find(x => x.id === want); const b = await fetch(`/api/datasets/${encodeURIComponent(want)}.csv`).then(r => r.blob()); analyseUpload(new File([b], d.file, { type: 'text/csv' })); } catch (e) { toast(e.message, true); }
  }
  else if (qs.get('mode') === 'upload') upload(); else pick();
})();
})();
