// 2D 戰術動畫（v2）：人工核對過的平滑軌跡＋關鍵畫面註記
// 資料：{ v:2, label, half, start, video, dt, crop, teams:{us,them}, subject?, note?,
//   tracks:[{id, side, no, gk, p:[x,y,…], vis:[1,0,…]}],
//   ball:{ segments:[{t0,t1,type:'carry'|'pass'|'shot', holder|from,to}] },
//   keys:[{t, title, caption, highlight:[id], line:[id], gap:{a,b,label}, zones:[{x0,y0,x1,y1,label}|{pts,label}],
//          arrows:[{type, from:[x,y]|id, to:[x,y]|id}], labels:[{at:[x,y], text}],
//          fix:{text, moves:[{id, to:[x,y]}]}}] }   fix＝這個畫面的正確站位
// 座標：x 0–100 左→右，y 0–100 上＝對方球門（偵察片段為被分析隊的球門）
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const W = 68;
  const sx = x => x * W / 100, sy = y => y;
  const HOLD = 1.5;
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clock = s => { const v = Math.max(0, Math.floor(s)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  const secOf = s => { const m = /^(\d+):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
  let uid = 0;

  function tactical(container, clip, opts = {}) {
    const EDIT = !!opts.edit, ST = opts.state || {};
    container.innerHTML = '';
    container.classList.add('tx');
    const dt = clip.dt || 0.1;
    const tracks = clip.tracks || [];
    const n = Math.max(1, ...tracks.map(t => t.p.length / 2));
    const dur = (n - 1) * dt;
    if (EDIT) { clip.keys = (clip.keys || []).sort((a, b) => a.t - b.t); }
    const keys = EDIT ? clip.keys : (clip.keys || []).filter(k => k.t >= 0 && k.t <= dur + 1e-6).sort((a, b) => a.t - b.t);
    const segs = ((clip.ball && clip.ball.segments) || []).slice().sort((a, b) => a.t0 - b.t0);
    const byId = Object.fromEntries(tracks.map(t => [t.id, t]));
    const subject = clip.subject || null;
    const id = 'tx' + (++uid);
    const start = secOf(clip.start);
    const vidBase = clip.video ? clip.video.replace(/([?&])t=\d+s?/, '$1').replace(/[?&]$/, '') : null;
    const vidAt = s => vidBase && start != null ? vidBase + (vidBase.includes('?') ? '&' : '?') + 't=' + Math.floor(start + s) : clip.video;

    const hasFix = k => !!(k && k.fix && ((k.fix.moves && k.fix.moves.length) || k.fix.text));
    // ---- 版面 ----
    container.innerHTML = `
      ${keys.length ? `<div class="tx-ch" role="group" aria-label="關鍵畫面">${keys.map((k, i) => `<button type="button" class="chip${hasFix(k) ? ' has-fix' : ''}" data-k="${i}"><span class="num">${i + 1}</span>${escH(k.title || '')}</button>`).join('')}</div>` : ''}
      <div class="pitch-wrap tx-stage"></div>
      <div class="tx-cap" aria-live="polite"><span class="tx-step num"></span><div><b class="tx-title"></b><span class="tx-text"></span></div>
        <div class="seg tx-fixsw" role="group" aria-label="站位" hidden><button type="button" data-fix="0" class="on">實際站位</button><button type="button" data-fix="1">正確站位</button></div></div>
      <div class="tx-bar">
        <button type="button" class="tx-btn tx-prev" aria-label="上一個關鍵畫面"><svg viewBox="0 0 16 16"><path d="M4 3h1.6v10H4zM13 3.5v9L6.5 8z"/></svg></button>
        <button type="button" class="tx-play" aria-label="播放"><svg viewBox="0 0 16 16"><path class="i-play" d="M5 3.5v9l7.5-4.5z"/><path class="i-pause" d="M4.5 3.5h2.6v9H4.5zM8.9 3.5h2.6v9H8.9z"/></svg></button>
        <button type="button" class="tx-btn tx-next" aria-label="下一個關鍵畫面"><svg viewBox="0 0 16 16"><path d="M10.4 3H12v10h-1.6zM3 3.5v9L9.5 8z"/></svg></button>
        <div class="tx-track"><input type="range" class="tx-range" min="0" max="${dur.toFixed(2)}" step="0.01" value="0" aria-label="時間">
          <div class="tx-ticks">${keys.map(k => `<i style="left:${dur ? k.t / dur * 100 : 0}%"></i>`).join('')}</div></div>
        <span class="tx-time num"></span>
        <button type="button" class="tx-btn tx-speed num" aria-label="速度">1×</button>
      </div>
      <div class="tx-foot">
        <span class="tx-leg">${legend()}</span>
        ${clip.video ? `<a class="tx-vid" target="_blank" rel="noopener" href="${escH(vidAt(0))}"><svg class="ico" viewBox="0 0 16 16"><path d="M5 3.5v9l7.5-4.5z" fill="currentColor"/></svg>原始影片</a>` : ''}
      </div>`;
    const stage = container.querySelector('.tx-stage');
    const { svg } = Pitch.render(stage, { us: [], them: [] }, { crop: clip.crop, label: clip.label || '戰術動畫' });
    svg.classList.add('tx-svg');
    if (subject) svg.classList.add('subj-' + subject);
    svg.querySelector('.pf-tokens').remove();
    svg.querySelectorAll('.pf-arrows').forEach(x => x.remove());
    const defs = svg.querySelector('defs') || el('defs', {}, svg);
    ['pass', 'run', 'dribble', 'shot', 'fix'].forEach(k => {
      const mk = el('marker', { id: `${id}-${k}`, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4.5, markerHeight: 4.5, orient: 'auto-start-reverse' }, defs);
      el('path', { d: 'M0,0 L10,5 L0,10 z', class: `tx-head ${k}` }, mk);
    });
    const pat = el('pattern', { id: `${id}-hatch`, width: 1.6, height: 1.6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 0.55, height: 1.6, class: 'tx-hatch' }, pat);

    const L = {};
    ['zones', 'line', 'gap', 'trails', 'arrows', 'live', 'fix', 'tokens', 'ball', 'labels'].forEach(k => { L[k] = el('g', { class: 'tx-' + k }, svg); });
    const R = clip.crop ? 2.1 : 2.6;

    const toks = tracks.map(t => {
      const side = t.side === 'them' ? 'them' : 'us';
      const g = el('g', { class: `tx-tok ${side}${t.gk ? ' gk' : ''}${t.noEst ? ' no-est' : ''}`, 'data-id': t.id }, L.tokens);
      el('circle', { r: R + 0.9, class: 'tx-ring' }, g);
      el('circle', { r: R, class: 'tx-body' }, g);
      const tx = el('text', { class: 'tx-num', y: 0.1 }, g);
      tx.textContent = t.no != null && t.no !== '' ? t.no : (t.gk ? 'GK' : '');
      const title = el('title', {}, g);
      title.textContent = (side === 'us' ? (clip.teams && clip.teams.us) || '鳥仕' : (clip.teams && clip.teams.them) || '對手') + (t.no ? ' #' + t.no : '') + (t.noEst ? '（推測）' : '');
      return { t, g, trail: el('path', { class: `tx-trail ${side}` }, L.trails) };
    });
    const ballG = el('g', { class: 'tx-ball' }, L.ball);
    el('ellipse', { rx: 1.1, ry: 0.5, cy: 0.9, class: 'tx-ball-sh' }, ballG);
    el('circle', { r: 0.95, class: 'tx-ball-c' }, ballG);
    if (!segs.length) ballG.style.display = 'none';

    // ---- 位置計算 ----
    const posAt = (t, time) => {
      const f = Math.max(0, Math.min(time / dt, n - 1)), i = Math.floor(f), a = f - i;
      const p = t.p, j = Math.min(i + 1, n - 1);
      return [p[2 * i] + (p[2 * j] - p[2 * i]) * a, p[2 * i + 1] + (p[2 * j + 1] - p[2 * i + 1]) * a];
    };
    const visAt = (t, time) => { if (!t.vis) return true; const i = Math.round(Math.max(0, Math.min(time / dt, n - 1))); return t.vis[i] !== 0; };
    // 正確站位：fixA 0→1 由實際位置滑到建議位置
    let fixOn = false, fixA = 0, fixRaf = 0;
    const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    const fixMoves = () => { const k = shownKey >= 0 ? keys[shownKey] : null; return fixA > 0 && k && k.fix && k.fix.moves ? k.fix.moves : null; };
    const posNow = (t, time) => { const q = posAt(t, time), mv = fixMoves(), m = mv && mv.find(x => x.id === t.id); return m ? lerp(q, m.to, fixA) : q; };
    const pointOf = (ref, time) => Array.isArray(ref) ? ref : byId[ref] ? posNow(byId[ref], time) : null;
    const foot = (tid, time) => {
      const t = byId[tid];
      if (!t) return null;
      const q = posAt(t, time), dir = t.side === 'them' ? 1 : -1;
      return [q[0] + 1.2, q[1] + dir * 1.6];
    };
    function ballAt(time) {
      let cur = null;
      for (const s of segs) { if (s.t0 <= time + 1e-9) cur = s; else break; }
      if (!cur) cur = segs[0];
      if (!cur) return null;
      if (cur.type === 'carry') return foot(cur.holder, Math.min(time, cur.t1 ?? time));
      const a = Math.max(0, Math.min(1, (time - cur.t0) / Math.max(0.05, cur.t1 - cur.t0)));
      const p0 = foot(cur.from, cur.t0) || pointOf(cur.from, cur.t0);
      const p1 = cur.type === 'shot' ? pointOf(cur.to, cur.t1) : (foot(cur.to, cur.t1) || pointOf(cur.to, cur.t1));
      if (!p0 || !p1) return null;
      const e = a < 0.5 ? 2 * a * a : 1 - Math.pow(-2 * a + 2, 2) / 2;
      return [p0[0] + (p1[0] - p0[0]) * (0.25 * a + 0.75 * e), p0[1] + (p1[1] - p0[1]) * (0.25 * a + 0.75 * e)];
    }
    const P = q => `${sx(q[0]).toFixed(2)},${sy(q[1]).toFixed(2)}`;
    const arrowEl = (g, from, to, type, cls = '') => el('line', { x1: sx(from[0]), y1: sy(from[1]), x2: sx(to[0]), y2: sy(to[1]), class: `tx-arrow ${type} ${cls}`, 'marker-end': `url(#${id}-${type})` }, g);
    const shorten = (a, b, by) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < by * 2) return b; return [b[0] - (b[0] - a[0]) / d * by, b[1] - (b[1] - a[1]) / d * by]; };

    // ---- 關鍵畫面註記 ----
    let shownKey = -1;
    function drawKey(ki, time) {
      ['zones', 'line', 'gap', 'arrows', 'labels'].forEach(k => { L[k].innerHTML = ''; });
      if (ki !== shownKey) { fixOn = false; fixA = 0; cancelAnimationFrame(fixRaf); }
      shownKey = ki;
      svg.classList.toggle('keyed', ki >= 0);
      const hl = new Set(ki >= 0 ? keys[ki].highlight || [] : []);
      toks.forEach(o => o.g.classList.toggle('hl', hl.has(o.t.id)));
      if (ki < 0) return;
      const k = keys[ki];
      (k.zones || []).forEach(z => {
        let pts = z.pts;
        if (!pts && z.x0 != null) pts = [[z.x0, z.y0], [z.x1, z.y0], [z.x1, z.y1], [z.x0, z.y1]];
        if (!pts) return;
        el('polygon', { points: pts.map(P).join(' '), class: 'tx-zone', fill: `url(#${id}-hatch)` }, L.zones);
        if (z.label) {
          const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
          tag(L.zones, [cx, cy], z.label, 'zone');
        }
      });
      (k.arrows || []).forEach(a => {
        const f = pointOf(a.from, time), t = pointOf(a.to, time);
        if (f && t) arrowEl(L.arrows, f, shorten(f, t, typeof a.to === 'string' ? R + 0.6 : 0), a.type || a.kind || 'pass');
      });
      (k.labels || []).forEach(lb => { if (lb.at) tag(L.labels, lb.at, lb.text, 'lab'); });
      updateDyn(time);
    }
    // 防線、距離：跟著球員位置
    function updateDyn(time) {
      if (shownKey < 0) return;
      const k = keys[shownKey];
      L.line.innerHTML = ''; L.gap.innerHTML = '';
      const ids = Array.isArray(k.line) ? k.line : k.line && k.line.ids;
      if (ids && ids.length > 1) {
        const qs = ids.map(i => pointOf(i, time)).filter(Boolean).sort((a, b) => a[0] - b[0]);
        el('polyline', { points: qs.map(P).join(' '), class: 'tx-dline' }, L.line);
        const lab = k.line && k.line.label;
        if (lab) tag(L.line, [qs[qs.length - 1][0] + 2, qs[qs.length - 1][1]], lab, 'line', 'start');
      }
      const gp = k.gap;
      const mvs = fixMoves();
      if (gp && !(mvs && mvs.some(x => x.id === gp.a || x.id === gp.b))) {
        const a = pointOf(gp.a, time), b = pointOf(gp.b, time);
        if (a && b) {
          el('line', { x1: sx(a[0]), y1: sy(a[1]), x2: sx(b[0]), y2: sy(b[1]), class: 'tx-gapl' }, L.gap);
          if (gp.label) tag(L.gap, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], gp.label, 'gap');
        }
      }
    }
    function tag(g, at, text, cls, anchor = 'middle') {
      const t = el('g', { class: 'tx-tag ' + cls }, g);
      const tx = el('text', { x: sx(at[0]), y: sy(at[1]), 'text-anchor': anchor, 'dominant-baseline': 'central' }, t);
      tx.textContent = text;
      requestAnimationFrame(() => {
        try {
          const bb = tx.getBBox();
          const r = el('rect', { x: bb.x - 0.9, y: bb.y - 0.45, width: bb.width + 1.8, height: bb.height + 0.9, rx: 0.9 }, null);
          t.insertBefore(r, tx);
        } catch {}
      });
    }

    // ---- 每格繪製 ----
    const cap = container.querySelector('.tx-cap'), stepEl = cap.querySelector('.tx-step'), titleEl = cap.querySelector('.tx-title'), textEl = cap.querySelector('.tx-text');
    const range = container.querySelector('.tx-range'), timeEl = container.querySelector('.tx-time');
    const playBtn = container.querySelector('.tx-play'), spBtn = container.querySelector('.tx-speed');
    const chips = [...container.querySelectorAll('.tx-ch [data-k]')];
    const vidA = container.querySelector('.tx-vid');
    const fixSw = container.querySelector('.tx-fixsw');
    function setFix(on, instant) {
      fixOn = !!on;
      cancelAnimationFrame(fixRaf);
      setCaption(shownKey);
      const from = fixA, to = fixOn ? 1 : 0, t0 = performance.now(), D = instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 520;
      const step = ts => {
        const k = Math.min(1, (ts - t0) / D), e = 1 - Math.pow(1 - k, 3);
        fixA = from + (to - from) * e;
        draw(time);
        if (k < 1 && container.isConnected) fixRaf = requestAnimationFrame(step);
      };
      fixRaf = requestAnimationFrame(step);
    }
    const TRAIL = 2.0;
    function keyIndexAt(time) { let k = -1; keys.forEach((x, i) => { if (x.t <= time + 1e-6) k = i; }); return k; }
    function setCaption(ki) {
      cap.classList.toggle('on', ki >= 0);
      stepEl.textContent = ki >= 0 ? `${ki + 1}/${keys.length}` : '';
      titleEl.textContent = ki >= 0 ? keys[ki].title || '' : '';
      const fx = ki >= 0 && ki === shownKey && hasFix(keys[ki]) ? keys[ki].fix : null;
      textEl.textContent = ki >= 0 ? (fx && fixOn && fx.text ? fx.text : keys[ki].caption || '') : '';
      cap.classList.toggle('fixing', !!(fx && fixOn));
      fixSw.hidden = !fx;
      fixSw.querySelectorAll('[data-fix]').forEach(b => { const on = (b.dataset.fix === '1') === fixOn; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      chips.forEach((c, i) => c.classList.toggle('on', i === ki));
    }
    function draw(time, near) {
      const hlSet = new Set(shownKey >= 0 ? keys[shownKey].highlight || [] : []);
      const mv = fixMoves();
      L.fix.innerHTML = '';
      toks.forEach(o => {
        const real = posAt(o.t, time);
        const mvd = mv && mv.find(x => x.id === o.t.id);
        const q = mvd ? lerp(real, mvd.to, fixA) : real;
        o.g.setAttribute('transform', `translate(${sx(q[0]).toFixed(3)} ${sy(q[1]).toFixed(3)})`);
        o.g.classList.toggle('ghost', !visAt(o.t, time) && !mvd);
        o.g.classList.toggle('fixed', !!mvd);
        if (mvd) {
          el('circle', { cx: sx(real[0]), cy: sy(real[1]), r: R, class: `tx-was ${o.t.side === 'them' ? 'them' : 'us'}` }, L.fix);
          if (Math.hypot(q[0] - real[0], q[1] - real[1]) > 2.5) arrowEl(L.fix, real, shorten(real, q, R + 0.7), 'fix');
        }
        if (hlSet.has(o.t.id)) {
          const pts = [];
          for (let s = Math.max(0, time - TRAIL); s < time; s += dt) pts.push(posAt(o.t, s));
          pts.push(q);
          o.trail.setAttribute('d', pts.length > 1 ? 'M' + pts.map(P).join('L') : '');
        } else o.trail.setAttribute('d', '');
      });
      const b = ballAt(time);
      if (b) ballG.setAttribute('transform', `translate(${sx(b[0]).toFixed(3)} ${sy(b[1]).toFixed(3)})`);
      // 傳球、射門飛行中的箭頭
      L.live.innerHTML = '';
      segs.forEach(s => {
        if (s.type === 'carry' || time < s.t0 || time > s.t1 + 0.8) return;
        const p0 = foot(s.from, s.t0) || pointOf(s.from, s.t0);
        const p1 = s.type === 'shot' ? pointOf(s.to, s.t1) : pointOf(s.to, s.t1);
        if (p0 && p1) arrowEl(L.live, p0, shorten(p0, p1, s.type === 'shot' ? 0 : R + 0.6), s.type, time > s.t1 ? 'fading' : '');
      });
      updateDyn(time);
      range.value = time;
      range.style.setProperty('--p', (dur ? time / dur * 100 : 0) + '%');
      timeEl.textContent = start != null ? clock(start + time) : time.toFixed(1) + ' s';
      if (vidA) vidA.href = vidAt(time);
      if (near != null && near !== shownKey) drawKey(near, time);
    }

    // ---- 播放控制 ----
    let time = 0, playing = false, speed = 1, last = 0, raf = 0, hold = 0, nextKey = 0, holdQ = [];
    const setBtn = () => { playBtn.classList.toggle('on', playing); playBtn.setAttribute('aria-label', playing ? '暫停' : '播放'); };
    function goKey(ki, pause = true) {
      ki = Math.max(0, Math.min(keys.length - 1, ki));
      time = keys[ki].t; nextKey = ki + 1;
      holdQ = [];
      if (pause) { playing = false; setBtn(); cancelAnimationFrame(raf); }
      drawKey(ki, time); setCaption(ki); draw(time);
    }
    function tick(ts) {
      if (!playing) return;
      if (!container.isConnected) { playing = false; return; }
      const d = (ts - last) / 1000; last = ts;
      if (hold > 0) { hold -= d; raf = requestAnimationFrame(tick); return; }
      if (holdQ.length) { const q = holdQ.shift(); q.fn(); hold = q.d; raf = requestAnimationFrame(tick); return; }
      const prev = time;
      time = Math.min(dur, time + d * speed);
      if (nextKey < keys.length && keys[nextKey].t <= time && keys[nextKey].t >= prev - 1e-6) {
        time = keys[nextKey].t;
        drawKey(nextKey, time); setCaption(nextKey);
        if (hasFix(keys[nextKey]) && (keys[nextKey].fix.moves || []).length) holdQ = [{ fn: () => setFix(true), d: 3.2 }, { fn: () => setFix(false), d: 0.7 }];
        nextKey++; hold = HOLD;
      } else if (shownKey >= 0 && time - keys[shownKey].t > 0.9) {
        drawKey(-1, time);
      }
      draw(time);
      if (time >= dur) { playing = false; setBtn(); return; }
      raf = requestAnimationFrame(tick);
    }
    function play() {
      if (time >= dur - 1e-3) { time = 0; drawKey(-1, 0); setCaption(-1); }
      nextKey = keys.findIndex(k => k.t >= time - 1e-6 && !(shownKey >= 0 && keys[shownKey] === k && Math.abs(k.t - time) < 1e-6));
      if (nextKey < 0) nextKey = keys.length;
      if (fixOn) setFix(false, true);
      playing = true; hold = 0; holdQ = []; last = performance.now(); setBtn();
      cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
    }
    function pause() { playing = false; holdQ = []; setBtn(); cancelAnimationFrame(raf); }
    playBtn.onclick = () => playing ? pause() : play();
    container.querySelector('.tx-prev').onclick = () => { const k = keyIndexAt(time - 0.05); goKey(shownKey >= 0 && Math.abs(keys[shownKey].t - time) < 0.05 ? shownKey - 1 : Math.max(0, k)); };
    container.querySelector('.tx-next').onclick = () => goKey(keyIndexAt(time + 0.01) + (Math.abs((keys[keyIndexAt(time + 0.01)] || {}).t - time) < 0.05 ? 1 : 0));
    chips.forEach(c => c.onclick = () => goKey(+c.dataset.k));
    fixSw.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => { pause(); setFix(b.dataset.fix === '1'); });
    range.oninput = () => {
      pause();
      time = +range.value;
      const ki = keyIndexAt(time);
      const near = ki >= 0 && time - keys[ki].t < 0.6 ? ki : -1;
      if (near !== shownKey) drawKey(near, time);
      setCaption(ki);
      draw(time);
    };
    const SPEEDS = [1, 0.5];
    spBtn.onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; spBtn.textContent = speed + '×'; };
    setCaption(-1);
    draw(0);
    if (EDIT) {
      const t0 = Math.max(0, Math.min(dur, ST.time || 0));
      const ki = keys.findIndex(k => Math.abs(k.t - t0) < 1e-6);
      time = t0;
      if (ki >= 0) { drawKey(ki, t0); setCaption(ki); } else setCaption(keyIndexAt(t0));
      draw(t0);
      attachEditor();
    } else if (keys.length && keys[0].t <= 0.01) { drawKey(0, 0); setCaption(0); draw(0); }

    // ---------- 編輯 ----------
    function attachEditor() {
      container.classList.add('tx-edit');
      const M = (dx, dy) => Math.hypot(dx / 100 * 40, dy / 96 * 63.7);
      const fmtM = v => v.toFixed(1) + ' m';
      let sel = ST.sel || null, tool = ST.tool || 'move', win = ST.win || 1, gapA = null, drag = null;
      const undo = opts.undo || [];
      const snapshot = () => { undo.push(JSON.stringify(clip)); if (undo.length > 30) undo.shift(); };
      const commit = () => { opts.onChange && opts.onChange(clip); tactical(container, clip, { ...opts, undo, state: { time, sel, tool, win } }); };
      const curKey = () => { const i = keys.findIndex(k => Math.abs(k.t - time) < 0.051); return i; };
      const fi = () => Math.round(Math.max(0, Math.min(time / dt, n - 1)));
      const roster = opts.roster || [];
      const box = document.createElement('div');
      box.className = 'tx-ed';
      const ki = curKey(), K = ki >= 0 ? keys[ki] : null;
      const st = sel && byId[sel];
      const holderNow = (() => { let c = null; segs.forEach(sg => { if (sg.t0 <= time + 1e-6) c = sg; }); return c ? (c.type === 'carry' ? c.holder : c.to) : null; })();
      const nm = t => t ? `${t.side === 'us' ? '鳥仕' : '對手'} ${t.no || (t.gk ? 'GK' : t.id)}` : '';
      box.innerHTML = `
        <div class="tx-ed-row">
          <div class="seg" role="group" aria-label="工具">
            ${[['move', '移動'], ['hl', '強調'], ['line', '防線'], ['gap', '距離'], ['arrow', '箭頭'], ['zone', '區域'], ['label', '文字'], ['fix', '正確站位']].map(([k, t]) => `<button type="button" data-tool="${k}" class="${tool === k ? 'on' : ''}" ${k !== 'move' && !K ? 'disabled' : ''}>${t}</button>`).join('')}
          </div>
          <button type="button" class="btn small ghost" data-act="undo" ${undo.length ? '' : 'disabled'}>復原</button>
        </div>
        <div class="tx-ed-row">
          <button type="button" class="btn small ghost" data-act="back">−0.1 s</button>
          <button type="button" class="btn small ghost" data-act="fwd">+0.1 s</button>
          ${K ? `<button type="button" class="btn small ghost danger" data-act="delkey">刪除關鍵畫面</button>` : `<button type="button" class="btn small" data-act="addkey">＋ 關鍵畫面</button>`}
          ${tool === 'move' ? `<label class="field inline">影響範圍<select data-f="win">${[0.5, 1, 2, 4].map(v => `<option value="${v}" ${win === v ? 'selected' : ''}>±${v} 秒</option>`).join('')}</select></label>` : ''}
          ${tool === 'arrow' ? `<label class="field inline">種類<select data-f="atype">${[['pass', '傳球'], ['run', '跑位'], ['dribble', '帶球'], ['shot', '射門']].map(([k, t]) => `<option value="${k}" ${(ST.atype || 'run') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
          ${tool === 'zone' || tool === 'label' ? `<label class="field inline grow">文字<input data-f="txt" value="${escH(ST.txt || '')}" placeholder="${tool === 'zone' ? '例：空檔' : '例：9.3 m'}"></label>` : ''}
        </div>
        ${K ? `<div class="tx-ed-row"><label class="field grow">標題<input data-k="title" value="${escH(K.title || '')}"></label></div>
          <div class="tx-ed-row"><label class="field grow">說明<textarea data-k="caption" rows="2">${escH(K.caption || '')}</textarea></label></div>
          ${tool === 'fix' ? `<div class="tx-ed-row"><label class="field grow">正確站位說明<textarea data-fx="text" rows="2" placeholder="例：#42 跟住後插上的人">${escH((K.fix && K.fix.text) || '')}</textarea></label></div>` : ''}
          <div class="tx-ed-list">${annList(K)}</div>` : ''}
        ${st ? `<div class="tx-ed-row sel"><b>${escH(nm(st))}</b>
          <label class="field inline">背號<input data-p="no" value="${escH(st.no || '')}" list="${id}-ros" inputmode="numeric" size="4"></label>
          <label class="chip-chk toggle"><input type="checkbox" data-p="gk" ${st.gk ? 'checked' : ''}>門將</label>
          <label class="chip-chk toggle"><input type="checkbox" data-p="noest" ${st.noEst ? 'checked' : ''}>推測</label>
          <label class="field inline">從此刻起與<select data-p="swap"><option value="">—</option>${tracks.filter(t => t.side === st.side && t !== st).map(t => `<option value="${t.id}">${escH(nm(t))}</option>`).join('')}</select>交換</label></div>
          <div class="tx-ed-row"><span class="muted small">球</span>
            <button type="button" class="btn small ghost" data-ball="carry">此刻起持球</button>
            ${holderNow && holderNow !== st.id ? `<button type="button" class="btn small ghost" data-ball="pass">傳給他</button>` : ''}
            <button type="button" class="btn small ghost" data-ball="shot">射門</button>
            ${segs.some(sg => sg.t0 <= time + 1e-6 && time <= sg.t1 + 1e-6) ? `<button type="button" class="btn small ghost danger" data-ball="del">刪除這段球權</button>` : ''}</div>`
        : `<p class="muted small tx-hint">${tool === 'move' ? '點球員可改背號、交換身分、設定持球；拖曳可修正位置' : tool === 'fix' ? '把球員拖到該站的位置；點一下已移動的球員可還原' : ''}</p>`}
        <datalist id="${id}-ros">${roster.map(p => `<option value="${escH(p.no)}">${escH(p.name)}</option>`).join('')}</datalist>`;
      container.appendChild(box);
      if (sel && byId[sel]) toks.find(o => o.t.id === sel).g.classList.add('sel');
      const tidyFix = () => { if (K && K.fix && !(K.fix.moves && K.fix.moves.length) && !K.fix.text) delete K.fix; };
      if (tool === 'fix' && K) { fixOn = true; fixA = 1; setCaption(ki); draw(time); }
      const fxT = box.querySelector('[data-fx=text]');
      if (fxT) { fxT.onfocus = () => snapshot(); fxT.oninput = () => { K.fix = K.fix || { moves: [] }; K.fix.text = fxT.value; if (!fxT.value) delete K.fix.text; setCaption(ki); opts.onChange && opts.onChange(clip); }; fxT.onblur = () => { tidyFix(); opts.onChange && opts.onChange(clip); }; }
      let fdrag = null;

      function annList(k) {
        const it = [];
        (k.highlight || []).forEach((h, i) => it.push(['highlight', i, '強調 ' + nm(byId[h])]));
        const ln = Array.isArray(k.line) ? k.line : k.line && k.line.ids;
        if (ln && ln.length) it.push(['line', 0, '防線 ' + ln.map(i => nm(byId[i])).join('、')]);
        if (k.gap) it.push(['gap', 0, '距離 ' + (k.gap.label || '')]);
        (k.arrows || []).forEach((a, i) => it.push(['arrows', i, { pass: '傳球', run: '跑位', dribble: '帶球', shot: '射門' }[a.type || a.kind] + '箭頭']));
        (k.zones || []).forEach((z, i) => it.push(['zones', i, '區域 ' + (z.label || '')]));
        (k.labels || []).forEach((l, i) => it.push(['labels', i, '文字 ' + (l.text || '')]));
        ((k.fix && k.fix.moves) || []).forEach((mv, i) => it.push(['fixm', i, '正確站位 ' + nm(byId[mv.id])]));
        return it.map(([f, i, t]) => `<span class="pill">${escH(t)}<button type="button" data-rm="${f}:${i}" aria-label="移除">✕</button></span>`).join('');
      }

      // 控制項
      box.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { tool = b.dataset.tool; gapA = null; commitView(); });
      const commitView = () => tactical(container, clip, { ...opts, undo, state: { time, sel, tool, win, atype: ST.atype, txt: ST.txt } });
      box.querySelector('[data-act=undo]').onclick = () => { const prev = undo.pop(); if (!prev) return; const o = JSON.parse(prev); Object.keys(clip).forEach(k => delete clip[k]); Object.assign(clip, o); opts.onChange && opts.onChange(clip); commitView(); };
      box.querySelector('[data-act=back]').onclick = () => { time = Math.max(0, Math.round((time - dt) * 10) / 10); commitView(); };
      box.querySelector('[data-act=fwd]').onclick = () => { time = Math.min(dur, Math.round((time + dt) * 10) / 10); commitView(); };
      const ak = box.querySelector('[data-act=addkey]');
      if (ak) ak.onclick = () => { snapshot(); clip.keys = clip.keys || []; clip.keys.push({ t: Math.round(time * 10) / 10, title: '', caption: '' }); time = Math.round(time * 10) / 10; commit(); };
      const dk = box.querySelector('[data-act=delkey]');
      if (dk) dk.onclick = () => { if (!confirm('刪除這個關鍵畫面？')) return; snapshot(); clip.keys.splice(ki, 1); tool = 'move'; commit(); };
      const fw = box.querySelector('[data-f=win]'); if (fw) fw.onchange = () => { win = +fw.value; ST.win = win; };
      const fa = box.querySelector('[data-f=atype]'); if (fa) fa.onchange = () => { ST.atype = fa.value; };
      const ft = box.querySelector('[data-f=txt]'); if (ft) ft.oninput = () => { ST.txt = ft.value; };
      box.querySelectorAll('[data-k]').forEach(inp => {
        inp.onfocus = () => snapshot();
        inp.oninput = () => { K[inp.dataset.k] = inp.value; setCaption(ki); opts.onChange && opts.onChange(clip); };
      });
      box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
        const [f, i] = b.dataset.rm.split(':');
        snapshot();
        if (f === 'fixm') { K.fix.moves.splice(+i, 1); tidyFix(); }
        else if (f === 'line' || f === 'gap') delete K[f];
        else { K[f].splice(+i, 1); if (!K[f].length) delete K[f]; }
        commit();
      });
      if (st) {
        const no = box.querySelector('[data-p=no]');
        no.onfocus = () => snapshot();
        no.onchange = () => { st.no = no.value.trim(); delete st.noEst; commit(); };
        box.querySelector('[data-p=gk]').onchange = ev => { snapshot(); st.gk = ev.target.checked; commit(); };
        box.querySelector('[data-p=noest]').onchange = ev => { snapshot(); if (ev.target.checked) st.noEst = true; else delete st.noEst; commit(); };
        box.querySelector('[data-p=swap]').onchange = ev => {
          const o = byId[ev.target.value]; if (!o) return;
          snapshot();
          const f0 = fi();
          for (let k = f0; k < n; k++) {
            [st.p[2 * k], o.p[2 * k]] = [o.p[2 * k], st.p[2 * k]];
            [st.p[2 * k + 1], o.p[2 * k + 1]] = [o.p[2 * k + 1], st.p[2 * k + 1]];
            if (st.vis && o.vis) [st.vis[k], o.vis[k]] = [o.vis[k], st.vis[k]];
          }
          commit();
        };
        box.querySelectorAll('[data-ball]').forEach(b => b.onclick = () => { snapshot(); ballEdit(b.dataset.ball, st.id, holderNow); commit(); });
      }

      // 球權：依時間切段
      function ballEdit(kind, pid, holder) {
        clip.ball = clip.ball || { segments: [] };
        let S = clip.ball.segments;
        const now = Math.round(time * 10) / 10;
        const cut = t => { S = S.filter(sg => sg.t0 < t - 1e-6).map(sg => sg.t1 > t ? { ...sg, t1: t } : sg); };
        const tail = t => S.filter(sg => sg.t0 >= t - 1e-6);
        if (kind === 'del') {
          S = S.filter(sg => !(sg.t0 <= time + 1e-6 && time <= sg.t1 + 1e-6));
        } else if (kind === 'carry') {
          const after = tail(now + 0.05); cut(now);
          const end = after.length ? after[0].t0 : Math.round(dur * 10) / 10;
          S.push({ t0: now, t1: end, type: 'carry', holder: pid }, ...after.filter(sg => sg.t0 >= end));
        } else if (kind === 'pass') {
          const arrive = Math.min(dur, Math.round((now + 0.6) * 10) / 10);
          const after = tail(arrive + 0.05); cut(now);
          const end = after.length ? after[0].t0 : Math.round(dur * 10) / 10;
          S.push({ t0: now, t1: arrive, type: 'pass', from: holder, to: pid });
          if (end > arrive) S.push({ t0: arrive, t1: end, type: 'carry', holder: pid });
          S.push(...after.filter(sg => sg.t0 >= end));
        } else if (kind === 'shot') {
          cut(now);
          S.push({ t0: now, t1: Math.min(dur, Math.round((now + 0.4) * 10) / 10), type: 'shot', from: pid, to: [50, byId[pid] && byId[pid].side === 'us' ? 1.5 : 98.5] });
        }
        clip.ball.segments = S.sort((a, b) => a.t0 - b.t0);
      }

      // 球場上的操作
      const toPt = evt => { const pt = svg.createSVGPoint(); pt.x = evt.clientX; pt.y = evt.clientY; const q = pt.matrixTransform(svg.getScreenCTM().inverse()); return [Math.max(0, Math.min(100, q.x * 100 / W)), Math.max(-5, Math.min(105, q.y))]; };
      svg.classList.add('editing');
      let rub = null;
      svg.addEventListener('pointerdown', ev => {
        if (playing) pause();
        const tok = ev.target.closest('.tx-tok');
        const pid = tok && tok.dataset.id;
        const p = toPt(ev);
        if (tool === 'move') {
          if (!pid) { if (sel) { sel = null; commitView(); } return; }
          ev.preventDefault();
          const t = byId[pid], i0 = fi();
          drag = { t, i0, base: t.p.slice(), p0: p, moved: false, q0: [t.p[2 * i0], t.p[2 * i0 + 1]] };
          svg.setPointerCapture(ev.pointerId);
          return;
        }
        if (!K) return;
        if (tool === 'fix') { if (!pid) return; ev.preventDefault(); fdrag = { id: pid, p0: p, moved: false }; svg.setPointerCapture(ev.pointerId); return; }
        if (tool === 'hl' && pid) { snapshot(); K.highlight = K.highlight || []; const j = K.highlight.indexOf(pid); if (j >= 0) K.highlight.splice(j, 1); else K.highlight.push(pid); if (!K.highlight.length) delete K.highlight; commit(); return; }
        if (tool === 'line' && pid) { snapshot(); let ln = Array.isArray(K.line) ? K.line : (K.line && K.line.ids) || []; const lab = !Array.isArray(K.line) && K.line && K.line.label; const j = ln.indexOf(pid); if (j >= 0) ln.splice(j, 1); else ln.push(pid); K.line = ln.length ? ln : undefined; if (!ln.length) delete K.line; commit(); return; }
        if (tool === 'gap' && pid) {
          if (!gapA || gapA === pid) { gapA = pid; toks.forEach(o => o.g.classList.toggle('sel', o.t.id === pid)); return; }
          snapshot();
          const a = posAt(byId[gapA], time), b = posAt(byId[pid], time);
          K.gap = { a: gapA, b: pid, label: fmtM(M(b[0] - a[0], b[1] - a[1])) };
          gapA = null; commit(); return;
        }
        if (tool === 'label') { snapshot(); K.labels = K.labels || []; K.labels.push({ at: [+p[0].toFixed(1), +p[1].toFixed(1)], text: ST.txt || '' }); commit(); return; }
        if (tool === 'arrow' || tool === 'zone') {
          ev.preventDefault();
          rub = { p0: p, from: tool === 'arrow' && pid ? pid : null, node: null };
          svg.setPointerCapture(ev.pointerId);
        }
      });
      svg.addEventListener('pointermove', ev => {
        if (fdrag) {
          const p = toPt(ev);
          if (!fdrag.moved && Math.hypot(p[0] - fdrag.p0[0], p[1] - fdrag.p0[1]) < 0.8) return;
          if (!fdrag.moved) { snapshot(); fdrag.moved = true; }
          K.fix = K.fix || { moves: [] }; K.fix.moves = K.fix.moves || [];
          const to = [+p[0].toFixed(1), +p[1].toFixed(1)];
          const cur = K.fix.moves.find(x => x.id === fdrag.id);
          if (cur) cur.to = to; else K.fix.moves.push({ id: fdrag.id, to });
          draw(time);
          return;
        }
        if (drag) {
          const p = toPt(ev);
          const dx = p[0] - drag.p0[0], dy = p[1] - drag.p0[1];
          if (!drag.moved && Math.hypot(dx, dy) < 0.8) return;
          if (!drag.moved) { snapshot(); drag.moved = true; }
          const Wn = Math.max(1, Math.round(win / dt)), t = drag.t;
          for (let k = Math.max(0, drag.i0 - Wn); k <= Math.min(n - 1, drag.i0 + Wn); k++) {
            const w = 0.5 * (1 + Math.cos(Math.PI * (k - drag.i0) / Wn));
            t.p[2 * k] = Math.round((drag.base[2 * k] + dx * w) * 10) / 10;
            t.p[2 * k + 1] = Math.round((drag.base[2 * k + 1] + dy * w) * 10) / 10;
            if (t.vis && w > 0.5) t.vis[k] = 1;
          }
          draw(time);
          return;
        }
        if (rub) {
          const p = toPt(ev);
          if (rub.node) rub.node.remove();
          const a = rub.from ? posAt(byId[rub.from], time) : rub.p0;
          rub.node = tool === 'arrow'
            ? arrowEl(L.arrows, a, p, ST.atype || 'run')
            : el('polygon', { points: [[rub.p0[0], rub.p0[1]], [p[0], rub.p0[1]], [p[0], p[1]], [rub.p0[0], p[1]]].map(P).join(' '), class: 'tx-zone', fill: `url(#${id}-hatch)` }, L.zones);
          rub.p1 = p;
        }
      });
      const end = ev => {
        if (fdrag) {
          const d = fdrag; fdrag = null;
          if (d.moved) { commit(); return; }
          const j = K.fix && K.fix.moves ? K.fix.moves.findIndex(x => x.id === d.id) : -1;
          if (j >= 0) { snapshot(); K.fix.moves.splice(j, 1); tidyFix(); commit(); }
          return;
        }
        if (drag) {
          const d = drag; drag = null;
          if (d.moved) commit();
          else { sel = sel === d.t.id ? null : d.t.id; commitView(); }
          return;
        }
        if (rub) {
          const r = rub; rub = null;
          if (!r.p1 || Math.hypot(r.p1[0] - r.p0[0], r.p1[1] - r.p0[1]) < 1.5) { if (r.node) r.node.remove(); return; }
          snapshot();
          const R1 = v => +v.toFixed(1);
          if (tool === 'arrow') { K.arrows = K.arrows || []; K.arrows.push({ type: ST.atype || 'run', from: r.from || [R1(r.p0[0]), R1(r.p0[1])], to: [R1(r.p1[0]), R1(r.p1[1])] }); }
          else { K.zones = K.zones || []; K.zones.push({ x0: R1(Math.min(r.p0[0], r.p1[0])), y0: R1(Math.min(r.p0[1], r.p1[1])), x1: R1(Math.max(r.p0[0], r.p1[0])), y1: R1(Math.max(r.p0[1], r.p1[1])), label: ST.txt || '' }); }
          commit();
        }
      };
      svg.addEventListener('pointerup', end);
      svg.addEventListener('pointercancel', end);
      range.addEventListener('change', () => { ST.time = time; commitView(); });
      chips.forEach(c => c.addEventListener('click', () => commitView()));
      container.querySelector('.tx-prev').addEventListener('click', () => commitView());
      container.querySelector('.tx-next').addEventListener('click', () => commitView());
      playBtn.addEventListener('click', () => { if (!playing) commitView(); });
    }

    function legend() {
      const tm = clip.teams || {};
      const usN = tm.us || '鳥仕', thN = tm.them || '對手';
      return `<span><i class="tk ${subject ? 'nu' : 'us'}"></i>${escH(usN)}</span><span><i class="tk them"></i>${escH(thN)}</span>${tracks.some(t => t.vis && t.vis.includes(0)) ? '<span><i class="tk ghost"></i>畫面外</span>' : ''}${tracks.some(t => t.noEst) ? '<span><i class="tk noest">7</i>背號推測</span>' : ''}`;
    }
    const showFix = t => { const i = keys.findIndex(k => Math.abs(k.t - t) < 1e-6); if (i < 0) return; goKey(i); if (hasFix(keys[i])) setFix(true); };
    return { play, pause, goKey, showFix, duration: dur };
  }

  window.Tactic = { tactical };
})();
