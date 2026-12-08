#!/usr/bin/env python3
"""把影片追蹤的球員數據寫進 data/matches.json
用法：python3 tools/import_players.py <players.json> [match id]
輸入：{match, source, grid:[cols,rows], players:[{no, gk, secs, on_secs, dist_m, dist_est_m, heat_measured, passes_ok, passes_bad, interceptions, heat:[...]}], caveats}
寫入：match.tracking = {source, grid, caveats, players:{no:{secs, on, gk, dist, est, heat, heatM}}}；site_caveats 優先於 caveats；有傳球或截球時寫 match.playerStats
"""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = json.load(open(sys.argv[1], encoding='utf-8'))
mid = sys.argv[2] if len(sys.argv) > 2 else src['match']
path = os.path.join(ROOT, 'data/matches.json')
ms = json.load(open(path, encoding='utf-8'))
m = next(x for x in ms if x['id'] == mid)
grid = src.get('grid') or [10, 15]
trk = {'source': src.get('source', ''), 'grid': grid, 'players': {}}
cv = src.get('site_caveats') or src.get('caveats')
if cv: trk['caveats'] = cv
ps = {}
for p in src['players']:
    no = str(p['no'])
    t = {}
    if p.get('secs') is not None: t['secs'] = round(p['secs'])
    if p.get('dist_m') is not None: t['dist'] = round(p['dist_m'])
    if p.get('dist_est_m'): t['est'] = round(p['dist_est_m'])
    if p.get('on_secs'): t['on'] = round(p['on_secs'])
    if p.get('gk'): t['gk'] = True
    h = p.get('heat')
    if h:
        if len(h) != grid[0] * grid[1]: sys.exit(f"#{no} heat 長度 {len(h)} ≠ {grid[0]}×{grid[1]}")
        t['heat'] = [round(v) for v in h]
    hm = p.get('heat_measured')
    if hm and len(hm) == grid[0] * grid[1]: t['heatM'] = [round(v) for v in hm]
    if t: trk['players'][no] = t
    s = {k: int(p[f]) for k, f in (('ok', 'passes_ok'), ('bad', 'passes_bad'), ('int', 'interceptions')) if p.get(f)}
    if s: ps[no] = s
m['tracking'] = trk
if ps and not m.get('ballLog'): m['playerStats'] = ps  # 已有看片記錄時以看片記錄為準
txt = json.dumps(ms, ensure_ascii=False, indent=2)
txt = re.sub(r'\[\s*((?:-?\d+(?:\.\d+)?|null)(?:\s*,\s*(?:-?\d+(?:\.\d+)?|null))*)\s*\]', lambda mm: '[' + re.sub(r'\s+', '', mm.group(1)) + ']', txt)
open(path, 'w', encoding='utf-8').write(txt + '\n')
print(f"{mid}: 追蹤 {len(trk['players'])} 人，傳球/截球 {len(ps)} 人")
