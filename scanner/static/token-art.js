(() => {
  'use strict';
  const valid = s => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s || '');
  const cache = new Map(), pending = new Set(), broken = new Set();
  const TTL = 6 * 3600000, MISS = 10 * 60000, ERROR = 60000;
  let running = false, timer = 0, scheduled = false;
  function imageURL(raw) {
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
    } catch { return ''; }
  }
  function remember(mint, url, ttl) {
    if (cache.size > 3000) cache.delete(cache.keys().next().value);
    cache.set(mint, {url, until: Date.now() + ttl});
  }
  function lookup(mint) {
    const entry = cache.get(mint);
    if (entry && entry.until > Date.now()) return entry.url;
    pending.add(mint);
    if (!timer && !running) timer = setTimeout(flush, 150);
    return entry?.url || '';
  }
  async function flush() {
    timer = 0;
    if (running) return;
    running = true;
    try {
      while (pending.size) {
        const batch = [...pending].slice(0, 30);
        for (const a of batch) pending.delete(a);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch('https://api.dexscreener.com/tokens/v1/solana/' + batch.join(','), {signal: controller.signal, credentials:'omit', referrerPolicy:'no-referrer'});
          if (!response.ok) throw Error('HTTP '+response.status);
          const pairs = await response.json();
          if (!Array.isArray(pairs)) throw Error('Invalid token response');
          const best = new Map();
          for (const p of pairs) {
            const a = p?.baseToken?.address;
            if (p?.chainId !== 'solana' || !batch.includes(a)) continue;
            const url = imageURL(p?.info?.imageUrl);
            if (!url) continue;
            const liquidity = Number(p?.liquidity?.usd) || 0;
            if (!best.has(a) || liquidity > best.get(a).liquidity) best.set(a, {url, liquidity});
          }
          for (const a of batch) { const url = best.get(a)?.url || ''; remember(a, url, url ? TTL : MISS); pending.delete(a); }
        } catch {
          for (const a of batch) { remember(a, cache.get(a)?.url || '', ERROR); pending.delete(a); }
        } finally { clearTimeout(timeout); }
        schedule();
        if (pending.size) await new Promise(r => setTimeout(r, 350));
      }
    } finally { running = false; if (pending.size && !timer) timer = setTimeout(flush, 150); }
  }
  function draw(host, mint, label, large = false) {
    if (!valid(mint)) return;
    let badge = Array.from(host.children).find(x => x.classList.contains('sv-token-art'));
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'sv-token-art' + (large ? ' sv-token-art-large' : '');
      badge.setAttribute('aria-hidden', 'true');
      if (large && host.classList.contains('inspector-logo')) host.replaceChildren(badge);
      else host.prepend(badge);
    }
    const initials = String(label || '?').trim().replace(/^\$/, '').slice(0,2).toUpperCase() || '?';
    const url = lookup(mint);
    const key = mint + '|' + url + '|' + initials + '|' + broken.has(url);
    if (badge.dataset.artKey === key) return;
    badge.dataset.artKey = key;
    const fallback = document.createElement('span');
    fallback.className = 'sv-token-art-fallback'; fallback.textContent = initials;
    badge.replaceChildren(fallback);
    if (!url || broken.has(url)) return;
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => { fallback.hidden = true; img.classList.add('sv-art-loaded'); }, {once:true});
    img.addEventListener('error', () => { broken.add(url); img.remove(); fallback.hidden = false; }, {once:true});
    img.src = url; badge.append(img);
  }
  function scan() {
    scheduled = false;
    for (const node of document.querySelectorAll('[data-token], [data-mint], [data-token-address]')) {
      const mint = node.dataset.token || node.dataset.mint || node.dataset.tokenAddress;
      if (!valid(mint) || node.closest('#token-details')) continue;
      // Radar dots, icon-only action buttons and nested duplicate token links stay unchanged.
      if (node.matches('button,a') && (!node.textContent.trim() || node.style.position === 'absolute')) continue;
      if (node.querySelector('[data-token], [data-mint], [data-token-address]')) continue;
      const host = node.matches('.token-name,button,a') ? node : node.querySelector('.token-name,.coin-name,.token-symbol,.coin-symbol,.performer-name,h2,h3,h4,strong');
      if (!host || host.querySelector('img:not(.sv-token-art img)')) continue;
      const label = Array.from(host.childNodes).filter(n => !(n.nodeType === 1 && n.classList.contains('sv-token-art'))).map(n => n.textContent).join(' ').trim();
      if (label) draw(host, mint, label);
    }
    const header = document.querySelector('#token-details .inspector-header, #token-details .token-header, #token-details .token-inspector-header');
    if (header) {
      const mint = [...header.querySelectorAll('p,span,code,[data-mint]')].map(el => el.dataset.mint || el.textContent.trim()).find(valid) || (header.innerText.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/) || [])[0];
      const title = header.querySelector('h1,h2,h3,.token-name');
      const logo = header.querySelector('.inspector-logo,.token-avatar,.coin-avatar');
      if (mint && title && !(logo && logo.querySelector('img:not(.sv-token-art img)'))) draw(logo || title, mint, Array.from(title.childNodes).filter(n => !(n.nodeType === 1 && n.classList.contains('sv-token-art'))).map(n => n.textContent).join(' ').split('/').pop(), true);
    }
  }
  function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(scan); } }
  function init() {
    new MutationObserver(records => { if (records.some(r => !r.target.closest?.('.sv-token-art'))) schedule(); }).observe(document.body, {subtree:true,childList:true,attributes:true,attributeFilter:['data-token','data-mint','data-token-address']});
    schedule(); setInterval(schedule, 60000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true}); else init();
})();
