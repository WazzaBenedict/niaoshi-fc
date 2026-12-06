# 匯入影片分析的動態片段到 data/matches.json
# 用法：python3 tools/import_clip.py <clip.json> <比賽 id> goal:<分鐘> | review | preview [url=… us=隊名 them=隊名]
# 處理：同隊每格最多 7 人；同一球員被遮擋後斷成兩段的軌跡依時間、距離接回；短暫遮擋（≤1 秒）線性補點；
#       少於 1 秒的碎片移除；球的單格跳點移除；GK 改成先發門將背號；依資料範圍裁切畫面。
import json, sys, math, os, re
src, mid, target = sys.argv[1], sys.argv[2], sys.argv[3]
opt = dict(a.split('=', 1) for a in sys.argv[4:])  # url=…  us=對手隊名  them=…（偵察片段用）
c = json.load(open(src))
ROOT = os.path.join(os.path.dirname(__file__), '..')
ms = json.load(open(os.path.join(ROOT, 'data/matches.json')))
m = next(x for x in ms if x['id'] == mid)
gk = (m.get('lineup') or {}).get('gk')
def save_clip(clip):
    if target.startswith('goal:'):
        mn = int(target[5:])
        e = next(e for e in m['events'] if e['type'] == 'goal' and e['side'] == 'them' and e['min'] == mn)
        e['clip'] = clip
    else:
        box = m.setdefault('review' if target == 'review' else 'preview', {})
        lst = box.setdefault('clips', [])
        lst[:] = [x for x in lst if x.get('label') != clip['label']] + [clip]
    txt = json.dumps(ms, ensure_ascii=False, indent=2)
    txt = re.sub(r'\[\s*((?:-?\d+(?:\.\d+)?|null)(?:\s*,\s*(?:-?\d+(?:\.\d+)?|null))*)\s*\]', lambda mm: '[' + re.sub(r'\s+', '', mm.group(1)) + ']', txt)
    open(os.path.join(ROOT, 'data/matches.json'), 'w').write(txt + '\n')

# v2：已人工核對、平滑過的軌跡，原樣保留，只補裁切範圍
if c.get('v') == 2:
    if not (isinstance(c.get('crop'), list) and len(c['crop']) == 2):
        ys = sorted(t['p'][i] for t in c['tracks'] if not (t.get('gk') and t['side'] != ('them' if c.get('subject') == 'them' else 'us')) for i in range(1, len(t['p']), 2))
        lo = ys[len(ys) // 50] if ys else 0
        c['crop'] = [max(-4.5, math.floor(lo - 5)), 104]
    c.pop('note', None)
    if 'url' in opt: c['video'] = opt['url']
    save_clip(c)
    print(f"{src}: v2，{len(c['tracks'])} 條軌跡，{len(c.get('keys', []))} 個關鍵畫面，crop {c['crop']}")
    sys.exit(0)

n = max(len(t['p']) for t in c['tracks']) // 2
dt = c.get('dt', 0.2)

def pts(p): return [None if p[2*i] is None else (p[2*i], p[2*i+1]) for i in range(len(p)//2)] + [None] * (n - len(p)//2)
def span(q):
    idx = [i for i, v in enumerate(q) if v]
    return (idx[0], idx[-1]) if idx else (None, None)

tracks = [{'side': t['side'], 'no': t.get('no', ''), 'q': pts(t['p'])} for t in c['tracks']]
# 重複偵測：同隊兩條軌跡同時出現 ≥5 格且平均距離 < 2.5，視為同一人
def co(a, b):
    both = [i for i in range(n) if a['q'][i] and b['q'][i]]
    return both, (sum(math.dist(a['q'][i], b['q'][i]) for i in both) / len(both) if both else 99)
def absorb(a, b):
    for i, v in enumerate(b['q']):
        if v and not a['q'][i]: a['q'][i] = v
    if not a['no']: a['no'] = b['no']
    tracks.remove(b)
def vis(t): return sum(1 for v in t['q'] if v)
changed = True
while changed:
    changed = False
    for a in sorted(tracks, key=vis, reverse=True):
        for b in tracks:
            if b is a or b['side'] != a['side'] or (a['no'] and b['no'] and a['no'] != b['no']): continue
            both, d = co(a, b)
            if len(both) >= 5 and d < 2.5:
                absorb(a, b); changed = True; break
        if changed: break
# 接回斷掉的軌跡：A 結束後 ≤1.6 秒內（可重疊 3 格），同隊的 B 在合理距離內開始
MAXGAP, SPEED = int(1.6 / dt), 9.0 * dt * 1.6  # 約每秒 9 m，換算成網站座標
merged = True
while merged:
    merged = False
    best = None
    for a in tracks:
        s0, e0 = span(a['q'])
        if e0 is None: continue
        for b in tracks:
            if b is a or b['side'] != a['side']: continue
            s1, e1 = span(b['q'])
            if s1 is None or s1 < e0 - 3 or s1 - e0 > MAXGAP or e1 <= e0: continue
            if a['no'] and b['no'] and a['no'] != b['no']: continue
            if s1 <= e0:
                both, d = co(a, b)
                ok = d < 3.5
            else:
                d = math.dist(a['q'][e0], b['q'][s1]); ok = d <= SPEED * (s1 - e0) + 3
            if ok and (best is None or d < best[0]): best = (d, a, b, e0)
    if best:
        _, a, b, e0 = best
        for i, v in enumerate(b['q']):
            if v and i > e0: a['q'][i] = v
        if not a['no']: a['no'] = b['no']
        tracks.remove(b); merged = True

def fill(q, maxgap):
    idx = [i for i, v in enumerate(q) if v]
    for i0, i1 in zip(idx, idx[1:]):
        if 1 < i1 - i0 <= maxgap + 1:
            for k in range(i0 + 1, i1):
                a = (k - i0) / (i1 - i0)
                q[k] = (q[i0][0] + (q[i1][0] - q[i0][0]) * a, q[i0][1] + (q[i1][1] - q[i0][1]) * a)
    return q

# 七人制：同一格同隊最多 7 人，超過時先隱藏出現時間最短的軌跡
for side in ('us', 'them'):
    ts = sorted([t for t in tracks if t['side'] == side], key=vis)
    for i in range(n):
        on = [t for t in ts if t['q'][i]]
        for t in on[:max(0, len(on) - 7)]: t['q'][i] = None
out = []
for t in tracks:
    q = fill(t['q'], int(1 / dt))
    if sum(1 for v in q if v) < int(1.4 / dt): continue
    no = t['no']
    if no == 'GK': no = gk if (t['side'] == 'us' and gk) else ''
    flat = []
    for v in q: flat += [round(v[0], 1), round(v[1], 1)] if v else [None, None]
    out.append({'side': t['side'], 'no': no, 'p': flat})

ball = pts(c.get('ball') or [])
for i in range(1, n - 1):
    a, b, d = ball[i - 1], ball[i], ball[i + 1]
    if a and b and d and math.dist(a, b) > 8 and math.dist(b, d) > 8 and math.dist(a, d) < 8: ball[i] = None
ball = fill(ball, 3)
bflat = []
for v in ball: bflat += [round(v[0], 1), round(v[1], 1)] if v else [None, None]

ys = [t['p'][i] for t in out for i in range(1, len(t['p']), 2) if t['p'][i] is not None]
ys.sort()
y0 = max(-4.5, min(32, math.floor(ys[len(ys) // 20] - 6))) if ys else -4.5
clip = {k: c[k] for k in ('label', 'half', 'start', 'dt', 'marks', 'url') if k in c}
clip.update(crop=[y0, 104] if y0 > 0 else None, tracks=out, ball=bflat)
clip['source'] = '影片自動追蹤 · 球的位置可能有誤'
if isinstance(c.get('crop'), list) and len(c['crop']) == 2: clip['crop'] = c['crop']
if 'url' in opt: clip['url'] = opt['url']
if 'us' in opt or 'them' in opt: clip['teams'] = {'us': opt.get('us', ''), 'them': opt.get('them', '')}
if clip['crop'] is None: del clip['crop']

if target.startswith('goal:'):
    mn = int(target[5:])
    e = next(e for e in m['events'] if e['type'] == 'goal' and e['side'] == 'them' and e['min'] == mn)
    e['clip'] = clip
else:
    key = 'review' if target == 'review' else 'preview'
    box = m.setdefault(key, {})
    lst = box.setdefault('clips', [])
    lst[:] = [x for x in lst if x.get('label') != clip['label']] + [clip]
txt = json.dumps(ms, ensure_ascii=False, indent=2)
txt = re.sub(r'\[\s*((?:-?\d+(?:\.\d+)?|null)(?:\s*,\s*(?:-?\d+(?:\.\d+)?|null))*)\s*\]', lambda mm: '[' + re.sub(r'\s+', '', mm.group(1)) + ']', txt)
open(os.path.join(ROOT, 'data/matches.json'), 'w').write(txt + '\n')
print(f"{src}: {len(c['tracks'])} → {len(out)} 條軌跡（us {sum(t['side']=='us' for t in out)} / them {sum(t['side']=='them' for t in out)}），crop {clip.get('crop')}")
