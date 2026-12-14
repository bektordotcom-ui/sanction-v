
(() => {
  'use strict';
  const stages = ['New Pairs','Almost Bonded','Migrated'];
  const addressOK = x => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x || '');
  const number = x => x === null || x === undefined || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? null : Number(x);
  const aliases = {'new pairs':'New Pairs','almost bonded':'Almost Bonded','migrated':'Migrated'};
  const caps = {'New Pairs':7000,'Almost Bonded':8000,'Migrated':20000};
  const css = document.createElement('style');
  css.textContent = `#sv-priority-row{margin:0 0 18px;padding:16px;border:1px solid #745d36;border-radius:14px;background:#171b23;color:#e8bf82}#sv-priority-row h3{margin:0 0 5px;color:#e8bf82}#sv-priority-row p{margin:6px 0 12px;color:#aab5c4;font-size:12px}#sv-priority-list{display:flex;gap:10px;overflow-x:auto;padding:5px 2px 9px}#sv-priority-list button{min-width:220px;max-width:280px;text-align:left;display:flex;align-items:center;gap:9px;border:1px solid #745d36;border-radius:10px;background:#212531;color:#e8bf82;padding:12px;cursor:pointer;transition:transform .18s,box-shadow .18s}#sv-priority-list button:hover,#sv-priority-list button:focus-visible{transform:translateY(-3px);box-shadow:0 5px 16px #d6a65030}#sv-priority-list img{height:32px;width:32px;object-fit:cover;border-radius:50%}#sv-priority-list small{display:block;color:#b0bdcc;margin-top:4px}#sv-priority-list strong{display:block}#sv-priority-list button span{min-width:0;overflow-wrap:anywhere}@media(prefers-reduced-motion:reduce){#sv-priority-list button{transition:none}}`;
  document.head.append(css);
  // SANCTION PRIORITY VIEW FIX V2
  let priorityMode = false, internalRadarClick = false;
  const boundNavs = new WeakSet();
  const radarView = b => ['launches','launch','radar','launch-radar'].includes(b?.dataset.view) || /launch(?:pad)? radar/i.test(b?.textContent || '');
  function syncView(root, radar) {
    if (priorityMode && !radar?.classList.contains('active')) priorityMode = false;
    root.toggleAttribute('data-sv-priority-mode', priorityMode);
    const b = document.querySelector('#sv-priority-nav');
    if (b) {
      b.classList.toggle('active', priorityMode);
      b.setAttribute('aria-pressed', String(priorityMode));
    }
    if (radar) radar.toggleAttribute('data-sv-priority-source', priorityMode);
  }
  const viewCSS = document.createElement('style');
  viewCSS.textContent = `
    #page-content:not([data-sv-priority-mode]) > #sv-priority-row {display:none!important}
    #page-content[data-sv-priority-mode] > :not(#sv-priority-row) {display:none!important}
    #navigation [data-sv-priority-source].active {background:transparent!important;border-color:transparent!important;box-shadow:none!important;color:var(--muted,#91a8bd)!important}
    #navigation [data-sv-priority-source].active::before,#navigation [data-sv-priority-source].active::after {opacity:0!important}
    #navigation #sv-priority-nav.active {background:#e8bf8218!important;color:#e8bf82!important;border-color:#745d36!important;box-shadow:inset 3px 0 #e8bf82!important}
    #sv-priority-nav {cursor:pointer}
  `;
  document.head.append(viewCSS);
  let tokens = new Map(), settings = null, fetching = false, last = 0, timer;
  const label = el => {
    const s = el.textContent.trim().replace(/\s+/g,' ').toLowerCase();
    const m = s.match(/^(new pairs|almost bonded|migrated)(?:\s*\(?\d+\)?\s*(?:coins|tokens|pairs|pools)?)?$/);
    return m ? aliases[m[1]] : null;
  };
  function getBoards(root) {
    const heads = [...root.querySelectorAll('h2,h3,h4,h5,header,div,span,strong')].filter(e => !e.closest('#sv-priority-row') && label(e));
    const leaves = heads.filter(e => !heads.some(h => h !== e && e.contains(h)));
    const found = new Map();
    for (const e of leaves) {
      const stage = label(e);
      let parent = e;
      while (parent.parentElement && parent.parentElement !== root && !leaves.some(h => label(h) !== stage && parent.parentElement.contains(h))) parent = parent.parentElement;
      if (!found.has(stage) || parent.querySelectorAll('[data-token],[data-mint],[data-address]').length > found.get(stage).querySelectorAll('[data-token],[data-mint],[data-address]').length) found.set(stage,parent);
    }
    return found;
  }
  function matches(t, stage, config) {
    if (!t || !config) return false;
    const score = number(t.score), min = number(config.min_score);
    if (score === null || min === null || score < min || score < 0 || score > 100) return false;
    const age = number(t.age_h), cap = number(t.market_cap);
    // Membership in the rendered stage is authoritative for editable stage filters.
    // Also require measured market cap and age, without inferring a stage from age.
    if (age === null || age < 0 || cap === null || cap < 0) return false;
    for (const [setting, field, lower] of [['min_liquidity','liquidity',true],['min_market_cap','market_cap',true],['max_market_cap','market_cap',false],['min_volume','vol_m5',true],['max_age_hours','age_h',false]]) {
      const limit = number(config[setting]);
      if (limit === null || limit <= 0) continue;
      const v = number(t[field]);
      if (v === null || (lower ? v < limit : v > limit)) return false;
    }
    const s = t.security;
    if (!s || !Array.isArray(s.critical) || !Array.isArray(s.warnings) || s.critical.length || s.warnings.length) return false;
    return true;
  }
  const money = x => number(x) === null ? 'Unknown' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(Number(x));
  function draw() {
    const root = document.querySelector('#page-content');
    if (!root) return;
    const boards = getBoards(root);
    const radar = [...document.querySelectorAll('#navigation [data-view]')].find(radarView);
    syncView(root, radar);
    let row = document.querySelector('#sv-priority-row');
    if (!radar?.classList.contains('active')) { row?.remove(); return; }
    const pageTitle = document.querySelector('#page-title');
    const pageDescription = document.querySelector('#page-description');
    if (priorityMode) {
      if (pageTitle && pageTitle.textContent !== 'Priority Radar') pageTitle.textContent = 'Priority Radar';
      const description = 'Tracked coins matching your existing scanner and launch-stage filters.';
      if (pageDescription && pageDescription.textContent !== description) pageDescription.textContent = description;
    }
    if (!row) {
      row = document.createElement('section'); row.id = 'sv-priority-row';
      const h = document.createElement('h3'); h.textContent = 'Priority Radar';
      const p = document.createElement('p'); p.id = 'sv-priority-status';
      const list = document.createElement('div'); list.id = 'sv-priority-list';
      row.append(h,p,list); root.prepend(row);
    }
    const list = row.querySelector('#sv-priority-list');
    const status = row.querySelector('#sv-priority-status');
    const candidates = new Map();
    if (boards.size === 3 && settings) for (const [stage, board] of boards) {
      for (const node of board.querySelectorAll('[data-token],[data-mint],[data-address]')) {
        const address = node.dataset.token || node.dataset.mint || node.dataset.address;
        if (!addressOK(address) || candidates.has(address)) continue;
        const t = tokens.get(address);
        if (!matches(t,stage,settings)) continue;
        candidates.set(address,{t,stage,node});
      }
    }
    const sorted = [...candidates.values()].sort((a,b)=>Number(b.t.score)-Number(a.t.score));
    const message = boards.size !== 3 ? 'Waiting for all three launch stages. No stage is guessed.' : !settings || number(settings.min_score) === null ? 'Waiting for scanner settings, including minimum score.' : sorted.length ? `${sorted.length} tracked filter matches. Amber marks a filter match, not safety or a buy signal.` : 'No tracked coins currently meet the scanner filters with no reported security flags.';
    if (status.textContent !== message) status.textContent = message;
    const signature = JSON.stringify(sorted.map(({t,stage})=>[t.address,t.symbol,t.score,t.market_cap,t.liquidity,t.vol_m5,t.buys_m5,t.sells_m5,t.chg_m5,t.age_h,stage]));
    if (list.dataset.signature === signature) return;
    list.dataset.signature = signature;
    list.replaceChildren();
    for (const {t,stage,node} of sorted) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.token = t.address;
      const source = node.closest('.performer-card,.token-card,.launch-card,.stage-card')?.querySelector('img') || node.querySelector('img');
      if (source) { const im = source.cloneNode(false); im.removeAttribute('id'); im.alt = ''; button.append(im); }
      const block = document.createElement('span'); const title = document.createElement('strong'); title.textContent = `${t.symbol || t.name || t.address.slice(0,8)} · ${t.score}/100`;
      const state = document.createElement('small'); state.textContent = stage;
      const details = document.createElement('small'); details.textContent = `Cap ${money(t.market_cap)} · Liq ${money(t.liquidity)} · 5m vol ${money(t.vol_m5)}`;
      const metrics = document.createElement('small'); metrics.textContent = `Buys/sells ${t.buys_m5 ?? '?'}/${t.sells_m5 ?? '?'} · 5m ${t.chg_m5 ?? '?'}% · ${Math.round(Number(t.age_h)*60)}m`;
      const risk = document.createElement('small'); risk.textContent = 'No flags reported; safety unverified';
      block.append(title,state,details,metrics,risk); button.append(block); list.append(button);
    }
  }
  function nav() {
    const n = document.querySelector('#navigation'); if (!n) return;
    const radar = [...n.querySelectorAll('[data-view]')].find(radarView);
    if (!radar) return;
    if (!boundNavs.has(n)) {
      boundNavs.add(n);
      n.addEventListener('click', event => {
        const item = event.target.closest('[data-view]');
        if (!item || internalRadarClick) return;
        priorityMode = false;
        const root = document.querySelector('#page-content');
        if (root) syncView(root, radar);
        queueMicrotask(draw);
      }, true);
    }
    for (const b of n.querySelectorAll('[data-view]')) {
      if (!['scout','narratives','narrative','narrative-scout'].includes(b.dataset.view) && !/narrative scout/i.test(b.textContent)) continue;
      if (b.hidden) continue;
      b.hidden = true; b.style.display = 'none';
      if (b.classList.contains('active')) radar.click();
    }
    if (!n.querySelector('#sv-priority-nav')) {
      const b = document.createElement('button'); b.id = 'sv-priority-nav'; b.className = 'nav-item'; b.textContent = '◈ Priority Radar';
      b.type = 'button';
      b.addEventListener('click',()=>{
        priorityMode = true;
        if (!radar.classList.contains('active')) {
          internalRadarClick = true;
          try { radar.click(); } finally { internalRadarClick = false; }
        }
        draw();
        document.querySelector('#sv-priority-row')?.scrollIntoView({block:'start'});
      }); radar.after(b);
    }
  }
  async function refresh() {
    if (fetching) return;
    fetching = true;
    try {
      const responses = await Promise.all([window.SanctionData.fetch('/api/tokens',{cache:'no-store'}),window.SanctionData.fetch('/api/settings',{cache:'no-store'})]);
      if (responses.some(r=>!r.ok)) throw Error('API unavailable');
      const [data,config] = await Promise.all(responses.map(r=>r.json()));
      if (!Array.isArray(data) || !config || typeof config !== 'object') throw Error('Unexpected response');
      tokens = new Map(data.filter(t=>addressOK(t.address)).map(t=>[t.address,t])); settings=config; last=Date.now();
    } catch(e) { settings=null; tokens=new Map(); }
    finally { fetching=false; draw(); }
  }
  function update() { nav(); draw(); }
  const observer = new MutationObserver(()=>{ clearTimeout(timer); timer=setTimeout(update,60); });
  observer.observe(document.body,{childList:true,subtree:true});
  update(); refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 5000);
})();
