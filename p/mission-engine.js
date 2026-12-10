/* Mission engine v2 (in-UI edition): classic way ↔ agentic way, on real Salesforce screens.
   Everything you do and everything Agentforce does happens inside the Salesforce screen: typing goes into the
   real field, and each answer streams into place on the real UI (changed regions are revealed top to bottom,
   changed fields glow). The side panel only explains what is happening and why it matters.
   Data: data/missions/<id>.json. Steps: { img|html, title, body, why?, hotspot:{x,y,w,h} %, type? } */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const TICK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const fmt = s => { s = Math.max(0, Math.round(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const STATUS = { ga: 'Generally available', beta: 'Beta', preview: 'Public preview', pilot: 'Pilot', soon: 'Coming' };
  const cmpHTML = (c, cls = '') => `<div class="cmp ${cls}" data-classic="${c.classic}" data-agentic="${c.agentic}" data-lc="${c.lc}" data-la="${c.la}"></div>${c.illustrative ? '<p class="source mt8">Illustrative recreation.</p>' : ''}`;

  const EMBED = new URLSearchParams(location.search).get('embed') === '1';
  if (EMBED) {
    document.documentElement.classList.add('embed');
    document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-close], .m-backbtn, a[href="missions.html"], .m-x');
      if (t) { e.preventDefault(); e.stopPropagation(); parent.postMessage({ type: 'mission-close' }, '*'); } }, true);
  }
  async function boot() {
    const root = $('#mission'); if (!root) return;
    const id = new URLSearchParams(location.search).get('id') || 'setup';
    let M, index;
    try {
      [M, index] = await Promise.all([
        fetch(`data/missions/${id}.json`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); }),
        fetch('data/missions/index.json', { cache: 'no-cache' }).then(r => r.json())]);
    } catch (e) { root.innerHTML = '<div class="m-error wrap">We couldn\'t find that mission. <a href="missions.html">See all missions</a></div>'; return; }
    document.title = `${M.title} | Always powerful. Now agentic.`;
    render(root, M, index);
  }

  function render(root, M, index) {
    const order = index.missions.map(m => m.id);
    const nextId = order[(order.indexOf(M.id) + 1) % order.length];
    const nextMeta = index.missions.find(m => m.id === nextId);
    const group = (index.groups || []).find(g => g.id === M.group) || { title: '' };
    const total = M.steps.length, isVoice = M.kind === 'voice';
    let step = -1, clicks = 0, t0 = 0, timer = null, elapsed = 0, typing = null;

    root.innerHTML = `
      <div class="m-top"><div class="wrap m-top-in">
        <a class="m-back" href="missions.html" aria-label="All missions">&larr; Missions</a>
        <div class="m-title"><span class="kicker">${group.title} &middot; ${M.group === 'usecases' ? 'Use case ' + M.n + ' of 9' : 'Mission ' + M.n + ' of ' + order.filter(x => x.group !== 'usecases').length}</span><b>${M.title}</b></div>
        <div class="m-clocks" aria-live="polite">
          <div class="clk classic"><span>The classic way</span><b>${M.classic.measure.short}</b></div>
          <div class="clk now"><span>The agentic way</span><b><i class="t">00:00</i></b></div>
        </div></div><div class="m-bar"><i style="width:0%"></i></div></div>
      <div class="m-stage-wrap"><div class="m-stage">
        <div class="m-browser"><div class="m-chrome"><span></span><span></span><span></span><em>${M.chrome || 'your-firm.my.salesforce.com'}</em></div>
          <div class="m-screen"><div class="m-zoom"><img class="m-img" alt=""><div class="m-html" hidden></div><div class="m-hot" role="button" tabindex="0" aria-label="Next step"><i></i></div><div class="m-typed" hidden></div><span class="m-cur" hidden><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 9.5-6.6 1.4L16 21l-3 1.4-3.6-8L4 18z" fill="#0B1A3A" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></span></div>
            <div class="m-work" aria-hidden="true"><span class="m-work-bar"></span><span class="m-work-pill"><img src="assets/brand/agentforce_icon.png" alt="">Agentforce is working<i></i><i></i><i></i></span></div><div class="m-toasts" aria-live="polite"></div></div></div>
        <aside class="m-guide m-chat">
          <div class="m-guide-head"><img src="assets/brand/astro.png" alt="Astro" class="m-astro"><div><span class="kicker">Step <b class="sn">1</b> of ${total}</span><h3 class="m-step-title"></h3></div></div>
          <p class="m-step-body"></p><div class="m-why"></div>
          <div class="m-live" aria-live="polite"><span class="m-live-dot"></span><span class="m-live-t">Your turn: click the highlighted spot on the screen.</span></div>
          <div class="m-guide-foot"><button class="btn btn-outline btn-sm m-prev" type="button">Back</button><button class="btn btn-primary btn-sm m-next" type="button">Do it for me</button></div>
        </aside></div></div>
      <div class="m-overlay m-intro"></div><div class="m-overlay m-result" hidden></div>`;

    root.classList.add('m-inui'); const live = (t, mode) => { const b = $('.m-live', root); if (!b) return; b.className = 'm-live' + (mode ? ' ' + mode : ''); $('.m-live-t', b).textContent = t; };
    const convo = document.createElement('div'), work = $('.m-work', root), toasts = $('.m-toasts', root), cur = $('.m-cur', root);
    let busy = false; const W = ms => new Promise(r => setTimeout(r, ms));
    const img = $('.m-img', root), hot = $('.m-hot', root), typed = $('.m-typed', root), zoom = $('.m-zoom', root), htmlBox = $('.m-html', root), bar = $('.m-bar i', root);
    M.steps.forEach(s => { if (s.img) { const i = new Image(); i.src = s.img; } });

    if (isVoice) {
      $('.m-stage', root).outerHTML = `<div class="v-wrap"><div class="v-scene" id="vscene"></div>
        <aside class="m-guide" aria-live="polite"><div class="m-guide-head"><img src="assets/brand/astro.png" alt="Astro" class="m-astro"><div><span class="kicker">Hands-free</span><h3 class="m-step-title">Tap the mic and talk</h3></div></div>
        <p class="m-step-body">Pick a persona, then tap the microphone. Use your own voice (Chrome and Edge) or let us play the scripted version.</p>
        <div class="m-why"><span class="badge preview">Why it matters</span><p>Notes get captured the moment a visit ends.</p></div>
        <p class="hint">Interactive recreation of Agentforce Voice: Field Voice in the Salesforce mobile app.</p></aside></div>`;
    }

    const intro = $('.m-intro', root);
    intro.innerHTML = `<div class="m-card dark"><div class="grid-bg"></div>
      <div class="m-card-nav"><button class="m-backbtn" type="button" data-back>&larr; Back</button><a class="m-allbtn" href="missions.html">All missions</a><button class="m-x" type="button" data-back aria-label="Close and go back">&times;</button></div>
      <span class="kicker">What you've always had</span>
      <blockquote>${M.classic.statement}</blockquote>
      <div class="m-intro-cmp">${cmpHTML(M.cmp)}</div>
      <div class="m-classic-row"><span class="pill-classic">The classic way</span> <b>${M.classic.measure.big}</b> ${M.classic.measure.label}<span class="source"> &middot; ${M.classic.measure.note}</span></div>
      <div class="m-mission"><span class="kicker">The agentic way: your mission</span><p>${M.mission}</p></div>
      <div class="row"><button class="btn btn-glow m-start" type="button">Start the clock &rarr;</button><span class="small muted">${isVoice ? 'Interactive voice demo' : total + ' steps'} &middot; about ${M.minutes || 2} minutes &middot; drag the slider to compare</span></div></div>`;
    window.SFCompare && window.SFCompare.init(intro);
    const goBack = () => { if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) history.back(); else location.href = 'missions.html'; };
    intro.querySelectorAll('[data-back]').forEach(b => b.onclick = goBack);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.contains(intro)) goBack(); });
    $('.m-start', intro).onclick = () => { intro.classList.add('out'); setTimeout(() => intro.remove(), 450); start(); };

    function start() {
      t0 = performance.now(); timer = setInterval(tick, 250);
      if (isVoice) { window.SFVoice.mount($('#vscene', root), { click: () => clicks++, progress: p => bar.style.width = (p * 100) + '%', done: () => setTimeout(finish, 1200) }); return; }
      go(0); const s0 = M.steps[0]; if (s0 && s0.img) { busy = true; setTimeout(() => slidePanel(s0.img).finally(() => { busy = false; }), 260); }

    }
    function tick() { elapsed = (performance.now() - t0) / 1000; $('.clk.now .t', root).textContent = fmt(elapsed); }

    function go(i, plan) {
      if (typing) { clearInterval(typing); typing = null; }
      if (i >= total) return finish();
      step = Math.max(0, i); const s = M.steps[step];
      bar.style.width = `${(step / total) * 100}%`;
      $('.sn', root).textContent = step + 1;
      $('.m-step-title', root).innerHTML = s.title;
      $('.m-step-body', root).innerHTML = s.body || '';
      $('.m-why', root).innerHTML = s.why ? `<span class="badge preview">Why it matters</span><p>${s.why}</p>` : '';
      $('.m-prev', root).disabled = step === 0;
      $('.m-next', root).textContent = s.type ? 'Type it for me' : (step === total - 1 ? 'Finish' : 'Do it for me');
      const inPlace = plan && plan.boxes && !plan.cut && !s.html && s.img, cut = plan && plan.cut;
      if (!inPlace && !cut) img.classList.add('swap');
      let done = Promise.resolve();
      const apply = () => {
        if (inPlace) done = reveal(plan);
        if (s.html) { img.hidden = true; htmlBox.hidden = false; htmlBox.innerHTML = window.SFConcept[s.html](); }
        else { img.hidden = false; htmlBox.hidden = true; htmlBox.innerHTML = ''; img.src = s.img; img.alt = s.alt || s.title.replace(/<[^>]+>/g, ''); }
        img.classList.remove('swap'); zoom.classList.remove('kb'); zoom.style.transform = 'none';
        typed.textContent = ''; typed.hidden = true;
        if (inPlace) { hot.hidden = true; cur.hidden = true; done.then(() => { placeHot(s); glide(s.hotspot); }); } else { placeHot(s); glide(s.hotspot); }
        if (s.hotspot) { zoom.style.transformOrigin = `${s.hotspot.x + s.hotspot.w / 2}% ${s.hotspot.y + s.hotspot.h / 2}%`; requestAnimationFrame(() => requestAnimationFrame(() => zoom.classList.add('kb'))); }
      };
      if (inPlace || cut) { apply(); } else setTimeout(apply, 180);
      live(s.type ? 'Your turn: click the field and type, or press “Type it for me”.' : 'Your turn: click the highlighted spot on the screen.');
      return inPlace ? new Promise(r => setTimeout(() => done.then(r), 0)) : W(200);
    }
    /* ---------- in-UI reveal: diff two screens, stream the changed regions in place ---------- */
    const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    async function diffPlan(a, b) {
      const [A, B] = await Promise.all([loadImg(a), loadImg(b)]);
      if (!A.naturalWidth || A.naturalWidth !== B.naturalWidth || A.naturalHeight !== B.naturalHeight) return null;
      const GW = 192, GH = Math.max(1, Math.round(GW * A.naturalHeight / A.naturalWidth));
      const px = im => { const c = document.createElement('canvas'); c.width = GW; c.height = GH; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, GW, GH); return x.getImageData(0, 0, GW, GH).data; };
      const da = px(A), db = px(B), ch = new Uint8Array(GW * GH); let n = 0;
      for (let k = 0, p = 0; k < ch.length; k++, p += 4) {
        const d = Math.abs(da[p] - db[p]) + Math.abs(da[p + 1] - db[p + 1]) + Math.abs(da[p + 2] - db[p + 2]);
        if (d > 60) { ch[k] = 1; n++; }
      }
      const frac = n / ch.length; if (frac < 0.0008) return { boxes: [] };
      const FULL = { boxes: [], prev: a, cut: true };   // a new page: cut straight to it, like a real click
      if (frac > 0.2) return FULL;
      // join letters into lines and lines into blocks
      const dil = new Uint8Array(ch.length), RX = 3, RY = 2;
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (ch[y * GW + x])
        for (let yy = Math.max(0, y - RY); yy <= Math.min(GH - 1, y + RY); yy++) for (let xx = Math.max(0, x - RX); xx <= Math.min(GW - 1, x + RX); xx++) dil[yy * GW + xx] = 1;
      const seen = new Uint8Array(ch.length), boxes = [];
      for (let k = 0; k < dil.length; k++) {
        if (!dil[k] || seen[k]) continue;
        let x0 = GW, y0 = GH, x1 = 0, y1 = 0, cnt = 0; const st = [k]; seen[k] = 1;
        while (st.length) { const q = st.pop(), qx = q % GW, qy = (q - qx) / GW; if (ch[q]) cnt++;
          if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
          for (const nb of [q - 1, q + 1, q - GW, q + GW]) { if (nb < 0 || nb >= dil.length || seen[nb] || !dil[nb]) continue; if ((nb === q - 1 && qx === 0) || (nb === q + 1 && qx === GW - 1)) continue; seen[nb] = 1; st.push(nb); } }
        if (cnt < 5) continue;
        const pad = 0.3, bx = { x: Math.max(0, x0 / GW * 100 - pad), y: Math.max(0, y0 / GH * 100 - pad), w: 0, h: 0 };
        bx.w = Math.min(100 - bx.x, (x1 + 1) / GW * 100 - bx.x + pad); bx.h = Math.min(100 - bx.y, (y1 + 1) / GH * 100 - bx.y + pad);
        bx.kind = (bx.w * bx.h > 1.4 || bx.h > 6) ? 'stream' : 'flash'; boxes.push(bx);
      }
      boxes.sort((p, q) => p.y - q.y || p.x - q.x);
      const area = boxes.reduce((t, b) => t + b.w * b.h, 0) / 100;
      if (area > 26 || boxes.filter(b => b.kind === 'stream').length > 5) return FULL;
      return { boxes, prev: a };
    }
    async function dockedPanel(src) {
      const A = await loadImg(src); const GW = 384, GH = Math.round(GW * A.naturalHeight / A.naturalWidth);
      const c = document.createElement('canvas'); c.width = GW; c.height = GH; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(A, 0, 0, GW, GH);
      const d = x.getImageData(0, 0, GW, GH).data, L = (xx, yy) => { const p = (yy * GW + xx) * 4; return (d[p] + d[p + 1] + d[p + 2]) / 3; };
      let best = 0, bx = -1; const y0 = Math.round(GH * 0.14), y1 = Math.round(GH * 0.94);
      for (let xx = Math.round(GW * 0.6); xx < Math.round(GW * 0.86); xx++) {
        let n = 0; for (let yy = y0; yy < y1; yy++) { const a = L(xx, yy), r = L(xx + 3, yy); if (a < 238 && a > 120 && r > 246) n++; }
        if (n > best) { best = n; bx = xx; }
      }
      if (best < (y1 - y0) * 0.55) return null;
      const edge = yy => [bx - 1, bx, bx + 1].some(xx => { const a = L(xx, yy), r = L(xx + 3, yy); return a < 238 && a > 120 && r > 240; });
      let top = y0; while (top > 1 && (edge(top - 1) || edge(top - 2))) top--;
      return { x: bx / GW * 100, y: Math.max(0, top / GH * 100 - 0.3) };
    }
    async function headerIcon(src, maxX) {
      const A = await loadImg(src); const GW = 480, GH = Math.round(GW * A.naturalHeight / A.naturalWidth);
      const c = document.createElement('canvas'); c.width = GW; c.height = GH; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(A, 0, 0, GW, GH);
      const HB = Math.round(GH * 0.052); const d = x.getImageData(0, 0, GW, HB).data; let sx = 0, sy = 0, n = 0;
      for (let yy = 0; yy < HB; yy++) for (let xx = Math.round(GW * 0.55); xx < Math.round(GW * Math.min(0.95, (maxX || 95) / 100 + 0.08)); xx++) {
        const p = (yy * GW + xx) * 4, r = d[p], g = d[p + 1], b = d[p + 2];
        if (b > 170 && r < 110 && g > 70 && g < 190 && b - r > 90) { sx += xx; sy += yy; n++; }
      }
      if (n < 8 || n > 600) return null;
      const cx = sx / n / GW * 100, cy = sy / n / GH * 100;
      return { x: cx - 1.4, y: cy - 2.2, w: 2.8, h: 4.4 };
    }
    let openPanel = null;
    async function slidePanel(src) {
      const pn = await dockedPanel(src).catch(() => null); if (!pn) return;
      const w = 100 - pn.x, h = 100 - pn.y;
      const bg = document.createElement('div'); bg.className = 'm-dock-bg'; Object.assign(bg.style, { left: pn.x + '%', top: pn.y + '%', width: w + '%', height: h + '%' });
      const pv = document.createElement('div'); pv.className = 'm-dock'; Object.assign(pv.style, { left: pn.x + '%', top: pn.y + '%', width: w + '%', height: h + '%',
        backgroundImage: `url("${src}")`, backgroundSize: `${100 / w * 100}% ${100 / h * 100}%`, backgroundPosition: `100% 100%` });
      zoom.insertBefore(bg, hot); zoom.insertBefore(pv, hot);
      hot.hidden = true; cur.hidden = true;
      const ic = await headerIcon(src).catch(() => null);
      if (ic) {   // you open it: click Agentforce in the header
        placeHot({ hotspot: ic, hotLabel: 'Open Agentforce' }); glide(ic);
        $('.m-step-title', root).innerHTML = 'Open Agentforce'; $('.m-step-body', root).innerHTML = 'Click the <b>Agentforce</b> icon at the top of the page. The panel opens beside the record you’re on.'; $('.m-why', root).innerHTML = '';
        $('.m-next', root).textContent = 'Do it for me';
        live('Your turn: click Agentforce at the top of the page.');
        await new Promise(res => { openPanel = res; busy = false; });
        busy = true; ripple(ic); hot.hidden = true; cur.classList.add('down'); setTimeout(() => cur.classList.remove('down'), 180); await W(250);
      } else await W(500);
      live('Agentforce opens beside the record…', 'af');
      pv.classList.add('in'); await W(520); bg.remove(); pv.remove();
      go(step);
      const s0 = M.steps[step]; placeHot(s0); glide(s0.hotspot);
    }
    function reveal(plan) {
      zoom.querySelectorAll('.m-mask, .m-glow').forEach(e => e.remove());
      const bgPos = (v, size) => size >= 99.9 ? 0 : v / (100 - size) * 100;
      const mk = b => { const m = document.createElement('div'); m.className = 'm-mask ' + b.kind;
        Object.assign(m.style, { left: b.x + '%', top: b.y + '%', width: b.w + '%', height: b.h + '%', backgroundImage: `url("${plan.prev}")`,
          backgroundSize: `${100 / b.w * 100}% ${100 / b.h * 100}%`, backgroundPosition: `${bgPos(b.x, b.w)}% ${bgPos(b.y, b.h)}%` });
        zoom.insertBefore(m, hot); return m; };
      const glow = b => { const g = document.createElement('div'); g.className = 'm-glow'; Object.assign(g.style, { left: b.x + '%', top: b.y + '%', width: b.w + '%', height: b.h + '%' }); zoom.insertBefore(g, hot); setTimeout(() => g.remove(), 2600); };
      const masks = plan.boxes.map(b => [b, mk(b)]);
      return (async () => {
        const streams = masks.filter(([b]) => b.kind === 'stream'), flashes = masks.filter(([b]) => b.kind === 'flash');
        // the conversation lives in the biggest changed area (the Agentforce panel or chat)
        const main = streams.slice().sort((p, q) => q[0].w * q[0].h - p[0].w * p[0].h)[0];
        if (plan.think && main) {
          const [b0] = main; let cover = null;
          if (plan.said) {   // what you typed is sent: it shows in the conversation first, then Agentforce thinks under it
            cover = document.createElement('div'); cover.className = 'm-cover';
            Object.assign(cover.style, { left: b0.x + '%', top: b0.y + '%', width: b0.w + '%', height: b0.h + '%' });
            cover.innerHTML = `<div class="m-said"><span class="m-said-av"></span><p>${esc(plan.said)}</p></div><div class="m-think in"><img src="assets/brand/agentforce_icon.png" alt=""><span>Thinking</span><i></i><i></i><i></i></div>`;
            zoom.insertBefore(cover, hot);
          } else {
            const th = document.createElement('div'); th.className = 'm-think'; cover = th;
            Object.assign(th.style, { left: (b0.x + 2.2) + '%', top: Math.min(b0.y + b0.h * 0.35, b0.y + 4) + '%' });
            th.innerHTML = '<img src="assets/brand/agentforce_icon.png" alt=""><span>Thinking</span><i></i><i></i><i></i>';
            zoom.insertBefore(th, hot);
          }
          await W(plan.think); cover.classList.add('out'); setTimeout(() => cover.remove(), 240);
        } else await W(60);
        streams.forEach(([b, m], k) => { m.style.setProperty('--dl', (k * 140) + 'ms'); m.classList.add('pop'); setTimeout(() => m.remove(), 420 + k * 140); });
        flashes.forEach(([b, m]) => { m.classList.add('pop'); if (b.y > 8) glow(b); setTimeout(() => m.remove(), 420); });
        streams.forEach(([b]) => { if (b.h < 9 && b.y > 8) glow(b); });
        await W(380 + streams.length * 140);
      })();
    }
    function placeHot(s) {
      const h = s.hotspot; if (!h) { hot.hidden = true; return; }
      hot.hidden = false; Object.assign(hot.style, { left: h.x + '%', top: h.y + '%', width: h.w + '%', height: h.h + '%' });
      hot.classList.remove('pulse'); void hot.offsetWidth; hot.classList.add('pulse');
      hot.setAttribute('aria-label', s.hotLabel || 'Click here to continue');
    }
    const esc = t => String(t).replace(/</g, '&lt;');
    function bub(who, html) { const d = document.createElement('div'); d.className = 'mc-b ' + who; d.innerHTML = (who.startsWith('af') ? '<img src="assets/brand/agentforce_icon.png" alt="">' : '') + `<div class="mc-t">${html}</div>`; convo.appendChild(d); convo.scrollTop = convo.scrollHeight; return d; }
    function thinking() { return { remove() { } }; }
    async function streamAF() { }
    async function typeMe(text, also) { if (!also) return; const per = Math.max(9, Math.min(30, 1500 / text.length)); for (let k = 1; k <= text.length; k++) { also.textContent = text.slice(0, k); await W(per); } }
    function chip() { }
    function toast(text) { const t = document.createElement('div'); t.className = 'm-toast'; t.innerHTML = `<span>${TICK}</span>${text}`; toasts.appendChild(t); setTimeout(() => t.classList.add('out'), 2600); setTimeout(() => t.remove(), 3200);
    }
    function ripple(h) { if (!h) return; const r = document.createElement('i'); r.className = 'm-rip'; r.style.left = (h.x + h.w / 2) + '%'; r.style.top = (h.y + h.h / 2) + '%'; zoom.appendChild(r); setTimeout(() => r.remove(), 750); }
    function glide(h) { if (!h) { cur.hidden = true; return; } cur.hidden = false; cur.style.left = (h.x + h.w / 2 + 1.2) + '%'; cur.style.top = (h.y + h.h / 2 + 1.5) + '%'; }
    async function act() {
      if (openPanel) { const f = openPanel; openPanel = null; f(); return; }
      const s = M.steps[step]; if (!s || busy) return; busy = true; clicks++;
      const last = step === total - 1;
      try {
        ripple(s.hotspot); hot.hidden = true; cur.classList.add('down'); setTimeout(() => cur.classList.remove('down'), 180);
        if (s.type) {
          live('You’re typing your request into Salesforce…', 'me');
          const h = s.hotspot; typed.hidden = false; Object.assign(typed.style, { left: (h.x + 0.6) + '%', top: (h.y + 0.6) + '%', width: (h.w - 1.2) + '%' });
          await typeMe(s.type, typed); await W(380);
        } else await W(140);
        if (!last) {
          const nx = M.steps[step + 1];
          let plan = null; try { if (s.img && nx && nx.img) plan = await diffPlan(s.img, nx.img); } catch (e) { plan = null; }
          if (s.af) live('Agentforce is working on it…', 'af');
          if (plan && !plan.cut && plan.boxes) {
            plan.think = s.af ? 2200 : 0; if (s.type) plan.said = s.type;
            await go(step + 1, plan);
          } else {
            if (s.af) { work.classList.add('on'); await W(1500); }
            await go(step + 1, plan || { cut: true, boxes: [] });
            work.classList.remove('on');
          }
          if (s.ok) toast(s.ok);
          const n2 = M.steps[step]; live(n2 && n2.type ? 'Your turn: click the field and type, or press “Type it for me”.' : 'Your turn: click the highlighted spot on the screen.');
        } else {
          if (s.af) { live('Agentforce is finishing up…', 'af'); work.classList.add('on'); await W(1000); work.classList.remove('on'); }
          if (s.ok) toast(s.ok); live('Done.', 'ok'); await W(s.ok ? 1500 : 600); go(total);
        }
      } finally { busy = false; }
    }
    hot.addEventListener('click', act);
    hot.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
    if ($('.m-next', root)) $('.m-next', root).onclick = act;
    if ($('.m-prev', root)) $('.m-prev', root).onclick = () => { if (busy || step < 1) return; chip('Went back a step'); go(step - 1); };
    document.addEventListener('keydown', e => { if (!$('.m-intro', root) && $('.m-result', root).hidden && !isVoice) { if (e.key === 'ArrowRight') act(); if (e.key === 'ArrowLeft' && step > 0) go(step - 1); } });

    function finish() {
      if (EMBED) setTimeout(() => parent.postMessage({ type: 'mission-done', id: M.id }, '*'), 50);
      clearInterval(timer); tick(); bar.style.width = '100%';
      window.SFProgress && window.SFProgress.complete(M.id, { seconds: Math.round(elapsed), clicks });
      const res = $('.m-result', root);
      const meaning = (M.result.meaning || []).map(m => `<li><span class="tick">${TICK}</span><span>${m}</span></li>`).join('');
      const need = (M.result.need || []).map(n => `<li><b>${n.name}</b><span class="badge ${n.status}">${STATUS[n.status] || n.status}</span></li>`).join('');
      const src = (M.result.sources || []).map(s => `<a href="${s.url}" target="_blank" rel="noopener">${s.label}</a>`).join(' &middot; ');
      res.hidden = false;
      res.innerHTML = `<div class="m-card dark m-res"><div class="grid-bg"></div><div class="burst" aria-hidden="true"></div>
        <div class="m-card-nav"><a class="m-backbtn" href="missions.html">&larr; All missions</a><button class="m-x" type="button" data-close aria-label="Close">&times;</button></div>
        <div class="m-badge"><img src="assets/brand/agentforce_icon.png" alt=""><span>Badge earned</span><b>${M.badgeName || M.title}</b></div>
        <h2 class="h2">${M.result.headline}</h2>
        <div class="m-vs">
          <div><span class="pill-classic">The classic way</span><div class="stat-num classic">${M.classic.measure.big}</div><div class="muted">${M.classic.measure.label}</div></div>
          <div class="arrow">+</div>
          <div><span class="pill-agentic">The agentic way</span><div class="stat-num">${fmt(elapsed)}</div><div class="muted">${total ? 'One conversation &middot; ' + total + ' guided steps' : 'Hands-free &middot; ' + clicks + ' taps'}</div></div>
        </div>
        <p class="both"><span class="tick">${TICK}</span>${M.result.both || 'Both paths still work. Use whichever fits the moment.'}</p>
        <div class="grid g2 mt24">
          <div class="glass card-pad"><span class="kicker">What it means for a firm like yours</span><ul class="m-list">${meaning}</ul></div>
          <div class="glass card-pad"><span class="kicker">What you'd need</span><ul class="m-need">${need}</ul>${M.result.note ? `<p class="small muted mt16">${M.result.note}</p>` : ''}</div>
        </div>
        <div class="m-res-cmp mt24"><span class="kicker">Compare again</span>${cmpHTML(M.cmp, 'small')}</div>
        <div class="row mt32 m-res-cta">
          <a class="btn btn-glow" href="mission.html?id=${nextId}">Next mission: ${nextMeta.title} &rarr;</a>
          <a class="btn btn-ghost" href="contact.html">Book time with us</a>
          <button class="btn btn-ghost m-replay" type="button">Replay</button></div>
        ${src ? `<p class="source mt24">Sources: ${src}</p>` : ''}
        <p class="source">${M.kind ? 'Interactive recreation with fictional data; not a live product screen.' : 'Screens captured in a Salesforce demo org; data is fictional. Steps are condensed for this walkthrough.'}</p></div>`;
      $('.m-replay', res).onclick = () => location.reload();
      res.querySelector('[data-close]').onclick = () => { res.hidden = true; };
      window.SFCompare && window.SFCompare.init(res);
      window.SFBurst && window.SFBurst($('.burst', res));
    }
  }
  document.addEventListener('DOMContentLoaded', boot);
})();
