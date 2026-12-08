// 看片記錄：一邊看比賽影片，一邊用按鍵記傳球、截球、搶斷
(function () {
  'use strict';

  const KINDS = [
    { k: 'ok', key: 'Q', t: '傳球成功' },
    { k: 'bad', key: 'W', t: '傳球失誤' },
    { k: 'int', key: 'E', t: '截球' },
    { k: 'tk', key: 'R', t: '搶斷' }
  ];
  const KMAP = Object.fromEntries(KINDS.map(x => [x.key.toLowerCase(), x.k]));
  const KNAME = Object.fromEntries(KINDS.map(x => [x.k, x.t]));
  const POS_KEY = 'niaoshi-tag-pos';
  const RATES = [0.5, 1, 1.5, 2];

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mmss = s => s == null ? '–:–' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const ytId = u => { const x = /(?:youtu\.be\/|[?&]v=|\/live\/|\/embed\/|\/shorts\/)([\w-]{11})/.exec(u || ''); return x ? x[1] : null; };
  const posGet = () => { try { return JSON.parse(localStorage.getItem(POS_KEY) || '{}'); } catch { return {}; } };
  const posSet = (k, t) => { try { const p = posGet(); p[k] = Math.round(t); localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch {} };

  // YouTube IFrame API（只載入一次）
  let ytReady = null;
  const loadYT = () => ytReady || (ytReady = new Promise((res, rej) => {
    if (window.YT && window.YT.Player) return res(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) try { prev(); } catch {} res(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytReady = null; rej(new Error('yt')); };
    document.head.appendChild(s);
  }));

  // 統一的播放器介面：YouTube 或本機影片
  function ytPlayer(host, id, start, onState) {
    const div = document.createElement('div');
    host.appendChild(div);
    let p = null, ok = false;
    const api = {
      kind: 'yt',
      ready: loadYT().then(YT => new Promise((res, rej) => {
        p = new YT.Player(div, {
          videoId: id, width: '100%', height: '100%',
          playerVars: { start: Math.max(0, Math.floor(start || 0)), rel: 0, playsinline: 1, modestbranding: 1, disablekb: 1, fs: 0, iv_load_policy: 3 },
          events: {
            onReady: () => { ok = true; res(); },
            onStateChange: () => onState && onState(),
            onError: e => rej(new Error('yt' + e.data))
          }
        });
      })),
      time: () => ok ? p.getCurrentTime() : 0,
      dur: () => ok ? p.getDuration() : 0,
      playing: () => ok && p.getPlayerState() === 1,
      play: () => ok && p.playVideo(),
      pause: () => ok && p.pauseVideo(),
      seek: t => ok && p.seekTo(Math.max(0, t), true),
      rate: r => ok && p.setPlaybackRate(r),
      destroy: () => { try { p && p.destroy(); } catch {} }
    };
    return api;
  }
  function filePlayer(host, file, start, onState) {
    const v = document.createElement('video');
    v.playsInline = true; v.preload = 'auto';
    v.src = URL.createObjectURL(file);
    host.appendChild(v);
    ['play', 'pause', 'seeked', 'ratechange'].forEach(e => v.addEventListener(e, () => onState && onState()));
    return {
      kind: 'file',
      ready: new Promise((res, rej) => { v.onloadedmetadata = () => { if (start) v.currentTime = start; res(); }; v.onerror = () => rej(new Error('file')); }),
      time: () => v.currentTime, dur: () => v.duration || 0, playing: () => !v.paused,
      play: () => v.play(), pause: () => v.pause(),
      seek: t => { v.currentTime = Math.max(0, t); }, rate: r => { v.playbackRate = r; },
      destroy: () => { v.pause(); URL.revokeObjectURL(v.src); }
    };
  }

  function mount(box, o) {
    const m = o.match;
    const vids = m.videos || [];
    const st = { h: vids.length ? vids[0].half : 1, side: 'us', buf: '', rate: 1, file: null, undo: [] };
    let pl = null, tick = null;
    const log = () => m.ballLog || [];

    box.innerHTML = `
      <div class="tg-top">
        <div class="seg" role="group" aria-label="半場">${[1, 2].map(h => `<button type="button" data-h="${h}">${h === 1 ? '上半場' : '下半場'}</button>`).join('')}</div>
        <label class="btn small ghost tg-file">本機影片<input type="file" accept="video/*" hidden></label>
      </div>
      <div class="tg-stage">
        <div class="tg-host"></div>
        <button type="button" class="tg-cover" aria-label="播放／暫停"></button>
        <div class="tg-msg" hidden></div>
      </div>
      <div class="tg-ctl">
        <button type="button" class="btn small ghost" data-sk="-10">−10</button>
        <button type="button" class="btn small ghost" data-sk="-3">−3</button>
        <button type="button" class="btn small tg-pp">播放</button>
        <button type="button" class="btn small ghost" data-sk="3">+3</button>
        <button type="button" class="btn small ghost" data-sk="10">+10</button>
        <input type="range" class="tg-scrub" min="0" max="1" step="1" value="0" aria-label="影片位置">
        <span class="num tg-time">–:–</span>
        <div class="seg tg-rate" role="group" aria-label="速度">${RATES.map(r => `<button type="button" data-r="${r}">${r}×</button>`).join('')}</div>
      </div>
      <div class="tg-in">
        <div class="tg-who">
          <div class="seg tg-side" role="group" aria-label="球隊"><button type="button" data-side="us">鳥仕</button><button type="button" data-side="them">對手</button></div>
          <span class="tg-buf num" aria-live="polite"></span>
        </div>
        <div class="tg-nos"></div>
        <div class="tg-acts">${KINDS.map(x => `<button type="button" class="tg-act k-${x.k}" data-k="${x.k}">${x.t}<kbd>${x.key}</kbd></button>`).join('')}</div>
      </div>
      <div class="tg-loghead"><span class="tg-n"></span><button type="button" class="btn small ghost tg-undo">復原</button></div>
      <ol class="tg-log"></ol>
      <details class="more tg-help"><summary>快速鍵</summary>
        <ul><li><kbd>0</kbd>–<kbd>9</kbd> 背號　<kbd>⌫</kbd> 刪一碼　<kbd>Esc</kbd> 清除</li>
        <li><kbd>A</kbd> 切換鳥仕／對手</li>
        <li>${KINDS.map(x => `<kbd>${x.key}</kbd> ${x.t}`).join('　')}</li>
        <li><kbd>空白</kbd> 播放／暫停　<kbd>←</kbd><kbd>→</kbd> ±3 秒　<kbd>Shift</kbd>+<kbd>←</kbd><kbd>→</kbd> ±10 秒</li>
        <li><kbd>[</kbd><kbd>]</kbd> 速度　<kbd>Z</kbd> 復原</li></ul>
        <p class="muted">事件時間 = 按鍵當下的影片時間。對手背號可不填。</p>
      </details>`;

    const $ = s => box.querySelector(s);
    const host = $('.tg-host'), msg = $('.tg-msg'), scrub = $('.tg-scrub');
    const vidKey = () => `${m.id}:${st.h}:${st.file ? 'f' : 'y'}`;
    const showMsg = t => { msg.hidden = !t; msg.textContent = t || ''; };

    const syncCtl = () => {
      box.querySelectorAll('[data-h]').forEach(b => { const on = +b.dataset.h === st.h; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      box.querySelectorAll('[data-r]').forEach(b => { const on = +b.dataset.r === st.rate; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      box.querySelectorAll('[data-side]').forEach(b => { const on = b.dataset.side === st.side; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      box.classList.toggle('them', st.side === 'them');
      $('.tg-buf').innerHTML = st.buf ? `#${esc(st.buf)} <small>${esc(o.nameOf && st.side === 'us' ? o.nameOf(st.buf) : '')}</small>` : `<span class="muted">${st.side === 'us' ? '背號' : '背號（可不填）'}</span>`;
      box.querySelectorAll('.tg-nos [data-no]').forEach(b => b.classList.toggle('on', st.side === 'us' && b.dataset.no === st.buf));
      $('.tg-pp').textContent = pl && pl.playing() ? '暫停' : '播放';
    };
    const renderNos = () => {
      const on = o.onPitch ? o.onPitch() : new Set();
      const seen = new Set(log().filter(e => e.side === 'us' && e.no).map(e => String(e.no)));
      const list = [...new Set([...on, ...seen])].sort((a, b) => a - b);
      $('.tg-nos').innerHTML = list.map(n => `<button type="button" class="chip" data-no="${esc(n)}"><span class="num">${esc(n)}</span></button>`).join('');
      box.querySelectorAll('.tg-nos [data-no]').forEach(b => b.onclick = () => { st.side = 'us'; st.buf = st.buf === b.dataset.no ? '' : b.dataset.no; syncCtl(); });
    };
    const renderLog = () => {
      const L = log().map((e, i) => [e, i]).sort((a, b) => (b[0].h - a[0].h) || ((b[0].t ?? -1) - (a[0].t ?? -1)) || b[1] - a[1]);
      const n = log().filter(e => e.h === st.h).length;
      $('.tg-n').textContent = `${st.h === 1 ? '上' : '下'}半場 ${n} 筆 · 全場 ${log().length} 筆`;
      $('.tg-log').innerHTML = L.map(([e, i]) => `<li class="${e.side}${e.h === st.h ? '' : ' other'}" data-i="${i}">
        <button type="button" class="tg-t num" ${e.t == null ? 'disabled' : ''}>${e.h === 1 ? '上' : '下'} ${mmss(e.t)}</button>
        <span class="tg-p"><b class="num">${e.no ? '#' + esc(e.no) : '?'}</b> ${esc(e.side === 'us' ? (e.no && o.nameOf ? o.nameOf(e.no) : '鳥仕') : '對手')}</span>
        <span class="tg-k k-${e.k}">${KNAME[e.k]}</span>
        <button type="button" class="tg-x" aria-label="刪除">✕</button></li>`).join('');
      box.querySelectorAll('.tg-log li').forEach(li => {
        const e = log()[+li.dataset.i];
        li.querySelector('.tg-t').onclick = () => { if (e.h !== st.h) setHalf(e.h, e.t - 3); else if (pl) pl.seek(e.t - 3); };
        li.querySelector('.tg-x').onclick = () => { const L2 = log(); const j = L2.indexOf(e); if (j >= 0) { L2.splice(j, 1); st.undo = st.undo.filter(x => x !== e); commit(); } };
      });
    };
    const commit = () => { if (m.ballLog && !m.ballLog.length) delete m.ballLog; o.onChange && o.onChange(); renderLog(); renderNos(); syncCtl(); };

    const add = k => {
      const t = pl ? Math.round(pl.time() * 10) / 10 : null;
      const e = { h: st.h, t, side: st.side, k };
      if (st.buf) e.no = st.buf;
      (m.ballLog = m.ballLog || []).push(e);
      st.undo.push(e);
      st.buf = '';
      commit();
      const b = box.querySelector(`.tg-act[data-k="${k}"]`);
      if (b) { b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
      if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
    };
    const undo = () => {
      const e = st.undo.pop() || log()[log().length - 1];
      if (!e) return;
      const j = log().indexOf(e);
      if (j >= 0) log().splice(j, 1);
      commit();
    };
    const toggle = () => { if (!pl) return; pl.playing() ? pl.pause() : pl.play(); setTimeout(syncCtl, 150); };
    const skip = d => { if (pl) pl.seek(pl.time() + d); };
    const setRate = r => { st.rate = r; if (pl) pl.rate(r); syncCtl(); };

    async function load(startAt) {
      if (pl) { posSet(vidKey(), pl.time()); pl.destroy(); pl = null; }
      host.innerHTML = '';
      const vid = vids.find(x => x.half === st.h);
      const start = startAt != null ? startAt : posGet()[vidKey()] || 0;
      if (st.file) pl = filePlayer(host, st.file, start, syncCtl);
      else if (vid && ytId(vid.url)) pl = ytPlayer(host, ytId(vid.url), start, syncCtl);
      else { showMsg('這個半場沒有影片，可選「本機影片」，或不看影片直接記錄'); syncCtl(); return; }
      showMsg('載入中…');
      const me = pl;
      try {
        await me.ready;
        if (me !== pl) return;
        showMsg('');
        me.rate(st.rate);
      } catch (err) {
        if (me !== pl) return;
        showMsg(/yt(101|150)/.test(err.message) ? '這支影片不允許嵌入，請用「本機影片」' : '影片載入失敗，可改用「本機影片」');
        pl = null;
      }
      syncCtl();
    }
    const setHalf = (h, t) => { if (h === st.h && t == null) return; st.h = h; st.file = null; load(t); renderLog(); syncCtl(); };

    box.querySelectorAll('[data-h]').forEach(b => b.onclick = () => setHalf(+b.dataset.h));
    box.querySelectorAll('[data-r]').forEach(b => b.onclick = () => setRate(+b.dataset.r));
    box.querySelectorAll('[data-sk]').forEach(b => b.onclick = () => skip(+b.dataset.sk));
    box.querySelectorAll('[data-side]').forEach(b => b.onclick = () => { st.side = b.dataset.side; syncCtl(); });
    box.querySelectorAll('.tg-act').forEach(b => b.onclick = () => add(b.dataset.k));
    $('.tg-pp').onclick = toggle;
    $('.tg-cover').onclick = toggle;
    $('.tg-undo').onclick = undo;
    $('.tg-file input').onchange = e => { const f = e.target.files[0]; if (!f) return; st.file = f; load(); };
    scrub.oninput = () => { if (pl) pl.seek(+scrub.value); };
    scrub.onchange = () => scrub.blur();
    // 按完按鈕把焦點還給頁面，空白鍵才不會重複觸發
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTimeout(() => b.blur(), 0); });

    const onKey = e => {
      if (!box.isConnected) return destroy();
      if (box.closest('[hidden]')) return;
      const tg = e.target;
      if (tg && (/^(INPUT|SELECT|TEXTAREA)$/.test(tg.tagName) && tg.type !== 'range' || tg.isContentEditable)) return;
      if (e.altKey || e.metaKey) return;
      const k = e.key;
      if ((e.ctrlKey && k.toLowerCase() === 'z') || (!e.ctrlKey && k.toLowerCase() === 'z')) { e.preventDefault(); undo(); return; }
      if (e.ctrlKey) return;
      if (/^\d$/.test(k)) { st.buf = st.buf.length >= 2 ? k : st.buf + k; syncCtl(); e.preventDefault(); return; }
      if (k === 'Backspace') { st.buf = st.buf.slice(0, -1); syncCtl(); e.preventDefault(); return; }
      if (k === 'Escape') { st.buf = ''; syncCtl(); return; }
      if (k === ' ') { e.preventDefault(); toggle(); return; }
      if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); skip((k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 3)); return; }
      if (k === '[' || k === ']') { const i = RATES.indexOf(st.rate); setRate(RATES[Math.max(0, Math.min(RATES.length - 1, i + (k === ']' ? 1 : -1)))]); return; }
      const lk = k.toLowerCase();
      if (lk === 'a') { st.side = st.side === 'us' ? 'them' : 'us'; syncCtl(); return; }
      if (KMAP[lk]) { e.preventDefault(); add(KMAP[lk]); }
    };
    document.addEventListener('keydown', onKey);
    tick = setInterval(() => {
      if (!box.isConnected) return destroy();
      if (!pl) return;
      const t = pl.time(), d = pl.dur();
      if (d && +scrub.max !== Math.floor(d)) scrub.max = Math.floor(d);
      if (document.activeElement !== scrub) scrub.value = Math.floor(t);
      $('.tg-time').textContent = `${mmss(t)} / ${mmss(d)}`;
      if (pl.playing()) posSet(vidKey(), t);
    }, 250);
    function destroy() {
      document.removeEventListener('keydown', onKey);
      clearInterval(tick);
      if (pl) { posSet(vidKey(), pl.time()); pl.destroy(); pl = null; }
    }

    renderNos(); renderLog(); syncCtl();
    load();
    return { destroy, refresh: () => { renderNos(); renderLog(); syncCtl(); } };
  }

  window.Tagger = { mount, KINDS };
})();
