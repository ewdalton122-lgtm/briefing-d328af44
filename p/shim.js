/* Present-mode adapter for briefings published before the presenter layer existed.
   Runs at the end of present.html (before DOMContentLoaded), so it can shape the deck before the Present controller starts.
   - Presenter pack: private notes and presenter-only slides, opened once from a private link (#pack=...) and kept
     only in this browser (localStorage). Nothing in the pack is ever published.
   - window.PZ: the small navigation API the presenter layer uses (go, goId, cur, setCore, realign) plus pz:slide events. */
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const deck = $('#pz-deck'); if (!deck) return;
  if (/[?&]preview=1/.test(location.search)) HTMLElement.prototype.focus = function () { };
  const KEYP = 'pz.pack:' + location.pathname;

  /* ---------- presenter pack ---------- */
  let pack = null;
  const m = /(?:^#|&)pack=([A-Za-z0-9_\-]+|clear)/.exec(location.hash);
  if (m) {
    if (m[1] === 'clear') { localStorage.removeItem(KEYP); }
    else {
      try {
        const b = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
        pack = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0))));
        localStorage.setItem(KEYP, JSON.stringify(pack));
      } catch (e) { pack = null; }
    }
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (!pack) { try { pack = JSON.parse(localStorage.getItem(KEYP) || 'null'); } catch (e) { pack = null; } }
  window.PZPACK = pack;

  if (pack) {
    const CH = {}; $$('[data-ch-go]').forEach(b => CH[b.dataset.chGo] = ($('span', b) || b).textContent.trim());
    // presenter-only slides
    (pack.add || []).forEach(a => {
      if ($('#s-' + a.id)) return;
      const theme = a.theme || 'dark';
      const sec = document.createElement('section');
      sec.className = `pz ${theme} ${a.cls || ''}`; sec.id = 's-' + a.id;
      sec.dataset.id = a.id; sec.dataset.ch = String(a.ch); const tt = document.createElement('textarea'); tt.innerHTML = a.title.replace(/<[^>]+>/g, ''); sec.dataset.title = tt.value;
      if (a.opt) sec.dataset.opt = '1';
      sec.innerHTML = `${theme === 'dark' ? '<div class="grid-bg"></div>' : ''}<div class="pz-in"><header class="pz-h"><span class="kicker">${a.kicker || CH[String(a.ch)] || ''}</span><h2>${a.title}</h2></header><div class="pz-b">${a.body}</div></div>`;
      const ref = a.after && $('#s-' + a.after), before = a.before && $('#s-' + a.before);
      if (before) before.before(sec); else if (ref) ref.after(sec); else { const nx = $('#s-next'); nx ? nx.before(sec) : deck.appendChild(sec); }
    });
    // core path: everything not listed becomes optional (hidden when Core path is on)
    if (pack.core && pack.core.length) {
      const core = new Set(['cover', ...pack.core]);
      $$('.pz', deck).forEach(s => { if (core.has(s.dataset.id)) { delete s.dataset.opt; const k = $('.pz-h .kicker', s); if (k) k.innerHTML = k.innerHTML.replace(/^Optional\s*(&middot;|·)\s*/, ''); } else s.dataset.opt = '1'; });
      const seen = 'pz.packcore:' + (pack.v || '1');
      if (pack.coreDefault && !localStorage.getItem(seen)) { localStorage.setItem('pz.core', '1'); localStorage.setItem(seen, '1'); }
    }
    // the use cases to lead with
    if (pack.ucFocus) {
      $$('.pz-uc', deck).slice(0, pack.ucFocus).forEach(b => {
        b.classList.add('pz-uc-focus'); const t = document.createElement('span'); t.className = 'pz-uc-tag'; t.textContent = pack.ucFocusLabel || 'Start here'; b.appendChild(t);
      });
    }
  }

  /* ---------- navigation API (only if the Present controller doesn't provide one) ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    if (window.PZ) return;
    const all = () => $$('.pz', deck);
    const vis = () => all().filter(s => !s.classList.contains('pz-hide') && s.offsetParent !== null);
    let cur = 0, lock = 0, lastId = null;
    const emit = el => {
      const v = vis(); const i = v.indexOf(el); if (i < 0) return; cur = i;
      if (el.dataset.id === lastId) return; lastId = el.dataset.id;
      document.dispatchEvent(new CustomEvent('pz:slide', { detail: { id: el.dataset.id, i, n: v.length, core: localStorage.getItem('pz.core') === '1' } }));
    };
    const at = () => { const mid = deck.scrollTop + deck.clientHeight * 0.5; return vis().find(s => s.offsetTop <= mid && s.offsetTop + s.offsetHeight > mid); };
    const io = new IntersectionObserver(() => { if (Date.now() < lock) return; const s = at(); s && emit(s); }, { root: deck, threshold: [0, 0.5, 1] });
    all().forEach(s => io.observe(s));
    deck.addEventListener('scroll', () => { if (Date.now() < lock) return; clearTimeout(deck._pzt); deck._pzt = setTimeout(() => { const s = at(); s && emit(s); }, 120); }, { passive: true });
    function go(i, smooth = true) {
      const v = vis(); if (!v.length) return; i = Math.max(0, Math.min(v.length - 1, i));
      if (document.hidden) smooth = false;
      lock = Date.now() + (smooth ? 900 : 150); lastId = null; emit(v[i]);
      if (smooth) v[i].scrollIntoView({ behavior: 'smooth', block: 'start' });
      else { deck.style.scrollBehavior = 'auto'; deck.scrollTop = v[i].offsetTop; requestAnimationFrame(() => deck.style.scrollBehavior = ''); }
    }
    window.PZ = {
      go, cur: () => cur,
      goId: (id, smooth = true) => { const el = $('#s-' + id); const i = vis().indexOf(el); if (i >= 0) go(i, smooth); },
      setCore: on => { const now = localStorage.getItem('pz.core') === '1'; if (now !== !!on) { const b = $('[data-tool=core]'); b && b.click(); } },
      realign: () => go(cur, false)
    };
    // keep in step with the controller's own keys, clicker and rail
    document.addEventListener('keydown', () => { lock = 0; }, true);
    setTimeout(() => { const s = at(); s && emit(s); }, 500);
  });
})();
