# 由 D LEAGUE 官網資料產生上季摘要 data/history.json
# 用法：python3 tools/build_history.py <d-league 資料夾>
import json, sys, os
src = sys.argv[1] if len(sys.argv) > 1 else '../dreamsportfootball/d-league'
S = os.path.join(src, 'data/seasons/2025-26/')
now = {t['name'] for t in json.load(open(os.path.join(src, 'data/seasons/2026-27/teams.json'))) if t.get('leagueId') == 'L3'}
T = {t['id']: t for t in json.load(open(S + 'teams.json'))}
M = json.load(open(S + 'matches.json'))
E = json.load(open(S + 'matchEvents.json'))
PL = json.load(open(S + 'players.json'))
RENAME = {'鳥仕足球俱樂部': '台南鳥仕足球俱樂部'}
name = lambda i: RENAME.get(T[i]['name'], T[i]['name'])
out = {'season': '2025-26', 'teams': {}}
for lg in sorted({t['leagueId'] for t in T.values()}):
    ids = [i for i, t in T.items() if t['leagueId'] == lg]
    tab = {i: dict(p=0, w=0, d=0, l=0, gf=0, ga=0, pts=0, results=[], scorers={}) for i in ids}
    for m in sorted(M, key=lambda m: m['timestamp']):
        if m.get('league') != lg or m['status'] != 'FINISHED' or m.get('homeScore') is None: continue
        for side, me, op, gf, ga in (('HOME', m['homeTeamId'], m['awayTeamId'], m['homeScore'], m['awayScore']),
                                     ('AWAY', m['awayTeamId'], m['homeTeamId'], m['awayScore'], m['homeScore'])):
            r = tab[me]; r['p'] += 1; r['gf'] += gf; r['ga'] += ga
            k = 'w' if gf > ga else 'l' if gf < ga else 'd'; r[k] += 1; r['pts'] += 3 if k == 'w' else 1 if k == 'd' else 0
            goals = []
            for e in E.get(m['id'], []):
                if e['type'] != 'GOAL': continue
                us = (e.get('scoringTeam') == side) if e.get('isOwnGoal') else (e['team'] == side)
                if e['team'] == side and not e.get('isOwnGoal'): r['scorers'][e['player']] = r['scorers'].get(e['player'], 0) + 1
                goals.append({'min': e['minute'], 'us': us, 'player': e['player'], **({'og': True} if e.get('isOwnGoal') else {})})
            r['results'].append({'round': m['round'], 'date': m['timestamp'][:10], 'opp': name(op), 'home': side == 'HOME', 'gf': gf, 'ga': ga, 'goals': goals})
    rows = sorted(ids, key=lambda i: (-tab[i]['pts'], -(tab[i]['gf'] - tab[i]['ga']), -tab[i]['gf']))
    for rk, i in enumerate(rows, 1):
        if name(i) in now:
            out['teams'][name(i)] = {'league': lg, 'rank': rk, 'of': len(rows), 'roster': sorted(p['name'] for p in PL if p['teamId'] == i), **tab[i]}
json.dump(out, open(os.path.join(os.path.dirname(__file__), '../data/history.json'), 'w'), ensure_ascii=False, indent=1)
print({k: (v['league'], v['rank'], v['w'], v['d'], v['l'], v['gf'], v['ga']) for k, v in out['teams'].items()})
