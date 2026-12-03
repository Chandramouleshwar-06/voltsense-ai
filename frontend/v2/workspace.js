/* VoltSense AI v2 — Pro workspace. Shows the latest analysis and history.
   The demo game / CSV analysis runs in the pop-out window (/demo) and reports back over BroadcastChannel. */
(() => {
'use strict';
const { $, $$, RM, N, esc, parseD, hr, dlong, api, toast, seg, usageChart, anomalyChart } = VS;
const st = { result: null, card: null };

api('/api/auth/me').then(u => { $('#who').textContent = u.email; $('#hello').textContent = `Welcome back, ${u.name.split(' ')[0]}`; }).catch(() => {});
$('#logout').addEventListener('click', async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/v2'; });

/* Pop-out demo window */
function openDemo(mode) {
  const url = '/v2/demo' + (mode === 'upload' ? '?mode=upload' : '');
  const w = Math.min(1280, screen.availWidth - 60), h = Math.min(880, screen.availHeight - 60);
  const win = window.open(url, 'voltsense-demo', `popup=yes,width=${w},height=${h},left=${(screen.availWidth - w) / 2 | 0},top=${(screen.availHeight - h) / 2 | 0}`);
  if (!win) location.href = url; else win.focus();
}
$$('[data-open]').forEach(b => b.addEventListener('click', () => openDemo(b.dataset.open)));

async function receive(id) {
  try {
    render(await api(`/api/history/${id}/result`));
    loadHistory();
    toast('New result from the demo window');
    $$('.ro').forEach((m, i) => setTimeout(() => { m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash'); }, i * 100));
  } catch (e) { toast(e.message, true); }
}
if ('BroadcastChannel' in window) new BroadcastChannel('voltsense').onmessage = e => { if (e.data && e.data.type === 'analysis') receive(e.data.upload_id); };
addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.type === 'analysis' && !('BroadcastChannel' in window)) receive(e.data.upload_id);
  if (e.data.type === 'show') { window.focus(); if (e.data.upload_id && (!st.result || st.result.upload_id !== e.data.upload_id)) receive(e.data.upload_id); scrollTo({ top: 0, behavior: RM ? 'auto' : 'smooth' }); }
});

function render(d) {
  st.result = d;
  $('#blank').hidden = true; $('#dash').hidden = false;
  const s = d.data_summary || {}, fc = d.forecast || [], b = d.bill_estimate || {};
  $('#dataset').textContent = d.filename || 'Upload';
  if (s.start) $('#period').textContent = `${N(s.hours)} hours of readings · ${dlong(s.start)} – ${dlong(s.end)}`;
  const vals = fc.map(p => p.consumption_kwh), pk = vals.indexOf(Math.max(...vals)), ph = fc.length ? parseD(fc[pk].timestamp).getHours() : 0;
  seg($('#r1'), N(d.forecast_total_kwh, 1), { width: 5 });
  seg($('#r2'), `${String(ph).padStart(2, '0')}.00`, { width: 5 });
  $('#r2n').textContent = `${hr(ph)} · about ${N(vals[pk] || 0, 2)} kWh in that hour`;
  seg($('#r3'), N(b.estimated_total, 0).replace(/,/g, ''), { width: 5 });
  $('#r3n').textContent = `₹ for the next 24 hours at ₹${N(b.rate_per_kwh, 2)}/kWh`;
  charts();
  $$('.hrow').forEach(r => r.classList.toggle('cur', +r.dataset.id === d.upload_id));
}
function charts() {
  const d = st.result; if (!d) return;
  usageChart($('#usage'), d, 96);
  const items = d.anomalies || [], flagged = items.filter(a => a.is_anomaly_candidate);
  anomalyChart($('#anom'), items, st.card && st.card.anomaly_threshold);
  $('#anNote').textContent = flagged.length
    ? `${flagged.length} of ${items.length} days look unusual: ${flagged.slice(0, 3).map(a => parseD(a.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })).join(', ')}.`
    : `All ${items.length} days fit the household's usual pattern.`;
}
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { VS.animate = false; charts(); VS.animate = true; }, 200); });

async function loadHistory() {
  const rows = await api('/api/history');
  const el = $('#hist');
  if (!rows.length) { el.innerHTML = '<div class="empty">No analyses yet</div>'; return rows; }
  el.innerHTML = rows.slice(0, 8).map(x => `<button class="hrow ${st.result && st.result.upload_id === x.id ? 'cur' : ''}" data-id="${x.id}"><strong>${esc(x.name)}</strong><span>${N(x.rows)} h</span>
    <span>${new Date(x.created_at.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span><span>Load →</span></button>`).join('');
  $$('.hrow', el).forEach(b => b.addEventListener('click', async () => {
    try { render(await api(`/api/history/${b.dataset.id}/result`)); scrollTo({ top: 0, behavior: RM ? 'auto' : 'smooth' }); } catch (e) { toast(e.message, true); }
  }));
  return rows;
}

(async () => {
  st.card = await fetch('/api/model-card').then(r => r.json()).catch(() => null);
  const rows = await loadHistory().catch(() => []);
  const want = +new URLSearchParams(location.search).get('show') || (rows[0] && rows[0].id);
  if (want) { try { render(await api(`/api/history/${want}/result`)); history.replaceState(null, '', '/v2/app'); return; } catch { /* show empty state */ } }
  $('#blank').hidden = false; seg($('#noSig'), 'rEAdy');
})();
})();
