/* VoltSense AI — pop-out analysis bench (/demo). Load a CSV or a real dataset, run both models,
   watch the pipeline, see the results, and hand them to the workspace. */
(() => {
'use strict';
const { $, $$, RM, N, esc, parseD, hr, api, toast, seg, sleep, usageChart, anomalyChart } = VS;
const st = { file: null, datasetId: null, result: null, card: null, busy: false };
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('voltsense') : null;

/* ---------- window chrome ---------- */
if (window.opener) $('#closeBtn').hidden = false;
$('#closeBtn').addEventListener('click', () => window.close());
function toWorkspace() {
  if (window.opener && !window.opener.closed) { try { window.opener.focus(); return; } catch { /* fall through */ } }
  location.href = '/v1/app';
}
$('#toWorkspace').addEventListener('click', toWorkspace);
$('#open').addEventListener('click', toWorkspace);
function status(txt, led = 'amber', blink = false) {
  $('#statusTxt').textContent = txt;
  $('#statusLed').className = `led ${led} on${blink ? ' blink' : ''}`;
}

/* ---------- pipeline diagram ---------- */
const STAGES = [['UPLOAD', 'J1'], ['RESAMPLE', 'F1'], ['LSTM', 'U2'], ['AUTOENC', 'U3'], ['INSIGHTS', 'D1']];
function drawPipe() {
  const W = 760, H = 150, y = 75, bw = 118, gap = (W - bw * STAGES.length) / (STAGES.length - 1);
  let tr = '', s = '';
  STAGES.forEach(([name, ref], i) => {
    const x = i * (bw + gap);
    if (i) tr += `M${x - gap} ${y}H${x}`;
    s += `<g class="stage" id="stg${i}"><text class="svg-silk" x="${x}" y="${y - 40}">${ref}</text><rect x="${x}" y="${y - 30}" width="${bw}" height="60" rx="5"/>
      <text x="${x + bw / 2}" y="${y + 6}" text-anchor="middle" style="font:700 14px var(--display);letter-spacing:.08em">${name}</text><circle class="lamp" cx="${x + bw - 10}" cy="${y - 20}" r="4"/></g>`;
  });
  $('#stages').innerHTML = `<svg viewBox="0 -10 ${W} ${H}" role="img" aria-label="Analysis pipeline"><path class="tr" d="${tr}"/><path class="cur" d="${tr}"/>${s}
    <rect class="packet" id="pkt" x="-7" y="-5" width="14" height="10" rx="2" fill="#fff3e0" opacity="0" style="filter:drop-shadow(0 0 6px var(--copper-hi))"/></svg>`;
}
drawPipe();
seg($('#stateSeg'), 'IdLE', { boot: false });
function stage(i, cls) { const g = $('#stg' + i); if (g) g.setAttribute('class', 'stage ' + (cls || '')); }
function packetTo(i) {
  const g = $('#stg' + i + ' rect'), p = $('#pkt');
  if (!g || !p) return;
  p.setAttribute('opacity', '1');
  p.style.transition = RM ? 'none' : 'transform .35s cubic-bezier(.2,.8,.2,1)';
  p.style.transform = `translate(${+g.getAttribute('x') + 59}px,75px)`;
}

/* ---------- input ---------- */
const rate = $('#rate');
rate.value = localStorage.getItem('voltsense_rate') || '6.00';
rate.addEventListener('change', () => { const v = +rate.value; if (v > 0 && v <= 100) localStorage.setItem('voltsense_rate', String(v)); else toast('Tariff must be between 0 and 100.', true); });
function pick(file, datasetId = null) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.csv')) { toast('Please choose a CSV file.', true); return; }
  if (file.size > 10 * 1024 * 1024) { toast('File exceeds the 10 MB limit.', true); return; }
  st.file = file; st.datasetId = datasetId;
  const d = datasetId && (st.datasets || []).find(x => x.id === datasetId);
  $('#metaTxt').textContent = d ? d.description : 'Your own CSV. VoltSense will validate it, resample it to hourly energy and report any gaps it finds.';
  $('#metaPills').innerHTML = d ? `<span class="pill">${VS.dt(d.start.slice(0, 10))} – ${VS.dt(d.end.slice(0, 10))}</span><span class="pill"><b>${N(d.hours)}</b> hours</span><span class="pill"><b>${N(d.total_kwh, 0)}</b> kWh</span><span class="pill">Held-out data</span>`
    : `<span class="pill"><b>${(file.size / 1024).toFixed(0)}</b> KB</span><span class="pill">Uploaded file</span>`;
  $('#pickedName').textContent = `${file.name} · ${(file.size / 1024).toFixed(0)} KB`;
  $('#picked').hidden = false; $('#run').disabled = false;
  $$('.choice').forEach(c => c.classList.toggle('sel', c.dataset.id === datasetId));
  status('Ready', 'green'); seg($('#stateSeg'), 'rEAdy');
  $('#stageTxt').textContent = 'Input connected. Press Run.';
}
$('#unpick').addEventListener('click', () => {
  st.file = null; st.datasetId = null; $('#picked').hidden = true; $('#run').disabled = true; $('#file').value = '';
  $$('.choice').forEach(c => c.classList.remove('sel')); status('Idle');
  $('#metaTxt').textContent = 'No input connected. Drop a CSV or choose a dataset on the left.'; $('#metaPills').innerHTML = ''; seg($('#stateSeg'), 'IdLE', { boot: false });
});
const drop = $('#drop'), fi = $('#file');
drop.addEventListener('click', () => fi.click());
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
fi.addEventListener('change', () => pick(fi.files[0]));
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', e => pick(e.dataTransfer.files[0]));

async function pickDataset(id) {
  const d = (st.datasets || []).find(x => x.id === id); if (!d) return;
  try {
    status('Loading dataset', 'amber', true);
    const blob = await fetch(`/api/datasets/${encodeURIComponent(id)}.csv`).then(r => { if (!r.ok) throw new Error('Dataset unavailable'); return r.blob(); });
    pick(new File([blob], d.file, { type: 'text/csv' }), id);
  } catch (e) { toast(e.message, true); status('Idle'); }
}
async function loadDatasets() {
  st.datasets = await api('/api/datasets');
  $('#choices').innerHTML = st.datasets.map(d => `<button class="choice" data-id="${esc(d.id)}"><b>${esc(d.name)}</b><small>${N(d.hours)} h · ${esc(d.format)}</small></button>`).join('');
  $$('.choice').forEach(c => c.addEventListener('click', () => pickDataset(c.dataset.id)));
  const want = new URLSearchParams(location.search).get('dataset');
  if (want) pickDataset(want);
}

/* ---------- run ---------- */
async function run() {
  if (!st.file || st.busy) return;
  st.busy = true;
  const btn = $('#run'); btn.classList.add('busy'); btn.disabled = true;
  $('#results').hidden = true; $('#results').classList.remove('reveal');
  STAGES.forEach((_, i) => stage(i));
  $('#pipe').classList.remove('done'); $('#pipe').classList.add('running');
  status('Running', 'amber', true); seg($('#stateSeg'), ' run'); $('#latency').textContent = '';
  const fd = new FormData(); fd.append('file', st.file); fd.append('rate_per_kwh', rate.value || '6');
  let done = false, failed = false, result = null;
  const req = api('/api/analyze', { method: 'POST', body: fd }).then(r => { result = r; }).catch(e => { failed = e; }).finally(() => { done = true; });
  const msgs = ['Uploading readings…', 'Validating and resampling to hourly…', 'LSTM reading the last 48 hours…', 'Autoencoder rebuilding each day…', 'Building insights…'];
  for (let i = 0; i < STAGES.length; i++) {
    stage(i, 'run'); packetTo(i); $('#stageTxt').textContent = msgs[i];
    await sleep(RM ? 0 : 380);
    if (i === 2) while (!done) await sleep(50); // hold at the model stage until the server answers
    if (failed) { stage(i, ''); break; }
    stage(i, 'done');
  }
  await req;
  $('#pipe').classList.remove('running');
  btn.classList.remove('busy'); btn.disabled = false; st.busy = false;
  if (failed) {
    status('Error', 'red'); seg($('#stateSeg'), ' Err'); $('#stageTxt').textContent = failed.message;
    toast(failed.message, true);
    return;
  }
  $('#pipe').classList.add('done');
  status('Complete', 'green'); seg($('#stateSeg'), 'donE');
  $('#stageTxt').textContent = `Analysed ${N(result.data_summary.hours)} hourly readings`;
  $('#latency').textContent = `Model inference ${N(result.latency_ms, 1)} ms`;
  show(result);
  if (chan) chan.postMessage({ type: 'analysis', upload_id: result.upload_id });
  else if (window.opener) window.opener.postMessage({ type: 'analysis', upload_id: result.upload_id }, location.origin);
}
$('#run').addEventListener('click', run);
$('#again').addEventListener('click', () => { $('#results').hidden = true; scrollTo({ top: 0, behavior: RM ? 'auto' : 'smooth' }); $('#drop').focus(); });

/* ---------- results ---------- */
function show(d) {
  st.result = d;
  const res = $('#results'); res.hidden = false; void res.offsetWidth; res.classList.add('reveal');
  const fc = d.forecast || [], vals = fc.map(p => p.consumption_kwh), pk = vals.indexOf(Math.max(...vals));
  const ph = fc.length ? parseD(fc[pk].timestamp).getHours() : 0;
  const items = d.anomalies || [], flagged = items.filter(a => a.is_anomaly_candidate);
  seg($('#r1'), N(d.forecast_total_kwh, 2), { width: 6 });
  seg($('#r2'), `${String(ph).padStart(2, '0')}.00`, { width: 6 });
  $('#r2u').textContent = `${hr(ph)} · ${N(vals[pk] || 0, 2)} kWh`;
  seg($('#r3'), N(d.bill_estimate.estimated_total, 1).replace(/,/g, ''), { width: 6 });
  seg($('#r4'), String(flagged.length), { width: 6 });
  $('#r4').className = 'seg ' + (flagged.length ? '' : 'green');
  $('#r4led').className = 'led on ' + (flagged.length ? 'red' : 'green');
  $('#r4u').textContent = `of ${items.length} days screened`;
  $('#apills').innerHTML = `<span class="pill ${flagged.length ? 'crit' : ''}">${flagged.length ? '⚠' : '✓'} <b>${flagged.length}</b> flagged</span>`;
  requestAnimationFrame(() => {
    usageChart($('#usage'), d, 96);
    anomalyChart($('#anom'), items, st.card && st.card.anomaly_threshold);
  });
  const I = d.insights;
  $('#summary').innerHTML = `<b>${esc(d.filename)}</b>: the LSTM expects <b>${N(d.forecast_total_kwh, 1)} kWh</b> over the next 24 hours, peaking around <b>${hr(ph)}</b>. ` +
    (flagged.length ? `${flagged.length} of ${items.length} days look unusual. ` : `All ${items.length} days fit the learned pattern. `) +
    (I ? `Average day: ${N(I.avg_daily_kwh, 1)} kWh.` : '') + ' Sent to your workspace.';
  setTimeout(() => res.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' }), 250);
}
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!st.result) return; VS.animate = false; usageChart($('#usage'), st.result, 96); anomalyChart($('#anom'), st.result.anomalies, st.card && st.card.anomaly_threshold); VS.animate = true; }, 200); });

/* ---------- boot ---------- */
api('/api/auth/me').catch(() => {});
fetch('/api/model-card').then(r => r.json()).then(c => { st.card = c; }).catch(() => {});
loadDatasets().catch(e => toast(e.message, true));
})();
