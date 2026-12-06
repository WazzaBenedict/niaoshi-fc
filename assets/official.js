// D LEAGUE 官方資料同步：賽果、進球、影片、積分榜、名單
// 來源：github.com/dreamsportfootball/d-league（官網的資料檔）
(function () {
  'use strict';
  const SEASON = '2026-27';
  const BASE = `https://raw.githubusercontent.com/dreamsportfootball/d-league/master/data/seasons/${SEASON}/`;
  const MATCH_URL = id => `https://dreamsportfootball.github.io/d-league/schedule/?season=${SEASON}&match=${id}`;
  const ANALYSIS = ['cause', 'tentative', 'note', 'video', 'diagram', 'clip', 'assist'];

  function get(name, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    return fetch(BASE + name + '.json', { signal: ctl.signal, cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error(name); return r.json(); })
      .finally(() => clearTimeout(t));
  }

  async function fetchAll(ms = 4000) {
    const [matches, events, players, teams] = await Promise.all(['matches', 'matchEvents', 'players', 'teams'].map(n => get(n, ms)));
    return { matches, events, players, teams };
  }

  const tpTime = ts => {
    const d = new Date(new Date(ts).getTime() + 8 * 3600e3);
    const p = n => String(n).padStart(2, '0');
    return { date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`, time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` };
  };

  // 積分榜：積分 → 淨勝球 → 進球 → 相關球隊對戰積分、淨勝球、進球 → 黃牌較少
  function standings(off, league) {
    const teams = off.teams.filter(t => t.leagueId === league);
    const done = off.matches.filter(m => m.league === league && m.status === 'FINISHED' && m.homeScore != null && m.awayScore != null);
    const row = id => ({ id, team: teams.find(t => t.id === id).name, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, yc: 0 });
    const table = (ids, ms) => {
      const R = Object.fromEntries(ids.map(id => [id, row(id)]));
      ms.forEach(m => {
        const h = R[m.homeTeamId], a = R[m.awayTeamId];
        if (!h || !a) return;
        h.p++; a.p++;
        h.gf += m.homeScore; h.ga += m.awayScore; a.gf += m.awayScore; a.ga += m.homeScore;
        if (m.homeScore > m.awayScore) { h.w++; a.l++; h.pts += 3; }
        else if (m.homeScore < m.awayScore) { a.w++; h.l++; a.pts += 3; }
        else { h.d++; a.d++; h.pts++; a.pts++; }
      });
      Object.values(R).forEach(r => { r.gd = r.gf - r.ga; });
      return R;
    };
    const all = table(teams.map(t => t.id), done);
    done.forEach(m => (off.events[m.id] || []).forEach(e => {
      if (e.type !== 'YELLOW_CARD') return;
      const id = e.team === 'HOME' ? m.homeTeamId : m.awayTeamId;
      if (all[id]) all[id].yc++;
    }));
    const key = r => [r.pts, r.gd, r.gf];
    const cmp = (a, b, k) => { const x = k(a), y = k(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };
    const rows = Object.values(all).sort((a, b) => cmp(a, b, key));
    // 同分同淨勝同進球：比相關球隊間對戰
    const out = [];
    for (let i = 0; i < rows.length;) {
      let j = i + 1;
      while (j < rows.length && cmp(rows[i], rows[j], key) === 0) j++;
      const grp = rows.slice(i, j);
      if (grp.length > 1) {
        const ids = grp.map(r => r.id);
        const h2h = table(ids, done.filter(m => ids.includes(m.homeTeamId) && ids.includes(m.awayTeamId)));
        grp.sort((a, b) => cmp(h2h[a.id], h2h[b.id], key) || a.yc - b.yc);
      }
      out.push(...grp);
      i = j;
    }
    const afterRound = done.length ? Math.max(...done.map(m => m.round)) : 0;
    const last = done.reduce((t, m) => m.timestamp > t ? m.timestamp : t, '');
    return { asOf: last ? tpTime(last).date : null, afterRound, rows: out.map(({ id, yc, ...r }) => r) };
  }

  // 官方進球併入本地事件；本地的分析欄位（原因、備註、影片時間、站位圖、助攻）依分鐘保留
  function mergeEvents(local, offEvents, usSide, num) {
    const goals = [], cards = [];
    offEvents.forEach(e => {
      const us = e.isOwnGoal ? (e.scoringTeam === usSide) : (e.team === usSide);
      const mine = e.team === usSide;
      if (e.type === 'GOAL') {
        const g = { min: e.minute, type: 'goal', side: us ? 'us' : 'them' };
        if (e.isOwnGoal) { g.og = true; g.player = e.player; if (num(e.playerId) != null) g.no = num(e.playerId); }
        else if (mine) g.no = num(e.playerId);
        else { g.player = e.player; if (num(e.playerId) != null) g.no = num(e.playerId); }
        if (e.isPK) g.pk = true;
        goals.push(g);
      } else if (e.type === 'YELLOW_CARD' || e.type === 'RED_CARD') {
        const c = { min: e.minute, type: 'card', side: mine ? 'us' : 'them', color: e.type === 'RED_CARD' ? 'red' : 'yellow' };
        if (mine) c.no = num(e.playerId); else c.player = e.player;
        cards.push(c);
      }
    });
    const lg = (local || []).filter(e => e.type === 'goal');
    const used = new Set();
    goals.forEach(g => {
      let best = null, bd = 4;
      lg.forEach(l => {
        if (used.has(l) || l.side !== g.side) return;
        const d = Math.abs(l.min - g.min) - (g.side === 'us' && String(l.no) === String(g.no) ? .5 : 0);
        if (d < bd) { bd = d; best = l; }
      });
      if (best) { used.add(best); ANALYSIS.forEach(k => { if (best[k] !== undefined) g[k] = best[k]; }); }
    });
    const keep = (local || []).filter(e => e.type !== 'goal' && !(e.type === 'card' && cards.length));
    return [...goals, ...(cards.length ? cards : []), ...keep];
  }

  // 套用到網站資料；回傳是否有官方資料
  function apply(D, off) {
    const me = off.teams.find(t => t.name === D.team.name);
    if (!me) return false;
    const num = id => { const p = off.players.find(x => x.id === id); return p ? p.number : null; };

    // 名單：官方有、本地沒有的背號補上；同背號以官方姓名為準
    off.players.filter(p => p.teamId === me.id).forEach(p => {
      const cur = D.team.players.find(x => String(x.no) === String(p.number));
      if (cur) cur.name = p.name; else D.team.players.push({ no: p.number, name: p.name });
    });
    D.team.players.sort((a, b) => a.no - b.no);

    const st = standings(off, me.leagueId);
    if (st.rows.length) D.team.standings = st;

    const mine = off.matches.filter(m => m.homeTeamId === me.id || m.awayTeamId === me.id);
    const idOf = m => { const x = /match=([\w-]+)/.exec(m.official || ''); return x ? x[1] : null; };
    D.published.forEach(m => {
      const o = mine.find(x => x.id === idOf(m)) || mine.find(x => x.round === m.round);
      if (!o) return;
      const home = o.homeTeamId === me.id;
      const opp = off.teams.find(t => t.id === (home ? o.awayTeamId : o.homeTeamId));
      const { date, time } = tpTime(o.timestamp);
      m.date = date; m.time = time; m.home = home;
      if (opp) m.opponent = opp.name;
      m.official = MATCH_URL(o.id);
      const v = o.videoUrls || {};
      const vids = [v.firstHalf && { half: 1, url: v.firstHalf }, v.secondHalf && { half: 2, url: v.secondHalf }].filter(Boolean);
      if (vids.length) m.videos = vids;
      if (o.status === 'FINISHED' && o.homeScore != null) {
        m.status = 'played';
        m.score = home ? { us: o.homeScore, them: o.awayScore } : { us: o.awayScore, them: o.homeScore };
        const ev = off.events[o.id];
        if (ev && ev.length) m.events = mergeEvents(m.events, ev, home ? 'HOME' : 'AWAY', num);
      }
    });
    return true;
  }

  window.Official = { fetchAll, apply, standings, mergeEvents };
})();
