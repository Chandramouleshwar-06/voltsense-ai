/* VoltSense AI — Pro workspace. Shows the latest analysis, the dataset library and history.
   Analyses are run in the pop-out bench (/demo), which reports back over BroadcastChannel. */
(() => {
'use strict';
const { $, $$, RM, N, esc, parseD, hr, dt, dtt, dlong, api, toast, seg, usageChart, ledColumns, anomalyChart, lines, bars, heat } = VS;
const st = { result: null, card: null, range: 96, datasets: [] };

/* ---------- account ---------- */
api('/api/auth/me').then(u => {
  $('#who').textContent = u.email;
  $('#hello').textContent = `Welcome back, ${u.name.split(' ')[0]}`;
}).catch(() => {});
$('#logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  location.href = '/';
});

/* ---------- the pop-out bench ---------- */
let benchWin = null;
function openBench(dataset, mode) {
  const q = dataset ? '?dataset=' + encodeURIComponent(dataset) : mode === 'upload' ? '?mode=upload' : '';
  const url = '/demo' + q;
  const w = Math.min(1320, screen.availWidth - 60), h = Math.min(900, screen.availHeight - 60);
  benchWin = window.open(url, 'voltsense-bench', `popup=yes,width=${w},height=${h},left=${(screen.availWidth - w) / 2 | 0},top=${(screen.availHeight - h) / 2 | 0}`);
  if (!benchWin) location.href = url; // pop-ups blocked: open the bench in this tab instead
  else benchWin.focus();
}
$$('[data-open]').forEach(b => b.addEventListener('click', () => openBench(null, b.dataset.open)));

async function receive(uploadId) {
  try {
    const d = await api(`/api/history/${uploadId}/result`);
    render(d);
    loadHistory();
    toast(`New result from the demo window: ${d.filename}`);
    $$('.module').forEach((m, i) => setTimeout(() => { m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash'); }, i * 90));
  } catch (e) { toast(e.message, true); }
}
if ('BroadcastChannel' in window) new BroadcastChannel('voltsense').onmessage = e => { if (e.data && e.data.type === 'analysis') receive(e.data.upload_id); };
addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.type === 'analysis' && !('BroadcastChannel' in window)) receive(e.data.upload_id);
  if (e.data.type === 'show') { window.focus(); if (e.data.upload_id && (!st.result || st.result.upload_id !== e.data.upload_id)) receive(e.data.upload_id); scrollTo({ top: 0, behavior: RM ? 'auto' : 'smooth' }); }
});

/* ---------- render an analysis ---------- */
function render(d, quiet = false) {
  st.result = d;
  VS.animate = !quiet;
  $('#blank').hidden = true; $('#dash').hidden = false;
  const s = d.data_summary || {}, I = d.insights, b = d.bill_estimate || {};
  $('#dataset').innerHTML = `DATASET · <b>${esc(d.filename || 'upload')}</b>`;
  if (s.start) $('#period').textContent = `${N(s.hours)} hourly readings · ${dlong(s.start)} – ${dlong(s.end)}${s.missing_after_resample ? ` · ${N(s.missing_after_resample)} hours missing` : ''}`;
  const boot = !quiet;
  seg($('#m1'), N(s.total_kwh, 1).replace(/,/g, ''), { width: 6, boot });
  seg($('#m2'), N(s.mean_hourly_kwh, 3), { width: 6, boot });
  seg($('#m3'), N(s.peak_hourly_kwh, 3), { width: 6, boot });
  seg($('#m4'), N(d.forecast_total_kwh, 2), { width: 6, boot });
  seg($('#m5'), N(b.estimated_total, 1).replace(/,/g, ''), { width: 6, boot });
  $('#m5u').textContent = `₹ next 24 h · ₹${N(b.rate_per_kwh, 2)}/kWh`;
  charts();
  $$('.hrow').forEach(r => r.classList.toggle('cur', +r.dataset.id === d.upload_id));
  VS.animate = true;
}

function charts() {
  const d = st.result; if (!d) return;
  const I = d.insights, fc = d.forecast || [];
  usageChart($('#usage'), d, st.range);
  // forecast LED array
  const vals = fc.map(p => p.consumption_kwh), hours = fc.map(p => parseD(p.timestamp).getHours());
  const pk = vals.indexOf(Math.max(...vals));
  ledColumns($('#cols'), vals, { labels: hours.map((h, i) => i % 6 === 0 ? hr(h) : ''), tips: vals.map((v, i) => `<div>${hr(hours[i])}</div><b>${N(v, 3)} kWh</b>`), hi: pk });
  $('#fcNote').textContent = vals.length ? `Peak at ${hr(hours[pk])} (${N(vals[pk], 2)} kWh)` + (I && I.forecast && I.forecast.vs_typical_pct != null ? `, ${Math.abs(I.forecast.vs_typical_pct)}% ${I.forecast.vs_typical_pct >= 0 ? 'above' : 'below'} a typical day.` : '.') : '—';
  // anomaly screen
  const items = d.anomalies || [], flagged = items.filter(a => a.is_anomaly_candidate);
  anomalyChart($('#anom'), items, st.card && st.card.anomaly_threshold);
  $('#apills').innerHTML = `<span class="pill"><b>${items.length}</b> days screened</span><span class="pill ${flagged.length ? 'crit' : ''}">${flagged.length ? '⚠' : '✓'} <b>${flagged.length}</b> flagged</span>`;
  const pick = [...flagged].sort((a, b) => b.score - a.score).slice(0, 5);
  items.slice().reverse().forEach(a => { if (pick.length < 5 && !pick.includes(a)) pick.push(a); });
  $('#alist').innerHTML = pick.map(a => `<div class="arow ${a.is_anomaly_candidate ? 'crit' : ''}"><span class="led ${a.is_anomaly_candidate ? 'red' : 'green'} on"></span><div><b>${parseD(a.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>${a.is_anomaly_candidate ? 'Review' : 'Normal'} · ${N(a.score, 3)}</small></div></div>`).join('');
  // patterns
  if (I) {
    lines($('#profile'), [{ vals: I.hourly_profile, cls: 's1', name: 'Average kWh' }], { xLabel: (i, full) => full ? hr(i) : hr(i).replace(' ', ''), every: 6, hiIndex: I.busiest_hour, hiLabel: 'PEAK ' + hr(I.busiest_hour) });
    $('#rhythm').textContent = `Usage peaks around ${hr(I.busiest_hour)} and bottoms out near ${hr(I.quietest_hour)}. Always-on base load: ${N(I.base_load, 2)} kWh/h.`;
    const dl = I.daily.slice(-21), bi = dl.findIndex(x => I.busiest_day && x.date === I.busiest_day.date);
    bars($('#days'), dl.map(x => x.kwh), { labels: dl.map(x => dt(x.date)), hi: bi, every: 7 });
    $('#daily').textContent = `About ${N(I.avg_daily_kwh, 1)} kWh a day.` + (I.trend_7d_pct != null ? ` Last 7 days: ${I.trend_7d_pct > 0 ? '+' : ''}${I.trend_7d_pct}% vs the week before.` : '');
    const mx = Math.max(...I.top_peaks.map(x => x.kwh));
    $('#peaks').innerHTML = I.top_peaks.map((x, i) => `<div class="peak"><span class="r">0${i + 1}</span><span>${parseD(x.timestamp).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric' })}</span><span class="bar"><i style="width:${x.kwh / mx * 100}%;animation-delay:${i * 80}ms"></i></span><b>${N(x.kwh, 2)}</b></div>`).join('');
    $('#tips').innerHTML = `<li>${I.evening_share_pct}% of energy is used 6–10 PM.</li><li>Cutting evening use 10% saves about ₹${N(I.forecast.saving_if_evening_cut_10pct)} a month.</li>`;
    heat($('#heat'), I.heatmap);
  }
}

$$('.segsw button').forEach(b => b.addEventListener('click', () => {
  $$('.segsw button').forEach(x => x.classList.toggle('on', x === b));
  st.range = +b.dataset.r;
  usageChart($('#usage'), st.result, st.range);
}));
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (st.result) { VS.animate = false; charts(); VS.animate = true; } }, 200); });

/* ---------- dataset library ---------- */
async function loadDatasets() {
  st.datasets = await api('/api/datasets');
  $('#dsets').innerHTML = st.datasets.map((d, i) => `<article class="pcb dset"><span class="silk">J3.${i + 1} · ${esc(d.format)}</span><h4>${esc(d.name)}</h4>
    <div class="meta"><span class="pill">${dt(d.start.slice(0, 10))} – ${dt(d.end.slice(0, 10))}</span><span class="pill"><b>${N(d.hours)}</b> h</span></div>
    <p>${esc(d.description)}</p>
    <div class="acts"><button class="btn btn-gold btn-sm" data-run="${esc(d.id)}">${d.format.startsWith('hourly') ? 'Play this month' : 'Analyse it'}</button><a class="btn btn-line btn-sm" href="/api/datasets/${encodeURIComponent(d.id)}.csv" download>CSV</a></div></article>`).join('');
  $$('[data-run]').forEach(b => b.addEventListener('click', () => openBench(b.dataset.run)));
}

/* ---------- history ---------- */
async function loadHistory() {
  const rows = await api('/api/history');
  const el = $('#hist');
  if (!rows.length) { el.innerHTML = '<div class="empty">No analyses yet</div>'; return rows; }
  el.innerHTML = '<div class="hrow hhead"><span>Dataset</span><span>Hours</span><span>Analysed</span><span></span></div>' + rows.slice(0, 12).map(x =>
    `<button class="hrow ${st.result && st.result.upload_id === x.id ? 'cur' : ''}" data-id="${x.id}"><strong>${esc(x.name)}</strong><span>${N(x.rows)}</span>
     <span>${new Date(x.created_at.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span><span class="go">LOAD →</span></button>`).join('');
  $$('button.hrow', el).forEach(b => b.addEventListener('click', async () => {
    try { render(await api(`/api/history/${b.dataset.id}/result`)); scrollTo({ top: 0, behavior: RM ? 'auto' : 'smooth' }); } catch (e) { toast(e.message, true); }
  }));
  return rows;
}

/* ---------- side nav scrollspy ---------- */
const navLinks = $$('.side nav a');
const spy = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-30% 0px -60% 0px' });
navLinks.forEach(a => { const t = $(a.getAttribute('href')); if (t) spy.observe(t); });

/* ---------- boot ---------- */
(async () => {
  st.card = await fetch('/api/model-card').then(r => r.json()).catch(() => null);
  loadDatasets().catch(() => {});
  const rows = await loadHistory().catch(() => []);
  const want = +new URLSearchParams(location.search).get('show') || (rows[0] && rows[0].id);
  if (want) {
    try { render(await api(`/api/history/${want}/result`)); history.replaceState(null, '', '/app'); return; } catch { /* fall through to empty state */ }
  }
  $('#blank').hidden = false;
  seg($('#noSig'), 'rEAdy');
})();
})();
