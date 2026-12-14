(() => {
    'use strict';
    const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const num = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    const usd = v => num(v) === null ? 'Unknown' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(Number(v));
    const pct = v => num(v) === null ? 'Unknown' : `${Number(v)>0?'+':''}${Number(v).toFixed(2)}%`;
    const age = v => num(v)===null || Number(v)<0 ? 'Unknown' : Number(v)<1 ? `${Math.round(Number(v)*60)}m` : `${Number(v).toFixed(1)}h`;
    const valid = a => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a||'');
    let records = new Map();
    const themes = [
      ['Pepe the Frog',/\bpepe\b/i],['Dogecoin',/\b(doge|dogecoin)\b/i],['Shiba Inu',/\bshiba\b/i],['Wojak',/\bwojak\b/i],['AI agents',/\b(ai agents?|autonomous agents?|agentic ai)\b/i],['Artificial intelligence',/\b(ai|gpt|neural|llm)\b/i],['Robotics',/\b(robot|robots|robotics)\b/i],['Penguins',/\bpenguins?\b/i],['Cats',/\b(cats?|kitten|kitty)\b/i],['Space',/\b(mars|space|cosmic|galaxy)\b/i],['Gaming',/\b(gaming|video games?|gamer)\b/i],['Internet memes',/\b(brainrot|meme|memes)\b/i]
    ];
    function topic(t){ const identity=`${t.name||''} ${t.symbol||''} ${typeof t.description==='string'?t.description:''}`; return themes.find(([,pattern])=>pattern.test(identity))?.[0]||null; }
    function description(t){const desc=typeof t.description==='string'?t.description.trim():''; return desc?`Project claim: ${desc.slice(0,210)}${desc.length>210?'…':''}`:topic(t)?`Possible ${topic(t)} theme, inferred from metadata; origin unverified.`:'Purpose and origin not established yet.';}
    function risk(t, detailed){
      const d=detailed?.security;
      if(d && Array.isArray(d.checks) && d.checks.length){
        const c=d.checks.filter(x=>x.status==='critical'), w=d.checks.filter(x=>x.status==='warning'), u=d.checks.filter(x=>x.status==='unknown');
        if(c.length)return {kind:'critical',text:'Security risk: '+c[0].name};
        if(w.length)return {kind:'warning',text:'Caution: '+w[0].name};
        if(!d.available||u.length||!d.checks.length)return {kind:'unknown',text:'Security checks incomplete'};
        return {kind:'clear',text:'No risks flagged in completed checks'};
      }
      const q=t.security||{};
      const c=Array.isArray(q.critical)?q.critical:[],w=Array.isArray(q.warnings)?q.warnings:[];
      const label=x=>typeof x==='string'?x:String(x?.name||x?.title||'Provider flag');
      if(c.length)return {kind:'critical',text:'Security risk: '+label(c[0])};
      if(w.length)return {kind:'warning',text:'Caution: '+label(w[0])};
      return {kind:'unknown',text:'Security assessment incomplete'};
    }
    function score(t){const n=num(t.score); if(n!==null&&n>=0&&n<=100)return {n:Math.round(n),label:'Scanner score'};
      // A separate, explicitly limited coverage metric when no score exists.
      const keys=['price','market_cap','liquidity','vol_m5','buys_m5','sells_m5','chg_m5','age_h'];
      const known=keys.filter(k=>num(t[k])!==null).length;
      return {n:Math.round(100*known/keys.length),label:'Data coverage (not token quality)'};
    }
    function scoreHTML(t){const x=score(t);return `<div class="sv-compact-score" title="${esc(x.label)}; not a return or safety forecast"><strong>${x.n}<small>/100</small></strong><span>${esc(x.label)}</span></div>`;}
    function groups(){const map=new Map();for(const t of records.values()){const k=topic(t);if(!k)continue;if(!map.has(k))map.set(k,[]);map.get(k).push(t);}return map;}
    function related(t){const k=topic(t);if(!k)return null;const a=num(t.age_h);if(a===null||a<0||a>=6)return null;const peers=(groups().get(k)||[]).filter(p=>p.address!==t.address);return peers.length?{topic:k,peers:peers.length}:null;}
    function statusHTML(t,d){const x=risk(t,d);return `<div class="sv-risk ${x.kind}">${esc(x.text)}</div>`;}
    function metrics(t){return [['Market cap',usd(t.market_cap),'Reported token valuation'],['Liquidity',usd(t.liquidity),'Reported USD liquidity in the indexed pool'],['5m volume',usd(t.vol_m5),'Value traded during the last five minutes'],['Buys / sells',`${num(t.buys_m5)??'—'} / ${num(t.sells_m5)??'—'}`,'Transaction counts, not unique traders'],['5m change',pct(t.chg_m5),'Price change over five minutes'],['Pool age',age(t.age_h),'Age of indexed trading pool, not necessarily token mint']].map(([k,v,h])=>`<div class="sv-data-tile" title="${esc(h)}"><span>${esc(k)}</span><strong class="${k==='5m change'?(num(t.chg_m5)>0?'up':num(t.chg_m5)<0?'dn':''):''}">${esc(v)}</strong></div>`).join('');}
    function card(t,{chart='',compact=false}={}){const match=related(t), rk=risk(t);const marked=match&&rk.kind!=='critical';return `<article class="performer-card sv-token-card ${marked?'priority-card':''}" data-card-address="${esc(t.address)}"><div class="sv-coin-head"><div class="sv-coin-icon">${esc((t.symbol||'?').slice(0,2))}</div><div class="sv-coin-title"><button class="token-name" data-token="${esc(t.address)}">${esc(t.symbol||'Unknown')}</button><div class="performer-name">${esc(t.name||'')}</div>${statusHTML(t)}</div>${scoreHTML(t)}</div><p class="sv-coin-description">${esc(description(t))}</p>${marked?`<div class="sv-match" title="Name or metadata match only; no verified affiliation">◈ Related narrative: ${esc(match.topic)} · ${match.peers} other tracked asset${match.peers===1?'':'s'}</div>`:''}${compact?`<div class="sv-compact-values"><span>Cap ${usd(t.market_cap)}</span><span>Liquidity ${usd(t.liquidity)}</span><strong class="${num(t.chg_m5)<0?'dn':'up'}">${pct(t.chg_m5)} · 5m</strong></div>`:`<div class="sv-card-metrics">${metrics(t)}</div>`}${chart}<div class="performer-footer"><span>Open token inspector ↗</span><button data-watch="${esc(t.address)}" aria-label="Toggle watchlist">☆</button></div></article>`;}
    function setTokens(tokens){records=new Map(tokens.filter(t=>valid(t.address)).map(t=>[t.address,t]));}
    function scout(root){const matches=[...groups()].filter(([,items])=>items.length>1&&items.some(t=>related(t)));root.innerHTML=`<div class="workspace-panel sv-page-help"><h3>Related narratives, automatically</h3><p>Groups of already tracked Solana tokens that share a possible theme. Amber marks pools under six hours old with another tracked thematic match, not a prediction or a recommendation. Names and descriptions are not proof of affiliation.</p></div>${matches.map(([k,items])=>`<section class="sv-narrative-group"><div class="performer-header"><h3>${esc(k)}</h3><span class="panel-subtitle">${items.length} possible matches</span></div><div class="sv-card-grid">${[...items].sort((a,b)=>(num(a.age_h)??Infinity)-(num(b.age_h)??Infinity)).map(t=>card(t)).join('')}</div></section>`).join('')||'<div class="workspace-panel empty-state">No shared themes identified in the current tracked set. New matches appear automatically as data arrives.</div>'}`;}
    window.SanctionUI={setTokens,lookup:a=>records.get(a),card,scoreHTML,risk,statusHTML,description,metrics,scout,topic,related,usd,pct,age,esc};
})();
