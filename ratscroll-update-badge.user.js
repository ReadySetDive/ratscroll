// ==UserScript==
// @name         ratscroll – update badge
// @description  Shows a small badge on Instagram when a newer ratscroll is on GitHub
// @version      1.0.0
// @match        https://www.instagram.com/*
// @run-at       document-idle
// @inject-into  content
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @updateURL    https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll-update-badge.user.js
// @downloadURL  https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll-update-badge.user.js
// ==/UserScript==

const SRC = 'https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll.user.js';
const DAY = 864e5;

const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

(async () => {
  const installed = document.documentElement.dataset.noReelsVersion;
  if (!installed) return;

  let remote = await GM.getValue('remote', '');
  if (Date.now() - await GM.getValue('checked', 0) > DAY) {
    try {
      const r = await GM.xmlHttpRequest({ url: `${SRC}?t=${Date.now()}` });
      const m = r.responseText.match(/@version\s+(\S+)/);
      if (m) { remote = m[1]; await GM.setValue('remote', remote); await GM.setValue('checked', Date.now()); }
    } catch {}
  }
  if (!remote || !newer(remote, installed)) return;

  const b = Object.assign(document.createElement('div'), { textContent: '⬆', title: `ratscroll ${remote} available` });
  Object.assign(b.style, {
    position: 'fixed', left: '10px', bottom: '70px', zIndex: 2147483647,
    width: '28px', height: '28px', borderRadius: '50%', display: 'grid', placeItems: 'center',
    background: '#0095f6', color: '#fff', font: 'bold 15px system-ui', boxShadow: '0 1px 4px #0006', cursor: 'pointer'
  });
  b.onclick = () => { location.href = SRC; };
  document.body.append(b);
})();
