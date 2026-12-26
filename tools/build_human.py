#!/usr/bin/env python3
"""Bakes the game's human bodies into js/data/human.js.

Source data: the MakeHuman / MPFB2 base mesh, morph targets and game rig, released as CC0.
Get it once with:   pip download anny --no-deps && unzip anny-*.whl -d anny_x
Then run:           python3 tools/build_human.py anny_x/anny/data/mpfb2
Needs numpy and Pillow. Each entry of RECIPES is one body: change the numbers to resculpt someone.
"""
import base64, gzip, io, json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'js', 'data', 'human.js')
SCALE = 0.122  # decimetres -> game units (a hero is about 2.15 units tall)

# muscle / weight / height: 0..1 (0.5 = average); age 0 = young, 1 = old; race: caucasian, asian, african
# face: morph targets by name ('head/head-square': 0.6). '*' stands for both sides (l- and r-).
F = lambda **k: {a.replace('__', '/').replace('_', '-'): v for a, v in k.items()}
RECIPES = {
  'terry': dict(sex=1, muscle=0.86, weight=0.52, height=0.62, prop=1, race=(1, 0, 0), t={'head/head-rectangular': .5, 'chin/chin-width-incr': .4, 'chin/chin-prominent-incr': .35, 'cheek/*-cheek-bones-incr': .5, 'eyebrows/eyebrows-trans-down': .5, 'nose/nose-scale-depth-incr': .25, 'nose/nose-hump-incr': .25, 'torso/torso-vshape-incr': .5, 'eyes/*-eye-height2-decr': .25}),
  'ryu': dict(sex=1, muscle=0.95, weight=0.5, height=0.66, prop=1, race=(.45, .55, 0), t={'head/head-square': .55, 'chin/chin-width-incr': .5, 'chin/chin-prominent-incr': .3, 'eyebrows/eyebrows-trans-down': .8, 'eyebrows/eyebrows-angle-down': .4, 'cheek/*-cheek-bones-incr': .5, 'torso/torso-vshape-incr': .6, 'nose/nose-width2-incr': .3, 'mouth/mouth-scale-horiz-incr': .2}),
  'barret': dict(sex=1, muscle=1.0, weight=0.72, height=0.8, prop=1, race=(.55, 0, .45), t={'head/head-square': .8, 'chin/chin-width-incr': .7, 'chin/chin-prominent-incr': .4, 'neck/neck-scale-horiz-incr': .8, 'neck/neck-scale-depth-incr': .5, 'eyebrows/eyebrows-trans-down': .8, 'nose/nose-width3-incr': .5, 'torso/torso-vshape-incr': .6, 'arms/*-upperarm-shoulder-muscle-incr': .8, 'arms/*-upperarm-muscle-incr': .5}),
  'sephiroth': dict(sex=1, muscle=0.78, weight=0.42, height=0.82, prop=1, race=(.8, .2, 0), t={'head/head-invertedtriangular': .5, 'head/head-scale-vert-incr': .25, 'chin/chin-prominent-incr': .25, 'cheek/*-cheek-bones-incr': .8, 'cheek/*-cheek-volume-decr': .5, 'eyebrows/eyebrows-trans-down': .4, 'eyebrows/eyebrows-angle-up': .4, 'eyes/*-eye-corner2-up': .7, 'eyes/*-eye-height2-decr': .3, 'nose/nose-scale-horiz-decr': .35, 'nose/nose-point-up': .2, 'torso/torso-vshape-incr': .5}),
  'rufus': dict(sex=1, muscle=0.62, weight=0.55, height=0.62, prop=.8, race=(1, 0, 0), t={'head/head-oval': .5, 'chin/chin-prominent-incr': .4, 'nose/nose-hump-incr': .5, 'nose/nose-scale-vert-incr': .3, 'cheek/*-cheek-bones-incr': .3, 'mouth/mouth-scale-horiz-incr': .3}),
  'kyo': dict(sex=1, muscle=0.7, weight=0.42, height=0.58, prop=1, race=(.4, .6, 0), t={'head/head-triangular': -.4, 'head/head-oval': .5, 'chin/chin-height-incr': .2, 'eyebrows/eyebrows-angle-up': .4, 'eyebrows/eyebrows-trans-down': .3, 'eyes/*-eye-corner2-up': .4, 'cheek/*-cheek-volume-decr': .4, 'nose/nose-scale-horiz-decr': .2}),
  'stranger': dict(sex=1, muscle=0.6, weight=0.38, height=0.7, prop=.8, race=(1, 0, 0), age=.35, t={'head/head-invertedtriangular': .7, 'cheek/*-cheek-volume-decr': .9, 'cheek/*-cheek-bones-incr': .9, 'nose/nose-hump-incr': .7, 'nose/nose-scale-depth-incr': .5, 'eyebrows/eyebrows-trans-down': .9, 'eyes/*-eye-push1-in': .6}),
  'viper': dict(sex=1, muscle=0.84, weight=0.45, height=0.66, prop=1, race=(.6, .4, 0), t={'head/head-diamond': .7, 'cheek/*-cheek-bones-incr': .9, 'cheek/*-cheek-volume-decr': .5, 'eyebrows/eyebrows-angle-up': .7, 'eyebrows/eyebrows-trans-down': .6, 'eyes/*-eye-corner2-up': .8, 'eyes/*-eye-height2-decr': .4, 'chin/chin-prominent-incr': .4}),
  'cartographer': dict(sex=1, muscle=0.6, weight=0.62, height=0.6, prop=.7, race=(1, 0, 0), age=.3, t={'head/head-round': .3, 'nose/nose-scale-horiz-incr': .4, 'nose/nose-hump-incr': .5, 'nose/nose-scale-depth-incr': .4, 'chin/chin-width-incr': .3, 'eyebrows/eyebrows-trans-down': .5}),
  'aeris': dict(sex=0, muscle=0.5, weight=0.42, height=0.52, prop=1, race=(.85, .15, 0), t={'head/head-oval': .6, 'eyes/*-eye-scale-incr': .4, 'nose/nose-scale-horiz-decr': .3, 'nose/nose-point-up': .3, 'chin/chin-triangle': .3, 'mouth/mouth-lowerlip-volume-incr': .3, 'mouth/mouth-upperlip-volume-incr': .25, 'cheek/*-cheek-bones-incr': .3}),
  'oldman': dict(sex=1, muscle=0.5, weight=0.58, height=0.5, prop=.6, race=(1, 0, 0), age=.7, t={'head/head-age-incr': .5, 'nose/nose-scale-vert-incr': .3, 'chin/chin-prominent-incr': .2}),
  'man': dict(sex=1, muscle=0.66, weight=0.55, height=0.55, prop=.8, race=(.8, .1, .1), t={'head/head-oval': .3, 'nose/nose-hump-incr': .2, 'chin/chin-width-incr': .2}),
  'woman': dict(sex=0, muscle=0.5, weight=0.5, height=0.5, prop=.8, race=(.8, .1, .1), t={'head/head-oval': .4, 'mouth/mouth-lowerlip-volume-incr': .15}),
}
# facial expressions: name -> {target: weight}
E = 'expression/units/caucasian/'
MORPHS = {
  'blink': {E + 'eye-left-closure': 1, E + 'eye-right-closure': 1},
  'open': {E + 'mouth-open': 1},
  'smile': {E + 'mouth-corner-puller': 1, E + 'eye-left-slit': .25, E + 'eye-right-slit': .25},
  'angry': {E + 'eyebrows-left-down': 1, E + 'eyebrows-right-down': 1, E + 'nose-compression': .6, E + 'mouth-compression': .4, E + 'eye-left-slit': .3, E + 'eye-right-slit': .3},
}

# ---------------------------------------------------------------- source mesh
V, T, faces, grp = [], [], [], None
joint_groups = {}
for line in open(os.path.join(SRC, '3dobjs/base.obj')):
  p = line.split()
  if not p: continue
  if p[0] == 'v': V.append([float(x) for x in p[1:4]])
  elif p[0] == 'vt': T.append([float(x) for x in p[1:3]])
  elif p[0] == 'g': grp = p[1]
  elif p[0] == 'f':
    f = [tuple(int(y) - 1 for y in x.split('/')[:2]) for x in p[1:]]
    faces.append((grp, f)); joint_groups.setdefault(grp, set()).update(a for a, _ in f)
V = np.array(V); T = np.array(T); NV = len(V)

def target(name):
  d = np.zeros((NV, 3)); path = os.path.join(SRC, 'targets', name + '.target.gz')
  for line in gzip.open(path, 'rt'):
    p = line.split()
    if len(p) == 4 and p[0].isdigit(): d[int(p[0])] = [float(x) for x in p[1:]]
  return d
_cache = {}
def tg(name):
  if name not in _cache: _cache[name] = target(name)
  return _cache[name]

def lerp3(v):  # weights for min / average / max
  return {'min': max(0, 1 - 2 * v), 'average': 1 - abs(2 * v - 1), 'max': max(0, 2 * v - 1)}
def sculpt(r):
  P = V.copy(); sex = 'male' if r['sex'] else 'female'; age = r.get('age', 0)
  for ag, wa in (('young', 1 - age), ('old', age)):
    if not wa: continue
    for race, w in zip(('caucasian', 'asian', 'african'), r['race']):
      if w: P += tg(f'macrodetails/{race}-{sex}-{ag}') * w * wa
    for mu, wm in lerp3(r['muscle']).items():
      for we, ww in lerp3(r['weight']).items():
        k = wm * ww * wa
        if not k: continue
        P += tg(f'macrodetails/universal-{sex}-{ag}-{mu}muscle-{we}weight') * k
        h = r['height']; hn = 'maxheight' if h > .5 else 'minheight'
        if h != .5: P += tg(f'macrodetails/height/{sex}-{ag}-{mu}muscle-{we}weight-{hn}') * abs(h - .5) * 2 * k * .5
        P += tg(f'macrodetails/proportions/{sex}-{ag}-{mu}muscle-{we}weight-idealproportions') * r['prop'] * k * .7
  for name, w in r['t'].items():
    for n in ([name.replace('*', s) for s in 'lr'] if '*' in name else [name]): P += tg(n) * w
  return P

# ---------------------------------------------------------------- topology: body, lashes, teeth
rng = lambda a, b: range(a, b + 1)
keep_groups = {'body': 0, 'helper-l-eyelashes-1': 1, 'helper-l-eyelashes-2': 1, 'helper-r-eyelashes-1': 1, 'helper-r-eyelashes-2': 1,
               'helper-upper-teeth': 2, 'helper-lower-teeth': 2}
used = sorted({a for g, f in faces if g in keep_groups for a, _ in f}); remap = {a: i for i, a in enumerate(used)}; used = np.array(used)
rverts, rmap, tris = [], {}, {0: [], 1: [], 2: []}
def rv(a, t):
  k = (a, t)
  if k not in rmap: rmap[k] = len(rverts); rverts.append((remap[a], T[t][0], T[t][1]))
  return rmap[k]
for g, f in faces:
  if g not in keep_groups: continue
  ids = [rv(a, t) for a, t in f]
  for i in range(1, len(ids) - 1): tris[keep_groups[g]] += [ids[0], ids[i], ids[i + 1]]
print('source verts', len(used), 'render verts', len(rverts), 'tris', {k: len(v) // 3 for k, v in tris.items()})

# ---------------------------------------------------------------- rig
rig = json.load(open(os.path.join(SRC, 'rigs/standard/rig.game_engine.json')))
names = []
def order(n):
  names.append(n)
  for k in rig:
    if rig[k].get('parent') == n: order(k)
order(next(k for k in rig if not rig[k].get('parent')))
parents = [names.index(rig[n]['parent']) if rig[n].get('parent') else -1 for n in names]
wj = json.load(open(os.path.join(SRC, 'rigs/standard/weights.game_engine.json')))['weights']
W = np.zeros((NV, len(names)))
for n, l in wj.items():
  for vi, w in l: W[vi, names.index(n)] += w
W = W[used]
for lo, hi in ((14742, 15127),):  # lashes and teeth follow the head
  m = (used >= lo) & (used <= hi); W[m] = 0; W[m, names.index('head')] = 1
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
top = np.argsort(-W, 1)[:, :4]; tw = np.take_along_axis(W, top, 1); tw /= tw.sum(1, keepdims=True)
twb = np.round(tw * 255).astype(int); twb[:, 0] += 255 - twb.sum(1)
def joints(P):
  out = []
  for n in names:
    out.append(P[sorted(joint_groups[rig[n]['head']['cube_name']])].mean(0) if rig[n]['head'].get('cube_name') else P[used].mean(0))
  return np.array(out)

# ---------------------------------------------------------------- face space (from the neutral base mesh)
ref = sculpt(RECIPES['man']); refu = ref[used]
eyeL = ref[sorted(joint_groups['joint-l-eye'])].mean(0)
headz = 0.35; ang = np.arctan2(refu[:, 0], refu[:, 2] - headz)
FY0, FY1 = eyeL[1] - 1.45, eyeL[1] + 1.25  # vertical span of the face map (dm)
fu = 0.5 + ang / np.pi; fv = (refu[:, 1] - FY0) / (FY1 - FY0)
# ---------------------------------------------------------------- per-vertex masks: ao, beard, scalp, flush
def normals(P):
  n = np.zeros_like(P); idx = np.array([r[0] for r in rverts])[np.array(tris[0])].reshape(-1, 3)
  fn = np.cross(P[idx[:, 1]] - P[idx[:, 0]], P[idx[:, 2]] - P[idx[:, 0]])
  for k in range(3): np.add.at(n, idx[:, k], fn)
  return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), idx
N, tidx = normals(refu)
def bake_ao(P, N, idx, dirs=140, res=420):
  r = np.random.default_rng(1); acc = np.zeros(len(P)); tot = np.zeros(len(P)); c = P.mean(0); ext = np.abs(P - c).max() * 1.1
  bc = r.random((14, 3)); bc /= bc.sum(1, keepdims=True)
  samp = np.concatenate([(P[idx] * b[None, :, None]).sum(1) for b in bc] + [P])
  for i in range(dirs):
    z = 1 - (2 * i + 1) / dirs; a = i * 2.39996; s = np.sqrt(1 - z * z); d = np.array([s * np.cos(a), z, s * np.sin(a)])
    u = np.cross(d, [0, 1, 0] if abs(d[1]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u)
    q = lambda X: (np.clip(((X - c) @ u / ext * .5 + .5) * res, 0, res - 1).astype(int), np.clip(((X - c) @ v / ext * .5 + .5) * res, 0, res - 1).astype(int))
    zb = np.full((res, res), -1e9); xs, ys = q(samp); np.maximum.at(zb, (ys, xs), samp @ d)
    xs, ys = q(P + N * .03); vis = (P + N * .03) @ d > zb[ys, xs] - .06
    w = np.maximum(0, N @ d) * (0.75 + 0.25 * d[1]); acc += vis * w; tot += w
  return acc / np.maximum(tot, 1e-6)
ao = bake_ao(refu, N, tidx); ao = np.clip((ao - .25) / .7, 0, 1)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
az = np.abs(ang) * 180 / np.pi; ey = refu[:, 1] - eyeL[1]
hj = joints(ref); headY = hj[names.index('head')][1]
# hairline: height above the eyes by azimuth (front of the forehead, temples, sideburn, behind the ear, nape)
line = np.interp(az, [0, 25, 42, 55, 66, 80, 92, 108, 180], [.72, .70, .62, .35, -.05, -.25, .25, -.55, -.85])
isHead = W[:, names.index('head')] + W[:, names.index('neck_01')]
scalp = sm(-.07, .1, ey - line) * (isHead > .5)
by = np.interp(az, [0, 20, 40, 62, 75], [-.72, -.70, -.62, -.4, 0.0]); beard = sm(.12, -.1, ey - by) * sm(-1.75, -1.25, ey) * sm(86, 70, az) * (isHead > .5)
beard = np.maximum(beard, sm(.05, 0, np.abs(ey + .66)) * sm(22, 14, az) * (isHead > .5))
nose = np.exp(-((ey + .42) / .22) ** 2) * np.exp(-(az / 10) ** 2); cheek = np.exp(-((ey + .38) / .25) ** 2) * np.exp(-((az - 38) / 15) ** 2)
ears = np.exp(-((az - 95) / 12) ** 2) * np.exp(-((ey + .15) / .35) ** 2) * sm(.6, .75, np.abs(refu[:, 0]))
hands = W[:, [i for i, n in enumerate(names) if any(k in n for k in ('_02_', '_03_', 'index_01', 'middle_01', 'ring_01', 'pinky_01')) and 'spine' not in n]].sum(1)
flush = np.clip(nose * .8 + cheek * .55 + ears * .8 + hands * .4, 0, 1)
masks = np.round(np.stack([ao, beard, scalp, flush], 1) * 255).astype(np.uint8)

# ---------------------------------------------------------------- lips and brows, painted in face space
S = 1024
def raster(vals, blur=0):  # per-vertex value -> face-space image
  im = Image.new('L', (S * 2, S * 2), 0); d = ImageDraw.Draw(im); px = np.stack([fu * S * 2, (1 - fv) * S * 2], 1)
  fz = refu[tidx][:, :, 2].mean(1)
  for k in np.argsort(fz):
    a = tidx[k]
    if (N[a][:, 2] < -.5).all(): continue
    d.polygon([tuple(px[i]) for i in a], fill=int(255 * np.clip(vals[a].mean(), 0, 1)))
  im = im.resize((S, S), Image.BOX); return np.asarray(im.filter(ImageFilter.GaussianBlur(blur)) if blur else im) / 255.
lipmask = np.asarray(Image.open(os.path.join(SRC, 'textures/mpfb_lips.jpg'))) / 255.
uvv = np.zeros((len(used), 2)); 
for a, u, v in rverts: uvv[a] = (u, v)
lipv = lipmask[np.clip(((1 - uvv[:, 1]) * 2048).astype(int), 0, 2047), np.clip((uvv[:, 0] * 2048).astype(int), 0, 2047)]
lips = np.clip(raster(lipv, 2.2) * 1.15, 0, 1)
# eyebrows: hair strokes along the brow ridge
def brow(thick, dens, seed, arch):
  im = Image.new('L', (S * 2, S * 2), 0); d = ImageDraw.Draw(im); q = np.random.default_rng(seed)
  x0, x1 = 0.5 + 0.052, 0.5 + 0.215; ybase = (eyeL[1] + .205 - FY0) / (FY1 - FY0)
  for side in (-1, 1):
    for _ in range(dens):
      t = q.random(); x = x0 + (x1 - x0) * t; wd = thick * (0.75 + .5 * min(1, t * 4)) * (1 - max(0, t - .5) * 1.7)
      yy = ybase + arch * np.sin(min(1, t * 1.25) * np.pi * .62) - .012 * t * t + (q.random() - .5) * wd * 2
      a = (1.15 - t * 1.35) + (q.random() - .5) * .5 + (.5 if yy < ybase else -.1); l = .017 * (.7 + q.random() * .6)
      p0 = (x, yy); p1 = (x + np.cos(a) * l * .8, yy + np.sin(a) * l * .55)
      cx = lambda p: (((p[0] - .5) * side + .5) * S * 2, (1 - p[1]) * S * 2)
      d.line([cx(p0), cx(p1)], fill=int(130 + q.random() * 125), width=int(2 + q.random() * 2))
  im = im.filter(ImageFilter.GaussianBlur(1.1)).resize((S, S), Image.BOX); a = np.asarray(im) / 255.
  soft = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(4))) / 255.
  return np.clip(a * .85 + soft * .55, 0, 1)
browM = brow(.0165, 1500, 1, .012); browF = brow(.0078, 800, 2, .02)
def jpg(chs, q):
  im = Image.fromarray(np.stack([np.clip(c * 255, 0, 255).astype(np.uint8) for c in chs], -1)); b = io.BytesIO(); im.save(b, 'JPEG', quality=q, subsampling=0)
  if os.environ.get('DEBUG'): im.save(os.path.join(os.environ['DEBUG'], f'face{q}.png'))
  return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()

# ---------------------------------------------------------------- write
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
out = dict(bones=names, parents=parents, nv=len(used), src=b64(np.array([v[0] for v in rverts], np.uint16)),
  uv=b64(np.round(np.array([v[1:] for v in rverts]) * 65535).astype(np.uint16)), fuv=b64(np.round(np.clip(np.stack([fu, fv], 1), 0, 1) * 65535).astype(np.uint16)),
  tri=[b64(np.array(tris[k], np.uint16)) for k in (0, 1, 2)], skin=b64(top.astype(np.uint8)), weight=b64(twb.astype(np.uint8)), mask=b64(masks),
  map=jpg((lips, browM, browF), 84), bodies={}, morphs={})
for k, r_ in RECIPES.items():
  P = sculpt(r_); Pu = P[used]; g = Pu[:, 1].min(); off = np.array([0, g, 0]); q = (Pu - off) * SCALE
  J = (joints(P) - off) * SCALE; eyes = []
  for s in 'lr':
    ev = P[sorted(joint_groups[f'helper-{s}-eye'])]; c = (ev.max(0) + ev.min(0)) / 2; eyes += [*((c - off) * SCALE), (ev[:, 0].max() - ev[:, 0].min()) / 2 * SCALE]
  lim = np.abs(q).max()
  out['bodies'][k] = dict(lim=round(float(lim), 5), h=round(float(q[:, 1].max()), 4), p=b64(np.round(q / lim * 32767).astype(np.int16)), j=[round(float(x), 4) for x in J.ravel()], eyes=[round(float(x), 4) for x in eyes], female=not r_['sex'])
  print(k, 'height', round(float(q[:, 1].max()), 3))
for k, d in MORPHS.items():
  D = sum(tg(n) * w for n, w in d.items())[used] * SCALE; m = np.linalg.norm(D, axis=1) > 2e-4; ids = np.nonzero(m)[0]; lim = np.abs(D).max()
  out['morphs'][k] = dict(lim=round(float(lim), 6), i=b64(ids.astype(np.uint16)), d=b64(np.round(D[ids] / lim * 32767).astype(np.int16)))
with open(OUT, 'w') as f:
  f.write('// Generated by tools/build_human.py from the CC0 MakeHuman / MPFB2 base mesh, morph targets and rig. Do not edit by hand.\nwindow.HUMAN_DATA = ')
  json.dump(out, f, separators=(',', ':')); f.write(';\n')
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
