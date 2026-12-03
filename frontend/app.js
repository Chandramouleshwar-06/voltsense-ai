const $=id=>document.getElementById(id);let selectedFile=null,lastResult=null;
function toast(msg,error=false){const t=$('toast');t.textContent=msg;t.className='toast show'+(error?' error':'');clearTimeout(window._toast);window._toast=setTimeout(()=>t.className='toast',3500)}
function fmt(n,d=2){return Number(n).toLocaleString('en-IN',{maximumFractionDigits:d,minimumFractionDigits:d})}
$('rateInput').value=localStorage.getItem('voltsense_rate')||'6.00';$('rateInput').onchange=()=>{const v=Number($('rateInput').value);if(v>0&&v<=100)localStorage.setItem('voltsense_rate',String(v));else toast('Rate must be between 0 and 100.',true)};
$('today').textContent=new Date().toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric'}).toUpperCase();
function setFile(f){if(!f)return;if(!f.name.toLowerCase().endsWith('.csv')){toast('Please choose a CSV file.',true);return}if(f.size>10*1024*1024){toast('File exceeds the 10 MB limit.',true);return}selectedFile=f;$('fileSelected').textContent='✓ '+f.name+' · '+(f.size/1024).toFixed(1)+' KB';$('analyzeBtn').disabled=false}
$('demoBtn').onclick=async()=>{try{const r=await fetch('/api/sample');if(!r.ok)throw new Error('Sample dataset unavailable');const blob=await r.blob();setFile(new File([blob],'voltsense_sample_readings.csv',{type:'text/csv'}));toast('Sample data loaded. Select Analyze readings to run real model inference.')}catch(e){toast(e.message,true)}};$('browseBtn').onclick=()=>$('fileInput').click();$('fileInput').onchange=e=>setFile(e.target.files[0]);$('dropzone').ondragover=e=>{e.preventDefault();$('dropzone').classList.add('drag')};$('dropzone').ondragleave=()=>$('dropzone').classList.remove('drag');$('dropzone').ondrop=e=>{e.preventDefault();$('dropzone').classList.remove('drag');setFile(e.dataTransfer.files[0])};
$('analyzeBtn').onclick=async()=>{if(!selectedFile)return;const b=$('analyzeBtn');b.disabled=true;b.textContent='Analyzing…';const fd=new FormData();fd.append('file',selectedFile);fd.append('rate_per_kwh',$('rateInput').value||'6');try{const r=await fetch('/api/analyze',{method:'POST',body:fd});const data=await r.json();if(!r.ok)throw new Error(data.detail||'Analysis failed');lastResult=data;render(data);await loadHistory();toast('Analysis complete — your results are ready.');$('overview').scrollIntoView({behavior:'smooth'})}catch(e){toast(e.message,true)}finally{b.disabled=false;b.innerHTML='Analyze readings <span>→</span>'}};
function render(d){const s=d.data_summary;$('totalUsage').innerHTML=fmt(s.total_kwh)+' <small>kWh</small>';$('avgUsage').innerHTML=fmt(s.mean_hourly_kwh,3)+' <small>kWh</small>';$('peakUsage').innerHTML=fmt(s.peak_hourly_kwh,3)+' <small>kWh</small>';$('forecastUsage').innerHTML=fmt(d.forecast_total_kwh)+' <small>kWh</small>';$('forecastTotal').innerHTML=fmt(d.forecast_total_kwh)+' <small>kWh predicted</small>';$('periodLabel').textContent=s.hours.toLocaleString()+' hourly readings · '+new Date(s.start).toLocaleDateString()+' – '+new Date(s.end).toLocaleDateString();$('latency').textContent=fmt(d.latency_ms,1)+' ms inference';$('billAmount').textContent='₹ '+fmt(d.bill_estimate.estimated_total);$('billUnits').textContent=fmt(d.bill_estimate.units_kwh)+' kWh';$('billEnergy').textContent='₹ '+fmt(d.bill_estimate.energy_charge);drawChart(d);drawForecast(d.forecast);drawAnomalies(d.anomalies)}
function drawChart(d){const c=$('usageChart'),ctx=c.getContext('2d'),rect=c.getBoundingClientRect(),ratio=window.devicePixelRatio||1;c.width=rect.width*ratio;c.height=rect.height*ratio;ctx.scale(ratio,ratio);const w=rect.width,h=rect.height;ctx.clearRect(0,0,w,h);const vals=(d.history_series||[]).map(x=>x.consumption_kwh),max=Math.max(...vals)*1.18||1,min=0,pad={l:8,r:8,t:12,b:12};for(let i=0;i<4;i++){let y=pad.t+(h-pad.t-pad.b)*i/3;ctx.strokeStyle=(document.documentElement.dataset.theme==='dark'?'#1f2733':'#ececf0');ctx.lineWidth=1;ctx.setLineDash([3,5]);ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(w-pad.r,y);ctx.stroke()}ctx.setLineDash([]);const pts=vals.map((v,i)=>({x:pad.l+i*(w-pad.l-pad.r)/Math.max(1,vals.length-1),y:h-pad.b-(v-min)/(max-min)*(h-pad.t-pad.b)}));if(pts.length){ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.lineTo(pts.at(-1).x,h-pad.b);ctx.lineTo(pts[0].x,h-pad.b);ctx.closePath();const gr=ctx.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#0071e340');gr.addColorStop(1,'#0071e300');ctx.fillStyle=gr;ctx.fill();ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.strokeStyle='#0071e3';ctx.lineWidth=2.5;ctx.lineJoin='round';ctx.stroke()}$('chartEmpty').style.display=pts.length?'none':'flex';$('analytics').querySelector('.legend').innerHTML='<i></i> Actual usage';$('analytics').querySelector('.panel-head p').textContent='Hourly consumption · latest 7 days of uploaded readings'}
function drawForecast(arr){const el=$('forecastBars');el.innerHTML='';const max=Math.max(...arr.map(x=>x.consumption_kwh))||1;arr.forEach((x,i)=>{const bar=document.createElement('div');bar.className='mini-bar';bar.style.height=Math.max(5,x.consumption_kwh/max*100)+'%';bar.title=new Date(x.timestamp).toLocaleTimeString([],{hour:'2-digit'})+' · '+fmt(x.consumption_kwh,3)+' kWh';el.appendChild(bar)})}
function drawAnomalies(items){const el=$('anomalyList');if(!items.length){el.innerHTML='<div class="empty-inline">Not enough complete daily windows to screen.</div>';return}el.innerHTML=items.slice(-5).reverse().map(x=>`<div class="anomaly-row"><span class="signal-dot ${x.is_anomaly_candidate?'alert':''}"></span><div><strong>${x.is_anomaly_candidate?'Unusual pattern candidate':'Within learned pattern'}</strong><small>${x.date} · Reconstruction error ${x.score}</small></div><span class="signal-status ${x.is_anomaly_candidate?'alert':''}">${x.is_anomaly_candidate?'REVIEW':'NORMAL'}</span></div>`).join('')}
async function loadHistory(){try{const r=await fetch('/api/history');const rows=await r.json();$('historyList').innerHTML=rows.length?'<div class="history-row history-head"><span>DATASET</span><span>READINGS</span><span>UPLOADED</span><span>STATUS</span></div>'+rows.map(x=>`<div class="history-row"><strong>${esc(x.name)}</strong><span>${Number(x.rows).toLocaleString()}</span><span>${new Date(x.created_at+'Z').toLocaleString()}</span><span style="color:#30a46c">ANALYZED</span></div>`).join(''):'<div class="empty-inline">Your analysis history will appear here.</div>'}catch{}}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('clearHistory').onclick=async()=>{if(!confirm('Clear all local analysis history?'))return;await fetch('/api/history',{method:'DELETE'});loadHistory();toast('History cleared.')};$('helpBtn').onclick=()=>$('modal').classList.add('open');$('modalClose').onclick=$('modalOk').onclick=()=>$('modal').classList.remove('open');$('modal').onclick=e=>{if(e.target===$('modal'))$('modal').classList.remove('open')};
async function init(){try{if(!localStorage.getItem('voltsense_rate')){const cfg=await fetch('/api/config').then(r=>r.json());$('rateInput').value=Number(cfg.default_rate).toFixed(2)}}catch{}try{const card=await fetch('/api/model-card').then(r=>r.json());$('trainingSource').textContent=card.training_source||'Not available';const m=card.metrics;$('accuracyText').textContent=m&&m.forecast_test_mae_kwh!=null?'Test error '+m.forecast_test_mae_kwh.toFixed(2)+' kWh/hour vs '+m.seasonal_naive_mae_kwh.toFixed(2)+' for a same-as-yesterday baseline ('+m.improvement_vs_seasonal_naive_pct+'% better), on '+Number(m.test_windows).toLocaleString()+' unseen windows.':'Not available';const h=await fetch('/health').then(r=>r.json());$('modelStatus').textContent=h.models_loaded?(h.synthetic_fixture?'Development model · synthetic training data':'Model trained on real UCI household data'): 'Model unavailable';$('modelStatus').style.color=h.synthetic_fixture?'#d98200':'#86868b'}catch{$('modelStatus').textContent='API unavailable'}loadHistory()}init();window.addEventListener('resize',()=>{if(lastResult)drawChart(lastResult)});

;(function(){const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.08});document.querySelectorAll('.metric-card,.panel,.banner,.section-head').forEach((el,i)=>{el.classList.add('reveal');el.style.transitionDelay=(i%4)*70+'ms';io.observe(el)})})();

;(function(){
// scroll progress bar
const pb=document.createElement('div');pb.id='progress';document.body.appendChild(pb);
// nav scrollspy
const links=[...document.querySelectorAll('.sidebar .nav-item')];
const secs=links.map(a=>document.querySelector(a.getAttribute('href'))).filter(Boolean);
function onScroll(){const h=document.documentElement;pb.style.width=(h.scrollTop/(h.scrollHeight-h.clientHeight||1)*100)+'%';let cur=0;secs.forEach((s,i)=>{if(s.getBoundingClientRect().top<window.innerHeight*.35)cur=i});links.forEach(l=>l.classList.remove('active'));const a=links.find(l=>l.getAttribute('href')==='#'+(secs[cur]||{}).id);if(a)a.classList.add('active')}
addEventListener('scroll',onScroll,{passive:true});onScroll();
// cursor spotlight on cards
document.addEventListener('pointermove',e=>{const c=e.target.closest&&e.target.closest('.metric-card,.panel');if(c){const r=c.getBoundingClientRect();c.style.setProperty('--mx',(e.clientX-r.left)+'px');c.style.setProperty('--my',(e.clientY-r.top)+'px')}});
// count-up on metric values after render
function countUp(el){const t=el.textContent,m=t.match(/^([\d,]+(?:\.\d+)?)(.*)$/s);if(!m)return;const num=parseFloat(m[1].replace(/,/g,'')),dec=(m[1].split('.')[1]||'').length,small=el.querySelector('small');const sm=small?small.outerHTML:'';const t0=performance.now(),D=1100;(function f(n){const p=Math.min(1,(n-t0)/D),e=1-Math.pow(1-p,4);el.innerHTML=(num*e).toLocaleString('en-IN',{minimumFractionDigits:dec,maximumFractionDigits:dec})+' '+sm;if(p<1)requestAnimationFrame(f)})(t0)}
const _render=render;render=function(d){_render(d);['totalUsage','avgUsage','peakUsage','forecastUsage','forecastTotal'].forEach(id=>countUp(document.getElementById(id)));const ba=document.getElementById('billAmount'),v=ba.textContent.replace(/[₹\s,]/g,'');if(v&&!isNaN(v)){const n=parseFloat(v),t0=performance.now();(function f(x){const p=Math.min(1,(x-t0)/1100),e=1-Math.pow(1-p,4);ba.textContent='₹ '+(n*e).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});if(p<1)requestAnimationFrame(f)})(t0)}
const cw=document.querySelector('.chart-wrap');cw.classList.remove('drawn');void cw.offsetWidth;cw.classList.add('drawn');document.querySelectorAll('.mini-bar').forEach((b,i)=>b.style.animationDelay=i*28+'ms')};
})();

;(function(){
const root=document.documentElement,b=document.createElement('button');b.className='theme-toggle';b.title='Toggle theme';b.setAttribute('aria-label','Toggle theme');
const set=t=>{root.dataset.theme=t;localStorage.setItem('voltsense_theme',t);b.textContent=t==='dark'?'☀︎':'☾';document.querySelector('meta[name=theme-color]').content=t==='dark'?'#05070b':'#fbfbfd';if(window.lastResult||typeof lastResult!=='undefined'&&lastResult)drawChart(lastResult)};
b.onclick=()=>set(root.dataset.theme==='dark'?'light':'dark');document.querySelector('.sidebar').appendChild(b);set(root.dataset.theme||'dark');
// hero parallax
const hs=document.querySelector('.hero-shot img');addEventListener('scroll',()=>{if(hs){const r=hs.parentElement.getBoundingClientRect();hs.style.setProperty('--py',(-r.top*.08)+'px')}},{passive:true});
})();

;(function(){
const $=id=>document.getElementById(id);
// run the real UCI sample through the real model, one click
window.runDemo=async function(auto){
  const note=$('demoNote'),btn=$('heroDemo');
  try{ if(btn){btn.disabled=true;btn.firstChild.textContent='Analyzing real data… '} 
    if(note)note.innerHTML='Running the real UCI sample through the model…';
    const blob=await fetch('/api/sample').then(r=>{if(!r.ok)throw new Error('Sample dataset unavailable');return r.blob()});
    const fd=new FormData();fd.append('file',new File([blob],'real_uci_sample.csv',{type:'text/csv'}));fd.append('rate_per_kwh',$('rateInput').value||'6');
    const r=await fetch('/api/analyze',{method:'POST',body:fd}),d=await r.json();if(!r.ok)throw new Error(d.detail||'Analysis failed');
    lastResult=d;render(d);loadHistory();localStorage.setItem('voltsense_seen','1');
    if(note)note.innerHTML='Showing <b>real UCI household data</b> (Sept to Oct 2010). Upload your own CSV any time.';
    if(!auto){toast('Real-data demo ready.');$('analytics').scrollIntoView({behavior:'smooth',block:'center'})}
  }catch(e){if(note)note.textContent='';if(!auto)toast(e.message,true)}
  finally{if(btn){btn.disabled=false;btn.innerHTML='Try it with real data <span>→</span>'}}
};
$('heroDemo').onclick=()=>runDemo(false);
// stats + FAQ from the real model card
fetch('/api/model-card').then(r=>r.json()).then(c=>{const m=c.metrics;if(!m)return;
  $('stAcc').textContent=m.improvement_vs_seasonal_naive_pct+'%';$('stRows').textContent=Number(m.rows).toLocaleString('en-IN');$('stWin').textContent=Number(m.test_windows).toLocaleString('en-IN');
  $('faqAcc').textContent='On '+Number(m.test_windows).toLocaleString()+' unseen test windows the average error is '+m.forecast_test_mae_kwh.toFixed(2)+' kWh per hour, versus '+m.seasonal_naive_mae_kwh.toFixed(2)+' for simply repeating yesterday ('+m.improvement_vs_seasonal_naive_pct+'% better). It is an improvement, not a guarantee.'}).catch(()=>{});
// first visit: fill the dashboard so it is never empty
fetch('/api/history').then(r=>r.json()).then(rows=>{if(!rows.length)runDemo(true);else{const last=rows[0];fetch('/api/history/'+last.id+'/result').then(r=>r.ok?r.json():null).then(d=>{if(d){lastResult=d;render(d)}}).catch(()=>{})}}).catch(()=>{});
// legal modals
const legal={privacy:['Privacy','VoltSense processes the CSV files you upload to produce forecasts. A summary and the forecast are stored in a local database so you can view your history, and you can clear them at any time. Electricity readings can reveal when you are home, so only upload data you are comfortable processing, and do not upload other people\'s data without consent.'],terms:['Terms','VoltSense gives indicative forecasts and estimates from a model trained on one household. It is not a metering, billing or safety system. Do not rely on it for billing disputes, fault diagnosis or safety decisions. Provided as is, without warranty.']};
document.querySelectorAll('[data-legal]').forEach(a=>a.onclick=e=>{e.preventDefault();const [t,b]=legal[a.dataset.legal];const m=document.querySelector('#modal .modal');m.querySelector('.section-kicker').textContent=t.toUpperCase();m.querySelector('h2').textContent=t;const ps=m.querySelectorAll('p');ps[0].textContent=b;if(ps[1])ps[1].style.display='none';$('modal').classList.add('open')});
$('modalOk').addEventListener('click',()=>{const ps=document.querySelectorAll('#modal p');if(ps[1])ps[1].style.display=''});
// reveal for new sections
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.08});
document.querySelectorAll('.step,.feat,.stat-band,.faq details').forEach((el,i)=>{el.classList.add('reveal');el.style.transitionDelay=(i%4)*70+'ms';io.observe(el)});
})();

;(function(){
const $=id=>document.getElementById(id);
const N=(v,d=0)=>Number(v).toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d});
const hr=h=>((h%12)||12)+(h<12?' AM':' PM');
const dn=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const dt=s=>new Date(s).toLocaleDateString('en-IN',{day:'numeric',month:'short'});
const dtt=s=>new Date(s).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const sign=(v,goodDown)=>v==null?'':`<span class="${(v>0)===!goodDown?'down':'up'}">${v>0?'▲':'▼'} ${Math.abs(v)}%</span>`;
const KEYS=['total','avg','peak','fc'];let cur=0;
// ---- svg helpers
function line(vals,{w=560,h=170,color='#0a84ff',ref=null,hi=null,fmt=v=>v}={}){
  const max=Math.max(...vals,...(ref||[]),0.001)*1.12,pad=8,X=i=>pad+i*(w-2*pad)/(vals.length-1),Y=v=>h-pad-v/max*(h-2*pad-10);
  const path=a=>a.map((v,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(v).toFixed(1)).join(' ');
  const id='g'+Math.random().toString(36).slice(2,7);
  let s=`<svg viewBox="0 0 ${w} ${h+22}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>`;
  for(let i=0;i<4;i++){const y=pad+(h-2*pad)*i/3;s+=`<line x1="${pad}" x2="${w-pad}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity=".1" stroke-dasharray="3 5"/>`}
  s+=`<path d="${path(vals)} L${X(vals.length-1)} ${h-pad} L${X(0)} ${h-pad}Z" fill="url(#${id})" class="fadein"/>`;
  if(ref)s+=`<path d="${path(ref)}" fill="none" stroke="#98989f" stroke-width="2" stroke-dasharray="5 5" class="draw"/>`;
  s+=`<path d="${path(vals)}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="draw"/>`;
  if(hi!=null)s+=`<g class="fadein"><circle cx="${X(hi)}" cy="${Y(vals[hi])}" r="9" fill="${color}" opacity=".25"/><circle cx="${X(hi)}" cy="${Y(vals[hi])}" r="5" fill="${color}"/></g>`;
  for(let i=0;i<vals.length;i+=Math.ceil(vals.length/6))s+=`<text x="${X(i)}" y="${h+16}" font-size="11" fill="currentColor" opacity=".5" text-anchor="middle">${fmt(i)}</text>`;
  return s+'</svg>'}
function bars(vals,{w=560,h=170,color='#0a84ff',hi=null,labels=null,warm=false}={}){
  const max=Math.max(...vals,0.001)*1.1,gap=4,bw=(w-gap*(vals.length-1))/vals.length;
  const id='b'+Math.random().toString(36).slice(2,7);
  let s=`<svg viewBox="0 0 ${w} ${h+22}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${warm?'#ff9f0a':'#14c8b4'}"/><stop offset="1" stop-color="${warm?'#ff5f6d':'#0a84ff'}"/></linearGradient></defs>`;
  vals.forEach((v,i)=>{const bh=v/max*(h-8),x=i*(bw+gap);s+=`<rect class="barv" style="animation-delay:${i*18}ms" x="${x}" y="${h-bh}" width="${bw}" height="${Math.max(bh,2)}" rx="${Math.min(6,bw/2)}" fill="${i===hi?'#ff9f0a':`url(#${id})`}"><title>${labels?labels[i]+': ':''}${N(v,2)}</title></rect>`});
  if(labels)for(let i=0;i<vals.length;i+=Math.ceil(vals.length/7))s+=`<text x="${i*(bw+gap)+bw/2}" y="${h+16}" font-size="11" fill="currentColor" opacity=".5" text-anchor="middle">${labels[i]}</text>`;
  return s+'</svg>'}
function heat(m){const all=m.flat(),max=Math.max(...all,.001);let s='<div class="heat"><span></span>';for(let h=0;h<24;h++)s+=`<span class="h">${h%6===0?hr(h).replace(' ',''):''}</span>`;
  m.forEach((row,d)=>{s+=`<span class="l">${dn[d]}</span>`;row.forEach((v,h)=>{const a=(v/max);s+=`<span class="c" style="background:rgba(${a>.6?'255,159,10':'10,132,255'},${.08+a*.92})" title="${dn[d]} ${hr(h)}: ${N(v,2)} kWh"></span>`})});return s+'</div>'}
const stat=(l,v,e)=>`<div class="ins-stat"><small>${l}</small><b>${v}</b>${e?`<em>${e}</em>`:''}</div>`;
// ---- views
const V={
total(d,I){const s=d.data_summary;return `<div class="ins-kicker">Total consumption</div><div class="ins-hero">${N(s.total_kwh,1)}<small>kWh</small></div><p class="ins-sub">${N(I.days)} days of readings, about <b>${N(I.avg_daily_kwh,1)} kWh</b> a day.</p>
<div class="ins-card"><h5>Daily usage · last ${I.daily.length} days</h5>${bars(I.daily.map(x=>x.kwh),{labels:I.daily.map(x=>dt(x.date)),hi:I.daily.findIndex(x=>x.date===(I.busiest_day||{}).date)})}<div class="ins-legend"><span><i style="background:#ff9f0a"></i>Busiest day</span></div></div>
<div class="ins-grid">${stat('Busiest day',N(I.busiest_day.kwh,1)+' kWh',dt(I.busiest_day.date))}${stat('Quietest day',N(I.quietest_day.kwh,1)+' kWh',dt(I.quietest_day.date))}${stat('Last 7 days vs before',I.trend_7d_pct==null?'n/a':sign(I.trend_7d_pct,true),'daily average')}${stat('Monthly projection',N(I.monthly_projection.kwh,0)+' kWh','≈ ₹'+N(I.monthly_projection.cost)+' at your rate')}</div>
<div class="ins-card"><h5>What this means</h5><ul class="ins-tips"><li>${I.evening_share_pct}% of your energy is used between 6 and 10 PM, the biggest single block of the day.</li><li>${I.night_share_pct}% is used overnight (12 to 6 AM), which is mostly always-on appliances.</li>${I.weekend_vs_weekday_pct!=null?`<li>Weekends use ${Math.abs(I.weekend_vs_weekday_pct)}% ${I.weekend_vs_weekday_pct>=0?'more':'less'} per hour than weekdays.</li>`:''}</ul></div>`},
avg(d,I){const pk=I.busiest_hour;return `<div class="ins-kicker">Average hourly use</div><div class="ins-hero">${N(d.data_summary.mean_hourly_kwh,2)}<small>kWh / hour</small></div><p class="ins-sub">Your day has a clear rhythm. Usage climbs to a peak around <b>${hr(pk)}</b> and bottoms out near <b>${hr(I.quietest_hour)}</b>.</p>
<div class="ins-card"><h5>A typical day, hour by hour</h5>${line(I.hourly_profile,{hi:pk,fmt:i=>hr(i)})}</div>
<div class="ins-card"><h5>Average by weekday</h5>${bars(I.weekday_profile,{labels:dn,hi:I.weekday_profile.indexOf(Math.max(...I.weekday_profile))})}</div>
<div class="ins-card"><h5>Weekly heatmap · when you use the most</h5>${heat(I.heatmap)}<div class="ins-legend"><span><i style="background:rgba(10,132,255,.5)"></i>Moderate</span><span><i style="background:#ff9f0a"></i>High</span></div></div>
<div class="ins-grid">${stat('Base load',N(I.base_load,2)+' kWh','always-on floor (5th percentile)')}${stat('Busiest hour',hr(pk),N(I.hourly_profile[pk],2)+' kWh average')}</div>`},
peak(d,I){const p=I.peak,mx=Math.max(...I.top_peaks.map(x=>x.kwh));return `<div class="ins-kicker">Peak usage</div><div class="ins-hero">${N(p.kwh,2)}<small>kWh in one hour</small></div><p class="ins-sub">Hit on <b>${dtt(p.timestamp)}</b>, about <b>${p.x_avg}×</b> your average hour.</p>
<div class="ins-card"><h5>Your 5 highest-use days (peak hour of each)</h5>${I.top_peaks.map((x,i)=>`<div class="peak-row"><span class="r">${i+1}</span><span style="min-width:110px">${dtt(x.timestamp)}</span><span class="bar"><i style="width:${x.kwh/mx*100}%;animation-delay:${i*90}ms"></i></span><b>${N(x.kwh,2)}</b></div>`).join('')}</div>
<div class="ins-grid">${stat('95% of hours stay under',N(I.p95,2)+' kWh','so peaks are rare spikes')}${stat('Load factor',I.load_factor_pct+'%','average ÷ peak. Lower = spikier')}</div>
<div class="ins-card"><h5>What this means</h5><ul class="ins-tips"><li>Peaks cluster in the evening, around ${hr(I.busiest_hour)}. Staggering heavy appliances (geyser, oven, washing machine) would flatten them.</li><li>Utilities with time-of-day pricing charge the most in exactly these hours.</li></ul></div>`},
fc(d,I){const F=I.forecast,pred=d.forecast.map(x=>x.consumption_kwh),hs=d.forecast.map(x=>new Date(x.timestamp).getHours());return `<div class="ins-kicker">Forecast · next 24 hours</div><div class="ins-hero">${N(d.forecast_total_kwh,1)}<small>kWh</small></div><p class="ins-sub">Expected peak at <b>${hr(F.peak_hour)}</b> (${N(F.peak_kwh,2)} kWh). Lowest around <b>${hr(F.low_hour)}</b>.</p>
<div class="ins-card"><h5>Forecast vs your typical day</h5>${line(pred,{color:'#14c8b4',ref:F.typical,hi:pred.indexOf(Math.max(...pred)),fmt:i=>hr(hs[i])})}<div class="ins-legend"><span><i style="background:#14c8b4"></i>Forecast</span><span><i style="background:#98989f"></i>Typical for that hour</span></div></div>
<div class="ins-grid">${stat('vs your last 24 hours',F.vs_last24_pct==null?'n/a':sign(F.vs_last24_pct,true),'forecast total')}${stat('vs a typical day',F.vs_typical_pct==null?'n/a':sign(F.vs_typical_pct,true),'average for these hours')}${stat('If every day looked like this',`₹${N(F.monthly_cost_if_repeated)}`,'per 30 days at your rate')}${stat('Cut evening use 10%',`₹${N(F.saving_if_evening_cut_10pct)}`,'saved per month')}</div>
<div class="ins-card"><h5>How to read this</h5><ul class="ins-tips"><li>This is a point forecast from an LSTM trained on one household. On held-out data its typical error is about 0.42 kWh per hour, so treat it as a guide, not a promise.</li><li>The grey dashed line is your own average for each hour, so you can see where the model expects something unusual.</li></ul></div>`}};
// ---- drawer
const back=document.createElement('div');back.id='insBack';const dr=document.createElement('aside');dr.id='insDrawer';dr.setAttribute('role','dialog');dr.setAttribute('aria-modal','true');dr.setAttribute('aria-label','Insights');
dr.innerHTML='<div class="ins-top"><div class="ins-nav"><button id="insPrev" aria-label="Previous">←</button><button id="insNext" aria-label="Next">→</button></div><button class="ins-x" id="insX" aria-label="Close">✕</button></div><div class="ins-dots" id="insDots"></div><div class="ins-body" id="insBody"></div>';
document.body.append(back,dr);
function show(i){cur=(i+4)%4;const d=window.lastResult||(typeof lastResult!=='undefined'?lastResult:null);const body=$('insBody');
  $('insDots').innerHTML=KEYS.map((k,j)=>`<i class="${j===cur?'on':''}" data-j="${j}"></i>`).join('');
  document.querySelectorAll('#insDots i').forEach(e=>e.onclick=()=>show(+e.dataset.j));
  if(!d||!d.insights){body.innerHTML='<div class="ins-empty"><div style="font-size:42px">✦</div><h3>No insights yet</h3><p>Run the real-data demo or upload a CSV, then click a card again.</p></div>';return}
  try{body.innerHTML=V[KEYS[cur]](d,d.insights)}catch(e){body.innerHTML='<div class="ins-empty">Could not render insights for this dataset.</div>';console.error(e)}
  dr.scrollTo({top:0})}
function open(i){show(i);back.classList.add('open');dr.classList.add('open');document.body.style.overflow='hidden';$('insX').focus()}
function close(){back.classList.remove('open');dr.classList.remove('open');document.body.style.overflow=''}
back.onclick=close;$('insX').onclick=close;$('insPrev').onclick=()=>show(cur-1);$('insNext').onclick=()=>show(cur+1);
addEventListener('keydown',e=>{if(!dr.classList.contains('open'))return;if(e.key==='Escape')close();if(e.key==='ArrowRight')show(cur+1);if(e.key==='ArrowLeft')show(cur-1)});
document.querySelectorAll('.metric-card').forEach((c,i)=>{c.dataset.insight=KEYS[i];c.tabIndex=0;c.setAttribute('role','button');c.insertAdjacentHTML('beforeend','<span class="hint">Insights →</span>');c.onclick=()=>open(i);c.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(i)}}});
})();
