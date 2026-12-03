/* VoltSense AI — shared core for every page: utilities, 7-segment displays, SVG charts,
   toasts, tooltips and the "power-on" scroll system. Exposes window.VS. No dependencies. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = matchMedia('(pointer: fine)').matches;

/* ---------- formatting ---------- */
const N = (v, d = 0) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parseD = s => new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00' : s);
const hr = h => ((h % 12) || 12) + (h < 12 ? ' AM' : ' PM');
const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dt = s => parseD(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const dtt = s => parseD(s).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dlong = s => parseD(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const uid = (p = 'u') => p + Math.random().toString(36).slice(2, 8);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ease = p => 1 - Math.pow(1 - p, 4);

let animate = true;
function tween(dur, fn, delay = 0) {
  if (RM || !animate) { fn(1); return; }
  const t0 = performance.now() + delay;
  fn(0);
  const step = now => { const p = clamp((now - t0) / dur, 0, 1); fn(ease(p)); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

async function api(url, opt = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...opt });
  if (r.status === 401 && !opt.allow401) { location.href = '/v1/login?next=' + encodeURIComponent(location.pathname + location.search); throw new Error('Signed out'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(Array.isArray(d.detail) ? d.detail.map(e => e.msg).join('; ') : (d.detail || `Request failed (${r.status})`));
  return d;
}

/* ---------- toasts + tooltip ---------- */
function toast(msg, error = false) {
  let stack = $('.toasts');
  if (!stack) { stack = document.createElement('div'); stack.className = 'toasts'; stack.setAttribute('aria-live', 'polite'); document.body.appendChild(stack); }
  const t = document.createElement('div');
  t.className = 'toast' + (error ? ' err' : '');
  t.innerHTML = `<span class="led ${error ? 'red' : 'green'} on"></span><span>${esc(msg)}</span>`;
  stack.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, error ? 5200 : 3600);
}
const tip = document.createElement('div');
tip.className = 'tip'; tip.setAttribute('role', 'status');
document.addEventListener('DOMContentLoaded', () => document.body.appendChild(tip));
function showTip(html, x, y) {
  tip.innerHTML = html; tip.classList.add('show');
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let l = x + 16, t = y - h - 14;
  if (l + w > innerWidth - 8) l = x - w - 16;
  if (t < 8) t = y + 18;
  tip.style.left = l + 'px'; tip.style.top = t + 'px';
}
const hideTip = () => tip.classList.remove('show');
document.addEventListener('pointermove', e => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (t) showTip(t.getAttribute('data-tip'), e.clientX, e.clientY);
  else if (!e.target.closest('.xhair')) hideTip();
}, { passive: true });
addEventListener('scroll', hideTip, { passive: true });

/* ---------- power-on system: elements light up when they scroll into view ---------- */
const powerIO = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  e.target.classList.add('on');
  powerIO.unobserve(e.target);
  e.target.dispatchEvent(new CustomEvent('power'));
}), { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
function power(root = document) { $$('[data-power]', root).forEach(el => powerIO.observe(el)); }
function whenOn(el, fn) { if (!el || el.classList.contains('on') || RM) fn(); else el.addEventListener('power', fn, { once: true }); }

// Cursor-follow glow on panels ("probe light")
document.addEventListener('pointermove', e => {
  const c = e.target.closest && e.target.closest('.pcb, .chip');
  if (!c) return;
  const r = c.getBoundingClientRect();
  c.style.setProperty('--mx', e.clientX - r.left + 'px');
  c.style.setProperty('--my', e.clientY - r.top + 'px');
}, { passive: true });

/* ---------- 7-segment LED display ---------- */
const SEGS = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
  '-': 'g', ' ': '', A: 'abcefg', b: 'cdefg', C: 'adef', c: 'deg', d: 'bcdeg', E: 'adefg', F: 'aefg', G: 'acdef', H: 'bcefg', h: 'cefg',
  I: 'bc', J: 'bcde', L: 'def', n: 'ceg', o: 'cdeg', O: 'abcdef', P: 'abefg', r: 'eg', S: 'afgcd', t: 'defg', U: 'bcdef', u: 'cde', y: 'bcdfg', '_': 'd'
};
const SEG_SHAPES = {
  a: '<rect x="9" y="1" width="24" height="6" rx="2"/>', b: '<rect x="34" y="8" width="6" height="26" rx="2"/>',
  c: '<rect x="34" y="40" width="6" height="26" rx="2"/>', d: '<rect x="9" y="67" width="24" height="6" rx="2"/>',
  e: '<rect x="2" y="40" width="6" height="26" rx="2"/>', f: '<rect x="2" y="8" width="6" height="26" rx="2"/>',
  g: '<rect x="9" y="34" width="24" height="6" rx="2"/>'
};
function segCells(text) {
  const cells = [];
  for (const ch of String(text)) {
    if ((ch === '.' || ch === ',') && cells.length) { if (ch === '.') cells[cells.length - 1].dp = true; continue; }
    cells.push({ ch, dp: false });
  }
  return cells;
}
function segSVG(cells, width) {
  const n = Math.max(width || cells.length, cells.length), pad = n - cells.length;
  let s = `<svg viewBox="0 0 ${n * 50 - 4} 76" aria-hidden="true">`;
  for (let i = 0; i < n; i++) {
    const c = i < pad ? { ch: ' ', dp: false } : cells[i - pad], on = SEGS[c.ch] ?? '';
    s += `<g transform="translate(${i * 50 + 4},0) skewX(-7)">`;
    for (const k of 'abcdefg') s += SEG_SHAPES[k].replace('<rect', `<rect class="sg${on.includes(k) ? ' lit' : ''}"`);
    s += `<circle class="sg${c.dp ? ' lit' : ''}" cx="44" cy="70" r="3.4"/></g>`;
  }
  return s + '</svg>';
}
/** Render `text` on a 7-seg display element. Options: width (cells), boot (flicker before settling). */
function seg(el, text, { width, boot = true } = {}) {
  if (!el) return;
  const final = segCells(text);
  el.setAttribute('aria-label', String(text));
  el.setAttribute('role', 'img');
  if (!boot || RM || !animate) { el.innerHTML = segSVG(final, width); return; }
  const keys = Object.keys(SEGS).filter(k => /[0-9]/.test(k));
  let frame = 0;
  clearInterval(el._boot);
  el._boot = setInterval(() => {
    frame++;
    const settled = Math.floor(frame / 2);
    const cells = final.map((c, i) => i < settled ? c : { ch: keys[(Math.random() * keys.length) | 0], dp: c.dp });
    el.innerHTML = segSVG(cells, width);
    if (settled >= final.length) { clearInterval(el._boot); el.innerHTML = segSVG(final, width); }
  }, 45);
}

/* ---------- chart primitives (SVG; colours come from CSS variables) ---------- */
function niceStep(v) { const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }
function niceScale(v, target = 4) { if (!(v > 0)) return { max: 1, steps: target }; const st = niceStep(v / target), n = Math.ceil(v / st - 1e-9); return { max: st * n, steps: n }; }
const fmtTick = v => v === 0 ? '0' : String(+v.toFixed(3));
const pathOf = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
const grad = (id, v, o = 0.3) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(${v});stop-opacity:${o}"/><stop offset="1" style="stop-color:var(${v});stop-opacity:0"/></linearGradient>`;
const wipe = (id, x, w, h, delay = 0) => `<clipPath id="${id}"><rect data-wipe="${w}" data-delay="${delay}" x="${x}" y="-30" width="${w}" height="${h + 60}"/></clipPath>`;
function runWipes(el) {
  $$('[data-wipe]', el).forEach(r => { const full = +r.dataset.wipe; tween(1500, p => r.setAttribute('width', (full * p).toFixed(1)), +r.dataset.delay * 1000); });
  if (!animate || RM) $$('.grow,.fade', el).forEach(n => { n.style.animation = 'none'; n.style.opacity = 1; n.style.transform = 'none'; });
}
function yAxis(pad, w, h, sc, unit = '') {
  let s = '<g class="ax">';
  for (let i = 0; i <= sc.steps; i++) {
    const v = sc.max * i / sc.steps, y = h - pad.b - (h - pad.t - pad.b) * i / sc.steps;
    s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}"/><text x="${pad.l - 8}" y="${y + 4}" text-anchor="end">${fmtTick(v)}${i === sc.steps ? unit : ''}</text>`;
  }
  return s + '</g>';
}
function crosshair(el, svg, { n, X, pad, w, h, html, yAt }) {
  const cross = $('.cross', svg);
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect();
    const i = clamp(Math.round(((e.clientX - r.left) * w / r.width - pad.l) / ((w - pad.l - pad.r) / Math.max(1, n - 1))), 0, n - 1);
    svg.classList.add('hovering');
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i));
    const dot = $('.hdot', svg);
    if (dot && yAt) { const [yy, cls] = yAt(i); dot.setAttribute('transform', `translate(${X(i)},${yy})`); dot.dataset.s = cls; }
    showTip(html(i), r.left + X(i) * r.width / w, r.top + (yAt ? yAt(i)[0] : pad.t + 20) * r.height / h);
  });
  svg.addEventListener('pointerleave', () => { svg.classList.remove('hovering'); hideTip(); });
}

/** Usage history + LSTM forecast, with "now" divider, peak label and crosshair. */
function usageChart(el, d, range = 96) {
  if (!el || !d) return;
  const hist = (d.history_series || []).slice(-range), fc = d.forecast || [];
  if (!hist.length) return;
  const all = [...hist.map(p => ({ ...p, k: 'a' })), ...fc.map(p => ({ ...p, k: 'f' }))];
  const w = el.clientWidth, h = el.clientHeight, pad = { l: 46, r: 14, t: 28, b: 30 };
  const sc = niceScale(Math.max(...all.map(p => p.consumption_kwh)) * 1.04);
  const X = i => pad.l + i * (w - pad.l - pad.r) / (all.length - 1), Y = v => h - pad.b - v / sc.max * (h - pad.t - pad.b);
  const li = hist.length - 1, hp = hist.map((p, i) => [X(i), Y(p.consumption_kwh)]);
  const fp = [hp[li], ...fc.map((p, i) => [X(li + 1 + i), Y(p.consumption_kwh)])];
  const g = uid('g'), c1 = uid('c'), c2 = uid('c'), nowX = X(li);
  const pk = fc.length ? fc.reduce((b, p, i) => p.consumption_kwh > fc[b].consumption_kwh ? i : b, 0) : -1;
  let xl = '', last = -99;
  all.forEach((p, i) => { const hh = parseD(p.timestamp).getHours(); if ((hh === 0 || (range <= 48 && hh === 12)) && X(i) - last > 54) { last = X(i); xl += `<text x="${X(i)}" y="${h - 8}" text-anchor="middle">${hh === 0 ? dt(p.timestamp) : '12 PM'}</text>`; } });
  el.innerHTML = `<svg class="xhair" viewBox="0 0 ${w} ${h}" role="img" aria-label="Hourly consumption and 24-hour forecast">
   <defs>${grad(g, '--s1', .28)}${wipe(c1, 0, nowX + 2, h, .1)}${wipe(c2, nowX - 2, w - nowX + 4, h, 1.2)}</defs>
   <rect class="zone fade" x="${nowX}" y="${pad.t - 12}" width="${w - pad.r - nowX}" height="${h - pad.t - pad.b + 12}"/>
   ${yAxis(pad, w, h, sc, ' kWh')}<g class="ax">${xl}</g>
   <g clip-path="url(#${c1})"><path d="${pathOf(hp)}L${hp[li][0]} ${h - pad.b}L${hp[0][0]} ${h - pad.b}Z" fill="url(#${g})"/><path class="ln s1" d="${pathOf(hp)}"/></g>
   <g clip-path="url(#${c2})"><path class="ln s2 dash" d="${pathOf(fp)}"/>
   ${pk >= 0 ? `<g class="fade"><circle cx="${fp[pk + 1][0]}" cy="${fp[pk + 1][1]}" r="5" class="pt s2"/><text class="lbl" x="${clamp(fp[pk + 1][0], 40, w - 40)}" y="${fp[pk + 1][1] - 12}" text-anchor="middle">Peak ${N(fc[pk].consumption_kwh, 2)}</text></g>` : ''}</g>
   <line class="nowl" x1="${nowX}" x2="${nowX}" y1="${pad.t - 12}" y2="${h - pad.b}"/>
   <text class="lbl" x="${nowX - 6}" y="${pad.t - 16}" text-anchor="end">NOW</text><text class="lbl s2t" x="${nowX + 8}" y="${pad.t - 16}">FORECAST →</text>
   <line class="cross" y1="${pad.t}" y2="${h - pad.b}"/><g class="hdot"><circle r="7"/><circle r="4"/></g>
   <rect class="hit" x="${pad.l}" y="0" width="${w - pad.l - pad.r}" height="${h}"/></svg>`;
  runWipes(el);
  crosshair(el, $('svg', el), {
    n: all.length, X, pad, w, h,
    yAt: i => [Y(all[i].consumption_kwh), all[i].k === 'f' ? 's2' : 's1'],
    html: i => { const p = all[i], f = p.k === 'f'; return `<div><i class="k ${f ? 's2' : 's1'}"></i>${f ? 'LSTM forecast' : 'Actual usage'}</div><b>${N(p.consumption_kwh, 3)} kWh</b><div>${dtt(p.timestamp)}</div>`; }
  });
}

/** Segmented LED columns (e.g. the 24 forecast hours). */
function ledColumns(el, vals, { labels = [], tips = [], hi = -1, segments = 14, cls = 's2' } = {}) {
  if (!el || !vals || !vals.length) return;
  const w = el.clientWidth, h = el.clientHeight, padB = 20, padT = 18, max = Math.max(...vals) || 1;
  const gap = 3, bw = (w - gap * (vals.length - 1)) / vals.length, sh = (h - padB - padT) / segments;
  let s = '';
  vals.forEach((v, i) => {
    const x = i * (bw + gap), lit = Math.max(1, Math.round(v / max * segments));
    for (let k = 0; k < segments; k++) {
      const y = h - padB - (k + 1) * sh;
      s += `<rect class="ledc ${k < lit ? (i === hi ? 'hi' : cls) : 'off'}" style="--dl:${(i * 0.03 + k * 0.025).toFixed(3)}s" x="${x.toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${bw.toFixed(1)}" height="${(sh - 2).toFixed(1)}" rx="1.5"/>`;
    }
    s += `<rect class="hit" x="${x}" y="0" width="${bw + gap}" height="${h}" data-tip="${esc(tips[i] || N(v, 3))}"/>`;
    if (labels[i]) s += `<text class="axt" x="${x + bw / 2}" y="${h - 4}" text-anchor="middle">${labels[i]}</text>`;
    if (i === hi) s += `<text class="lbl" x="${clamp(x + bw / 2, 24, w - 24)}" y="${padT - 6 + (segments - lit) * sh}" text-anchor="middle">PEAK</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${vals.length} values as LED columns">${s}</svg>`;
  if (!animate || RM) $$('.ledc', el).forEach(r => { r.style.animation = 'none'; r.style.opacity = ''; });
}

/** Daily autoencoder reconstruction error with threshold line. */
function anomalyChart(el, items, thr) {
  if (!el) return;
  if (!items || !items.length) { el.innerHTML = '<div class="empty">Not enough complete days to screen.</div>'; return; }
  const w = el.clientWidth, h = el.clientHeight, pad = { l: 38, r: 8, t: 18, b: 26 };
  const sc = niceScale(Math.max(...items.map(a => a.score), (thr || 0) * 1.2), 3);
  const n = items.length, gap = n > 60 ? 1 : 2, bw = (w - pad.l - pad.r - gap * (n - 1)) / n;
  const Y = v => h - pad.b - Math.min(v, sc.max) / sc.max * (h - pad.t - pad.b);
  let s = yAxis(pad, w, h, sc), last = -99;
  items.forEach((a, i) => {
    const x = pad.l + i * (bw + gap), y = Y(a.score), c = a.is_anomaly_candidate;
    s += `<rect class="grow ${c ? 'b-crit' : 'b-n'}" style="--dl:${(i * 0.012).toFixed(3)}s" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw).toFixed(1)}" height="${(h - pad.b - y).toFixed(1)}" rx="${Math.min(2, bw / 2)}"/>`;
    s += `<rect class="hit" x="${x}" y="0" width="${bw + gap}" height="${h}" data-tip="${esc(`<div>${parseD(a.date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</div><b>${N(a.score, 3)}</b> reconstruction error<div>${c ? '⚠ Review candidate' : '✓ Within learned pattern'}</div>`)}"/>`;
    if (x - last > 62) { last = x; s += `<g class="ax"><text x="${x + bw / 2}" y="${h - 6}" text-anchor="middle">${dt(a.date)}</text></g>`; }
  });
  if (thr) s += `<line class="thr fade" x1="${pad.l}" x2="${w - pad.r}" y1="${Y(thr)}" y2="${Y(thr)}"/><text class="lbl fade" x="${w - pad.r}" y="${Y(thr) - 7}" text-anchor="end">THRESHOLD ${N(thr, 2)}</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Daily reconstruction error for ${n} days">${s}</svg>`;
  runWipes(el);
}

/** Generic multi-series line chart with crosshair. series: [{vals, cls:'s1'|'s2'|'ref', name, dashed}] */
function lines(el, series, { xLabel = i => i, every = 6, unit = '', hiIndex = null, hiSeries = 0, hiLabel = '' } = {}) {
  if (!el || !series.length || !series[0].vals.length) return;
  const w = el.clientWidth, h = el.clientHeight, pad = { l: 42, r: 12, t: 24, b: 28 };
  const n = series[0].vals.length, sc = niceScale(Math.max(...series.flatMap(s => s.vals)));
  const X = i => pad.l + i * (w - pad.l - pad.r) / Math.max(1, n - 1), Y = v => h - pad.b - v / sc.max * (h - pad.t - pad.b);
  const g = uid('g'), c = uid('c');
  let xl = '';
  for (let i = 0; i < n; i += every) xl += `<text x="${X(i)}" y="${h - 8}" text-anchor="middle">${xLabel(i)}</text>`;
  const main = series[0], pts0 = main.vals.map((v, i) => [X(i), Y(v)]);
  let body = `<path d="${pathOf(pts0)}L${X(n - 1)} ${h - pad.b}L${X(0)} ${h - pad.b}Z" fill="url(#${g})"/>`;
  series.forEach(s => { body += `<path class="ln ${s.cls}${s.dashed ? ' dash' : ''}" d="${pathOf(s.vals.map((v, i) => [X(i), Y(v)]))}"/>`; });
  let hi = '';
  if (hiIndex != null && hiIndex >= 0) {
    const v = series[hiSeries].vals[hiIndex];
    hi = `<g class="fade"><line class="nowl" x1="${X(hiIndex)}" x2="${X(hiIndex)}" y1="${pad.t}" y2="${h - pad.b}"/><circle class="pt ${series[hiSeries].cls}" cx="${X(hiIndex)}" cy="${Y(v)}" r="5"/>${hiLabel ? `<text class="lbl" x="${clamp(X(hiIndex), 60, w - 60)}" y="${pad.t - 8}" text-anchor="middle">${hiLabel}</text>` : ''}</g>`;
  }
  el.innerHTML = `<svg class="xhair" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(series.map(s => s.name).join(' and '))}">
   <defs>${grad(g, main.cls === 's2' ? '--s2' : '--s1', .22)}${wipe(c, 0, w, h, .1)}</defs>${yAxis(pad, w, h, sc, unit)}<g class="ax">${xl}</g>
   <g clip-path="url(#${c})">${body}</g>${hi}<line class="cross" y1="${pad.t}" y2="${h - pad.b}"/><rect class="hit" x="${pad.l}" y="0" width="${w - pad.l - pad.r}" height="${h}"/></svg>`;
  runWipes(el);
  crosshair(el, $('svg', el), {
    n, X, pad, w, h,
    html: i => `<div><b>${xLabel(i, true)}</b></div>` + series.map(s => `<div><i class="k ${s.cls}"></i>${s.name} <b>${N(s.vals[i], 3)}</b></div>`).join('')
  });
}

/** Simple bars with optional highlighted index. */
function bars(el, vals, { labels = [], hi = -1, every = 1, unit = 'kWh' } = {}) {
  if (!el || !vals || !vals.length) return;
  const w = el.clientWidth, h = el.clientHeight, padB = 22, padT = 8, max = Math.max(...vals) * 1.08 || 1;
  const gap = vals.length > 30 ? 2 : 4, bw = (w - gap * (vals.length - 1)) / vals.length;
  let s = '';
  vals.forEach((v, i) => {
    const bh = Math.max(2, v / max * (h - padB - padT)), x = i * (bw + gap);
    s += `<rect class="grow ${i === hi ? 'b-hi' : 'b-s1'}" style="--dl:${(i * 0.015).toFixed(3)}s" x="${x.toFixed(1)}" y="${(h - padB - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(3, bw / 2)}" data-tip="${esc(`<div>${labels[i] || ''}</div><b>${N(v, 2)} ${unit}</b>`)}"/>`;
    if (labels[i] && i % every === 0) s += `<text class="axt" x="${x + bw / 2}" y="${h - 5}" text-anchor="middle">${labels[i]}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Bar chart">${s}</svg>`;
  runWipes(el);
}

/** Day x hour heatmap (single-hue sequential). */
function heat(el, m) {
  if (!el || !m) return;
  const max = Math.max(...m.flat(), 0.001);
  let s = '<div class="heat"><span></span>';
  for (let h = 0; h < 24; h++) s += `<span class="hh">${h % 6 === 0 ? hr(h).replace(' ', '') : ''}</span>`;
  m.forEach((row, d) => {
    s += `<span class="hd">${DN[d]}</span>`;
    row.forEach((v, h) => { s += `<span class="hc" style="--o:${(0.06 + v / max * 0.94).toFixed(2)};animation-delay:${(d * 24 + h) * 3}ms" data-tip="${esc(`<div>${DN[d]} ${hr(h)}</div><b>${N(v, 2)} kWh</b> average`)}"></span>`; });
  });
  el.innerHTML = s + '</div>';
}

window.VS = {
  $, $$, RM, FINE, N, esc, parseD, hr, DN, dt, dtt, dlong, uid, clamp, sleep, tween, api, toast, showTip, hideTip,
  power, whenOn, seg, usageChart, ledColumns, anomalyChart, lines, bars, heat,
  set animate(v) { animate = v; }, get animate() { return animate; }
};
})();
