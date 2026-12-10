/* Presenter layer for Present mode.
   - Stage fit: every slide is centred and scaled to fill the screen it is shown on.
   - Start chooser: "This screen" or "With speaker console".
   - Speaker console (present.html?console=1): live previews of this slide and the next, speaker notes, timers,
     back/next, black screen, core path and a jump list. Kept in sync with the audience window over BroadcastChannel.
   - Preview mode (present.html?preview=1): a chrome-less copy used for the console's live previews.
   Notes come from <script type="application/json" id="pz-notes">{"deck": "...", "slides": {"<id>": {...}}}</script>. */
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const Q = new URLSearchParams(location.search);
  const MODE = Q.get('console') ? 'console' : Q.get('preview') ? 'preview' : 'stage';
  document.documentElement.classList.add('pz-mode-' + MODE);
  if (MODE === 'preview') HTMLElement.prototype.focus = function () { };   // previews must never take keyboard focus from the console
  const CH_NAME = 'pz:' + location.pathname;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mmss = s => { s = Math.max(0, Math.floor(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

  function notesData() {
    let d = {};
    try { d = JSON.parse(($('#pz-notes') || {}).textContent || '{}'); } catch (e) { d = {}; }
    const P = window.PZPACK;   // private presenter pack (kept only in this browser)
    if (P) { d.deck = P.deck || d.deck; d.slides = Object.assign({}, d.slides || {}, P.slides || {}); d.pack = true; if (P.planSecs) d.planSecs = P.planSecs; }
    return d;
  }

  /* ---------------- stage fit ---------------- */
  const FIT = { minZ: 0.62, maxZ: 1.6, minLayoutW: 980, maxLayoutW: 1320 };
  function fitOne(sec) {
    const inner = $('.pz-in', sec); if (!inner || sec.offsetParent === null && !sec.classList.contains('pz-cover')) return;
    const cs = getComputedStyle(sec);
    const availW = sec.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const availH = innerHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (innerWidth < 900) { inner.style.zoom = ''; inner.style.width = ''; inner.style.maxWidth = ''; return; }
    const set = z => { inner.style.zoom = z; inner.style.maxWidth = 'none'; inner.style.width = Math.min(FIT.maxLayoutW, availW / z) + 'px'; return inner.getBoundingClientRect().height; };
    // the largest scale at which the slide still fits, without squeezing the layout narrower than minLayoutW
    let hi = Math.min(FIT.maxZ, Math.max(1, availW / FIT.minLayoutW)), lo = FIT.minZ;
    if (set(hi) <= availH) { sec.dataset.fit = hi.toFixed(2); return; }
    for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (set(m) <= availH) lo = m; else hi = m; }
    set(lo); sec.dataset.fit = lo.toFixed(2);
  }
  let fitT = 0;
  function fitAll() {
    if (MODE === 'console') return;
    $$('.pz').forEach(s => { if (!s.classList.contains('pz-hide')) fitOne(s); });
    window.PZ && window.PZ.realign && window.PZ.realign();
  }
  const fitSoon = (d = 120) => { clearTimeout(fitT); fitT = setTimeout(fitAll, d); };

  document.addEventListener('DOMContentLoaded', () => {
    const deck = $('#pz-deck'); if (!deck) return;
    if (MODE === 'console') return startConsole();
    document.documentElement.classList.add('pz-fit');
    fitSoon(30); addEventListener('load', () => fitSoon(60)); addEventListener('resize', () => fitSoon());
    document.fonts && document.fonts.ready.then(() => fitSoon(20));
    new MutationObserver(() => fitSoon(250)).observe(deck, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    if (MODE === 'preview') return startPreview();
    startStage();
  });

  /* ---------------- preview (inside the console) ---------------- */
  function startPreview() {
    addEventListener('message', e => {
      if (e.origin !== location.origin || !e.data || !e.data.pzPreview) return;
      const d = e.data.pzPreview;
      if (d.core != null && window.PZ && window.PZ.setCore) window.PZ.setCore(!!d.core);
      if (d.id && window.PZ) { window.PZ.goId(d.id, false); liveSlide(d.id); }
    });
    parent !== window && parent.postMessage({ pzPreviewReady: true }, location.origin);
  }

  /* private notes: encrypted at p/notes.bin, opened with the presenter's notes code, kept in this browser */
  const PACK_KEY = 'pz.pack:' + location.pathname, CODE_KEY = 'pz.packcode:' + location.pathname;
  const b64u8 = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
  async function fetchNotes() { try { const r = await fetch('p/notes.bin', { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; } }
  async function openNotes(enc, code) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(code).trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64u8(enc.salt), iterations: enc.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u8(enc.iv) }, key, b64u8(enc.ct))));
  }
  // returns 'fresh' | 'updated' (stored a newer script) | 'need-code' | 'none'
  async function syncNotes() {
    const enc = await fetchNotes(); if (!enc || !enc.ct) return 'none';
    const P = window.PZPACK, code = localStorage.getItem(CODE_KEY);
    if (P && enc.v && P.v === enc.v) return 'fresh';
    if (!code) return 'need-code';
    try { const pack = await openNotes(enc, code); localStorage.setItem(PACK_KEY, JSON.stringify(pack)); return 'updated'; } catch (e) { return 'need-code'; }
  }
  // the slide on screen gets .pz-live, so its animations (re)play when it is shown
  function liveSlide(id) {
    $$('#pz-deck .pz').forEach(sec => { const on = sec.dataset.id === id; if (on && !sec.classList.contains('pz-live')) { sec.classList.remove('pz-live'); void sec.offsetWidth; } sec.classList.toggle('pz-live', on); });
  }
  /* ---------------- stage (audience window) ---------------- */
  function startStage() {
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel(CH_NAME) : null;
    let last = null;
    const send = () => bc && last && bc.postMessage(Object.assign({ type: 'state', w: innerWidth, h: innerHeight, black: document.body.classList.contains('pz-black') }, last));
    document.addEventListener('pz:slide', e => { last = e.detail; send(); liveSlide(e.detail.id); });
    if (bc) bc.onmessage = e => {
      const m = e.data || {}, P = window.PZ; if (!P) return;
      if (m.type === 'hello') send();
      else if (m.type === 'next') P.go(P.cur() + 1);
      else if (m.type === 'prev') P.go(P.cur() - 1);
      else if (m.type === 'goto') m.id ? P.goId(m.id) : P.go(m.i);
      else if (m.type === 'black') { black(m.on); }
      else if (m.type === 'core') P.setCore(!!m.on);
      else if (m.type === 'reload') location.reload();
    };
    addEventListener('resize', () => setTimeout(send, 200));
    setInterval(send, 3000);   // heartbeat so the console knows the audience window is still there

    // black screen (B): for discussion pauses
    const blk = document.createElement('div'); blk.className = 'pz-blackout'; blk.innerHTML = '<span>Paused for discussion</span>'; document.body.appendChild(blk);
    function black(on) { document.body.classList.toggle('pz-black', on == null ? !document.body.classList.contains('pz-black') : !!on); send(); }
    blk.onclick = () => black(false);

    // rail button + keys
    const tools = $('.pz-tools');
    if (tools) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.tool = 'console'; b.title = 'Speaker console (S)'; b.className = 'pz-con-btn';
      b.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="2.5" y="4" width="13" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="17.5" y="7" width="4" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6 19h6M9 14v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Speaker console';
      tools.insertBefore(b, tools.firstChild.nextSibling); b.addEventListener('click', e => { e.stopPropagation(); openConsole(); });
    }
    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return;
      if (!$('.pz-modal') || !$('.pz-modal').hidden) return;
      const k = e.key.toLowerCase();
      if ($('.pz-choose')) return;
      if (k === 's') { e.preventDefault(); openConsole(); }
      else if (k === 'b' || k === '.') { e.preventDefault(); black(); }
      else if (document.body.classList.contains('pz-black') && /arrow|page| /.test(k)) black(false);
    }, true);

    syncNotes().then(r => { if (r === 'updated') location.reload(); });
    // start chooser
    const seen = sessionStorage.getItem('pz.chooser') === '1';
    if (!seen && !Q.get('nochooser') && (window.PZPACK || Q.get('chooser'))) showChooser();   // presenters only: customers browsing Present aren't asked
    function showChooser() {
      const d = notesData();
      const el = document.createElement('div'); el.className = 'pz-choose'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'How are you presenting?');
      el.innerHTML = `<div class="pz-choose-in">
        <span class="kicker">Present mode${d.deck ? ' · ' + esc(d.deck) : ''}</span>
        <h2>How are you presenting?</h2>
        <div class="pz-choose-g">
          <button type="button" class="pz-opt" data-c="stage"><span class="pz-opt-ic"><svg viewBox="0 0 48 32" aria-hidden="true"><rect x="3" y="3" width="42" height="24" rx="3"/><path d="M18 31h12"/></svg></span>
            <b>This screen</b><small>Present from this window. Arrow keys or a clicker move the slides.</small><em>Enter</em></button>
          <button type="button" class="pz-opt hot" data-c="console"><span class="pz-opt-ic"><svg viewBox="0 0 48 32" aria-hidden="true"><rect x="2" y="5" width="26" height="17" rx="2.5"/><rect x="32" y="9" width="14" height="17" rx="2"/><path d="M10 28h10M35 13h8M35 17h8M35 21h5"/></svg></span>
            <b>With speaker console</b><small>Share this window. A second window opens with your notes, timer, the next slide and Back / Next.</small><em>S</em></button>
        </div>
        <p class="pz-choose-tip">Tip: share this window (press F for full screen) and keep the console on your laptop screen. Press S any time to reopen it.</p>
      </div>`;
      document.body.appendChild(el);
      const done = c => { sessionStorage.setItem('pz.chooser', '1'); el.classList.add('out'); setTimeout(() => el.remove(), 260); if (c === 'console') openConsole(); const dk = $('#pz-deck'); dk && dk.focus(); };
      $$('[data-c]', el).forEach(b => b.onclick = () => done(b.dataset.c));
      const key = e => { if (!document.body.contains(el)) return document.removeEventListener('keydown', key, true);
        if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('stage'); }
        else if (e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); done('console'); } };
      document.addEventListener('keydown', key, true);
      setTimeout(() => $('.pz-opt.hot', el) && $('.pz-opt.hot', el).focus(), 50);
    }
    function openConsole() {
      const w = window.open(location.pathname + '?console=1', 'pz-console', 'popup=yes,width=1360,height=860');
      if (!w) { alert('Allow pop-ups for this site to open the speaker console, or open present.html?console=1 in a new window.'); return; }
      try { w.focus(); } catch (e) { }
    }
  }

  /* ---------------- speaker console ---------------- */
  function startConsole() {
    document.title = 'Speaker console · ' + document.title;
    const ND = notesData(), NS = ND.slides || {};
    const all = $$('#pz-deck .pz').map(s => ({ id: s.dataset.id, ch: s.dataset.ch, title: (s.dataset.title || '').replace(/<[^>]*>/g, '').replace(/&quot;/g, '"'), opt: !!s.dataset.opt,
      lead: ((s.querySelector('.pz-lead, .pz-sub') || {}).textContent || '').trim() }));
    const chapters = {}; $$('[data-ch-go]').forEach(b => chapters[b.dataset.chGo] = ($('span', b) || b).textContent.trim()); chapters['0'] = chapters['0'] || 'Welcome';
    let core = localStorage.getItem('pz.core') === '1';
    const list = () => all.filter(s => !(core && s.opt));
    let st = null, conn = false, stageW = 1600, stageH = 900, black = false;
    let fs = +(localStorage.getItem('pz.con.fs') || 19);

    const root = document.createElement('div'); root.className = 'pzc';
    root.innerHTML = `
    <header class="pzc-h">
      <div class="pzc-brand"><span class="pzc-dot" data-conn></span><b>Speaker console</b><span class="pzc-deck">${esc(ND.deck || '')}</span>${ND.pack ? '<span class="pzc-pack" title="Private notes are stored only in this browser">Private notes on</span>' : ''}</div>
      <div class="pzc-pos"><span data-chap></span><b data-pos>–</b></div>
      <div class="pzc-time">
        <div class="pzc-clock"><small>Elapsed</small><b data-el>00:00</b></div>
        <div class="pzc-clock"><small>This slide</small><b data-sl>00:00</b></div>
        <div class="pzc-clock" data-pace-box hidden><small>Pace</small><b data-pace>On pace</b></div>
        <div class="pzc-clock"><small>Clock</small><b data-clock>--:--</b></div>
        <button type="button" class="pzc-ib" data-timer title="Start or pause the timer (T)"><span>Pause</span></button>
        <button type="button" class="pzc-ib" data-reset title="Reset the timer">Reset</button>
      </div>
      <div class="pzc-tg">
        <button type="button" class="pzc-ib" data-core title="Hide optional slides (C)">Core path</button>
        <button type="button" class="pzc-ib" data-black title="Black screen for discussion (B)">Black screen</button>
        <button type="button" class="pzc-ib" data-fsm title="Smaller notes">A&minus;</button><button type="button" class="pzc-ib" data-fsp title="Larger notes">A+</button>
      </div>
    </header>
    <div class="pzc-wait" data-wait hidden><div><b>Waiting for the audience window</b><p>Open Present in another window (or press S there). This console follows it automatically.</p>
      <button type="button" class="pzc-btn solid" data-open>Open the audience window</button></div></div>
    <main class="pzc-m">
      <div class="pzc-left">
      <section class="pzc-now">
        <div class="pzc-lab"><span>Now showing</span><em data-black-lab hidden>Audience sees a black screen</em></div>
        <div class="pzc-pv" data-pv="cur"><iframe title="Current slide" tabindex="-1"></iframe></div>
        <div class="pzc-nav">
          <button type="button" class="pzc-btn" data-cprev>&larr; Back</button>
          <button type="button" class="pzc-btn solid big" data-cnext>Next &rarr;</button>
        </div>
      </section>
      <section class="pzc-next">
        <div class="pzc-lab"><span>Up next</span></div>
        <div class="pzc-pv" data-pv="next"><iframe title="Next slide" tabindex="-1"></iframe></div>
        <div class="pzc-ntext"><b data-ntitle2></b><p class="pzc-nsay" data-nsay></p></div>
      </section>
      </div>
      <section class="pzc-notes">
        <form class="pzc-unlock" data-unlock hidden autocomplete="off">
          <b>Load your speaker script</b>
          <p>Your word-for-word notes are private. Enter your notes code once on this computer.</p>
          <div><input type="password" data-ucode placeholder="Notes code" aria-label="Notes code"><button type="submit" class="pzc-btn solid">Load notes</button></div>
          <small data-uerr></small>
        </form>
        <div class="pzc-lab"><span>Speaker notes</span><em data-target></em></div>
        <h1 data-title></h1>
        <div class="pzc-cue" data-cue hidden></div>
        <p class="pzc-say" data-say hidden></p>
        <ul class="pzc-pts" data-pts></ul>
        <div class="pzc-ask" data-ask hidden></div>
      </section>
    </main>
    <nav class="pzc-strip" data-strip aria-label="All slides"></nav>
    <footer class="pzc-keys"><span><kbd>&rarr;</kbd><kbd>Space</kbd> next</span><span><kbd>&larr;</kbd> back</span><span><kbd>B</kbd> black screen</span><span><kbd>T</kbd> timer</span><span><kbd>C</kbd> core path</span><span>Clickers work here too</span></footer>`;
    document.body.appendChild(root);
    root.style.setProperty('--pzc-fs', fs + 'px');

    const bc = 'BroadcastChannel' in window ? new BroadcastChannel(CH_NAME) : null;
    const send = m => bc && bc.postMessage(m);

    // live previews (chrome-less copies of the deck)
    const PV = {};
    $$('[data-pv]', root).forEach(box => {
      const f = $('iframe', box), k = box.dataset.pv;
      PV[k] = { box, f, ready: false, want: null };
      f.src = location.pathname + '?preview=1&nochooser=1';
      new ResizeObserver(() => scalePv(k)).observe(box);
    });
    addEventListener('message', e => {
      if (e.origin !== location.origin || !e.data || !e.data.pzPreviewReady) return;
      Object.values(PV).forEach(p => { if (p.f.contentWindow === e.source) { p.ready = true; p.want && pvGo(p, p.want); } });
    });
    function scalePv(k) {
      const p = PV[k]; const w = p.box.clientWidth; const s = w / stageW;
      p.box.style.height = Math.round(stageH * s) + 'px';
      p.f.style.width = stageW + 'px'; p.f.style.height = stageH + 'px'; p.f.style.transform = `scale(${s})`;
    }
    function pvGo(p, id) { p.want = id; if (p.ready) p.f.contentWindow.postMessage({ pzPreview: { id, core } }, location.origin); }

    // strip
    let stripKey = '';
    function renderStrip(curId) {
      const L = list(); let html = '', lastCh = null;
      const strip0 = $('[data-strip]', root), key = L.map(s => s.id).join(',');
      if (key === stripKey) {   // same slide list: just move the highlight, keep the scroll position stable
        $$('[data-go]', strip0).forEach(b => b.classList.toggle('on', b.dataset.go === curId));
        const on0 = $('.on', strip0); on0 && on0.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return;
      }
      stripKey = key;
      L.forEach((s, i) => {
        if (s.ch !== lastCh) { html += `<span class="pzc-chh">${s.ch === '0' ? '' : esc(s.ch) + ' · '}${esc(chapters[s.ch] || '')}</span>`; lastCh = s.ch; }
        html += `<button type="button" data-go="${esc(s.id)}" class="${s.id === curId ? 'on' : ''}${s.opt ? ' opt' : ''}"><i>${String(i + 1).padStart(2, '0')}</i>${esc(s.title)}</button>`;
      });
      const strip = $('[data-strip]', root); strip.innerHTML = html;
      $$('[data-go]', strip).forEach(b => b.onclick = () => send({ type: 'goto', id: b.dataset.go }));
      const on = $('.on', strip); on && on.scrollIntoView({ block: 'nearest', inline: 'center' });
    }

    // render current state
    let slideT0 = Date.now();
    function render() {
      $('[data-wait]', root).hidden = conn;
      $('[data-conn]', root).classList.toggle('on', conn);
      if (!st) { renderStrip(null); return; }
      const L = list(); const i = L.findIndex(s => s.id === st.id); const cur = L[i] || all.find(s => s.id === st.id) || {}; const nxt = L[i + 1];
      const N = NS[cur.id] || {};
      $('[data-pos]', root).textContent = `${i + 1} of ${L.length}`;
      $('[data-chap]', root).textContent = cur.ch === '0' ? 'Welcome' : `Chapter ${cur.ch} · ${chapters[cur.ch] || ''}`;
      $('[data-title]', root).innerHTML = esc(N.title || cur.title);
      const cue = $('[data-cue]', root); cue.hidden = !N.cue; cue.innerHTML = N.cue ? `<b>${esc(N.cueLabel || 'Cue')}</b>${esc(N.cue)}` : '';
      const say = $('[data-say]', root); say.hidden = !N.say; say.textContent = N.say || '';
      const pts = N.notes && N.notes.length ? N.notes : (cur.lead ? [cur.lead] : ['No notes for this slide.']);
      $('[data-pts]', root).innerHTML = pts.map(x => {
        const t = String(x).trim();
        if (/^\[.*\]$/.test(t)) return `<li class="do"><span>${esc(t.slice(1, -1))}</span></li>`;          // stage direction
        const w = /^([A-Z][A-Za-z]{1,14}):\s+(.*)$/.exec(t);                                               // another speaker's line
        if (w) return `<li class="who"><b>${esc(w[1])}</b>${esc(w[2])}</li>`;
        return `<li>${esc(t)}</li>`;
      }).join('');
      // pace: planned time at the start of this slide vs. the elapsed timer
      const before = L.slice(0, Math.max(0, i)).reduce((a, s2) => a + ((NS[s2.id] || {}).secs || 0), 0);
      paceAt = before; paceCur = (N.secs || 0);
      const ask = $('[data-ask]', root); ask.hidden = !N.ask; ask.innerHTML = N.ask ? `<b>Ask</b>${esc(N.ask)}` : '';
      $('[data-target]', root).textContent = N.time ? 'Aim for ' + N.time : '';
      $('[data-ntitle2]', root).textContent = nxt ? nxt.title : 'End of the deck';
      const NN = nxt ? (NS[nxt.id] || {}) : {};
      $('[data-nsay]', root).textContent = nxt ? (NN.say || (NN.notes && NN.notes[0]) || nxt.lead || '') : 'This is the last slide.';
      $('[data-pv=next]', root).classList.toggle('end', !nxt);
      pvGo(PV.cur, cur.id); if (nxt) pvGo(PV.next, nxt.id);
      $('[data-core]', root).classList.toggle('on', core);
      $('[data-black]', root).classList.toggle('on', black); $('[data-black-lab]', root).hidden = !black;
      $('[data-pv=cur]', root).classList.toggle('black', black);
      $('[data-cprev]', root).disabled = i <= 0; $('[data-cnext]', root).disabled = !nxt;
      renderStrip(cur.id);
    }

    if (bc) bc.onmessage = e => {
      const m = e.data || {}; if (m.type !== 'state') return;
      const changed = !st || st.id !== m.id; conn = true; clearTimeout(lostT); lostT = setTimeout(() => { conn = false; render(); }, 9000);
      if (changed) slideT0 = Date.now();
      if (m.core != null) core = !!m.core;
      black = !!m.black;
      if (m.w && m.h && (m.w !== stageW || m.h !== stageH)) { stageW = m.w; stageH = m.h; Object.keys(PV).forEach(scalePv); }
      const sig = [m.id, core, black, conn].join('|');
      st = m; if (sig !== lastSig || changed) { lastSig = sig; render(); }
    };
    let lastSig = '';
    let lostT = 0;
    send({ type: 'hello' });
    setTimeout(() => { if (!conn) render(); }, 1200);
    setInterval(() => { if (!conn) send({ type: 'hello' }); }, 2000);

    // timers
    let t0 = Date.now(), paused = false, pausedAt = 0;
    let paceAt = 0, paceCur = 0; const PLAN = ND.planSecs || 0;
    const tick = () => {
      const el = paused ? pausedAt : (Date.now() - t0) / 1000;
      if (PLAN) {
        const pb = $('[data-pace-box]', root), pv = $('[data-pace]', root); pb.hidden = false;
        // behind if we've used more than the plan allows by the end of this slide; ahead if we're well before its start
        const over = el - (paceAt + paceCur), under = paceAt - el;
        pb.classList.remove('late', 'early');
        if (over > 20) { pv.textContent = '+' + mmss(over) + ' behind'; pb.classList.add('late'); }
        else if (under > 45) { pv.textContent = mmss(under) + ' ahead'; pb.classList.add('early'); }
        else pv.textContent = 'On pace';
        pb.title = 'Plan: ' + mmss(PLAN) + ' total';
      }
      $('[data-el]', root).textContent = mmss(el);
      $('[data-sl]', root).textContent = mmss((Date.now() - slideT0) / 1000);
      $('[data-clock]', root).textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    };
    setInterval(tick, 500); tick();
    const toggleTimer = () => { if (paused) { t0 = Date.now() - pausedAt * 1000; paused = false; } else { pausedAt = (Date.now() - t0) / 1000; paused = true; }
      $('[data-timer] span', root).textContent = paused ? 'Resume' : 'Pause'; $('[data-timer]', root).classList.toggle('on', paused); };

    // controls
    const next = () => send({ type: 'next' }), prev = () => send({ type: 'prev' });
    $('[data-cnext]', root).onclick = next; $('[data-cprev]', root).onclick = prev;
    $('[data-timer]', root).onclick = toggleTimer;
    $('[data-reset]', root).onclick = () => { t0 = Date.now(); pausedAt = 0; slideT0 = Date.now(); tick(); };
    $('[data-core]', root).onclick = () => { core = !core; send({ type: 'core', on: core }); render(); };
    $('[data-black]', root).onclick = () => send({ type: 'black', on: !black });
    $('[data-open]', root).onclick = () => window.open(location.pathname + '?nochooser=1', 'pz-stage');
    const setFs = d => { fs = Math.max(15, Math.min(34, fs + d)); localStorage.setItem('pz.con.fs', fs); root.style.setProperty('--pzc-fs', fs + 'px'); };
    $('[data-fsm]', root).onclick = () => setFs(-2); $('[data-fsp]', root).onclick = () => setFs(2);
    addEventListener('keydown', e => {
      if (e.target && e.target.matches && e.target.matches('[data-ucode]')) return;
      e.stopImmediatePropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ' || k === 'Enter') { e.preventDefault(); next(); }
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); prev(); }
      else if (k.toLowerCase() === 'b' || k === '.') { e.preventDefault(); send({ type: 'black', on: !black }); }
      else if (k.toLowerCase() === 't') toggleTimer();
      else if (k.toLowerCase() === 'c') $('[data-core]', root).click();
      else if (k === 'Home') { const L = list(); L[0] && send({ type: 'goto', id: L[0].id }); }
    }, true);
    // private notes: refresh automatically, or ask for the notes code once
    syncNotes().then(async r => {
      if (r === 'updated') { send({ type: 'reload' }); setTimeout(() => location.reload(), 400); return; }
      if (r !== 'need-code') return;
      const enc = await fetchNotes(); const f = $('[data-unlock]', root); f.hidden = false;
      if (ND.pack) { $('b', f).textContent = 'An updated speaker script is ready'; }
      f.onsubmit = async ev => {
        ev.preventDefault(); const err = $('[data-uerr]', f); err.textContent = 'Checking…';
        try {
          const code = $('[data-ucode]', f).value; const pack = await openNotes(enc, code);
          localStorage.setItem(PACK_KEY, JSON.stringify(pack)); localStorage.setItem(CODE_KEY, String(code).trim().toLowerCase());
          err.textContent = 'Loaded. Refreshing both windows…';
          send({ type: 'reload' }); setTimeout(() => location.reload(), 500);
        } catch (x) { err.textContent = 'That code didn’t work. Check it and try again.'; }
      };
      setTimeout(() => $('[data-ucode]', f).focus(), 100);
    });
    // keep the keyboard (and clicker) on the console, never inside a preview
    setInterval(() => { const a = document.activeElement; if (a && a.tagName === 'IFRAME') { a.blur(); const u = $('[data-unlock]', root); u && !u.hidden ? $('[data-ucode]', u).focus() : window.focus(); } }, 700);
    render();
  }
})();
