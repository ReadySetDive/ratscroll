// ==UserScript==
// @name         ratscroll
// @description  Instagram web without Reels, ads, suggested posts or app nags
// @version      2.1.0
// @match        https://www.instagram.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @updateURL    https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll.user.js
// @downloadURL  https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll.user.js
// ==/UserScript==

(() => {
// keep in sync with @version (read by ratscroll-update-badge.user.js)
document.documentElement.dataset.noReelsVersion = '2.1.0';

const OPT = { ads: true, suggested: true, prompts: true, followingFeed: false };
const STATS = window.__noReels = { reel: 0, ad: 0, suggested: 0, domFallback: 0 };

/* ---------- 1. Data layer: drop items before React renders them ---------- */
// Field names from "Instagram Distraction Free" (GreasyFork 562400) + product_type 'clips'. Verify with __noReels.
function why(n) {
  if (!n || typeof n !== 'object') return null;
  const m = n.media || {};
  if (m.product_type === 'clips') return 'reel';
  if (OPT.ads && (n.ad || m.ad_id || m.is_sponsored === true || m.product_type === 'ad')) return 'ad';
  if (OPT.suggested && (n.suggested_users || n.explore_story)) return 'suggested';
  return null;
}
function clean(o, d = 0) {
  if (!o || typeof o !== 'object' || d > 14) return;
  const c = o.xdt_api__v1__feed__timeline__connection;
  if (c && Array.isArray(c.edges)) c.edges = c.edges.filter(e => { const r = why(e?.node); if (r) STATS[r]++; return !r; });
  if (OPT.ads && o.xdt_injected_story_units) o.xdt_injected_story_units.ad_media_items = [];
  for (const k in o) clean(o[k], d + 1);
}
const _parse = JSON.parse;
JSON.parse = function (text, rev) {
  const data = _parse.call(this, text, rev);
  if (typeof text === 'string' && (text.includes('feed__timeline') || text.includes('injected_story_units'))) {
    try { clean(data); } catch {}
  }
  return data;
};
Response.prototype.json = async function () { return JSON.parse(await this.text()); };

/* ---------- 2. Navigation: Reels feed + app deep links ---------- */
const isReels = p => /^\/reels(\/|$)/.test(p);
function route() {
  if (isReels(location.pathname)) return location.replace('/direct/inbox/');
  if (OPT.followingFeed && location.pathname === '/' && !location.search) location.replace('/?variant=following');
}
for (const f of ['pushState', 'replaceState']) {
  const orig = history[f];
  history[f] = function (...a) { const r = orig.apply(this, a); route(); return r; };
}
addEventListener('popstate', route);
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (!a) return;
  const h = a.getAttribute('href') || '';
  if (/^(instagram|intent):/i.test(h) || isReels(new URL(a.href, location.href).pathname)) {
    e.preventDefault(); e.stopImmediatePropagation();
  }
}, true);
route();

/* ---------- 3. CSS ---------- */
document.documentElement.append(Object.assign(document.createElement('style'), { textContent: `
  a[href^="/reels"], a:has(svg[aria-label="Reels"]) { display: none !important; }
  .nr-blank { visibility: hidden !important; pointer-events: none !important; }` }));

/* ---------- 4. DOM fallback (first-screen data, missed fields) ---------- */
const AD = /^(Sponsored|Ad|Paid partnership.*)$/i;
const SUGGESTED = /^(Suggested for you|Suggested posts?|Suggestions for you)$/i;
const CTA = /^(Learn more|Shop now|Install now|Sign up|Book now)$/i;
const APP_LINKS = 'a[href*="apps.apple.com"],a[href*="itunes.apple.com"],a[href*="play.google.com"],a[href^="instagram://"],a[href^="intent://"]';
const APP_TEXT = /^((use|open|get|download)( the)?( instagram)? app|open instagram)$/i;
const PROMPT = /^(Turn on notifications|Add Instagram to your home screen\??)$/i;
const STRUCT = 'article, nav, main, [role="main"], [role="feed"], [role="dialog"]';

function texts(root, max = 80) {
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t, i = 0; (t = w.nextNode()) && i < max; i++) { const s = t.data.trim(); if (s) out.push(s); }
  return out;
}
const blank = (a, r) => { a.dataset.nr = r; a.classList.add('nr-blank'); STATS.domFallback++; };

// prefer a fixed/sticky bar; else the largest small (<80px) wrapper; never cross page structure
function bar(el) {
  let n = el, best = el;
  for (let i = 0; i < 8; i++) {
    const pos = getComputedStyle(n).position;
    if (pos === 'fixed' || pos === 'sticky') return n;
    const p = n.parentElement;
    if (!p || p === document.body || p.querySelector(STRUCT)) break;
    const h = p.getBoundingClientRect().height;
    if (h > 0 && h <= 80) best = p;
    n = p;
  }
  return best;
}
const hide = (n, r) => { if (n) { n.dataset.nr = r; n.style.setProperty('display', 'none', 'important'); } };

function unlockScroll() {
  for (const el of [document.documentElement, document.body])
    if (el && getComputedStyle(el).overflow === 'hidden') el.style.setProperty('overflow', 'auto', 'important');
}

/* ---------- 5. Reel jail: no swiping past the reel you opened ----------
   Covers the DM reel viewer (URL stays /direct/t/…, header says "Suggested")
   and single /reel/ pages. Two layers:
   a) any vertical scroll-snap container holding a <video> is frozen at the
      position it had when found (overflow hidden + scroll reset);
   b) backup: inside the DM viewer (identified by a "Send to chat" leaf),
      block touchmove / wheel so swipe gestures do nothing. */
function jailScrollers() {
  document.querySelectorAll('video').forEach(v => {
    if (v.closest('[data-nr-jail]')) return;
    for (let p = v.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight * 1.5 && /y|block|both/.test(cs.scrollSnapType)) {
        const pos = p.scrollTop;
        p.dataset.nrJail = 'snap';
        p.style.setProperty('overflow-y', 'hidden', 'important');
        p.addEventListener('scroll', () => { if (p.scrollTop !== pos) p.scrollTop = pos; });
        break;
      }
    }
  });
}
const stop = e => { e.preventDefault(); e.stopPropagation(); };
function jailDmViewer() {
  document.querySelectorAll('span,div,button').forEach(el => {
    if (el.children.length || !/^Send to chat$/i.test(el.textContent.trim())) return;
    let root = el;
    while (root.parentElement && root.parentElement !== document.body && root.getBoundingClientRect().height < innerHeight * 0.8) root = root.parentElement;
    if (root.dataset.nrJail) return;
    root.dataset.nrJail = 'dm';
    root.addEventListener('touchmove', stop, { passive: false, capture: true });
    root.addEventListener('wheel', stop, { passive: false, capture: true });
  });
}

function sweep() {
  route();
  jailScrollers();
  jailDmViewer();

  document.querySelectorAll('article:not([data-nr])').forEach(a => {
    if (a.querySelector('a[href^="/reel/"]')) return blank(a, 'reel');
    const t = texts(a);
    if (OPT.ads && (t.some(s => AD.test(s)) || t.some(s => CTA.test(s)))) return blank(a, 'ad');
    if (OPT.suggested && t.some(s => SUGGESTED.test(s))) return blank(a, 'suggested');
  });

  document.querySelectorAll(APP_LINKS).forEach(el => { if (!el.closest('[data-nr]')) hide(bar(el), 'applink'); });
  document.querySelectorAll('a,button,[role="button"],span').forEach(el => {
    if (el.children.length <= 1 && APP_TEXT.test(el.textContent.trim()) && !el.closest('[data-nr]')) hide(bar(el), 'apptext');
  });

  if (OPT.prompts) document.querySelectorAll('[role="dialog"]:not([data-nr])').forEach(d => {
    if (!texts(d, 40).some(s => PROMPT.test(s))) return;
    const btn = [...d.querySelectorAll('button,[role="button"]')]
      .find(b => /^(not now|cancel|close)$/i.test(b.textContent.trim() || b.getAttribute('aria-label') || ''));
    d.dataset.nr = 'prompt';
    if (btn) btn.click(); else hide(d, 'prompt');
    setTimeout(unlockScroll, 300);
  });
}

let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; sweep(); });
}).observe(document.documentElement, { childList: true, subtree: true });
setInterval(sweep, 1000);
})();
