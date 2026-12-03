/* VoltSense AI — landing page: generated circuit board, power-on sequence, scroll bus, schematic, bench meters. */
(() => {
'use strict';
const { $, $$, RM, N, esc, seg, lines, power, whenOn, sleep } = VS;
const state = { card: null, metrics: null };

/* ---------- top bar + menu ---------- */
const top = $('#top');
const menuBtn = $('#menuBtn'), topNav = $('#topNav');
menuBtn.addEventListener('click', () => { const o = !topNav.classList.contains('open'); topNav.classList.toggle('open', o); menuBtn.setAttribute('aria-expanded', o); });
$$('a', topNav).forEach(a => a.addEventListener('click', () => topNav.classList.remove('open')));

/* ---------- bus rail: current follows the scroll, vias light as sections power up ---------- */
const bus = $('#bus'), fill = $('#busFill'), vias = $$('a', bus);
const targets = vias.map(a => $(a.getAttribute('href')));
let ticking = false;
function onScroll() {
  ticking = false;
  top.classList.toggle('scrolled', scrollY > 20);
  const max = document.documentElement.scrollHeight - innerHeight;
  const p = max > 0 ? scrollY / max : 0;
  const railH = bus.clientHeight - 12;
  fill.style.height = Math.max(0, p * railH) + 'px';
  const fillY = bus.getBoundingClientRect().top + 6 + p * railH;
  let active = 0;
  vias.forEach((a, i) => {
    const r = a.getBoundingClientRect();
    a.classList.toggle('lit', r.top + r.height / 2 <= fillY + 2 || i === 0);
    if (targets[i] && targets[i].getBoundingClientRect().top < innerHeight * .4) active = i;
  });
  vias.forEach((a, i) => a.classList.toggle('active', i === active));
  $$('a', topNav).forEach(a => a.classList.toggle('active', a.getAttribute('href') === vias[active].getAttribute('href')));
}
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
addEventListener('resize', onScroll);
onScroll();

/* ---------- hero board ---------- */
function heroBoard() {
  const J = [140, 196, 252, 308, 364, 420], P = [180, 220, 260, 300, 340, 380], O = [160, 280, 400];
  const left = J.map((y, k) => { const dy = Math.abs(P[k] - y); return `M62 ${y}H100L${100 + dy} ${P[k]}H158`; });
  const right = O.map(y => `M382 ${y}H452`);
  const extra = ['M270 442V480H526', 'M300 118V96', 'M100 252H84V470H118', 'M162 470H210V442'];
  const all = [...left, ...right, ...extra];
  let s = `<svg viewBox="0 0 640 560" aria-hidden="true"><defs>
    <radialGradient id="cg"><stop offset="0" stop-color="#ff9a4a" stop-opacity=".35"/><stop offset="1" stop-color="#ff9a4a" stop-opacity="0"/></radialGradient></defs>
    <rect x="6" y="6" width="628" height="548" rx="18" fill="rgba(13,17,14,.55)" stroke="rgba(232,236,228,.08)"/>`;
  [[24, 24], [616, 24], [24, 536], [616, 536]].forEach(([x, y]) => { s += `<circle cx="${x}" cy="${y}" r="9" fill="#050605" stroke="#d6ad5a" stroke-width="3"/>`; });
  [[120, 40], [520, 524]].forEach(([x, y]) => { s += `<circle cx="${x}" cy="${y}" r="5" fill="#d6ad5a"/><circle cx="${x}" cy="${y}" r="10" fill="none" stroke="rgba(214,173,90,.35)"/>`; });
  all.forEach(d => { s += `<path class="tr" d="${d}"/>`; });
  all.forEach((d, i) => { s += `<path class="cur" d="${d}" style="animation-delay:${(i * -0.23).toFixed(2)}s"/>`; });
  // J1 connector
  s += `<text class="svg-silk lg" x="26" y="106">J1</text><text class="svg-silk" x="26" y="462">METER IN</text>
    <rect x="26" y="116" width="36" height="328" rx="4" fill="#121814" stroke="#2c352e" stroke-width="1.5"/>`;
  J.forEach(y => { s += `<circle class="pad" cx="44" cy="${y}" r="8"/><circle cx="44" cy="${y}" r="3" fill="#050605"/>`; });
  // crystal + caps + resistor + power LED
  s += `<rect x="262" y="66" width="76" height="30" rx="15" fill="#121814" stroke="#2c352e" stroke-width="1.5"/><text class="svg-silk" x="300" y="85" text-anchor="middle">32.768k</text><text class="svg-silk" x="262" y="58">Y1</text>
    <rect x="360" y="74" width="16" height="10" rx="2" fill="#2a2116" stroke="#5b4520"/><rect x="384" y="74" width="16" height="10" rx="2" fill="#2a2116" stroke="#5b4520"/><text class="svg-silk" x="360" y="66">C1 C2</text>
    <rect x="118" y="462" width="44" height="16" rx="3" fill="#1b2a3a" stroke="#2c3e52"/><rect x="128" y="462" width="3" height="16" fill="#c27a3c"/><rect x="136" y="462" width="3" height="16" fill="#111"/><rect x="144" y="462" width="3" height="16" fill="#e0b040"/><text class="svg-silk" x="118" y="500">R7 10k</text>
    <circle class="pwr-led" cx="540" cy="480" r="9"/><circle cx="540" cy="480" r="13" fill="none" stroke="#2c352e"/><text class="svg-silk" x="558" y="484">D1 PWR</text>`;
  // the chip
  s += `<circle class="chip-glow" cx="270" cy="280" r="190" fill="url(#cg)"/>
    <text class="svg-silk lg" x="170" y="122">U1</text>
    <rect class="chip-body" x="170" y="130" width="200" height="300" rx="10"/>
    <circle cx="188" cy="148" r="5" fill="#070908"/>`;
  P.forEach(y => { s += `<rect class="pad" x="158" y="${y - 4}" width="12" height="8" rx="1"/>`; });
  [160, 220, 280, 340, 400].forEach(y => { s += `<rect class="pad" x="370" y="${y - 4}" width="12" height="8" rx="1"/>`; });
  s += `<rect class="pad" x="296" y="118" width="8" height="12" rx="1"/><rect class="pad" x="266" y="430" width="8" height="12" rx="1"/>
    <text class="svg-title" x="270" y="170" text-anchor="middle">VS-24</text><text class="svg-silk" x="270" y="186" text-anchor="middle">NEURAL FORECASTER</text>
    <rect x="200" y="196" width="140" height="140" rx="4" fill="#070908" stroke="#1f2721"/>`;
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++)
    s += `<rect class="die-cell" x="${202 + c * 19.5}" y="${198 + r * 19.5}" width="16" height="16" rx="2" style="--dl:${(Math.random() * 2.6).toFixed(2)}s"/>`;
  s += `<text class="svg-silk" x="270" y="360" text-anchor="middle">LSTM 48→24 · AE 24</text><text class="svg-silk" x="270" y="378" text-anchor="middle">REV 2.0</text>`;
  // data packets travelling into the chip and out to the displays
  left.forEach((d, i) => { s += `<circle class="packet" r="3.5"><animateMotion dur="${(2.2 + (i % 3) * 0.35).toFixed(2)}s" begin="${(i * 0.37).toFixed(2)}s" repeatCount="indefinite" path="${d}"/></circle>`; });
  right.forEach((d, i) => { s += `<circle class="packet" r="3"><animateMotion dur="1.4s" begin="${(0.5 + i * 0.45).toFixed(2)}s" repeatCount="indefinite" path="${d}"/></circle>`; });
  $('#board').insertAdjacentHTML('afterbegin', s + '</svg>');
}
heroBoard();

/* ---------- power-on sequence ---------- */
const hero = $('#hero'), pwrBtn = $('#pwrBtn'), pwrLabel = $('#pwrLabel');
function readouts(on) {
  const m = state.card && state.card.metrics;
  if (!on) { ['#o1', '#o2', '#o3'].forEach(id => seg($(id), '    ', { width: 5, boot: false })); return; }
  seg($('#o1'), m ? N(m.improvement_vs_seasonal_naive_pct, 1) : '17.6', { width: 5 });
  seg($('#o2'), m ? m.forecast_test_mae_kwh.toFixed(3) : '0.422', { width: 5 });
  seg($('#o3'), m ? String(m.test_windows) : '5118', { width: 5 });
}
function setPower(on) {
  hero.classList.toggle('powered', on);
  pwrBtn.setAttribute('aria-pressed', on);
  pwrLabel.textContent = on ? 'SW1 · power on' : 'SW1 · power off';
  readouts(on);
}
pwrBtn.addEventListener('click', () => setPower(!hero.classList.contains('powered')));
readouts(false);
setTimeout(() => setPower(true), RM ? 0 : 700);

/* ---------- signal path schematic ---------- */
function schematic() {
  const W = 1100, H = 230, y = 115, dur = 5;
  const nodes = [
    { id: 'J1', x: 40, w: 90, label: 'CSV IN', sub: 'kWh / kW' },
    { id: 'F1', x: 230, w: 120, label: 'RESAMPLE', sub: '→ hourly', filter: true },
    { id: 'U2', x: 450, w: 150, label: 'LSTM', sub: '48h → 24h', ic: true },
    { id: 'U3', x: 700, w: 150, label: 'AUTOENC', sub: '24h → 8 → 24h', ae: true }
  ];
  const outs = [{ id: 'D1', y: 50, label: 'FORECAST' }, { id: 'D2', y: 115, label: 'UNUSUAL DAYS' }, { id: 'D3', y: 180, label: 'BILL ₹' }];
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pipeline: CSV input, resample, LSTM forecast, autoencoder screen, outputs">`;
  const main = `M130 ${y}H230M350 ${y}H450M600 ${y}H700M850 ${y}H930`;
  s += `<path class="tr" d="${main}"/><path class="cur" d="${main}"/>`;
  outs.forEach(o => { const d = `M930 ${y}V${o.y}H985`; s += `<path class="tr thin" d="${d}"/>`; });
  s += `<circle class="via" cx="930" cy="${y}" r="6"/>`;
  nodes.forEach(n => {
    const t = (n.x / 985 * dur * 0.9).toFixed(2);
    s += `<g class="node" style="--t:${t}s"><text class="svg-silk" x="${n.x}" y="${y - 52}">${n.id}</text>`;
    if (n.ae) s += `<path class="body" d="M${n.x} ${y - 40}L${n.x + 70} ${y - 14}V${y + 14}L${n.x} ${y + 40}ZM${n.x + 150} ${y - 40}L${n.x + 80} ${y - 14}V${y + 14}L${n.x + 150} ${y + 40}Z"/>`;
    else s += `<rect x="${n.x}" y="${y - 40}" width="${n.w}" height="80" rx="${n.ic ? 6 : 4}"/>`;
    if (n.ic) for (let k = 0; k < 6; k++) s += `<rect class="pad" x="${n.x + 14 + k * 22}" y="${y - 48}" width="8" height="8"/><rect class="pad" x="${n.x + 14 + k * 22}" y="${y + 40}" width="8" height="8"/>`;
    if (n.filter) s += `<path d="M${n.x + 20} ${y + 18}q10 -24 20 0t20 0t20 0t20 0" fill="none" stroke="var(--copper-2)" stroke-width="2"/>`;
    s += `<text x="${n.x + n.w / 2}" y="${y - (n.filter ? 6 : 2)}" text-anchor="middle" style="font:700 16px var(--display);letter-spacing:.08em;fill:var(--silk)">${n.label}</text>
      <text class="svg-silk" x="${n.x + n.w / 2}" y="${y + (n.filter ? 34 : 20)}" text-anchor="middle">${n.sub}</text>
      <circle class="lamp" cx="${n.x + n.w - 10}" cy="${y - 30}" r="4" fill="#1d241f"/></g>`;
  });
  outs.forEach((o, i) => {
    s += `<g class="node" style="--t:${(dur * 0.92).toFixed(2)}s"><circle class="lamp" cx="997" cy="${o.y}" r="9" fill="#1d241f"/><circle cx="997" cy="${o.y}" r="13" fill="none" stroke="#2c352e"/>
      <text class="svg-silk" x="1018" y="${o.y - 2}">${o.id}</text><text x="1018" y="${o.y + 13}" style="font:700 12px var(--display);letter-spacing:.06em;fill:var(--silk-2)">${o.label}</text></g>`;
  });
  s += `<rect class="packet" x="-7" y="-5" width="14" height="10" rx="2"><animateMotion id="pk" dur="${dur}s" begin="indefinite" repeatCount="indefinite" path="M60 ${y}H930V${y}H990"/></rect>`;
  $('#schem').innerHTML = s + '</svg>';
}
schematic();
whenOn($('#path'), () => { const a = $('#pk'); if (a && a.beginElement) a.beginElement(); });

/* ---------- product chips: decorative traces between them ---------- */
function partTraces() {
  const g = $('#partsGrid'); if (!g) return;
  $$('svg.ptr', g).forEach(x => x.remove());
  const gr = g.getBoundingClientRect(), cs = $$('.part', g).map(c => { const r = c.getBoundingClientRect(); return { x: r.left - gr.left, y: r.top - gr.top, w: r.width, h: r.height }; });
  if (cs.length < 4 || cs[1].x === cs[0].x) return;
  const mid = (a, b) => (a + b) / 2;
  const d = [
    `M${cs[0].x + cs[0].w} ${cs[0].y + cs[0].h * .5}H${cs[1].x}`,
    `M${cs[2].x + cs[2].w} ${cs[2].y + cs[2].h * .5}H${cs[3].x}`,
    `M${cs[0].x + cs[0].w * .3} ${cs[0].y + cs[0].h + 8}V${cs[2].y - 8}`,
    `M${cs[1].x + cs[1].w * .7} ${cs[1].y + cs[1].h + 8}V${cs[3].y - 8}`,
    `M${mid(cs[0].x + cs[0].w, cs[1].x)} ${cs[0].y + cs[0].h * .5}V${mid(cs[0].y + cs[0].h, cs[2].y)}H${cs[0].x + cs[0].w * .3}`
  ];
  g.insertAdjacentHTML('afterbegin', `<svg class="ptr" aria-hidden="true">${d.map(p => `<path class="tr" d="${p}"/>`).join('')}${d.map((p, i) => `<path class="cur" style="animation-delay:${-i * .4}s" d="${p}"/>`).join('')}</svg>`);
}
whenOn($('#parts'), () => { partTraces(); $('#partsGrid').classList.add('powered'); });
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if ($('#parts').classList.contains('on')) partTraces(); if (state.metrics) lossChart(false); }, 200); });

/* ---------- bench test: LED bar-graph meters + training trace ---------- */
function meters() {
  const m = state.metrics; if (!m || m.forecast_test_mae_kwh == null) return;
  const rows = [['LSTM', 'VoltSense', m.forecast_test_mae_kwh, true], ['Same hour last week', 'baseline', m.weekly_naive_mae_kwh],
    ['Same hour yesterday', 'baseline', m.seasonal_naive_mae_kwh], ['Last value repeated', 'baseline', m.persistence_mae_kwh]].filter(r => r[2] != null);
  const max = Math.max(...rows.map(r => r[2]));
  $('#meters').innerHTML = rows.map(([n, k, v, best]) => `<div class="meter ${best ? 'best' : ''}"><div class="name">${n}<small>${k}</small></div>
    <div class="bargraph" data-lit="${Math.round(v / max * 24)}">${'<i></i>'.repeat(24)}</div><div class="seg ${best ? 'green' : 'amber'}" data-v="${v.toFixed(3)}"></div></div>`).join('');
  $$('#meters .seg').forEach(el => seg(el, '     ', { boot: false, width: 5 }));
  $('#benchNote').textContent = `The LSTM's error is ${m.improvement_vs_seasonal_naive_pct}% lower than simply repeating yesterday. RMSE ${m.forecast_test_rmse_kwh.toFixed(3)} kWh.`;
  whenOn($('#bench'), async () => {
    $$('#meters .meter').forEach(async (row, r) => {
      await sleep(RM ? 0 : r * 220);
      const cells = $$('.bargraph i', row), lit = +$('.bargraph', row).dataset.lit;
      for (let i = 0; i < lit; i++) { cells[i].classList.add('lit'); if (!RM) await sleep(28); }
      const sg = $('.seg', row); seg(sg, sg.dataset.v, { width: 5 });
    });
  });
}
function lossChart(anim = true) {
  const h = state.metrics && state.metrics.training_history; if (!h) return;
  VS.animate = anim;
  const va = h.map(e => e.val_loss), best = va.indexOf(Math.min(...va));
  lines($('#loss'), [{ vals: h.map(e => e.train_loss), cls: 's1', name: 'Training' }, { vals: va, cls: 's2', name: 'Validation', dashed: true }],
    { xLabel: (i, full) => full ? 'Epoch ' + h[i].epoch : h[i].epoch, every: 5, hiIndex: best, hiSeries: 1, hiLabel: `BEST · EPOCH ${h[best].epoch}` });
  VS.animate = true;
}

/* ---------- FAQ (application notes) ---------- */
$$('.notes details').forEach(d => d.querySelector('summary').addEventListener('click', e => {
  e.preventDefault();
  if (d.open) { d.classList.remove('opened'); setTimeout(() => { d.open = false; }, RM ? 0 : 380); }
  else { d.open = true; requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('opened'))); }
}));

/* ---------- data ---------- */
power();
fetch('/api/model-card').then(r => r.json()).then(c => {
  state.card = c;
  const m = c.metrics || {};
  if (m.rows) $('#heroHours').textContent = N(m.rows);
  if (m.test_windows) $('#benchWin').textContent = N(m.test_windows);
  if (hero.classList.contains('powered')) readouts(true);
  whenOn($('#bench'), () => {
    seg($('#sp1'), String(c.lookback_hours ?? 48)); seg($('#sp2'), String(c.forecast_horizon_hours ?? 24));
    seg($('#sp3'), m.forecast_test_rmse_kwh != null ? m.forecast_test_rmse_kwh.toFixed(3) : '----'); seg($('#sp4'), m.rows ? String(m.rows) : '-----');
  });
  const rows = [
    ['Training data', 'UCI #235', 'One household, Sceaux, France, Dec 2006 – Nov 2010. CC BY 4.0.'],
    ['Training hours', N(m.rows), 'Minute readings integrated to hourly kWh; chronological 70 / 15 / 15 split.'],
    ['Forecast model', c.forecast_model, `${c.lookback_hours} h lookback → ${c.forecast_horizon_hours} h horizon; 4 inputs (usage, hour sin/cos, weekday).`],
    ['Test MAE', m.forecast_test_mae_kwh != null ? m.forecast_test_mae_kwh.toFixed(3) + ' kWh/h' : '—', `${N(m.test_windows)} unseen windows. Same-as-yesterday baseline: ${m.seasonal_naive_mae_kwh != null ? m.seasonal_naive_mae_kwh.toFixed(3) : '—'}.`],
    ['Test RMSE', m.forecast_test_rmse_kwh != null ? m.forecast_test_rmse_kwh.toFixed(3) + ' kWh/h' : '—', 'Point forecast; uncertainty intervals are not calibrated.'],
    ['Anomaly model', c.anomaly_model, '24-hour windows, scored once per complete calendar day.'],
    ['Anomaly threshold', c.anomaly_threshold != null ? c.anomaly_threshold.toFixed(3) : '—', '99th percentile of validation reconstruction error. No labelled ground truth.'],
    ['Max upload', '10 MB', 'At least 72 hourly readings; the last 48 hours must be continuous.']
  ];
  $('#dsBody').innerHTML = rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('');
}).catch(() => {});
fetch('/api/metrics').then(r => r.json()).then(m => { state.metrics = m; meters(); whenOn($('#bench'), () => lossChart(true)); }).catch(() => {});
fetch('/health').then(r => r.json()).then(h => {
  $('#status').textContent = `REV 2.0 · © 2026 VoltSense AI · ${h.models_loaded ? (h.synthetic_fixture ? 'Development model (synthetic data)' : 'Models online · trained on real UCI household data') : 'Models offline'}`;
}).catch(() => { $('#status').textContent = 'REV 2.0 · © 2026 VoltSense AI · API offline'; });
})();
