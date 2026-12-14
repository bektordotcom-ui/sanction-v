(() => {
  'use strict';
  const valid = x => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x || '');
  const n = x => x == null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? null : Number(x);
  const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cash = x => n(x) === null ? '—' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(x);
  const pads = ['Pump.fun','Bonk','Bags'];
  const pad = x => ({pumpfun:'Pump.fun',pump:'Pump.fun',bonk:'Bonk',letsbonk:'Bonk',letsbonkfun:'Bonk',bonkfun:'Bonk',bags:'Bags',bagsfm:'Bags',bagsfun:'Bags'})[String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g,'')] || null;
  const defaults = [{title:'New Pairs',min:0,max:5,cap:7000,progress:0},{title:'Almost Bonded',min:0,max:80,cap:8000,progress:80},{title:'Migrated',min:0,max:80,cap:20000,progress:0}];
  let filters = defaults.map(f=>({...f,pads:[...pads]}));
  try { const saved=JSON.parse(localStorage.getItem('sv-launch-stages-v1')); if(Array.isArray(saved)) filters=filters.map((f,i)=>{const s=saved[i]||{}; for(const k of ['min','max','cap','progress']) if(n(s[k])!==null && n(s[k])>=0) f[k]=n(s[k]); if(f.min>f.max) f.min=f.max; f.progress=Math.min(f.progress,100); if(Array.isArray(s.pads)) f.pads=s.pads.filter(p=>pads.includes(p)); return f;}); } catch {}
  const cache=new Map(); let running=false, status='', latest=null, lastAttempt=0, lastGecko=0;
  const timestamp = x => { const d=typeof x==='number' ? (x<1e12?x*1000:x) : Date.parse(x||''); return Number.isFinite(d)&&d>0?d:null; };
  function lifecycle(t,m={},now=Date.now()) {
    const d=t.launchpad_details||{}, origin=pad(m.launchpad)||pad(t.launchpad)||pad(t.launchpad_name);
    const start=timestamp(t.launch_created_at)||timestamp(t.token_created_at)||timestamp(m.firstPool?.createdAt)||timestamp(m.launch_created_at);
    const age=start===null?null:(now-start)/60000;
    const g=m.curve||{};
    const progress=n(g.graduation_percentage ?? d.graduation_percentage ?? t.bonding_progress_pct ?? t.graduation_percentage);
    const migrated=Boolean(timestamp(m.graduatedAt)||valid(m.graduatedPool)||valid(m.graduatedPool?.id)||valid(g.migrated_destination_pool_address)||valid(d.migrated_destination_pool_address)||t.migrated===true||t.is_migrated===true);
    const active=!migrated && (g.completed===false||d.completed===false||t.migrated===false||t.is_migrated===false) && (progress===null||progress<100);
    return {origin,age,progress,migrated,active,ageLabel:timestamp(t.launch_created_at)||timestamp(t.token_created_at)||timestamp(m.launch_created_at)?'Launch age':'First pool age'};
  }
  function bucket(t,m={},now=Date.now(),rules=filters) {
    const l=lifecycle(t,m,now), cap=n(t.market_cap ?? m.mcap);
    if(!l.origin||l.age===null||l.age<0||cap===null) return -1;
    const fits=i=>{const f=rules[i];return f.pads.includes(l.origin)&&l.age>=f.min&&l.age<=f.max&&cap>=f.cap;};
    if(l.migrated) return fits(2)?2:-1;
    if(!l.active) return -1;
    if(l.progress!==null&&l.progress>=rules[1].progress&&l.progress<100&&fits(1)) return 1;
    return fits(0)?0:-1;
  }
  async function get(url) { const c=new AbortController(), timer=setTimeout(()=>c.abort(),12000); try {const r=await fetch(url,{signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer'}); if(!r.ok) throw Error('HTTP '+r.status); return await r.json();} finally {clearTimeout(timer);} }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function refresh(tokens) {
    if(running||Date.now()-lastAttempt<15000) return;
    const candidates=tokens.filter(t=>valid(t.address)&&n(t.market_cap)!==null&&n(t.market_cap)>=Math.min(...filters.map(f=>f.cap)));
    const due=candidates.filter(t=>!cache.has(t.address)||Date.now()-cache.get(t.address).at>90000).sort((a,b)=>(n(a.age_h)??999)-(n(b.age_h)??999));
    if(!due.length)return; running=true;lastAttempt=Date.now();status='Checking launchpad and bonding records…';
    try {
      for(let i=0;i<Math.min(due.length,100);i+=50){
        const ids=due.slice(i,i+50).map(t=>t.address);
        const rows=await get('https://api.jup.ag/tokens/v2/search?query='+encodeURIComponent(ids.join(',')));
        if(!Array.isArray(rows))throw Error('Unexpected Jupiter response');
        const byId=new Map(rows.filter(x=>ids.includes(x.id)).map(x=>[x.id,x]));
        for(const id of ids) cache.set(id,{...(byId.get(id)||{}),at:Date.now()});
        const pools=rows.filter(x=>ids.includes(x.id)&&pad(x.launchpad)&&valid(x.firstPool?.id)&&!x.graduatedAt&&!x.graduatedPool);
        for(let p=0;p<pools.length;p+=30){
          const batch=pools.slice(p,p+30);
          try {await sleep(Math.max(0,6500-(Date.now()-lastGecko))); lastGecko=Date.now(); const result=await get('https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/'+batch.map(x=>x.firstPool.id).join(','));
            for(const row of result.data||[]){const a=row.attributes||{};const token=batch.find(x=>x.firstPool.id===a.address);if(token&&a.launchpad_details)cache.get(token.id).curve=a.launchpad_details;}
          }catch(e){status='Bonding provider unavailable; only confirmed records shown.';}
          if(p+30<pools.length)await sleep(6500);
        }
        if(i+50<Math.min(due.length,100))await sleep(2500);
      }
      if(status.startsWith('Checking'))status='Launch metadata checked. Unknown stages are excluded.';
    } catch(e) {status='Launch metadata unavailable ('+e.message+'); only confirmed records shown.';}
    finally {running=false; if(latest&&latest.root.querySelector('#sv-stages')&&!latest.root.contains(document.activeElement)&&!latest.root.querySelector('#sv-stages details[open]')) paint(latest.root,latest.tokens);}
  }
  function card(t,m,l){
    const score=n(t.score);const risk=t.security_risk||t.risk_label||t.risk_status||'Security assessment incomplete';
    const metric=(label,value)=>`<div><small>${label}</small><strong>${esc(value)}</strong></div>`;
    const progress=l.progress===null?'':`<small>Bonding ${esc(l.progress.toFixed(1))}%</small><progress max="100" value="${Math.min(100,Math.max(0,l.progress))}"></progress>`;
    return `<article class="performer-card sv-stage-card"><div class="performer-header"><div><button class="token-name" data-token="${esc(t.address)}">${esc(t.symbol||m.symbol||'Inspect token')}</button><div class="performer-name">${esc(t.name||m.name||'')}</div></div><strong>${score===null?'Unrated':esc(Math.round(score))+'/100'}</strong></div><small>${esc(l.origin)} · ${esc(typeof risk==='string'?risk:'Review security in inspector')}</small><div class="sv-stage-metrics">${metric('Market cap',cash(t.market_cap??m.mcap))}${metric('Liquidity',cash(t.liquidity))}${metric('5m volume',cash(t.vol_m5))}${metric('Buys / sells',(n(t.buys_m5)??'—')+' / '+(n(t.sells_m5)??'—'))}${metric('5m change',n(t.chg_m5)===null?'—':Number(t.chg_m5).toFixed(2)+'%')}${metric(l.ageLabel,l.age.toFixed(1)+'m')}</div>${progress}</article>`;
  }
  function paint(root,tokens){
    const groups=[[],[],[]];let unknown=0;const now=Date.now(),seen=new Set();
    for(const t of tokens){if(!valid(t.address)||seen.has(t.address))continue;seen.add(t.address);const m=cache.get(t.address)||{};const l=lifecycle(t,m,now);const i=bucket(t,m,now);if(i>=0)groups[i].push({t,m,l});else if(!l.origin||l.age===null||(!l.active&&!l.migrated))unknown++;}
    root.innerHTML=`<div id="sv-stages"><p class="panel-subtitle">Launch age in minutes · USD market cap · tracked tokens only</p><div class="sv-stage-grid">${filters.map((f,i)=>`<section class="workspace-panel sv-stage-column"><header><h3>${f.title}</h3><span>${groups[i].length} matching</span></header><details><summary>Filters · $${f.cap.toLocaleString()}+ · ${f.min}–${f.max}m</summary><div class="sv-stage-fields">${[['min','Min age (m)'],['max','Max age (m)'],['cap','Min market cap ($)'],...(i===1?[['progress','Min bonding (%)']]:[])].map(([k,label])=>`<label>${label}<input type="number" min="0" ${k==='progress'?'max="100"':''} value="${f[k]}" data-stage="${i}" data-field="${k}"></label>`).join('')}</div><div class="sv-stage-pads">${pads.map(p=>`<label><input type="checkbox" data-stage="${i}" data-pad="${p}" ${f.pads.includes(p)?'checked':''}> ${p}</label>`).join('')}</div><button type="button" data-stage-apply="${i}">Apply filters</button></details><div class="sv-stage-list">${groups[i].sort((a,b)=>a.l.age-b.l.age).map(({t,m,l})=>card(t,m,l)).join('')||'<p class="empty-state">No confirmed tracked matches.</p>'}</div></section>`).join('')}</div><p class="panel-subtitle">${esc(status||'Waiting for launch metadata.')} ${unknown} tracked tokens lack confirmed stage or launch data. First pool age is used if launch time is unavailable. Each token appears at most once.</p></div>`;
  }
  function render(root,tokens){
    latest={root,tokens};
    if(!root.dataset.svStageListener){root.dataset.svStageListener='1';root.addEventListener('click',event=>{const b=event.target.closest('[data-stage-apply]');if(!b)return;const i=Number(b.dataset.stageApply), f={...filters[i]};for(const field of root.querySelectorAll(`[data-stage="${i}"][data-field]`)){const value=n(field.value);if(value===null||value<0||(field.dataset.field==='progress'&&value>100)){field.reportValidity();return;}f[field.dataset.field]=value;}if(f.min>f.max){alert('Minimum age cannot exceed maximum age.');return;}f.pads=[...root.querySelectorAll(`[data-stage="${i}"][data-pad]:checked`)].map(e=>e.dataset.pad);filters[i]=f;try{localStorage.setItem('sv-launch-stages-v1',JSON.stringify(filters));}catch{}paint(root,latest.tokens);refresh(latest.tokens);});}
    if(!root.querySelector('#sv-stages details[open]'))paint(root,tokens);refresh(tokens);
  }
  window.SanctionStages={render,lifecycle,bucket,defaults:defaults.map(f=>({...f,pads:[...pads]}))};
})();
