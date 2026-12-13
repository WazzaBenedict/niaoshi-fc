// 鳥仕 FC · Match Centre
(function () {
  'use strict';

  const DRAFT_KEY = 'niaoshi-draft-v2';
  const DRAFT_V1 = 'niaoshi-draft-v1';
  const PREVIEW_KEY = 'niaoshi-preview';
  const EDITOR_KEY = 'niaoshi-editor';
  const CLOCK_KEY = 'niaoshi-clock';
  const TOKEN_KEY = 'niaoshi-gh-token';
  const CAUSES = ['定位球', '被反擊', '中路突破', '邊路傳中', '身後球', '遠射', '盯人漏人', '第二落點', '個人失誤', '解圍失敗', '禁區內未攔下', '中場無人逼搶', '門將失誤', '體能下降', '人數劣勢'];
  const CAUSE_ALIAS = { '反擊被打穿': '被反擊', '中路被推進': '中路突破', '盯人失位': '盯人漏人', '二點球沒搶到': '第二落點', '體能下滑': '體能下降', '換人或人數劣勢': '人數劣勢' };
  const causeName = c => CAUSE_ALIAS[c] || c;
  const WINDOWS = ["1'–10'", "11'–20'", "21'–30'", "31'–40'"];

  const app = document.getElementById('app');
  const D = { team: null, published: [], boards: [], ds: { base: {}, matches: {} }, draft: null, work: null, off: null, hist: null };

  // ---------- 工具 ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch {} },
    sget(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    sset(k, v) { try { sessionStorage.setItem(k, v); } catch {} }
  };
  let EDITOR = (() => {
    try { if (/[?&]edit=1/.test(location.search)) localStorage.setItem(EDITOR_KEY, '1'); } catch {}
    return store.get(EDITOR_KEY) === '1';
  })();
  const clone = o => JSON.parse(JSON.stringify(o));
  const player = no => D.team.players.find(p => String(p.no) === String(no));
  const pname = no => { const p = player(no); return p ? p.name : (no != null && no !== '' ? '#' + no : '—'); };
  const pLabel = no => { const p = player(no); return p ? `${p.name} ${p.no}` : (no != null && no !== '' ? `#${no}` : '—'); };
  const short = n => String(n || '').replace(/(足球)?俱樂部$/, '');
  const logoOf = n => n === D.team.name ? 'assets/logo-180.png' : (D.team.logos || {})[n];
  const crest = n => { const u = logoOf(n); return u ? `<img class="crest" src="${u}" alt="" width="22" height="22" loading="lazy" decoding="async">` : `<span class="crest ph">${esc(short(n).slice(0, 1))}</span>`; };
  const fmtDate = (d, t) => { const [, m, dd] = d.split('-'); const wd = '日一二三四五六'[new Date(d + 'T00:00:00').getDay()]; return `${+m}/${+dd}（${wd}）${t || ''}`; };
  const halfLen = m => m.halfLength || D.team.halfLength || 20;
  const winIdx = min => min <= 10 ? 0 : min <= 20 ? 1 : min <= 30 ? 2 : 3;
  const sortEvents = evs => (evs || []).map((e, i) => [e, i]).sort((a, b) => (a[0].min - b[0].min) || (a[1] - b[1])).map(x => x[0]);
  const hScore = (m, us, them) => m.home ? `${us}–${them}` : `${them}–${us}`;
  const ytLink = (m, v) => {
    if (!v || !m.videos) return null;
    const vid = m.videos.find(x => x.half === v.half);
    if (!vid) return null;
    const [mm, ss] = String(v.t).split(':').map(Number);
    const sec = (mm || 0) * 60 + (ss || 0);
    return vid.url + (vid.url.includes('?') ? '&' : '?') + 't=' + sec;
  };
  const hm = () => new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });

  function matches() {
    const preview = EDITOR && store.sget(PREVIEW_KEY) === '1' && store.get(DRAFT_KEY) && D.draft;
    return preview ? D.draft : D.published;
  }

  // ---------- 統計 ----------
  function scoreOf(m) {
    if (m.events && m.events.some(e => e.type === 'goal')) {
      const us = m.events.filter(e => e.type === 'goal' && e.side === 'us').length;
      const them = m.events.filter(e => e.type === 'goal' && e.side === 'them').length;
      return { us, them };
    }
    return m.score || { us: 0, them: 0 };
  }
  const resultOf = s => s.us > s.them ? 'W' : s.us < s.them ? 'L' : 'D';

  function onPitch(m) {
    if (!m.lineup || !m.lineup.starters || !m.lineup.starters.length) return null;
    if (m.lineup.subsKnown === false) return null;
    const len = halfLen(m) * 2;
    const on = new Map();
    const mins = {}, gf = {}, ga = {}, apps = new Set();
    m.lineup.starters.forEach(n => { on.set(String(n), 0); apps.add(String(n)); });
    const leave = (n, t) => { n = String(n); if (!on.has(n)) return; mins[n] = (mins[n] || 0) + Math.max(0, t - on.get(n)); on.delete(n); };
    const perEvent = new Map();
    sortEvents(m.events).forEach(e => {
      if (e.type === 'sub') {
        leave(e.off, e.min);
        if (e.on != null && e.on !== '') { on.set(String(e.on), e.min); apps.add(String(e.on)); }
      } else if (e.type === 'card' && e.color === 'red' && e.side === 'us') {
        leave(e.no, e.min);
      } else if (e.type === 'goal') {
        const list = [...on.keys()];
        perEvent.set(e, list);
        list.forEach(n => { if (e.side === 'us') gf[n] = (gf[n] || 0) + 1; else ga[n] = (ga[n] || 0) + 1; });
      }
    });
    [...on.keys()].forEach(n => leave(n, len));
    return { mins, gf, ga, apps, perEvent };
  }

  function seasonStats(list) {
    const played = list.filter(m => m.status === 'played');
    const s = { played, w: 0, d: 0, l: 0, gf: 0, ga: 0, win: [[0, 0, 0, 0], [0, 0, 0, 0]], halves: { us: [0, 0], them: [0, 0] }, scorers: {}, assists: {}, causes: {}, causesTentative: {}, tagged: 0, concededState: { lead: 0, draw: 0, trail: 0 }, players: {}, starts: {}, lineupMatches: 0, ps: {}, psMatches: 0, trk: {}, trkMatches: 0 };
    played.forEach(m => {
      const sc = scoreOf(m);
      s.gf += sc.us; s.ga += sc.them;
      s[resultOf(sc).toLowerCase()]++;
      let us = 0, them = 0;
      sortEvents(m.events).forEach(e => {
        if (e.type !== 'goal') return;
        s.win[e.side === 'us' ? 0 : 1][winIdx(e.min)]++;
        s.halves[e.side === 'us' ? 'us' : 'them'][e.min <= halfLen(m) ? 0 : 1]++;
        if (e.side === 'us') {
          if (e.no != null && !e.og) s.scorers[e.no] = (s.scorers[e.no] || 0) + 1;
          if (e.assist != null && e.assist !== '') s.assists[e.assist] = (s.assists[e.assist] || 0) + 1;
          us++;
        } else {
          s.concededState[us > them ? 'lead' : us === them ? 'draw' : 'trail']++;
          const cs = [...new Set((e.cause || []).map(causeName))];
          if (cs.length) s.tagged++;
          cs.forEach(c => { const bag = e.tentative ? s.causesTentative : s.causes; bag[c] = (bag[c] || 0) + 1; });
          them++;
        }
      });
      if (m.lineup && m.lineup.starters) m.lineup.starters.forEach(n => { s.starts[n] = (s.starts[n] || 0) + 1; });
      if (m.playerStats && Object.keys(m.playerStats).length) {
        s.psMatches++;
        Object.entries(m.playerStats).forEach(([n, v]) => {
          const t = s.ps[n] = s.ps[n] || { ok: 0, bad: 0, int: 0, tk: 0, games: 0 };
          t.ok += v.ok || 0; t.bad += v.bad || 0; t.int += v.int || 0; t.tk += v.tk || 0; t.games++;
        });
      }
      if (m.tracking && m.tracking.players && Object.keys(m.tracking.players).length) {
        s.trkMatches++;
        Object.entries(m.tracking.players).forEach(([n, v]) => {
          const t = s.trk[n] = s.trk[n] || { dist: 0, games: 0 };
          t.dist += (v.dist || 0) + (v.est || 0); t.games++;
        });
      }
      const op = onPitch(m);
      if (op) {
        s.lineupMatches++;
        op.apps.forEach(n => {
          const p = s.players[n] = s.players[n] || { apps: 0, mins: 0, gf: 0, ga: 0 };
          p.apps++; p.mins += op.mins[n] || 0; p.gf += op.gf[n] || 0; p.ga += op.ga[n] || 0;
        });
      }
    });
    return s;
  }

  const scorerName = e => e.og ? `${e.player || pname(e.no)}（烏龍）` : e.side === 'us' ? pname(e.no) : (e.player || '對手');

  // 同一人多球合併：楊傑儒 12' 13' 15'
  function groupScorers(evs, side) {
    const map = new Map();
    evs.filter(e => e.type === 'goal' && e.side === side).forEach(e => {
      const key = e.og ? 'og' + e.player : side === 'us' ? 'n' + e.no : 'p' + (e.player || '對手');
      if (!map.has(key)) map.set(key, { name: scorerName(e), mins: [] });
      map.get(key).mins.push(e.min);
    });
    return [...map.values()];
  }

  // ---------- 小元件 ----------
  const ICON = {
    goal: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.6l2.6 1.9-1 3H6.4l-1-3z" fill="currentColor"/></svg>',
    sub: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 6h8l-2.5-2.5M12 10H4l2.5 2.5"/></svg>',
    card: c => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="2.5" width="7" height="11" rx="1.2" fill="${c === 'red' ? '#e5483b' : '#f5c518'}"/></svg>`,
    play: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7.5-4.5z" fill="currentColor"/></svg>',
    ext: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
  };
  const head = (kicker, title, aside = '') => `<div class="head"><div><span class="kicker">${kicker}</span><h2>${title}</h2></div>${aside ? `<div class="aside">${aside}</div>` : ''}</div>`;
  const resBadge = r => `<i class="${r}">${r === 'W' ? '勝' : r === 'L' ? '負' : '和'}</i>`;
  const daysTo = d => Math.ceil((new Date(d + 'T00:00:00+08:00') - Date.now()) / 86400000);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function countUp(root) {
    if (reduced()) return;
    root.querySelectorAll('[data-count]').forEach(el => {
      const end = +el.dataset.count, t0 = performance.now() + 200, dur = 700;
      if (end < 3) return;
      const step = t => {
        const p = Math.max(0, Math.min(1, (t - t0) / dur));
        el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(step);
      };
      el.textContent = '0';
      requestAnimationFrame(step);
    });
  }

  let firstPaint = true;
  function view(html, title) {
    app.innerHTML = `<div class="view${firstPaint ? '' : ' quick'}">${html}</div>`;
    const v = app.firstElementChild;
    if (firstPaint) {
      [...v.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 5)));
      countUp(v);
      firstPaint = false;
    }
    document.title = title ? `${title} · 鳥仕 FC` : '鳥仕 FC';
    bindCommon();
    return v;
  }

  // ---------- 圖表 ----------
  function windowChart(s, cls = '') {
    const max = Math.max(1, ...s.win[0], ...s.win[1]);
    const W = 520, H = 210, padX = 6, padB = 28, padT = 40, gw = (W - padX * 2) / 4, bw = 30;
    const y = v => H - padB - (v / max) * (H - padB - padT);
    let bars = '', d = 0;
    for (let i = 0; i < 4; i++) {
      const cx = padX + gw * i + gw / 2;
      [0, 1].forEach(side => {
        const v = s.win[side][i];
        const x = cx + (side === 0 ? -bw - 3 : 3);
        const top = y(v);
        bars += `<g class="bar-g"><title>${WINDOWS[i]} ${side === 0 ? '進球' : '失球'} ${v}</title>
          <rect x="${x - 2}" y="${padT}" width="${bw + 4}" height="${H - padB - padT}" class="hit"/>
          ${v > 0 ? `<path d="M${x},${H - padB} V${top + 5} q0,-5 5,-5 h${bw - 10} q5,0 5,5 V${H - padB} z" class="bar s${side} grow-y" style="--d:${d++}"/>` : ''}
          <text x="${x + bw / 2}" y="${top - 7}" class="v fade-in" style="--d:${d}">${v}</text></g>`;
      });
      bars += `<text x="${cx}" y="${H - padB + 18}" class="ax">${WINDOWS[i]}</text>`;
    }
    const mid = W / 2;
    return `<figure class="chart ${cls}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="進失球時段">
        <rect x="${mid}" y="0" width="${W / 2 - padX + 2}" height="${H - padB}" rx="8" class="half-bg"/>
        <text x="${padX + 4}" y="16" class="ax start">上半場</text>
        <text x="${mid + 8}" y="16" class="ax start">下半場</text>
        <line x1="${padX}" x2="${W - padX}" y1="${H - padB}" y2="${H - padB}" class="base"/>
        ${bars}
      </svg>
    </figure>`;
  }

  function hbar(rows, empty = '—', total) {
    if (!rows.length) return `<p class="empty">${empty}</p>`;
    const max = total || Math.max(...rows.map(r => r.v + (r.t || 0)), 1);
    return `<div class="hbars">${rows.map((r, i) => `
      <div class="hb-row">
        <span class="hb-k">${esc(r.k)}</span>
        <span class="hb-track">${r.v ? `<span class="hb-fill grow-x" style="width:${(r.v / max) * 100}%;--d:${i}"></span>` : ''}${r.t ? `<span class="hb-fill tentative grow-x" style="width:${(r.t / max) * 100}%;--d:${i}"></span>` : ''}</span>
        <span class="hb-v">${r.v + (r.t || 0)}</span>
      </div>`).join('')}</div>`;
  }

  // ---------- 共用 ----------
  function nav(key) {
    document.body.classList.toggle('editor', EDITOR);
    document.querySelectorAll('.nav a').forEach(a => {
      const on = a.dataset.nav === key;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  function draftBanner() {
    if (!EDITOR || !store.get(DRAFT_KEY) || !D.draft) return '';
    const preview = store.sget(PREVIEW_KEY) === '1';
    const n = Object.keys(D.ds.matches).length;
    return `<div class="banner"><span>${preview ? '草稿預覽中' : `本機草稿 · ${n} 場`}</span>
      <span class="banner-act"><button class="btn small ghost" data-act="toggle-preview">${preview ? '正式版' : '預覽'}</button><a class="btn small ghost" href="#/log">記錄</a></span></div>`;
  }

  function bindCommon() {
    app.querySelectorAll('[data-act=toggle-preview]').forEach(b => b.onclick = () => {
      store.sset(PREVIEW_KEY, store.sget(PREVIEW_KEY) === '1' ? '0' : '1'); route();
    });
  }

  function fixtures(list) {
    const nx = matches().find(m => m.status !== 'played');
    return `<ul class="fx">${list.map(m => {
      const played = m.status === 'played';
      const sc = played ? scoreOf(m) : null;
      const isNext = nx && m.id === nx.id;
      const dn = isNext ? daysTo(m.date) : null;
      return `<li><a href="#/m/${m.id}" class="${isNext ? 'nx' : ''}">
        <span class="rd">R${m.round}</span>
        <span class="op">${crest(m.opponent)}<span>${esc(short(m.opponent))}<small>${m.home ? '主場' : '客場'} · ${fmtDate(m.date, m.time)}</small></span></span>
        ${played ? `<span class="res"><span class="num">${sc.us}–${sc.them}</span>${resBadge(resultOf(sc))}</span>`
          : isNext ? `<span class="pill gold num">${dn > 0 ? dn + ' 天' : dn === 0 ? '今天' : ''}</span>` : '<span></span>'}
      </a></li>`;
    }).join('')}</ul>`;
  }

  function standingRow(r, i, cls = '') {
    return `<tr class="${cls}"><td class="num rk">${i + 1}</td><td><span class="tm">${crest(r.team)}${esc(short(r.team))}</span></td><td class="n">${r.p}</td><td class="n">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="n"><b>${r.pts}</b></td></tr>`;
  }
  const standingHead = '<thead><tr><th>#</th><th>球隊</th><th class="n">場</th><th class="n">淨勝球</th><th class="n">積分</th></tr></thead>';

  // ---------- 總覽 ----------
  function pageHome() {
    nav('home');
    const list = matches();
    const s = seasonStats(list);
    const next = list.find(m => m.status !== 'played');
    const last = s.played[s.played.length - 1];
    const st = D.team.standings;
    const rank = st.rows.findIndex(r => r.team === D.team.name) + 1;
    const pts = s.w * 3 + s.d, gd = s.gf - s.ga;
    const form = s.played.map(m => { const sc = scoreOf(m), r = resultOf(sc); return `<a class="${r}" href="#/m/${m.id}" aria-label="R${m.round} ${esc(short(m.opponent))} ${sc.us}–${sc.them}">${r === 'W' ? '勝' : r === 'L' ? '負' : '和'}</a>`; }).join('');

    const arrow = '<span aria-hidden="true">→</span>';
    let latest = '';
    if (last) {
      const sc = scoreOf(last), r = resultOf(sc);
      const g = groupScorers(sortEvents(last.events), 'us').map(x => esc(x.name) + (x.mins.length > 1 ? ` ×${x.mins.length}` : '')).join('、');
      const rv = last.review || {};
      const hasRv = last.events.some(e => e.type === 'goal' && e.side === 'them') || ['findings', 'good', 'improve', 'plan', 'clips'].some(k => rv[k] && rv[k].length);
      const pts3 = (rv.findings || []).slice(0, 3).map(f => typeof f === 'string' ? f : f.title || f.text);
      latest = `<a class="card next mc last ${r}" href="#/m/${last.id}${hasRv ? '/review' : ''}">
        <div class="mc-top"><div><span class="kicker">Latest · 第 ${last.round} 輪</span>
          <h3>${last.home ? '主場' : '客場'} <span class="num">${sc.us}–${sc.them}</span> ${crest(last.opponent)}${esc(short(last.opponent))}</h3>
          <div class="when">${g || fmtDate(last.date, last.time)}</div></div>
          <span class="res">${resBadge(r)}</span></div>
        ${pts3.length ? `<ul class="mc-pts">${pts3.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        <span class="mc-cta">${hasRv ? '賽後檢討' : '比賽紀錄'}${arrow}</span>
      </a>`;
    }
    let nextCard = '';
    if (next) {
      const dn = daysTo(next.date);
      const oi = st.rows.findIndex(r => r.team === next.opponent);
      const or = st.rows[oi];
      const pv = next.preview || {};
      const keyS = (pv.sections || []).find(x => x.tone === 'plan' && x.items && x.items.length);
      const pts3 = keyS ? keyS.items.slice(0, 3).map(o => typeof o === 'string' ? o.split('：')[0] : o.title || o.text) : [];
      nextCard = `<a class="card next mc" href="#/m/${next.id}">
        <div class="mc-top"><div><span class="kicker">Next · 第 ${next.round} 輪</span>
          <h3>${next.home ? '主場' : '客場'} vs ${crest(next.opponent)}${esc(short(next.opponent))}</h3>
          <div class="when">${fmtDate(next.date, next.time)}${or ? `<span class="opp num"> · #${oi + 1} · ${or.pts} 分</span>` : ''}</div></div>
          <div class="countdown"><b>${dn > 0 ? dn : dn === 0 ? '今天' : '—'}</b><span>${dn > 0 ? '天' : ''}</span></div></div>
        ${pts3.length ? `<ol class="mc-pts key">${pts3.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
        <span class="mc-cta">賽前分析${arrow}</span>
      </a>`;
    }

    view(`${draftBanner()}
      <section class="hero">
        <img class="logo" src="assets/logo-180.png" width="96" height="96" alt="鳥仕 FC" decoding="async" fetchpriority="high">
        <div>
          <span class="kicker">${esc(D.team.season)} 賽季</span>
          <h1>${esc(D.team.name)}</h1>
          <div class="sub"><span>${esc(D.team.league)}</span></div>
          ${form ? `<div class="form">${form}</div>` : ''}
        </div>
        <div class="stats">
          <div class="stat"><b class="gold">#${rank || '–'}</b><span>排名</span></div>
          <div class="stat"><b data-count="${pts}">${pts}</b><span>積分</span></div>
          <div class="stat"><b>${s.w}–${s.d}–${s.l}</b><span>勝–和–負</span></div>
          <div class="stat"><b data-count="${s.gf}">${s.gf}</b><span>進球</span></div>
          <div class="stat"><b data-count="${s.ga}">${s.ga}</b><span>失球</span></div>
          <div class="stat"><b>${gd > 0 ? '+' : ''}${gd}</b><span>淨勝球</span></div>
        </div>
      </section>

      ${latest || nextCard ? `<div class="grid">${nextCard ? `<div class="${latest ? 'c6' : 'c12'} cell">${nextCard}</div>` : ''}${latest ? `<div class="${nextCard ? 'c6' : 'c12'} cell">${latest}</div>` : ''}</div>` : ''}

      <div class="grid">
        <section class="card c7">
          ${head('Standings', '積分榜', `第 ${st.afterRound} 輪 · <a href="${D.team.links.standings}" target="_blank" rel="noopener">官網</a>`)}
          <table class="t">${standingHead}<tbody>
            ${st.rows.map((r, i) => standingRow(r, i, r.team === D.team.name ? 'me' : '')).join('')}
          </tbody></table>
        </section>
        <section class="card c5">
          ${head('Fixtures', '賽程', `<a href="#/matches">全部 →</a>`)}
          ${fixtures(s.played.slice(-2).concat(next ? [next] : []))}
        </section>
      </div>`);
  }

  // 賽季統計：進失球時段、失球分布、失球原因
  function seasonCards(s) {
    if (!s.played.length) return '';
    const causes = Object.keys({ ...s.causes, ...s.causesTentative }).map(k => ({ k, v: s.causes[k] || 0, t: s.causesTentative[k] || 0 })).sort((a, b) => (b.v + b.t) - (a.v + a.t));
    const cs = s.concededState;
    const sh = s.halves.them[1], l10 = s.win[1][3];
    return `<div class="grid">
        <section class="card c8">
          ${head('Goal timing', '進失球時段', `<span class="legend"><span><i class="sw s0"></i>進球</span><span><i class="sw s1"></i>失球</span></span>`)}
          ${windowChart(s)}
        </section>
        <section class="card c4 conc">
          ${head('Conceded', '失球分布')}
          <div class="tiles">
            <div class="tile"><div class="v num">${sh}<small>/${s.ga}</small></div><div class="k">下半場</div><div class="meter"><i class="grow-x" style="width:${s.ga ? sh / s.ga * 100 : 0}%"></i></div></div>
            <div class="tile"><div class="v num">${l10}<small>/${s.ga}</small></div><div class="k">31'–40'</div><div class="meter"><i class="grow-x" style="width:${s.ga ? l10 / s.ga * 100 : 0}%;--d:1"></i></div></div>
          </div>
          <div class="sublabel">失球時比分</div>
          ${hbar([{ k: '領先', v: cs.lead }, { k: '和局', v: cs.draw }, { k: '落後', v: cs.trail }], '—', s.ga)}
        </section>
      </div>
      ${s.tagged ? `<section class="card">
        ${head('Causes', '失球原因', `已標記 ${s.tagged}/${s.ga}${Object.keys(s.causesTentative).length ? ' <span class="legend"><span><i class="sw tent"></i>初判</span></span>' : ''}`)}
        ${hbar(causes, '—', s.ga)}
      </section>` : ''}`;
  }

  function pageMatches() {
    nav('matches');
    const list = matches();
    const played = list.filter(m => m.status === 'played'), up = list.filter(m => m.status !== 'played');
    view(`${draftBanner()}
      ${played.length ? `<section class="card">${head('Results', '賽果', `${played.length} 場`)}${fixtures(played)}</section>` : ''}
      ${up.length ? `<section class="card">${head('Fixtures', '賽程', `${up.length} 場`)}${fixtures(up)}</section>` : ''}`, '賽程');
  }

  // ---------- 單場 ----------
  function pageMatch(id, tab) {
    nav('matches');
    const m = matches().find(x => x.id === id);
    if (!m) { view('<a href="#/matches" class="back">← 賽程</a><p class="empty">找不到比賽</p>', '賽程'); return; }
    const played = m.status === 'played';
    const sc = scoreOf(m);
    const evs = sortEvents(m.events);
    const conceded = played ? evs.filter(e => e.type === 'goal' && e.side === 'them') : [];
    const rv = m.review || {};
    const hasReview = ['observations', 'good', 'improve', 'plan', 'findings', 'clips', 'chances'].some(k => rv[k] && rv[k].length) || !!rv.trend;
    const ps = !!(m.playerStats && Object.keys(m.playerStats).length);
    const trk = !!(m.tracking && m.tracking.players && Object.keys(m.tracking.players).length);
    const hasData = ps || trk || !!onPitch(m);
    const hasLineup = !!(m.lineup && m.lineup.starters && m.lineup.starters.length);
    const pvw = played ? null : previewParts(m);
    const tabs = played ? [['sum', '概要']] : pvw.tabs;
    if (played) {
      if (conceded.length || hasReview) tabs.push(['review', '檢討']);
      if (hasLineup || hasData) tabs.push(['data', hasData ? '陣容與數據' : '陣容']);
      if (tab === 'goals') tab = 'review';
    }
    if (!tabs.some(t => t[0] === tab)) tab = 'sum';

    const scorerList = side => groupScorers(evs, side).map(x => `${esc(x.name)}<span class="num">${x.mins.map(n => n + "'").join(' ')}</span>`).join('<br>');
    const usBadge = `<span class="badge"><img src="assets/logo-180.png" alt="" width="48" height="48"></span>`;
    const opLogo = logoOf(m.opponent);
    const opBadge = `<span class="badge">${opLogo ? `<img src="${opLogo}" alt="" width="48" height="48">` : esc(short(m.opponent).slice(0, 1))}</span>`;
    const L = m.home ? { n: '鳥仕', b: usBadge, s: 'us' } : { n: short(m.opponent), b: opBadge, s: 'them', t: m.opponent };
    const R = m.home ? { n: short(m.opponent), b: opBadge, s: 'them', t: m.opponent } : { n: '鳥仕', b: usBadge, s: 'us' };
    const lsc = m.home ? sc.us : sc.them, rsc = m.home ? sc.them : sc.us;
    const title = played ? `R${m.round} ${L.n} ${lsc}–${rsc} ${R.n}` : `R${m.round} 鳥仕 vs ${short(m.opponent)}`;

    const v = view(`${draftBanner()}
      <a href="#/matches" class="back">← 賽程</a>
      <section class="scoreboard">
        <div class="meta"><span>D LEAGUE L3</span><span>第 ${m.round} 輪</span><span>${m.home ? '主場' : '客場'}</span><span>${fmtDate(m.date, m.time)}</span></div>
        <div class="sb">
          <div class="team">${L.b}<b${L.t ? ` title="${esc(L.t)}"` : ''}>${esc(L.n)}</b></div>
          <div>${played ? `<div class="score num"><b class="${lsc < rsc ? 'l' : ''}">${lsc}</b><i>:</i><b class="${rsc < lsc ? 'l' : ''}">${rsc}</b></div>
            <div class="ft-row"><span class="ft">FULL TIME</span><span class="res">${resBadge(resultOf(sc))}</span></div>` : '<div class="score vs">VS</div>'}</div>
          <div class="team">${R.b}<b${R.t ? ` title="${esc(R.t)}"` : ''}>${esc(R.n)}</b></div>
        </div>
        ${played && evs.some(e => e.type === 'goal') ? `<div class="scorers"><div>${scorerList(L.s)}</div><div>${scorerList(R.s)}</div></div>` : ''}
        <div class="links">
          ${m.official ? `<a href="${esc(m.official)}" target="_blank" rel="noopener">官方紀錄${ICON.ext}</a>` : ''}
          ${(m.videos || []).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${ICON.play}${x.half === 1 ? '上' : '下'}半場</a>`).join('')}
          ${EDITOR ? `<a href="#/log/${m.id}">✎ 記錄</a>` : ''}
        </div>
      </section>
      ${tabs.length > 1 ? `<div class="tabs" role="tablist" aria-label="比賽內容">${tabs.map(([k, t]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="panel" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
      <div class="panel" id="panel" role="tabpanel" aria-labelledby="tab-${tab}"></div>`, title);

    const panel = v.querySelector('#panel');
    const tabsEl = v.querySelector('.tabs');
    const ctx = { evs, conceded, played, rv };
    const PANELS = { sum: panelSummary, data: panelData, review: panelReview };
    const show = (k, fromUser) => {
      let stuck = false, top = 0;
      if (fromUser && tabsEl) {
        top = parseFloat(getComputedStyle(tabsEl).top) || 0;
        stuck = tabsEl.getBoundingClientRect().top <= top + 1;
        panel.style.minHeight = panel.offsetHeight + 'px';
      }
      v.querySelectorAll('.tabs button').forEach(b => {
        const on = b.dataset.tab === k;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on);
        b.tabIndex = on ? 0 : -1;
        if (on && fromUser) b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      });
      panel.setAttribute('aria-labelledby', 'tab-' + k);
      panel.innerHTML = '';
      panel.style.animation = 'none'; void panel.offsetWidth; panel.style.animation = '';
      if (played) PANELS[k](panel, m, ctx); else pvw.mount(panel, k);
      if (fromUser) {
        try { history.replaceState(null, '', `#/m/${m.id}${k === 'sum' ? '' : '/' + k}`); } catch {}
        lastPage = 'm/' + m.id;
        requestAnimationFrame(() => {
          panel.style.minHeight = '';
          if (stuck) window.scrollTo(0, tabsEl.offsetTop - top);
        });
      }
    };
    if (tabsEl) {
      tabsEl.querySelectorAll('button').forEach(b => b.onclick = () => show(b.dataset.tab, true));
      tabsEl.addEventListener('keydown', e => {
        const bs = [...tabsEl.querySelectorAll('button')];
        const i = bs.indexOf(document.activeElement);
        if (i < 0) return;
        const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: bs.length - 1 }[e.key];
        if (j == null) return;
        e.preventDefault();
        const b = bs[(j + bs.length) % bs.length];
        b.focus(); show(b.dataset.tab, true);
      });
    }
    show(tab, false);
  }

  function panelSummary(panel, m, { evs, played, rv }) {
    let us = 0, them = 0, halfShown = false;
    const hl = halfLen(m);
    const fmt = () => hScore(m, us, them);
    const row = e => {
      let pre = '';
      if (!halfShown && e.min > hl) { halfShown = true; pre = `<li><span class="half">HT ${fmt()}</span></li>`; }
      if (e.type === 'goal') { if (e.side === 'us') us++; else them++; }
      const link = ytLink(m, e.video);
      const vid = link ? `<a class="vid" href="${link}" target="_blank" rel="noopener" aria-label="影片">${ICON.play}</a>` : '';
      const mine = e.side === 'us' || e.type === 'sub';
      let body;
      if (e.type === 'goal') body = `${ICON.goal}<span>${esc(scorerName(e))}${e.pk ? '<span class="muted small"> PK</span>' : ''}${e.assist ? `<span class="muted small"> · ${esc(pname(e.assist))}</span>` : ''}</span><span class="sc num">${fmt()}</span>`;
      else if (e.type === 'sub') body = `${ICON.sub}<span>${esc(pname(e.on))} <span class="muted small">↔ ${esc(pname(e.off))}</span></span>`;
      else if (e.type === 'card') body = `${ICON.card(e.color)}<span>${esc(e.side === 'us' ? pname(e.no) : (e.player || e.no || '對手'))}</span>`;
      else body = esc(e.note || '');
      const left = m.home ? mine : !mine;
      const cls = e.type === 'goal' ? `goal-${e.side}` : '';
      return pre + `<li class="${cls}">${left ? `<span class="ev-l">${vid}${body}</span>` : '<span></span>'}<span class="m num">${e.min}'</span>${left ? '<span></span>' : `<span class="ev-r">${body}${vid}</span>`}</li>`;
    };
    const rows = evs.map(row).join('');
    const ht = halfShown ? '' : `<li><span class="half">HT ${fmt()}</span></li>`;
    const Ln = m.home ? '鳥仕' : esc(short(m.opponent)), Rn = m.home ? esc(short(m.opponent)) : '鳥仕';
    const goals = evs.filter(e => e.type === 'goal');
    panel.innerHTML = `
      ${rv.summary ? `<section class="card">${head('Summary', '概要')}<p class="lead">${esc(rv.summary)}</p></section>` : ''}
      <div class="grid">
        <section class="card ${goals.length ? 'c7' : 'c12'}">${head('Timeline', '比賽事件', `<span class="legend"><span>${Ln}</span><span>|</span><span>${Rn}</span></span>`)}
          ${evs.length ? `<ol class="tl">${rows}${ht}<li><span class="half">FT ${fmt()}</span></li></ol>` : '<p class="empty">—</p>'}
        </section>
        ${goals.length ? `<div class="c5 stack">
          <section class="card">${head('Score flow', '比分走勢')}${flowChart(m, goals)}</section>
          <section class="card">${head('By half', '上下半場')}${halfTable(m, goals)}</section>
        </div>` : ''}
      </div>`;
  }

  // ---------- 比分走勢、上下半場 ----------
  function flowChart(m, goals) {
    const len = halfLen(m) * 2, W = 520, H = 170, px = 22, top = 14, bot = 26;
    let d = 0;
    const pts = [[0, 0]], marks = [];
    let us = 0, them = 0;
    goals.forEach(e => {
      const t = Math.min(e.min, len);
      pts.push([t, d]);
      d += e.side === 'us' ? 1 : -1;
      if (e.side === 'us') us++; else them++;
      pts.push([t, d]);
      marks.push({ t, d, e, sc: hScore(m, us, them) });
    });
    pts.push([len, d]);
    const hi = Math.max(0, ...pts.map(p => p[1])), lo = Math.min(0, ...pts.map(p => p[1]));
    const span = Math.max(1, hi - lo);
    const x = t => px + t / len * (W - 2 * px);
    const y = v => top + (hi - v) / span * (H - top - bot);
    const mid = y(0);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
    const area = `${line}L${x(len).toFixed(1)},${mid}L${x(0)},${mid}Z`;
    const id = 'fl' + m.id;
    const ticks = [0, 10, 20, 30, 40].filter(t => t <= len).map(t => `<text x="${x(t)}" y="${H - 6}" class="ax">${t === len / 2 ? 'HT' : t + "'"}</text>`).join('');
    return `<figure class="chart flow">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="比分走勢">
        <defs><clipPath id="${id}u"><rect x="0" y="0" width="${W}" height="${mid}"/></clipPath><clipPath id="${id}t"><rect x="0" y="${mid}" width="${W}" height="${H - mid}"/></clipPath></defs>
        <line x1="${x(len / 2)}" x2="${x(len / 2)}" y1="${top - 6}" y2="${H - bot}" class="ht"/>
        <line x1="${px}" x2="${W - px}" y1="${mid}" y2="${mid}" class="base"/>
        <path d="${area}" class="fa us fade-in" clip-path="url(#${id}u)"/><path d="${area}" class="fa them fade-in" clip-path="url(#${id}t)"/>
        <path d="${line}" class="fl draw" pathLength="1"/>
        ${marks.map((k, i) => `<g class="mk ${k.e.side} fade-in" style="--d:${i}"><title>${k.e.min}' ${esc(scorerName(k.e))} ${k.sc}</title><circle cx="${x(k.t)}" cy="${y(k.d)}" r="4.5"/></g>`).join('')}
        ${hi > 0 ? `<text x="${px - 6}" y="${y(hi) + 4}" class="ax end">+${hi}</text>` : ''}${lo < 0 ? `<text x="${px - 6}" y="${y(lo) + 4}" class="ax end">−${-lo}</text>` : ''}<text x="${px - 6}" y="${mid + 4}" class="ax end">0</text>
        ${ticks}
      </svg></figure>`;
  }

  function halfTable(m, goals) {
    const hl = halfLen(m);
    const c = (side, h) => goals.filter(e => e.side === side && (h ? e.min > hl : e.min <= hl)).length;
    const row = (side, n) => `<tr class="${side === 'us' ? 'me' : ''}"><td>${n}</td><td class="n">${c(side, 0)}</td><td class="n">${c(side, 1)}</td><td class="n"><b>${c(side, 0) + c(side, 1)}</b></td></tr>`;
    return `<table class="t"><thead><tr><th></th><th class="n">上半場</th><th class="n">下半場</th><th class="n">全場</th></tr></thead><tbody>
      ${row('us', '鳥仕')}${row('them', esc(short(m.opponent)))}</tbody></table>`;
  }

  // ---------- 防線趨勢 ----------
  // 每 5 分鐘長條圖；col＝欄位，null＝該時段沒有資料
  function trendChart(m, tr, rows = tr.rows, col = 2, label = '防線高度', ref) {
    const len = halfLen(m) * 2;
    const W = 520, H = 210, px = 6, top = 30, bot = 26;
    const vals = rows.map(r => r[col]).filter(v => v != null);
    const mx = Math.ceil(Math.max(...vals, ref || 0) / 5) * 5;
    const bw = (W - 2 * px) / rows.length;
    const y = v => H - bot - v / mx * (H - top - bot);
    const xm = t => px + t / len * (W - 2 * px);
    const bars = rows.map((r, i) => {
      const x = px + i * bw + 6, w = bw - 12, v = r[col];
      if (v == null) return `<g><text x="${x + w / 2}" y="${H - bot - 8}" class="v muted">–</text><text x="${x + w / 2}" y="${H - bot + 17}" class="ax">${r[0]}–${r[1]}'</text></g>`;
      const t = y(v);
      return `<g><title>${r[0]}'–${r[1]}' ${v} m</title><path d="M${x},${H - bot} V${t + 4} q0,-4 4,-4 h${w - 8} q4,0 4,4 V${H - bot} z" class="bar s0 grow-y" style="--d:${i}"/>
        <text x="${x + w / 2}" y="${t - 6}" class="v fade-in" style="--d:${i}">${v.toFixed(1)}</text>
        <text x="${x + w / 2}" y="${H - bot + 17}" class="ax">${r[0]}–${r[1]}'</text></g>`;
    }).join('');
    const gl = col === 2 && rows === tr.rows ? sortEvents(m.events).filter(e => e.type === 'goal' && e.side === 'them')
      .map(e => `<g class="gm-mk"><line x1="${xm(e.min)}" x2="${xm(e.min)}" y1="${top - 12}" y2="${H - bot}"/><text x="${xm(e.min)}" y="${top - 16}" class="ax">${e.min}'</text></g>`).join('') : '';
    const rl = ref ? `<g class="gm-mk ref"><line x1="${px}" x2="${W - px}" y1="${y(ref)}" y2="${y(ref)}"/></g>` : '';
    return `<figure class="chart trend">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
        <rect x="${xm(len / 2)}" y="${top - 26}" width="${W - px - xm(len / 2)}" height="${H - bot - top + 26}" rx="8" class="half-bg"/>
        <line x1="${px}" x2="${W - px}" y1="${H - bot}" y2="${H - bot}" class="base"/>
        ${rl}${bars}${gl}
      </svg></figure>`;
  }

  function trendTable(tr) {
    const f = v => v == null ? '<span class="muted">–</span>' : v.toFixed(1);
    const pr = tr.press && tr.press.rows, ph = tr.press && tr.press.halves;
    const pc = i => pr ? `<td class="n">${f(pr[i] && pr[i][2])}</td>` : '';
    return `<table class="t trend-t"><thead><tr><th>時段</th><th class="n">防線</th><th class="n">長度</th><th class="n">寬度</th>${pr ? '<th class="n">壓迫</th>' : ''}</tr></thead><tbody>
      ${tr.rows.map((r, i) => `<tr><td class="num">${r[0]}–${r[1]}'</td><td class="n">${f(r[2])}</td><td class="n">${f(r[3])}</td><td class="n">${f(r[4])}</td>${pc(i)}</tr>`).join('')}
      ${(tr.halves || []).map((h, i) => `<tr class="${i ? '' : 'total'}"><td>${i ? '下半場' : '上半場'}</td><td class="n"><b>${f(h[0])}</b></td><td class="n">${f(h[1])}</td><td class="n">${f(h[2])}</td>${ph ? `<td class="n">${f(ph[i])}</td>` : ''}</tr>`).join('')}
      </tbody></table>`;
  }

  // ---------- 賽前分析 ----------
  // 官方資料：某隊本季戰績、進失球時段、先進球、射手
  function offTeam(name) {
    const o = D.off;
    if (!o) return null;
    const t = o.teams.find(x => x.name === name);
    if (!t) return null;
    const hl = D.team.halfLength || 20;
    const r = { name, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, cs: 0, win: [[0, 0, 0, 0], [0, 0, 0, 0]], halves: { us: [0, 0], them: [0, 0] }, first: { for: 0, against: 0 }, firstPts: 0, yc: 0, results: [], scorers: {} };
    o.matches.filter(m => (m.homeTeamId === t.id || m.awayTeamId === t.id) && m.status === 'FINISHED' && m.homeScore != null)
      .sort((a, b) => a.timestamp < b.timestamp ? -1 : 1)
      .forEach(m => {
        const home = m.homeTeamId === t.id, side = home ? 'HOME' : 'AWAY';
        const gf = home ? m.homeScore : m.awayScore, ga = home ? m.awayScore : m.homeScore;
        const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
        r.p++; r.gf += gf; r.ga += ga; r[res.toLowerCase()]++; r.pts += res === 'W' ? 3 : res === 'D' ? 1 : 0;
        if (!ga) r.cs++;
        const ev = [...(o.events[m.id] || [])].sort((a, b) => a.minute - b.minute);
        let first = null;
        const goals = [];
        ev.forEach(e => {
          if (e.type === 'GOAL') {
            const us = e.isOwnGoal ? e.scoringTeam === side : e.team === side;
            r.win[us ? 0 : 1][winIdx(e.minute)]++;
            r.halves[us ? 'us' : 'them'][e.minute <= hl ? 0 : 1]++;
            if (!first) first = us ? 'for' : 'against';
            if (us && !e.isOwnGoal) r.scorers[e.playerId || e.player] = (r.scorers[e.playerId || e.player] || 0) + 1;
            goals.push({ min: e.minute, us, player: e.player, og: !!e.isOwnGoal, pk: !!e.isPK });
          } else if (e.type === 'YELLOW_CARD' && e.team === side) r.yc++;
        });
        if (first) { r.first[first]++; if (first === 'for') r.firstPts += res === 'W' ? 3 : res === 'D' ? 1 : 0; }
        const opp = o.teams.find(x => x.id === (home ? m.awayTeamId : m.homeTeamId));
        r.results.push({ round: m.round, date: m.timestamp.slice(0, 10), opp: opp ? opp.name : '', home, gf, ga, res, goals, videos: m.videoUrls });
      });
    r.roster = o.players.filter(p => p.teamId === t.id).map(p => ({ id: p.id, no: p.number, name: p.name }));
    return r;
  }

  const goalLine = gs => gs.length ? `<div class="gl">${gs.map(g => `<span class="${g.us ? 'f' : 'a'}"><span class="num">${g.min}'</span>${esc(g.player)}${g.og ? '（烏龍）' : ''}${g.pk ? ' PK' : ''}</span>`).join('')}</div>` : '';

  function tape(A, B, hA, hB) {
    const st = D.team.standings;
    const rk = n => { const i = st.rows.findIndex(r => r.team === n); return i < 0 ? '–' : '#' + (i + 1); };
    const pg = (v, p) => p ? v / p : 0;
    const f1 = v => v.toFixed(1);
    const form = t => `<div class="form sm">${t.results.map(r => `<i class="${r.res}" title="R${r.round} ${esc(short(r.opp))} ${r.gf}–${r.ga}">${r.res === 'W' ? '勝' : r.res === 'L' ? '負' : '和'}</i>`).join('') || '<span class="muted">–</span>'}</div>`;
    const rows = [
      ['排名', rk(A.name), rk(B.name)],
      ['積分', A.pts, B.pts],
      ['勝–和–負', `${A.w}–${A.d}–${A.l}`, `${B.w}–${B.d}–${B.l}`],
      ['場均進球', pg(A.gf, A.p), pg(B.gf, B.p), 1],
      ['場均失球', pg(A.ga, A.p), pg(B.ga, B.p), 1],
      ['先進球', `${A.first.for}/${A.p}`, `${B.first.for}/${B.p}`],
      ['零封', A.cs, B.cs],
      ['黃牌', A.yc, B.yc],
      ['上季', hA ? `${hA.league} 第 ${hA.rank} 名` : '–', hB ? `${hB.league} 第 ${hB.rank} 名` : '–']
    ];
    return `<div class="tape">
      <div class="tp-h"><div>${crest(A.name)}<b>鳥仕</b>${form(A)}</div><div>${crest(B.name)}<b>${esc(short(B.name))}</b>${form(B)}</div></div>
      ${rows.map(([k, a, b, bar], i) => {
        if (!bar) return `<div class="tp-r"><span class="num a">${a}</span><span class="k">${k}</span><span class="num b">${b}</span></div>`;
        const mx = Math.max(a, b, .1);
        return `<div class="tp-r bar"><span class="num a">${f1(a)}</span><span class="k">${k}</span><span class="num b">${f1(b)}</span>
          <span class="tb a"><i class="grow-x" style="width:${a / mx * 100}%;--d:${i}"></i></span><span class="tb b"><i class="grow-x" style="width:${b / mx * 100}%;--d:${i}"></i></span></div>`;
      }).join('')}
    </div>`;
  }

  // 賽前頁：重點／對手打法／動畫／數據
  function previewParts(m) {
    const pv = m.preview || {};
    const A = offTeam(D.team.name), B = offTeam(m.opponent);
    const secs = (pv.sections || []).filter(x => x.items && x.items.length);
    const tabOf = x => x.tab || (x.tone === 'plan' ? 'key' : 'opp');
    const card = (x, first) => `<section class="card ${x.span || 'c6'}">${head(esc(x.kicker || 'Scouting'), esc(x.title), first && pv.source ? esc(pv.source) : '')}${rvList(x.items, x.tone || 'find')}</section>`;
    const keyS = secs.filter(x => tabOf(x) === 'key').sort((a, b) => (b.tone === 'plan') - (a.tone === 'plan')), oppS = secs.filter(x => tabOf(x) === 'opp');
    const dg = pv.diagrams || [], clips = (pv.clips || []);
    const data = A && B ? previewData(m, A, B) : null;
    const tapeHtml = data ? data.tape : `<div class="c12">${previewCards(m)}</div>`;
    const scouted = secs.length || dg.length || clips.length;
    const wrap = h => `<div class="grid pv">${h}</div>`;
    const html = scouted ? {
      sum: wrap(keyS.map((x, i) => card(x, !i)).join('') + tapeHtml),
      opp: wrap(dg.map((d, i) => `<section class="card c6">${head('Shape', esc(d.label || '站位圖'))}<div data-pv-diagram="${i}"></div></section>`).join('')
        + oppS.map((x, i) => card(x, !i && !keyS.length)).join('')
        + (pv.caveats && pv.caveats.length ? `<section class="card c12 caveat">${head('Notes', '資料限制')}<ul class="cv">${pv.caveats.map(c => `<li>${esc(c)}</li>`).join('')}</ul></section>` : '')),
      clips: wrap(clipCards(m, clips, 'pv-clip')),
      data: wrap(data ? data.cards : '')
    } : { sum: wrap(tapeHtml + (data ? data.cards : '')) };
    const tabs = [['sum', scouted ? '重點' : '賽前分析']];
    if (scouted) {
      if (oppS.length || dg.length) tabs.push(['opp', '對手打法']);
      if (clips.length) tabs.push(['clips', '動畫']);
      if (data) tabs.push(['data', '數據']);
    }
    return { tabs, mount(panel, k) {
      panel.innerHTML = html[k] || html.sum;
      panel.querySelectorAll('[data-pv-diagram]').forEach(box => mountViewer(box, dg[+box.dataset.pvDiagram].diagram));
      mountClips(panel, clips, 'pv-clip');
    } };
  }

  function previewData(m, A, B) {
    const H = (D.hist && D.hist.teams) || {};
    const hA = H[D.team.name], hB = H[m.opponent];
    // 交手：本季已賽＋上季
    const h2h = matches().filter(x => x.status === 'played' && x.opponent === m.opponent && x.round < m.round).map(x => {
      const sc = scoreOf(x);
      return { season: D.team.season, date: x.date, home: x.home, gf: sc.us, ga: sc.them, goals: sortEvents(x.events).filter(e => e.type === 'goal').map(e => ({ min: e.min, us: e.side === 'us', player: scorerName(e) })), id: x.id };
    }).concat(hA ? hA.results.filter(r => r.opp === m.opponent).map(r => ({ season: D.hist.season, ...r })) : [])
      .sort((a, b) => a.date < b.date ? 1 : -1);
    const h2hHtml = h2h.length ? `<ul class="fx h2h">${h2h.map(r => {
      const res = r.gf > r.ga ? 'W' : r.gf < r.ga ? 'L' : 'D';
      const inner = `<span class="rd">${esc(String(r.season).replace(/^20(\d\d)-(\d\d)$/, '$1/$2'))}</span>
        <span class="op"><span>${r.home ? '主場' : '客場'}<small>${fmtDate(r.date)}</small>${goalLine(r.goals)}</span></span>
        <span class="res"><span class="num">${r.gf}–${r.ga}</span>${resBadge(res)}</span>`;
      return `<li>${r.id ? `<a href="#/m/${r.id}">${inner}</a>` : `<div class="row">${inner}</div>`}</li>`;
    }).join('')}</ul>` : '<p class="empty">—</p>';
    const resHtml = B.results.length ? `<ul class="fx">${B.results.map(r => `<li><div class="row">
        <span class="rd">R${r.round}</span>
        <span class="op">${crest(r.opp)}<span>${r.home ? '主' : '客'} vs ${esc(short(r.opp))}<small>${fmtDate(r.date)}</small>${goalLine(r.goals)}</span></span>
        <span class="res"><span class="num">${r.gf}–${r.ga}</span>${resBadge(r.res)}</span></div></li>`).join('')}</ul>` : '<p class="empty">—</p>';
    const lastSeason = hB ? `<div class="sublabel">${esc(D.hist.season.replace(/^20(\d\d)-(\d\d)$/, '$1/$2'))} · ${hB.league}</div>
      <div class="ls num">第 ${hB.rank}/${hB.of} 名<span>${hB.w}–${hB.d}–${hB.l}</span><span>進 ${hB.gf}</span><span>失 ${hB.ga}</span></div>` : '';
    // 名單：本季、上季進球
    const lastNames = new Set(hB ? hB.roster : []);
    const ros = B.roster.map(p => ({ ...p, g: B.scorers[p.id] || 0, lg: hB && lastNames.has(p.name) ? (hB.scorers[p.name] || 0) : null }))
      .sort((a, b) => b.g - a.g || (b.lg || 0) - (a.lg || 0) || a.no - b.no);
    const back = ros.filter(p => p.lg != null).length;
    const tiles = (k, a, b) => `<div class="tile"><div class="v num">${a}<small>–${b}</small></div><div class="k">${k}</div></div>`;
    return { tape: `<section class="card c12">${head('Tale of the tape', '雙方比較', `第 ${D.team.standings.afterRound} 輪後`)}${tape(A, B, hA, hB)}</section>`, cards: `
      <section class="card c7">${head('Opponent results', '對手賽果')}${resHtml}${lastSeason}</section>
      <section class="card c5">${head('Head to head', '交手紀錄', h2h.length ? `${h2h.filter(r => r.gf > r.ga).length}勝 ${h2h.filter(r => r.gf === r.ga).length}和 ${h2h.filter(r => r.gf < r.ga).length}負` : '')}${h2hHtml}</section>
      <section class="card c8">${head('Goal timing', '對手進失球時段', `<span class="legend"><span><i class="sw o0"></i>進球</span><span><i class="sw o1"></i>失球</span></span>`)}${windowChart({ win: B.win }, 'opp')}</section>
      <section class="card c4 conc">${head('By half', '對手上下半場')}
        <div class="tiles">${tiles('上半場 進–失', B.halves.us[0], B.halves.them[0])}${tiles('下半場 進–失', B.halves.us[1], B.halves.them[1])}</div>
        <div class="sublabel">先進球後</div>
        <div class="ls num">${B.first.for} 場<span>得 ${B.firstPts} 分</span></div>
        <div class="sublabel">先失球</div>
        <div class="ls num">${B.first.against} 場</div>
      </section>
      <section class="card c12">${head('Squad', '對手名單', `${ros.length} 人${hB ? ` · 上季留隊 ${back}` : ''}`)}
        <ul class="xi sq">${ros.map(p => {
          const sub = [p.g ? `本季 ${p.g} 球` : '', p.lg ? `上季 ${p.lg} 球` : '', hB && p.lg == null ? '新加入' : ''].filter(Boolean).join(' · ');
          return `<li><span class="shirt">${esc(p.no)}</span><span>${esc(p.name)}${sub ? `<small>${sub}</small>` : ''}</span></li>`;
        }).join('')}</ul></section>` };
  }

  function previewCards(m) {
    const st = D.team.standings;
    const me = st.rows.findIndex(r => r.team === D.team.name);
    const op = st.rows.findIndex(r => r.team === m.opponent);
    const rows = [[me, 'me'], [op, 'op']].filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0]);
    const h2h = matches().filter(x => x.status === 'played' && x.opponent === m.opponent && x.round < m.round);
    return `<div class="grid">
      ${rows.length ? `<section class="card ${h2h.length ? 'c6' : 'c12'}">${head('Opponent', '對手', `第 ${st.afterRound} 輪後`)}
        <table class="t">${standingHead}<tbody>${rows.map(([i, c]) => standingRow(st.rows[i], i, c)).join('')}</tbody></table></section>` : ''}
      ${h2h.length ? `<section class="card ${rows.length ? 'c6' : 'c12'}">${head('Head to head', '本季交手')}${fixtures(h2h)}</section>` : ''}
    </div>`;
  }

  // 失球卡：原因、動畫、正確站位
  // 失球（them）、進球（us）、對方機會（chance）共用的分析卡
  function goalCards(m, conceded, mode = 'them') {
    const op = mode === 'chance' ? null : onPitch(m);
    let us = 0, them = 0;
    const state = new Map();
    sortEvents(m.events).forEach(e => {
      if (e.type !== 'goal') return;
      const pre = hScore(m, us, them);
      if (e.side === 'us') us++; else them++;
      state.set(e, { pre, post: hScore(m, us, them) });
    });
    const fixesOf = e => e.clip && e.clip.v === 2 ? (e.clip.keys || []).filter(k => k.fix && (k.fix.text || (k.fix.moves || []).length)) : [];
    const html = conceded.map((e, i) => {
      const link = ytLink(m, e.video);
      const fixes = fixesOf(e);
      const onList = op && op.perEvent.get(e);
      const hasD = e.diagram && e.diagram.frames && e.diagram.frames.length;
      const st = state.get(e);
      const causes = [...new Set((e.cause || []).map(causeName))];
      const title = mode === 'chance' ? `<b>${esc(e.title || '')}</b>${e.result ? `<div class="gs">${esc(e.result)}</div>` : ''}`
        : `<b>${esc(scorerName(e))}${e.no && !e.og ? ` <span class="muted num">#${esc(e.no)}</span>` : ''}</b>
          ${st ? `<div class="gs"><span class="num">${st.pre}</span> <span class="muted">→</span> <span class="num post">${st.post}</span></div>` : ''}`;
      return `<article class="goal ${mode}" style="--i:${Math.min(i, 4)}">
        <header><span class="gm num">${e.min}'</span><div>${title}</div>
          ${link ? `<a class="vid" href="${link}" target="_blank" rel="noopener">${ICON.play}<span class="num">${esc(e.video.t)}</span></a>` : ''}</header>
        ${causes.length ? `<div class="tags">${causes.map(c => `<span class="pill">${esc(c)}</span>`).join('')}${e.tentative ? '<span class="pill warn">初判</span>' : ''}</div>` : ''}
        ${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}
        ${onList ? `<p class="on">在場 ${onList.map(n => esc(pname(n))).join('、')}</p>` : ''}
        ${e.clip && hasD ? `<div class="pb-switch" role="group"><button type="button" class="chip on" data-mode="clip">動態</button><button type="button" class="chip" data-mode="frames">站位圖</button></div>` : ''}
        ${e.clip ? `<div data-clip="${i}"></div>` : ''}
        ${EDITOR && e.clip && e.clip.v === 2 ? `<div class="ed-row"><button type="button" class="btn small ghost" data-edclip="${i}">✎ 編輯站位</button><span class="save" data-edstate="${i}"></span><a class="btn small" href="#/log/${m.id}" data-edpub="${i}" hidden>發佈</a></div>` : ''}
        ${fixes.length ? `<div class="fixes"><span class="kicker">正確站位</span><ol>${fixes.map(k => `<li><button type="button" data-goal="${i}" data-fixt="${k.t}"><b>${esc(k.title || '')}</b><span>${esc(k.fix.text || '')}</span></button></li>`).join('')}</ol></div>` : ''}
        ${hasD ? `<div data-diagram="${i}"${e.clip ? ' hidden' : ''}></div>` : !e.clip && EDITOR ? `<a class="btn small ghost add" href="#/log/${m.id}">＋ 站位圖</a>` : ''}
      </article>`;
    }).join('');
    return { html, mount(panel) {
    const players = {};
    const findWork = (wm, e) => mode === 'chance'
      ? ((wm.review && wm.review.chances) || []).find(x => x.min === e.min && x.title === e.title && x.clip)
      : (wm.events || []).find(x => x.type === 'goal' && x.side === mode && x.min === e.min && x.clip);
    panel.querySelectorAll('[data-diagram]').forEach(box => mountViewer(box, conceded[+box.dataset.diagram].diagram));
    panel.querySelectorAll('[data-clip]').forEach(box => { players[box.dataset.clip] = mountClip(box, conceded[+box.dataset.clip].clip); });
    // 編輯模式：直接在失球卡上改站位，存進草稿
    panel.querySelectorAll('[data-edclip]').forEach(b => b.onclick = () => {
      const i = b.dataset.edclip, e = conceded[+i];
      const box = panel.querySelector(`[data-clip="${i}"]`);
      if (b.dataset.on) { if (store.get(DRAFT_KEY)) store.sset(PREVIEW_KEY, '1'); route(); return; }
      if (!D.work) buildWork();
      const wm = D.work.find(x => x.id === m.id);
      const we = wm && findWork(wm, e);
      if (!we) return;
      const ks = we.clip.keys || [];
      const k0 = ks.find(k => k.fix) || ks[0];
      b.dataset.on = '1'; b.textContent = '完成';
      const st = panel.querySelector(`[data-edstate="${i}"]`), pub = panel.querySelector(`[data-edpub="${i}"]`);
      pub.onclick = () => store.sset('niaoshi-log-step', 'pub');
      const card = b.closest('.goal'), fx = card.querySelector('.fixes');
      if (fx) fx.hidden = true;
      Tactic.tactical(box, we.clip, { edit: true, roster: D.team.players, state: { tool: k0 ? 'fix' : 'move', time: k0 ? k0.t : 0 },
        onChange: () => { const ok = saveDraft(); st.textContent = ok ? '已存草稿 ' + hm() : '未儲存'; st.className = 'save ' + (ok ? 'ok' : 'err'); pub.hidden = false; } });
    });
    panel.querySelectorAll('[data-fixt]').forEach(b => b.onclick = () => {
      const pl = players[b.dataset.goal];
      if (!pl || !pl.showFix) return;
      pl.showFix(+b.dataset.fixt);
      const box = panel.querySelector(`[data-clip="${b.dataset.goal}"] .tx-stage`);
      if (box) box.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    });
    panel.querySelectorAll('.pb-switch').forEach(sw => sw.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
      const card = sw.closest('.goal');
      sw.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
      card.querySelector('[data-clip]').hidden = b.dataset.mode !== 'clip';
      card.querySelector('[data-diagram]').hidden = b.dataset.mode !== 'frames';
    }));
    } };
  }

  function panelData(panel, m) {
    const op = onPitch(m);
    const psHtml = psBlock(m) + heatBlock(m);
    const side = op || psHtml;
    const xi = m.lineup && m.lineup.starters && m.lineup.starters.length
      ? `<section class="card ${side ? 'c5 self-start' : 'c12'}">${head('Lineup', '先發', `${m.lineup.starters.length} 人`)}
          <ul class="xi">${[...m.lineup.starters].sort((a, b) => a - b).map(n => `<li><span class="shirt">${esc(n)}</span>${esc(pname(n))}</li>`).join('')}</ul></section>`
      : '';
    panel.innerHTML = `<div class="grid">${xi}${side ? `<div class="${xi ? 'c7' : 'c12'} stack">${op ? lineupBlock(m, op) : ''}${psHtml}</div>` : ''}</div>`;
    panel.querySelectorAll('[data-heat]').forEach(box => mountHeat(box, m));
    panel.querySelectorAll('[data-ball]').forEach(box => {
      const draw = h => { box.innerHTML = ballTable(m, h); box.querySelectorAll('[data-bh]').forEach(b => b.onclick = () => draw(b.dataset.bh)); };
      draw('all');
    });
  }

  const clipCards = (m, clips, key) => (clips || []).map((c, i) => {
    const link = c.v === 2 ? null : c.url || (c.start && ytLink(m, { half: c.half, t: c.start }));
    return `<section class="card c6">${head('Playback', esc(c.label || '動態'), link ? `<a class="vid" href="${esc(link)}" target="_blank" rel="noopener">${ICON.play}影片</a>` : '')}<div data-${key}="${i}"></div></section>`;
  }).join('');
  const mountClip = (box, clip) => clip && clip.v === 2 && window.Tactic ? Tactic.tactical(box, clip) : Pitch.playback(box, clip);
  const mountClips = (root, clips, key) => root.querySelectorAll(`[data-${key}]`).forEach(box => mountClip(box, clips[+box.getAttribute('data-' + key)]));
  const rvList = (arr, cls) => `<ul class="rv-list ${cls}">${arr.map(o => typeof o === 'string' ? { text: o } : o).map(o => `<li>${o.title ? `<b>${esc(o.title)}</b>` : ''}<span>${esc(o.text)}</span></li>`).join('')}</ul>`;

  function panelReview(panel, m, { rv, conceded, evs }) {
    const gc = conceded.length ? goalCards(m, conceded) : null;
    const scored = (evs || []).filter(e => e.type === 'goal' && e.side === 'us' && e.clip);
    const sc = scored.length ? goalCards(m, scored, 'us') : null;
    const chances = [...(rv.chances || [])].sort((a, b) => a.min - b.min);
    const ch = chances.length ? goalCards(m, chances, 'chance') : null;
    const cards = [
      rv.good && rv.good.length ? `<section class="card c4">${head('Strengths', '優點')}${rvList(rv.good, 'good')}</section>` : '',
      rv.improve && rv.improve.length ? `<section class="card c4">${head('Weaknesses', '待改進')}${rvList(rv.improve, 'bad')}</section>` : '',
      rv.plan && rv.plan.length ? `<section class="card c4">${head('Action plan', '下場重點')}${rvList(rv.plan, 'plan')}</section>` : ''
    ].filter(Boolean);
    const span = cards.length === 1 ? 'c12' : cards.length === 2 ? 'c6' : 'c4';
    const obs = (rv.observations || []).map(o => {
      const mm = /^(上|下)半場\s*(\d+:\d{2})$/.exec(o.video || '');
      const link = mm && ytLink(m, { half: mm[1] === '上' ? 1 : 2, t: mm[2] });
      const when = link
        ? `<a class="when vid" href="${link}" target="_blank" rel="noopener">${ICON.play}<span class="num">${esc(o.min)}</span><small>${esc(o.video)}</small></a>`
        : `<span class="when"><span class="num">${esc(o.min)}</span><small>${esc(o.video)}</small></span>`;
      return `<li>${when}<span>${esc(o.text)}</span></li>`;
    }).join('');
    const tr = rv.trend;
    panel.innerHTML = `<div class="rv">
      ${rv.findings && rv.findings.length ? `<section class="card c12">${head('Key findings', '重點', rv.source ? esc(rv.source) : '')}${rvList(rv.findings, 'find')}</section>` : ''}
      ${gc ? `<div class="c12 sec-h">${head('Goals conceded', '失球分析', `${conceded.length} 球`)}</div><div class="c12 goals" data-set="them">${gc.html}</div>` : ''}
      ${ch ? `<div class="c12 sec-h">${head('Chances against', '對方機會', `${chances.length} 次`)}</div><div class="c12 goals" data-set="chance">${ch.html}</div>` : ''}
      ${sc ? `<div class="c12 sec-h">${head('Goals', '進球', `${scored.length} 球`)}</div><div class="c12 goals" data-set="us">${sc.html}</div>` : ''}
      ${clipCards(m, rv.clips, 'rv-clip')}
      ${tr ? `<section class="card c7">${head('Defensive line', '防線高度', '最深 3 人離球門線 · m')}${trendChart(m, tr)}</section>
        <section class="card c5">${head('Shape', '隊形')}${trendTable(tr)}</section>
        ${tr.press ? `<section class="card c7">${head('Press height', '壓迫高度', '最前 3 人離己方球門 · m · 虛線＝中線')}${trendChart(m, tr, tr.press.rows, 2, '壓迫高度', tr.press.mid)}</section>` : ''}` : ''}
      ${rv.regains && rv.regains.length ? `<section class="card ${tr && tr.press ? 'c5' : 'c12'}">${head('High regains', '對方半場搶回', `${rv.regains.length} 次`)}
        <div class="scroll"><table class="t regain-t"><thead><tr><th>分鐘</th><th>球員</th><th>結果</th></tr></thead><tbody>
        ${rv.regains.map(r => `<tr class="${r.goal ? 'hit' : ''}"><td class="num">${r.min}'</td><td>${r.no ? `<span class="num shirt-s">${esc(r.no)}</span>${esc(pname(r.no))}` : '<span class="muted">–</span>'}</td><td>${esc(r.after || '')}</td></tr>`).join('')}
        </tbody></table></div></section>` : ''}
      ${cards.map(c => c.replace('card c4', 'card ' + span)).join('')}
      ${obs ? `<section class="card c12">${head('Video notes', '影片筆記')}<ul class="obs">${obs}</ul></section>` : ''}
    </div>`;
    mountClips(panel, rv.clips, 'rv-clip');
    if (gc) gc.mount(panel.querySelector('[data-set=them]'));
    if (ch) ch.mount(panel.querySelector('[data-set=chance]'));
    if (sc) sc.mount(panel.querySelector('[data-set=us]'));
  }

  // 傳球、截球、搶斷：由看片記錄（ballLog）算出
  const BK = ['ok', 'bad', 'int', 'tk'];
  function ballStats(log, half) {
    const r = { us: {}, tot: { us: { ok: 0, bad: 0, int: 0, tk: 0 }, them: { ok: 0, bad: 0, int: 0, tk: 0 } } };
    (log || []).forEach(e => {
      if (half !== 'all' && String(e.h) !== String(half)) return;
      if (!BK.includes(e.k)) return;
      r.tot[e.side === 'them' ? 'them' : 'us'][e.k]++;
      if (e.side !== 'them' && e.no) { const x = r.us[e.no] = r.us[e.no] || { ok: 0, bad: 0, int: 0, tk: 0 }; x[e.k]++; }
    });
    return r;
  }
  function derivePS(m) {
    if (!m.ballLog || !m.ballLog.length) { delete m.playerStats; return; }
    const ps = {};
    Object.entries(ballStats(m.ballLog, 'all').us).forEach(([n, v]) => { const x = {}; BK.forEach(k => { if (v[k]) x[k] = v[k]; }); ps[n] = x; });
    m.playerStats = ps;
  }
  const pctOf = (ok, bad) => ok + bad ? Math.round(ok / (ok + bad) * 100) + '%' : '–';
  // 傳球表：可切全場／上半／下半，含全隊與對手合計
  function ballTable(m, half, compact) {
    const log = m.ballLog || [];
    if (!log.length) return '';
    const s = ballStats(log, half);
    const dash = '<span class="muted">–</span>';
    const rows = Object.entries(s.us).map(([n, v]) => ({ n, ...v })).sort((a, b) => (b.ok + b.bad) - (a.ok + a.bad) || (b.int + b.tk) - (a.int + a.tk) || a.n - b.n);
    const cells = v => `<td class="n">${v.ok + v.bad || dash}</td><td class="n">${pctOf(v.ok, v.bad)}</td><td class="n">${v.int || dash}</td><td class="n">${v.tk || dash}</td>`;
    const noNo = s.tot.us.ok + s.tot.us.bad + s.tot.us.int + s.tot.us.tk - rows.reduce((a, r) => a + r.ok + r.bad + r.int + r.tk, 0);
    const hasThem = BK.some(k => s.tot.them[k]);
    const halves = [...new Set(log.map(e => e.h))].length > 1;
    return `${halves ? `<div class="seg bh" role="group" aria-label="時段">${[['all', '全場'], ['1', '上半'], ['2', '下半']].map(([k, t]) => `<button type="button" data-bh="${k}" class="${String(half) === k ? 'on' : ''}" aria-pressed="${String(half) === k}">${t}</button>`).join('')}</div>` : ''}
      <div class="scroll"><table class="t pstat"><thead><tr><th>球員</th><th class="n">傳球</th><th class="n">成功率</th><th class="n">截球</th><th class="n">搶斷</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><span class="num shirt-s">${esc(r.n)}</span>${compact ? '' : esc(pname(r.n))}${compact ? `<span class="muted">${esc(pname(r.n))}</span>` : ''}</td>${cells(r)}</tr>`).join('')}
      <tr class="total"><td>鳥仕${noNo ? ` <small class="muted">含未填背號 ${noNo}</small>` : ''}</td>${cells(s.tot.us)}</tr>
      ${hasThem ? `<tr class="them-row"><td>對手</td>${cells(s.tot.them)}</tr>` : ''}
      </tbody></table></div>`;
  }

  // 球員數據：跑動（影片追蹤）＋傳球、截球
  function psBlock(m) {
    const hasLog = !!(m.ballLog && m.ballLog.length);
    const ballCard = hasLog ? `<section class="card">${head('Passing', '傳球與截球')}<div data-ball></div></section>` : '';
    const ps = hasLog ? {} : m.playerStats || {}, tk = (m.tracking && m.tracking.players) || {};
    const nos = [...new Set([...Object.keys(ps), ...Object.keys(tk)])];
    if (!nos.length) return ballCard;
    const hasT = Object.keys(tk).length > 0, hasP = Object.keys(ps).length > 0;
    const rows = nos.map(n => { const v = ps[n] || {}, t = tk[n] || {}, dist = (t.dist || 0) + (t.est || 0); return { n, ok: v.ok || 0, bad: v.bad || 0, int: v.int || 0, dist, est: t.est || 0, on: t.on || 0, gk: !!t.gk, mpm: t.on && dist ? Math.round(dist / (t.on / 60)) : 0 }; })
      .sort((a, b) => hasT ? b.dist - a.dist || a.n - b.n : (b.ok + b.bad) - (a.ok + a.bad) || b.int - a.int);
    const tot = rows.reduce((t, r) => ({ ok: t.ok + r.ok, bad: t.bad + r.bad, int: t.int + r.int, dist: t.dist + r.dist }), { ok: 0, bad: 0, int: 0, dist: 0 });
    const pct = (ok, bad) => ok + bad ? Math.round(ok / (ok + bad) * 100) + '%' : '–';
    const km = r => r.dist ? (r.dist / 1000).toFixed(2) : '<span class="muted">–</span>';
    const anyEst = rows.some(r => r.est);
    const estTd = r => anyEst ? `<td class="n muted">${r.est && r.dist ? Math.round(r.est / r.dist * 100) + '%' : '–'}</td>` : '';
    const anyOn = hasT && rows.some(r => r.on);
    const onTd = r => anyOn ? `<td class="n">${r.on ? Math.round(r.on / 60) + "'" : '<span class="muted">–</span>'}</td>` : '';
    const mpmTd = r => anyOn ? `<td class="n">${r.mpm || '<span class="muted">–</span>'}</td>` : '';
    const cv = hasT && m.tracking.caveats && m.tracking.caveats.length ? `<details class="cv-d"><summary>資料限制</summary><ul class="cv">${m.tracking.caveats.map(c => `<li>${esc(c)}</li>`).join('')}</ul></details>` : '';
    return `<section class="card">${head('Player data', hasT ? '球員數據' : '傳球與截球', hasT && m.tracking.source ? esc(m.tracking.source) : '')}
      <div class="scroll"><table class="t pstat"><thead><tr><th>球員</th>${anyOn ? '<th class="n">上場</th>' : ''}${hasT ? `<th class="n">跑動 km</th>${anyOn ? '<th class="n">m/分</th>' : ''}${anyEst ? '<th class="n">推測</th>' : ''}` : ''}${hasP ? '<th class="n">傳球</th><th class="n">成功率</th><th class="n">截球</th>' : ''}</tr></thead><tbody>
      ${rows.map(r => `<tr><td><span class="num shirt-s">${esc(r.n)}</span>${esc(pname(r.n))}${r.gk ? ' <span class="pill">GK</span>' : ''}</td>${onTd(r)}${hasT ? `<td class="n">${km(r)}</td>${mpmTd(r)}${estTd(r)}` : ''}${hasP ? `<td class="n">${r.ok + r.bad || '<span class="muted">–</span>'}</td><td class="n">${pct(r.ok, r.bad)}</td><td class="n">${r.int || '<span class="muted">–</span>'}</td>` : ''}</tr>`).join('')}
      <tr class="total"><td>全隊</td>${anyOn ? '<td></td>' : ''}${hasT ? `<td class="n">${(tot.dist / 1000).toFixed(1)}</td>${anyOn ? '<td></td>' : ''}${anyEst ? '<td class="n muted">' + (tot.dist ? Math.round(rows.reduce((a, r) => a + r.est, 0) / tot.dist * 100) + '%' : '–') + '</td>' : ''}` : ''}${hasP ? `<td class="n">${tot.ok + tot.bad}</td><td class="n">${pct(tot.ok, tot.bad)}</td><td class="n">${tot.int}</td>` : ''}</tr>
      </tbody></table></div>${cv}</section>${ballCard}`;
  }

  // 站位熱區
  function heatBlock(m) {
    const tk = m.tracking;
    if (!tk || !tk.players) return '';
    const [gc, gr] = tk.grid || [10, 15];
    if (!Object.values(tk.players).some(v => v.heat && v.heat.length === gc * gr)) return '';
    return `<section class="card">${head('Heatmap', '站位熱區')}<div data-heat></div></section>`;
  }
  function mountHeat(box, m) {
    const tk = m.tracking, [gc, gr] = tk.grid || [10, 15];
    const list = Object.entries(tk.players).filter(([, v]) => v.heat && v.heat.length === gc * gr).sort((a, b) => a[0] - b[0]);
    const hasM = list.some(([, v]) => v.heatM && v.heatM.length === gc * gr);
    let mode = 'all', cur = list.length ? list[0][0] : null;
    box.innerHTML = `${hasM ? '<div class="seg heat-mode" role="group" aria-label="資料"><button type="button" class="on" aria-pressed="true" data-hm="all">含推測</button><button type="button" aria-pressed="false" data-hm="m">只看實測</button></div>' : ''}<div class="frames heat-ch" role="group" aria-label="球員">${list.map(([n], i) => `<button type="button" class="chip${i ? '' : ' on'}" aria-pressed="${!i}" data-no="${esc(n)}"><span class="num">${esc(n)}</span>${esc(pname(n))}</button>`).join('')}</div>
      <div class="pitch-wrap heat-wrap"></div>`;
    const { svg } = Pitch.render(box.querySelector('.pitch-wrap'), { us: [], them: [] }, { label: '站位熱區' });
    const NS = svg.namespaceURI, W = 68, H = 100, id = 'ht' + svg.dataset.pid;
    const mk = (tag, at, parent) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (parent) parent.appendChild(e); return e; };
    const defs = svg.querySelector('defs') || mk('defs', {}, svg);
    mk('feGaussianBlur', { stdDeviation: 2.4 }, mk('filter', { id: id + 'b', x: '-10%', y: '-10%', width: '120%', height: '120%' }, defs));
    mk('rect', { x: 0, y: 0, width: W, height: H }, mk('clipPath', { id: id + 'c' }, defs));
    const lines = svg.querySelector('.pf-lines');
    const outer = mk('g', { 'clip-path': `url(#${id}c)` });
    lines.insertBefore(outer, lines.querySelector('.pf-line'));
    const g = mk('g', { filter: `url(#${id}b)`, class: 'heat-g' }, outer);
    const cw = W / gc, ch = H / gr;
    const cells = [];
    for (let r = 0; r < gr; r++) for (let c = 0; c < gc; c++) cells.push(mk('rect', { x: c * cw, y: r * ch, width: cw + 0.05, height: ch + 0.05, 'fill-opacity': 0 }, g));
    const draw = no => {
      const v = tk.players[no], h = (mode === 'm' && v.heatM) || v.heat, mx = Math.max(1, ...h);
      cells.forEach((el, i) => {
        const a = h[i] / mx;
        el.setAttribute('fill', `hsl(${Math.round(44 - 34 * a)} 100% ${Math.round(60 - 8 * a)}%)`);
        el.setAttribute('fill-opacity', a ? (0.12 + 0.83 * Math.pow(a, 0.75)).toFixed(3) : 0);
      });
    };
    box.querySelectorAll('[data-no]').forEach(b => b.onclick = () => {
      box.querySelectorAll('[data-no]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
      draw(cur = b.dataset.no);
    });
    box.querySelectorAll('[data-hm]').forEach(b => b.onclick = () => {
      box.querySelectorAll('[data-hm]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
      mode = b.dataset.hm;
      if (cur) draw(cur);
    });
    if (cur) draw(cur);
  }

  function lineupBlock(m, op) {
    const rows = [...op.apps].map(n => ({ n, mins: op.mins[n] || 0, gf: op.gf[n] || 0, ga: op.ga[n] || 0, starter: m.lineup.starters.map(String).includes(n) }))
      .sort((a, b) => b.mins - a.mins);
    return `<section class="card">${head('On pitch', '在場進失球')}
      <div class="scroll"><table class="t"><thead><tr><th>球員</th><th class="n">時間</th><th class="n">在場進</th><th class="n">在場失</th><th class="n">+/−</th></tr></thead><tbody>
      ${rows.map(r => { const pm = r.gf - r.ga; return `<tr><td><span class="num shirt-s">${esc(r.n)}</span>${esc(pname(r.n))}${r.starter ? '' : ' <span class="pill">替補</span>'}</td><td class="n">${r.mins}'</td><td class="n">${r.gf}</td><td class="n">${r.ga}</td><td class="n ${pm > 0 ? 'up' : pm < 0 ? 'down' : ''}">${pm > 0 ? '+' : ''}${pm}</td></tr>`; }).join('')}
      </tbody></table></div></section>`;
  }

  // 站位圖檢視：切換畫面時球員滑動
  function mountViewer(box, diagram) {
    const frames = (diagram && diagram.frames) || [];
    if (!frames.length) return;
    const kinds = new Set(frames.flatMap(f => (f.arrows || []).map(a => a.kind || 'pass')));
    box.innerHTML = `${frames.length > 1
      ? `<div class="frames" role="group">${frames.map((f, i) => `<button type="button" class="chip${i ? '' : ' on'}" aria-pressed="${!i}" data-i="${i}">${i + 1} · ${esc(f.label || '')}</button>`).join('')}</div>`
      : (frames[0].label ? `<div class="frames"><span class="chip on">${esc(frames[0].label)}</span></div>` : '')}
      <div class="pitch-wrap"></div>${frames.some(f => f.note) ? `<p class="fnote">${esc(frames[0].note || '')}</p>` : ''}${legendPitch(kinds, frames)}`;
    const { svg } = Pitch.render(box.querySelector('.pitch-wrap'), frames[0], { label: frames[0].label, crop: diagram.crop });
    const note = box.querySelector('.fnote');
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
      box.querySelectorAll('[data-i]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
      const f = frames[+b.dataset.i];
      Pitch.update(svg, f);
      if (note) note.textContent = f.note || '';
    });
  }

  const legendPitch = (kinds, frames = []) => {
    const K = { pass: '傳球', run: '跑位', dribble: '帶球', shot: '射門' };
    const est = frames.some(f => (f.us || []).some(p => p.est));
    return `<div class="plegend"><span><i class="tk us"></i>鳥仕</span><span><i class="tk them"></i>對手</span>${est ? '<span><i class="tk est"></i>推測</span>' : ''}
      ${Object.keys(K).filter(k => kinds.has(k)).map(k => `<span><i class="ln ${k}"></i>${K[k]}</span>`).join('')}</div>`;
  };

  // ---------- 球員 ----------
  let pSort = { k: 'goals', asc: false };
  function pagePlayers() {
    nav('players');
    const s = seasonStats(matches());
    const rows = D.team.players.map(p => {
      const st = s.players[String(p.no)] || { apps: 0, mins: 0, gf: 0, ga: 0 };
      const ps = s.ps[String(p.no)];
      const passes = ps ? ps.ok + ps.bad : 0;
      return { no: p.no, name: p.name, ...st, goals: s.scorers[p.no] || 0, starts: s.starts[p.no] || 0, ast: s.assists[p.no] || 0, dist: (s.trk[String(p.no)] || {}).dist || 0, passes, acc: passes ? ps.ok / passes : -1, int: ps ? ps.int : 0, tk: ps ? ps.tk : 0, pm: st.gf - st.ga };
    });
    const cols = [['no', '#'], ['name', '球員'], ['goals', '進球'], ['starts', '先發']];
    if (Object.keys(s.assists).length) cols.push(['ast', '助攻']);
    if (s.trkMatches) cols.push(['dist', '跑動 km']);
    if (s.psMatches) cols.push(['passes', '傳球'], ['acc', '成功率'], ['int', '截球'], ['tk', '搶斷']);
    if (s.lineupMatches) cols.push(['apps', '出場'], ['mins', '時間'], ['gf', '在場進'], ['ga', '在場失'], ['pm', '+/−']);
    if (!cols.some(c => c[0] === pSort.k)) pSort = { k: 'goals', asc: false };
    let tbl;
    const render = () => {
      const { k, asc } = pSort;
      const sorted = [...rows].sort((a, b) => {
        const x = a[k], y = b[k];
        const c = typeof x === 'string' ? x.localeCompare(y, 'zh-Hant') : (x - y);
        return (asc ? c : -c) || (b.goals - a.goals) || (a.no - b.no);
      });
      const cell = (r, c) => {
        const v = r[c];
        if (c === 'no') return `<td class="num rk-no">${v}</td>`;
        if (c === 'name') return `<td>${esc(v)}</td>`;
        if (c === 'dist') return `<td class="n">${v ? (v / 1000).toFixed(1) : '<span class="muted">–</span>'}</td>`;
        if (c === 'acc') return `<td class="n">${v >= 0 ? Math.round(v * 100) + '%' : '<span class="muted">–</span>'}</td>`;
        if (c === 'starts') return `<td class="n">${v || '<span class="muted">–</span>'}</td>`;
        if (['gf', 'ga', 'pm', 'mins', 'apps'].includes(c) && !r.apps) return `<td class="n muted">–</td>`;
        if (c === 'pm') return `<td class="n ${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${v}</td>`;
        return `<td class="n">${v || '<span class="muted">0</span>'}</td>`;
      };
      tbl.innerHTML = `<thead><tr>${cols.map(([c, t]) => { const on = k === c; return `<th class="sort ${['no', 'name'].includes(c) ? '' : 'n'} ${on ? 'on' + (asc ? ' asc' : '') : ''}" aria-sort="${on ? (asc ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-btn" data-k="${c}">${t}</button></th>`; }).join('')}</tr></thead>
        <tbody>${sorted.map(r => `<tr>${cols.map(([c]) => cell(r, c)).join('')}</tr>`).join('')}</tbody>`;
      tbl.querySelectorAll('.th-btn').forEach(b => b.onclick = () => {
        const c = b.dataset.k;
        pSort = pSort.k === c ? { k: c, asc: !pSort.asc } : { k: c, asc: c === 'name' || c === 'no' };
        render();
        const nb = tbl.querySelector(`.th-btn[data-k="${c}"]`); if (nb) nb.focus();
      });
    };
    const v = view(`${draftBanner()}
      ${seasonCards(s)}
      <div class="grid">
        <section class="card c8">
          ${head('Squad', '球員', `${s.played.length} 場`)}
          <div class="scroll"><table class="t sticky players" id="ptbl"></table></div>
        </section>
        <section class="card c4 self-start">${head('Staff', '職員')}
          <ul class="staff">${D.team.staff.map(x => `<li><span>${esc(x.role)}</span><b>${esc(x.name)}</b></li>`).join('')}</ul>
        </section>
      </div>`, '球隊');
    tbl = v.querySelector('#ptbl');
    render();
  }

  // ---------- 戰術板 ----------
  function pageBoard() {
    nav('board');
    const SCRATCH = 'niaoshi-board-scratch';
    let scratch = null;
    try { scratch = JSON.parse(store.get(SCRATCH) || 'null'); } catch {}
    if (!scratch || !scratch.frames || !scratch.frames.length) scratch = { frames: [Pitch.blankFrame()] };
    const v = view(`<div class="grid">
      ${D.boards.map((b, i) => `<section class="card ${D.boards.length > 1 ? 'c6' : 'c12'}">${head(esc(b.kicker || 'Board'), esc(b.title))}<div data-board="${i}"></div></section>`).join('')}
      </div>
      <section class="card">${head('Whiteboard', '戰術板', '<button class="btn small ghost" id="scratch-reset">清空</button>')}
        <div id="scratch" class="board-ed"></div>
      </section>`, '戰術板');
    v.querySelectorAll('[data-board]').forEach(box => mountViewer(box, D.boards[+box.dataset.board]));
    const mount = () => Pitch.editor(document.getElementById('scratch'), scratch, { onChange: d => store.set(SCRATCH, JSON.stringify(d)), nameOf: pname });
    mount();
    document.getElementById('scratch-reset').onclick = () => {
      if (!confirm('清空戰術板？')) return;
      scratch = { frames: [Pitch.blankFrame()] }; store.del(SCRATCH); mount();
    };
  }

  // ---------- 草稿 ----------
  function loadDraft() {
    const pub = Object.fromEntries(D.published.map(p => [p.id, JSON.stringify(p)]));
    let ds = null;
    try { ds = JSON.parse(store.get(DRAFT_KEY) || 'null'); } catch {}
    if (!ds) {
      ds = { base: {}, matches: {} };
      let v1 = null;
      try { v1 = JSON.parse(store.get(DRAFT_V1) || 'null'); } catch {}
      if (Array.isArray(v1)) {
        v1.forEach(m => { if (m && pub[m.id] && JSON.stringify(m) !== pub[m.id]) { ds.matches[m.id] = m; ds.base[m.id] = pub[m.id]; } });
        if (Object.keys(ds.matches).length) store.set(DRAFT_KEY, JSON.stringify(ds));
        store.del(DRAFT_V1);
      }
    }
    ds.base = ds.base || {}; ds.matches = ds.matches || {};
    Object.keys(ds.matches).forEach(id => { if (!pub[id] || JSON.stringify(ds.matches[id]) === pub[id]) { delete ds.matches[id]; delete ds.base[id]; } });
    if (!Object.keys(ds.matches).length) store.del(DRAFT_KEY);
    D.ds = ds;
    refreshDraft();
  }
  function refreshDraft() {
    D.draft = Object.keys(D.ds.matches).length ? D.published.map(p => D.ds.matches[p.id] || p) : null;
  }
  function buildWork() {
    D.work = D.published.map(p => D.ds.matches[p.id] || clone(p));
  }
  function saveDraft() {
    const ds = D.ds;
    const pub = Object.fromEntries(D.published.map(p => [p.id, JSON.stringify(p)]));
    D.work.forEach(m => {
      if (JSON.stringify(m) !== pub[m.id]) { ds.matches[m.id] = m; if (!ds.base[m.id]) ds.base[m.id] = pub[m.id]; }
      else { delete ds.matches[m.id]; delete ds.base[m.id]; }
    });
    let ok = true;
    if (Object.keys(ds.matches).length) ok = store.set(DRAFT_KEY, JSON.stringify(ds));
    else store.del(DRAFT_KEY);
    refreshDraft();
    const st = document.getElementById('save-state');
    if (st) { st.textContent = ok ? '已存 ' + hm() : '未儲存'; st.className = 'save ' + (ok ? 'ok' : 'err'); }
    return ok;
  }
  // 數字陣列（站位、追蹤座標）寫成一行，檔案小很多
  const compactNums = t => t.replace(/\[\s*((?:-?\d+(?:\.\d+)?|null)(?:\s*,\s*(?:-?\d+(?:\.\d+)?|null))*)\s*\]/g, (m, inner) => '[' + inner.replace(/\s+/g, '') + ']');
  const exportJSON = () => compactNums(JSON.stringify(D.published.map(p => D.ds.matches[p.id] || p), null, 2)) + '\n';

  // ---------- 計時 ----------
  const clock = (() => { try { return JSON.parse(store.get(CLOCK_KEY) || 'null') || {}; } catch { return {}; } })();
  let clockTimer = null;
  const clockFor = m => clock.start && clock.id === m.id;
  function clockElapsed(m) {
    if (!clockFor(m)) return null;
    return Math.max(0, (Date.now() - clock.start) / 1000) + (clock.half === 2 ? halfLen(m) * 60 : 0);
  }
  function clockMinute(m) {
    const s = clockElapsed(m);
    if (s == null) return null;
    const cap = halfLen(m) * (clock.half === 1 ? 1 : 2) + 10;
    return Math.min(cap, Math.floor(s / 60) + 1);
  }
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ---------- 記錄 ----------
  function recalc(m) {
    const g = side => (m.events || []).filter(e => e.type === 'goal' && e.side === side).length;
    if (m.status === 'played') m.score = { us: g('us'), them: g('them') };
    else delete m.score;
  }

  function pageLog(id) {
    EDITOR = true;
    store.set(EDITOR_KEY, '1');
    nav('log');
    if (!D.work) buildWork();
    const list = D.work;
    // 預設：今天的比賽，否則下一場未賽
    const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const m = list.find(x => x.id === id) || list.find(x => x.date === today) || list.find(x => x.status !== 'played') || list[0];
    if (id !== m.id) try { history.replaceState(null, '', '#/log/' + m.id); lastPage = 'log/' + m.id; } catch {}
    const players = D.team.players;
    const repo = repoInfo();
    const optsPlayers = sel => `<option value="">—</option>${players.map(p => `<option value="${p.no}" ${String(sel) === String(p.no) ? 'selected' : ''}>${p.no} ${esc(p.name)}</option>`).join('')}`;
    const starters = () => (m.lineup && m.lineup.starters || []).map(String);
    const evList = () => m.events || (m.events = []);
    // 目前在場：先發依換人、紅牌依序更新
    const onNow = () => {
      const on = new Set(starters());
      sortEvents(m.events).forEach(e => {
        if (e.type === 'sub') { on.delete(String(e.off)); if (e.on != null) on.add(String(e.on)); }
        if (e.type === 'card' && e.color === 'red' && e.side === 'us') on.delete(String(e.no));
      });
      return on;
    };
    const optsSet = (set, inSet) => `<option value="">—</option>${players.filter(p => set.has(String(p.no)) === inSet).map(p => `<option value="${p.no}">${p.no} ${esc(p.name)}</option>`).join('')}`;
    const optsOrdered = () => { const on = onNow(); if (!on.size) return optsPlayers(''); return `<option value="">—</option><optgroup label="在場">${optsSet(on, true).replace('<option value="">—</option>', '')}</optgroup><optgroup label="其他">${optsSet(on, false).replace('<option value="">—</option>', '')}</optgroup>`; };
    const stale = D.ds.matches[m.id] && D.ds.base[m.id] && D.ds.base[m.id] !== JSON.stringify(D.published.find(p => p.id === m.id));

    const v = view(`
      <section class="card">
        ${head('Match log', '比賽記錄', `<span class="save" id="save-state">${D.ds.matches[m.id] ? '草稿' : ''}</span>`)}
        <select id="lg-match" aria-label="比賽">${list.map(x => `<option value="${x.id}" ${x.id === m.id ? 'selected' : ''}>R${x.round} · ${esc(short(x.opponent))} · ${fmtDate(x.date)}${x.status === 'played' ? ' ✓' : ''}${D.ds.matches[x.id] ? ' ●' : ''}</option>`).join('')}</select>
        ${stale ? `<div class="banner warn" id="stale"><span>網站資料已更新</span><span class="banner-act"><button class="btn small ghost" id="keep-draft">保留草稿</button><button class="btn small ghost" id="use-site">改用網站版</button></span></div>` : ''}
      </section>
      <div class="tabs lg-tabs" role="tablist" aria-label="記錄步驟">${[['ev', '事件'], ['an', '分析'], ['ps', '傳球'], ['pub', '發佈']].map(([k, t]) => `<button type="button" role="tab" data-step="${k}">${t}</button>`).join('')}</div>

      <div class="lg-pane" data-pane="ev">
      <div class="grid">
        <section class="card c5">
          ${head('Clock', '計時')}
          <div class="seg status" role="group" aria-label="狀態"><button type="button" data-st="upcoming">未賽</button><button type="button" data-st="played">完賽</button></div>
          <div class="clock" id="clkbox"><span class="t num" id="clk">0:00</span>
            <div class="seg"><button type="button" data-clk="1">上半場</button><button type="button" data-clk="2">下半場</button><button type="button" data-clk="0">停止</button></div></div>
        </section>
        <section class="card c7">
          ${head('Lineup', '先發', `<span id="lg-lineup-n" class="num">${starters().length}</span> 人`)}
          <div class="pgrid">${players.map(p => `<label class="pchk"><input type="checkbox" value="${p.no}" ${starters().includes(String(p.no)) ? 'checked' : ''}><b>${p.no}</b>${esc(p.name)}</label>`).join('')}</div>
          <label class="field gk">門將 <select id="lg-gk">${optsPlayers(m.lineup && m.lineup.gk)}</select></label>
        </section>
      </div>

      <section class="card">
        ${head('Add event', '新增事件')}
        <div class="seg" id="lg-type">
          <button type="button" data-t="us">進球</button><button type="button" data-t="them">失球</button>
          <button type="button" data-t="sub">換人</button><button type="button" data-t="card">紅黃牌</button>
        </div>
        <div class="fgrid" id="lg-form"></div>
      </section>

      <section class="card">
        ${head('Events', '事件', `<span class="num lg-score" id="lg-score"></span>`)}
        <div id="lg-events"></div>
      </section>
      </div>

      <div class="lg-pane" data-pane="an" hidden>
      <section class="card">
        ${head('Analysis', '進失球分析')}
        <div id="lg-analysis"></div>
      </section>
      <section class="card" id="lg-clips-card" hidden>
        ${head('Playback', '戰術動畫')}
        <div id="lg-clips"></div>
      </section>
      </div>

      <div class="lg-pane" data-pane="ps" hidden>
      <div class="grid">
      <section class="card c7">
        ${head('Video tagging', '看片記錄')}
        <div id="tg-box" class="tg"></div>
      </section>
      <section class="card c5 self-start">
        ${head('Summary', '統計')}
        <div id="ps-sum"></div>
      </section>
      </div>
      </div>

      <div class="lg-pane" data-pane="pub" hidden>
      <section class="card">
        ${head('Publish', '發佈')}
        <div class="pub-row"><button class="btn" id="lg-pub" ${store.get(TOKEN_KEY) ? '' : 'hidden'}>發佈到網站</button><span class="save" id="pub-state"></span></div>
        <details class="more gh" ${store.get(TOKEN_KEY) ? '' : 'open'}><summary>${store.get(TOKEN_KEY) ? 'GitHub 權杖 · 已設定' : 'GitHub 權杖'}</summary>
          <div class="gh-row"><input type="password" id="gh-token" autocomplete="off" placeholder="github_pat_…" aria-label="GitHub 權杖"><button type="button" class="btn small ghost" id="gh-save">儲存</button><a class="btn small ghost" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">建立</a></div>
        </details>
        <details class="more"><summary>手動發佈</summary>
          <ol class="steps">
            <li>複製資料</li>
            <li>開啟&nbsp;<a href="${repo.edit}" target="_blank" rel="noopener">data/matches.json</a></li>
            <li>全部取代 → Commit changes</li>
          </ol>
          <div class="pub-row"><button class="btn ghost" id="lg-copy">複製資料</button><button class="btn ghost" id="lg-dl">下載 JSON</button></div>
        </details>
        <div class="pub-row end"><button class="btn small danger" id="lg-discard">捨棄草稿</button></div>
      </section>
      </div>`, '記錄');

    // 步驟分頁
    const STEP_KEY = 'niaoshi-log-step';
    const setStep = k => {
      v.querySelectorAll('[data-step]').forEach(b => { const on = b.dataset.step === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      v.querySelectorAll('[data-pane]').forEach(x => { x.hidden = x.dataset.pane !== k; });
      store.sset(STEP_KEY, k);
    };
    v.querySelectorAll('[data-step]').forEach(b => b.onclick = () => setStep(b.dataset.step));
    setStep(['ev', 'an', 'ps', 'pub'].includes(store.sget(STEP_KEY)) ? store.sget(STEP_KEY) : 'ev');

    document.getElementById('lg-match').onchange = e => { location.hash = '#/log/' + e.target.value; };
    if (stale) {
      document.getElementById('keep-draft').onclick = () => { D.ds.base[m.id] = JSON.stringify(D.published.find(p => p.id === m.id)); saveDraft(); document.getElementById('stale').remove(); };
      document.getElementById('use-site').onclick = () => {
        if (!confirm('改用網站上的資料？此場草稿會刪除。')) return;
        delete D.ds.matches[m.id]; delete D.ds.base[m.id];
        buildWork(); saveDraft(); route();
      };
    }

    // 狀態
    const setStatusBtns = () => v.querySelectorAll('[data-st]').forEach(b => { const on = (m.status === 'played' ? 'played' : 'upcoming') === b.dataset.st; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    v.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { m.status = b.dataset.st; recalc(m); saveDraft(); setStatusBtns(); renderEvents(); });
    setStatusBtns();

    // 計時
    const setClk = () => {
      const c = document.getElementById('clk');
      if (!c) { clearInterval(clockTimer); clockTimer = null; return; }
      const run = clockFor(m);
      const s = clockElapsed(m);
      c.textContent = s == null ? '0:00' : mmss(s);
      document.getElementById('clkbox').classList.toggle('run', run);
      v.querySelectorAll('[data-clk]').forEach(b => b.classList.toggle('on', run ? +b.dataset.clk === clock.half : b.dataset.clk === '0'));
      const mf = document.getElementById('f-min');
      if (mf && !mf.dataset.edited && run) mf.value = clockMinute(m);
    };
    v.querySelectorAll('[data-clk]').forEach(b => b.onclick = () => {
      const n = +b.dataset.clk;
      if (!n) { clock.start = null; clock.id = null; }
      else {
        if (clockFor(m) && clock.half === n && !confirm('重新開始計時？')) return;
        clock.start = Date.now(); clock.half = n; clock.id = m.id;
      }
      store.set(CLOCK_KEY, JSON.stringify(clock));
      clearInterval(clockTimer); clockTimer = clock.start ? setInterval(setClk, 1000) : null;
      setClk();
    });
    clearInterval(clockTimer); clockTimer = clockFor(m) ? setInterval(setClk, 1000) : null;

    // 先發
    v.querySelectorAll('.pchk input').forEach(cb => cb.onchange = () => {
      m.lineup = m.lineup || { starters: [] };
      m.lineup.starters = [...v.querySelectorAll('.pchk input:checked')].map(x => +x.value);
      if (!m.lineup.starters.length && !m.lineup.gk) m.lineup = null;
      document.getElementById('lg-lineup-n').textContent = m.lineup ? m.lineup.starters.length : 0;
      saveDraft(); renderEvents(); renderPS();
    });
    document.getElementById('lg-gk').onchange = e => {
      m.lineup = m.lineup || { starters: [] };
      if (e.target.value) m.lineup.gk = +e.target.value; else delete m.lineup.gk;
      saveDraft();
    };

    // 新增事件
    let type = 'us';
    const form = document.getElementById('lg-form');
    function drawForm() {
      v.querySelectorAll('#lg-type button').forEach(b => { const on = b.dataset.t === type; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      const cm = clockMinute(m);
      form.innerHTML = `<label class="field">分鐘<input type="number" id="f-min" min="0" max="60" inputmode="numeric" value="${cm ?? ''}" placeholder="分鐘"></label>` + {
        us: `<label class="field">進球<select id="f-no">${optsOrdered()}</select></label><label class="field">助攻<select id="f-ast">${optsOrdered()}</select></label>`,
        them: `<label class="field">背號<input id="f-pno" inputmode="numeric"></label><label class="field">對手球員<input id="f-pl" placeholder="姓名"></label>`,
        sub: (() => { const on = onNow(); return on.size
          ? `<label class="field">上場<select id="f-on">${optsSet(on, false)}</select></label><label class="field">下場<select id="f-off">${optsSet(on, true)}</select></label>`
          : `<label class="field">上場<select id="f-on">${optsPlayers('')}</select></label><label class="field">下場<select id="f-off">${optsPlayers('')}</select></label>`; })(),
        card: `<label class="field">隊伍<select id="f-side"><option value="us">鳥仕</option><option value="them">對手</option></select></label><label class="field">球員<select id="f-cno">${optsOrdered()}</select></label><label class="field">牌<select id="f-col"><option value="yellow">黃牌</option><option value="red">紅牌</option></select></label>`
      }[type] + `<button type="button" class="btn" id="f-add">＋ 新增</button>`;
      const mf = document.getElementById('f-min');
      mf.oninput = () => { mf.dataset.edited = '1'; mf.classList.remove('err'); };
      document.getElementById('f-add').onclick = () => {
        const live = mf.dataset.edited ? null : clockMinute(m);
        const raw = live ?? (mf.value === '' ? null : +mf.value);
        if (raw == null || isNaN(raw)) { mf.classList.add('err'); mf.focus(); return; }
        const min = raw;
        const val = s => (document.getElementById(s) || {}).value;
        let e;
        if (type === 'us') e = { min, type: 'goal', side: 'us', no: val('f-no') ? +val('f-no') : null, ...(val('f-ast') ? { assist: +val('f-ast') } : {}) };
        if (type === 'them') e = { min, type: 'goal', side: 'them', player: val('f-pl') || '', ...(val('f-pno') ? { no: val('f-pno') } : {}) };
        if (type === 'sub') { if (!val('f-on') || !val('f-off')) return; e = { min, type: 'sub', on: +val('f-on'), off: +val('f-off') }; if (m.lineup) delete m.lineup.subsKnown; }
        if (type === 'card') e = { min, type: 'card', side: val('f-side'), no: val('f-cno') ? +val('f-cno') : null, color: val('f-col') };
        evList().push(e);
        if (m.status !== 'played') { m.status = 'played'; setStatusBtns(); }
        recalc(m); saveDraft(); drawForm(); renderEvents(); renderPS();
      };
    }
    v.querySelectorAll('#lg-type button').forEach(b => b.onclick = () => { type = b.dataset.t; drawForm(); });
    drawForm();
    setClk();

    // 事件列表
    function renderEvents() {
      const box = document.getElementById('lg-events');
      const evs = sortEvents(m.events);
      const op = onPitch(m);
      const sc = scoreOf(m);
      document.getElementById('lg-score').textContent = `${sc.us} : ${sc.them}`;
      box.innerHTML = evs.length ? '' : '<p class="empty">—</p>';
      const abox = document.getElementById('lg-analysis');
      const goalsA = evs.filter(e => e.type === 'goal');
      abox.innerHTML = goalsA.length ? '' : '<p class="empty">—</p>';
      const aCards = new Map();
      evs.forEach(e => {
        const card = document.createElement('div');
        card.className = 'lg-ev ' + (e.side || '') + ' ' + e.type;
        const title = e.type === 'goal' ? (e.og ? `${e.side === 'us' ? '進球' : '失球'} · ${scorerName(e)}` : e.side === 'us' ? `進球 · ${pLabel(e.no)}` : `失球 · ${e.player || '對手'}${e.no ? ` #${e.no}` : ''}`)
          : e.type === 'sub' ? `換人 · ${pname(e.on)} ↔ ${pname(e.off)}`
          : `${e.color === 'red' ? '紅牌' : '黃牌'} · ${e.side === 'us' ? pLabel(e.no) : '對手'}`;
        card.innerHTML = `<div class="row"><input type="number" class="ev-min num" value="${e.min}" aria-label="分鐘"><strong>${esc(title)}</strong>
          <button type="button" class="btn small ghost ev-del" aria-label="刪除">✕</button></div>`;
        card.querySelector('.ev-min').onchange = ev => { if (ev.target.value === '') return; e.min = +ev.target.value; recalc(m); saveDraft(); renderEvents(); };
        card.querySelector('.ev-del').onclick = () => {
          if (!confirm('刪除這個事件？')) return;
          m.events.splice(m.events.indexOf(e), 1);
          recalc(m); saveDraft(); renderEvents(); renderPS();
        };
        if (e.type === 'goal') {
          const extra = document.createElement('div');
          extra.className = 'ev-extra';
          const onList = op && op.perEvent.get(e);
          const cur = (e.cause || []).map(causeName);
          extra.innerHTML = `
            ${e.side === 'them' ? `<div class="causes">${CAUSES.map(c => `<label class="chip-chk"><input type="checkbox" value="${esc(c)}" ${cur.includes(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')}<label class="chip-chk toggle"><input type="checkbox" class="ev-tent" ${e.tentative ? 'checked' : ''}>初判</label></div>` : ''}
            <textarea class="ev-note" rows="2" placeholder="備註">${esc(e.note || '')}</textarea>
            <div class="fgrid tight"><label class="field">影片<select class="ev-vh"><option value="">—</option><option value="1" ${e.video && e.video.half === 1 ? 'selected' : ''}>上半場</option><option value="2" ${e.video && e.video.half === 2 ? 'selected' : ''}>下半場</option></select></label>
            <label class="field">時間<input class="ev-vt" placeholder="mm:ss" value="${esc(e.video ? e.video.t : '')}"></label>
            <button type="button" class="btn small ${e.diagram ? '' : 'ghost'} ev-diag">${e.diagram ? '站位圖' : '＋ 站位圖'}</button>${e.clip && e.clip.v === 2 ? '<button type="button" class="btn small ev-clip">動畫</button>' : ''}</div>
            ${onList ? `<p class="small muted">在場 ${onList.map(pname).join('、')}</p>` : ''}
            <div class="ev-diag-box"></div>`;
          extra.querySelectorAll('.causes input:not(.ev-tent)').forEach(cb => cb.onchange = () => {
            const sel = [...extra.querySelectorAll('.causes input:not(.ev-tent):checked')].map(x => x.value);
            if (sel.length) e.cause = sel; else delete e.cause;
            saveDraft();
          });
          const tent = extra.querySelector('.ev-tent'); if (tent) tent.onchange = () => { if (tent.checked) e.tentative = true; else delete e.tentative; saveDraft(); };
          extra.querySelector('.ev-note').oninput = ev => { if (ev.target.value) e.note = ev.target.value; else delete e.note; saveDraft(); };
          const vh = extra.querySelector('.ev-vh'), vt = extra.querySelector('.ev-vt');
          const setV = () => { if (vh.value && vt.value.trim()) e.video = { half: +vh.value, t: vt.value.trim() }; else delete e.video; saveDraft(); };
          vh.onchange = setV; vt.oninput = setV;
          extra.querySelector('.ev-diag').onclick = () => {
            const bx = extra.querySelector('.ev-diag-box');
            if (bx.childElementCount) { bx.innerHTML = ''; return; }
            if (!e.diagram) {
              e.diagram = { frames: [Pitch.blankFrame(onList ? orderGK(onList, m) : (starters().length ? orderGK(starters(), m) : []))] };
              e.diagram.frames[0].us.forEach(p => { if (p.no !== '') p.name = pname(p.no); });
              saveDraft();
            }
            const holder = document.createElement('div');
            bx.appendChild(holder);
            Pitch.editor(holder, e.diagram, { onChange: () => saveDraft(), nameOf: pname });
            const rm = document.createElement('button');
            rm.type = 'button'; rm.className = 'btn small danger rm-diag'; rm.textContent = '刪除站位圖';
            rm.onclick = () => { if (confirm('刪除這張站位圖？')) { delete e.diagram; saveDraft(); renderEvents(); } };
            bx.appendChild(rm);
          };
          const cb = extra.querySelector('.ev-clip');
          if (cb) cb.onclick = () => {
            const bx = extra.querySelector('.ev-diag-box');
            if (bx.childElementCount) { bx.innerHTML = ''; return; }
            const holder = document.createElement('div');
            bx.appendChild(holder);
            Tactic.tactical(holder, e.clip, { edit: true, onChange: () => saveDraft(), roster: D.team.players });
          };
          const ac = document.createElement('div');
          ac.className = card.className;
          ac.innerHTML = `<div class="row"><span class="ev-min-s num">${e.min}'</span><strong>${esc(title)}</strong></div>`;
          ac.appendChild(extra);
          aCards.set(e, ac);
        }
        box.appendChild(card);
      });
      // 分析：失球排前面
      goalsA.filter(e => e.side === 'them').concat(goalsA.filter(e => e.side !== 'them')).forEach(e => abox.appendChild(aCards.get(e)));
    }
    renderEvents();

    // 戰術動畫（檢討、賽前分析）
    (function renderClips() {
      const list = [...((m.review && m.review.chances) || []).filter(c => c.clip).map(c => ['機會', c.clip]), ...((m.review && m.review.clips) || []).map(c => ['檢討', c]), ...((m.preview && m.preview.clips) || []).map(c => ['賽前', c])].filter(([, c]) => c.v === 2);
      const card = document.getElementById('lg-clips-card');
      if (!list.length) return;
      card.hidden = false;
      const box = document.getElementById('lg-clips');
      box.innerHTML = list.map(([k, c], i) => `<div class="lg-clip"><div class="row"><span class="pill">${k}</span><b>${esc(c.label || '')}</b><button type="button" class="btn small ghost" data-ci="${i}">編輯</button></div><div class="lg-clip-box"></div></div>`).join('');
      box.querySelectorAll('[data-ci]').forEach(b => b.onclick = () => {
        const bx = b.closest('.lg-clip').querySelector('.lg-clip-box');
        if (bx.childElementCount) { bx.innerHTML = ''; return; }
        const holder = document.createElement('div');
        bx.appendChild(holder);
        Tactic.tactical(holder, list[+b.dataset.ci][1], { edit: true, onChange: () => saveDraft(), roster: D.team.players });
      });
    })();

    // 傳球與截球：看片記錄
    let tgHalf = 'all';
    const renderSum = () => {
      const box = document.getElementById('ps-sum');
      box.innerHTML = ballTable(m, tgHalf, true) || '<p class="empty">還沒有記錄</p>';
      box.querySelectorAll('[data-bh]').forEach(b => b.onclick = () => { tgHalf = b.dataset.bh; renderSum(); });
    };
    let tg = null;
    function renderPS() { if (tg) tg.refresh(); }
    if (window.Tagger) {
      tg = Tagger.mount(document.getElementById('tg-box'), {
        match: m, nameOf: pname, onPitch: onNow,
        onChange: () => { derivePS(m); saveDraft(); renderSum(); }
      });
    }
    renderSum();

    // 發佈
    document.getElementById('lg-copy').onclick = async ev => {
      const b = ev.currentTarget, txt = exportJSON();
      try { await navigator.clipboard.writeText(txt); }
      catch { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      b.textContent = '已複製 ✓';
      setTimeout(() => b.textContent = '複製資料', 2000);
    };
    document.getElementById('lg-dl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportJSON()], { type: 'application/json' }));
      a.download = 'matches.json'; a.click();
    };
    const pubState = document.getElementById('pub-state');
    document.getElementById('gh-save').onclick = () => {
      const t = document.getElementById('gh-token').value.trim();
      if (t) store.set(TOKEN_KEY, t); else store.del(TOKEN_KEY);
      route();
    };
    document.getElementById('lg-pub').onclick = async ev => {
      const b = ev.currentTarget;
      if (!Object.keys(D.ds.matches).length) { pubState.textContent = '沒有變更'; pubState.className = 'save'; return; }
      b.disabled = true; pubState.textContent = '發佈中…'; pubState.className = 'save';
      try {
        const txt = exportJSON();
        await ghPut(store.get(TOKEN_KEY), txt, `記錄更新：R${m.round} ${short(m.opponent)}`);
        D.published = JSON.parse(txt);
        D.ds = { base: {}, matches: {} };
        saveDraft();
        pubState.textContent = '已發佈 ' + hm() + ' · 約 1 分鐘後上線'; pubState.className = 'save ok';
      } catch (err) {
        pubState.textContent = err.message || '發佈失敗'; pubState.className = 'save err';
      } finally { b.disabled = false; }
    };
    document.getElementById('lg-discard').onclick = () => {
      if (!confirm('捨棄本機草稿？')) return;
      store.del(DRAFT_KEY); D.ds = { base: {}, matches: {} }; D.draft = null; D.work = null; store.sset(PREVIEW_KEY, '0');
      location.hash = '#/';
    };
  }

  // 門將排第一個
  function orderGK(list, m) {
    const gk = m.lineup && m.lineup.gk != null ? String(m.lineup.gk) : null;
    const arr = list.map(String);
    if (gk && arr.includes(gk)) return [gk, ...arr.filter(x => x !== gk)].map(Number);
    return arr.map(Number);
  }

  function repoInfo() {
    const host = location.hostname;
    let owner = 'WazzaBenedict', repo = 'niaoshi-fc';
    if (host.endsWith('.github.io')) {
      owner = host.split('.')[0];
      const seg = location.pathname.split('/').filter(Boolean)[0];
      if (seg) repo = seg;
    }
    return { owner, repo, edit: `https://github.com/${owner}/${repo}/edit/main/data/matches.json` };
  }

  // 直接寫入 GitHub（需要只開放這個 repo「Contents 讀寫」的權杖）
  async function ghPut(token, text, message) {
    const { owner, repo } = repoInfo();
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/data/matches.json`;
    const hdr = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const content = btoa(bin);
    const why = st => st === 401 ? '權杖無效或已過期' : st === 403 || st === 404 ? '權杖沒有這個 repo 的寫入權限' : `發佈失敗（${st}）`;
    for (let tries = 0; tries < 2; tries++) {
      const cur = await fetch(url + '?ref=main', { headers: hdr, cache: 'no-store' });
      if (!cur.ok) throw new Error(why(cur.status));
      const { sha } = await cur.json();
      const r = await fetch(url, { method: 'PUT', headers: { ...hdr, 'Content-Type': 'application/json' }, body: JSON.stringify({ message, content, sha, branch: 'main' }) });
      if (r.ok) return;
      if (r.status !== 409) throw new Error(why(r.status));
    }
    throw new Error('發佈失敗，請重試');
  }

  // ---------- 路由 ----------
  try { history.scrollRestoration = 'manual'; } catch {}
  const scrollPos = new Map();
  let lastPage = null, popNav = false;
  window.addEventListener('popstate', () => { popNav = true; });
  function route() {
    const [, page, arg, sub] = (location.hash || '#/').split('/');
    const key = (page || '') + '/' + (arg || '');
    if (lastPage != null) scrollPos.set(lastPage, window.scrollY);
    const changed = key !== lastPage;
    const restore = popNav && changed ? scrollPos.get(key) || 0 : null;
    popNav = false;
    lastPage = key;
    if (!page) pageHome();
    else if (page === 'matches') pageMatches();
    else if (page === 'm') pageMatch(arg, sub);
    else if (page === 'players' || page === 'team') pagePlayers();
    else if (page === 'board') pageBoard();
    else if (page === 'log') pageLog(arg);
    else pageHome();
    if (restore != null) requestAnimationFrame(() => window.scrollTo(0, restore));
    else if (changed) window.scrollTo(0, 0);
  }

  async function boot() {
    document.body.classList.toggle('editor', EDITOR);
    try {
      const off = window.Official ? Official.fetchAll(4000).catch(err => { console.warn('official', err); return null; }) : Promise.resolve(null);
      const hist = fetch('data/history.json').then(r => r.ok ? r.json() : null).catch(() => null);
      const [team, ms, boards] = await Promise.all(['data/team.json', 'data/matches.json', 'data/boards.json'].map(u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(u); return r.json(); })));
      D.team = team; D.published = ms; D.boards = boards;
      const o = await off;
      if (o) try { D.official = Official.apply(D, o); } catch (err) { console.warn('official apply', err); }
      if (o) D.off = o;
      D.hist = await hist;
      loadDraft();
      window.addEventListener('hashchange', route);
      window.addEventListener('pagehide', () => { if (D.work) saveDraft(); });
      route();
    } catch (err) {
      console.error(err);
      app.innerHTML = `<p class="empty fail">資料載入失敗，請重新整理</p>`;
    }
  }
  boot();
})();
