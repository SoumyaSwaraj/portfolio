"""Hair as strand cards: follicles on the scalp, combed by a direction field, laid over the skull."""
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree
import geom as g, preview, rig
from skin import HAIRLINE

C = np.array([0, 16.25, .38])  # centre of the skull on the neutral head
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def scalp(S, n, seed, inset=0.0, keep=None):
    """Evenly spread follicles above the hairline."""
    t = preview.tris(S.q); v = S.v; c = v[t].mean(1); ok = (c[:, 1] > 15.2) & (c[:, 1] < 17.4); t = t[ok]; f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); A = np.linalg.norm(f, axis=1); rng = np.random.default_rng(seed)
    k = rng.choice(len(t), 60000, p=A / A.sum()); r = rng.random((60000, 2)); r = np.where(r.sum(1, keepdims=True) > 1, 1 - r, r); p = v[t[k, 0]] * (1 - r.sum(1))[:, None] + v[t[k, 1]] * r[:, :1] + v[t[k, 2]] * r[:, 1:]; nr = unit(f[k])
    phi = np.degrees(np.arctan2(np.abs(p[:, 0]), p[:, 2] - .35)); line = np.interp(phi, HAIRLINE[:, 0], HAIRLINE[:, 1]); m = (p[:, 1] > line + inset) & (np.abs(p[:, 0]) < .80)
    if keep is not None: m &= keep(p, phi)
    p, nr, phi = p[m], nr[m], phi[m]; pick = [0]; d = np.full(len(p), 9.)
    for _ in range(min(n, len(p)) - 1): d = np.minimum(d, np.linalg.norm(p - p[pick[-1]], axis=1)); pick.append(int(d.argmax()))
    return p[pick], unit(unit(p[pick] - C) * .6 + nr[pick] * .4), phi[pick], rng


def grow(S, p, n, direction, length, segs=5, lift=.5, gravity=.0, clear=.05, curl=0., rng=None, stiff=.35, body=False):
    """Trace each strand; `direction(p, n, t)` is the comb field, `lift` the angle off the scalp at the root."""
    col = getattr(S, "_hull", None)
    if col is None or body: m = np.ones(13380, bool) if body else S.v[:, 1] > 14.6; t = preview.tris(S.q); col = g.Collider(S.v, g.normals(S.v, t), m[None]); S._hull = col if not body else getattr(S, "_hull", None)
    length, lift, clear = (np.broadcast_to(a, len(p)).astype(float) for a in (length, lift, clear)); pts = [p - n * .03]; d = unit(direction(p, n, 0.) * (1 - lift)[:, None] + n * lift[:, None]); x = p.copy(); phase = rng.random(len(p)) * 6.28; amp = rng.uniform(.6, 1.3, len(p))
    for k in range(segs):
        t = (k + 1) / segs; step = (length / segs)[:, None]; x = x + d * step; y, pl = col.plane(x); h = ((x - pl) * y).sum(1); near = np.linalg.norm(x - pl, axis=1) < 1.2; x = x + y * np.where(near, np.maximum(clear * (.35 + .65 * t) - h, 0), 0)[:, None]
        want = unit(direction(x, y, t)); want = want - y * np.where(h < .25, (want * y).sum(1), 0)[:, None]; d = unit(d * stiff + unit(want) * (1 - stiff) + np.array([0, -1., 0]) * gravity * t)
        if curl: s = unit(np.cross(d, y)); d = unit(d + (s * np.cos(phase + t * 6.28 * 1.5 * amp)[:, None] + y * np.sin(phase + t * 6.28 * 1.5 * amp)[:, None]) * curl)
        pts.append(x.copy())
    return np.stack(pts, 1)


def cards(pts, width, rng, col=(0, 8), ao=(.45, 1.0), taper=.35, twist=.25, soft=.65, vtop=1.0):
    """Ribbon per strand."""
    n, k = pts.shape[:2]; T = unit(np.gradient(pts, axis=1)); out = unit(pts - C - [0, -.2, 0]); W = unit(np.cross(T, out)); W = unit(W + out * rng.uniform(-twist, twist, (n, 1, 1))); t = np.linspace(0, 1, k); w = np.broadcast_to(width, n)[:, None, None] * (1 - taper * t ** 2)[None, :, None] * .5
    N = unit(np.cross(W, T)); N = unit(N * np.sign((N * out).sum(-1, keepdims=True)) * (1 - soft) + out * soft); v = np.stack([pts - W * w, pts + W * w], 2); c = rng.integers(*col, n); u = np.stack([c + .04, c + .96], 1) / 10; flip = rng.random(n) < .5; u[flip] = u[flip][:, ::-1]
    uv = np.stack([np.broadcast_to(u[:, None, :], (n, k, 2)), np.broadcast_to((1 - t * vtop)[None, :, None], (n, k, 2))], -1); i = np.arange(n)[:, None] * k * 2 + np.arange(k - 1) * 2; q = np.stack([i, i + 1, i + 3, i + 2], -1).reshape(-1, 4)
    depth = ss(.0, .5, np.linalg.norm(pts - C, axis=-1) - .95); a = np.clip(ao[0] + (ao[1] - ao[0]) * (t[None] ** .7 * .6 + depth * .4), 0, 1)
    return dict(v=v.reshape(-1, 3), n=np.repeat(N, 2, 1).reshape(-1, 3), uv=uv.reshape(-1, 2), t=np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]), ao=np.repeat(a, 2, 1).ravel(), along=np.broadcast_to(np.repeat(t, 2), (n, k * 2)).ravel(), rnd=np.repeat(rng.random(n), k * 2))


def merge(cs):
    o, out = 0, {k: [] for k in cs[0]}
    for c in cs:
        for k in c: out[k].append(c[k] + o if k == "t" else c[k])
        o += len(c["v"])
    return {k: np.concatenate(v) for k, v in out.items()}


# Comb fields -----------------------------------------------------------------
tangent = lambda d, n: unit(d - n * (d * n).sum(-1, keepdims=True))
def field(front, side, back, part=None):
    """Blend of three directions by position on the head; x is mirrored unless a parting is given."""
    def f(p, n, t):
        sx = np.sign(p[:, :1] - (part or 0)); az = np.degrees(np.arctan2(np.abs(p[:, 0]), p[:, 2] - .35)); up = ss(16.75, 17.05, p[:, 1]); wf = ss(75, 35, az); wb = ss(95, 140, az); ws = 1 - np.maximum(wf, wb); ws = ws * (1 - up * .5); mk = lambda d: np.concatenate([sx * d[0], np.full((len(p), 1), d[1]), np.full((len(p), 1), d[2])], 1)
        return mk(front) * wf[:, None] + mk(side) * ws[:, None] + mk(back) * wb[:, None]
    return f


def sides(S, n, seed, length=.16, width=.17, top=16.9):
    p, nr, phi, rng = scalp(S, n, seed, .02, keep=lambda p, a: (p[:, 1] < top) & (a > 52)); f = field((0, -.3, -.4), (0, -1, -.45), (0, -1, 0)); L = length * (.5 + .7 * ss(15.9, 16.8, p[:, 1])); return cards(grow(S, p, nr, f, L, 2, .12, clear=.035, rng=rng), width, rng, ao=(.6, .95), taper=0, twist=.05)


def quiff(S, k):
    """Short sides, longer top brushed up and back off the forehead."""
    top = lambda p, a: (p[:, 1] > 16.62) & (np.abs(p[:, 0]) < .68); p, n, phi, rng = scalp(S, int(330 * k), 5, .0, keep=top); fr = ss(.2, 1.15, p[:, 2]); f = lambda q, m, t: np.concatenate([q[:, :1] * .25 + .18, .85 - t * 1.35 + 0 * q[:, 1:2], -.75 - .7 * t + 0 * q[:, 1:2]], 1); L = (.42 + .55 * fr) * rng.uniform(.75, 1.15, len(p))
    a = cards(grow(S, p, n, f, L, 5, .30 + .42 * fr, clear=.10 + .22 * fr, curl=.10, rng=rng), .20 / k ** .5, rng, ao=(.35, 1)); edge = lambda p, a: (a < 60) & (p[:, 1] < 17.05); p, n, phi, rng = scalp(S, int(90 * k), 6, -.01, keep=edge); L = rng.uniform(.6, .95, len(p)); b = cards(grow(S, p, n, f, L, 5, .62, clear=.30, curl=.12, rng=rng), .15 / k ** .5, rng, ao=(.5, 1)); return [a, b, sides(S, int(230 * k), 7, .17, .19 / k ** .5)]


def crop(S, k):
    """Neat side parting."""
    p, n, phi, rng = scalp(S, int(330 * k), 15, .0, keep=lambda p, a: p[:, 1] > 16.55); f = lambda q, m, t: np.concatenate([np.where(q[:, :1] > .28, .9, -1.0), -.12 - .6 * t + 0 * q[:, :1], .28 - .5 * t + 0 * q[:, :1]], 1); L = rng.uniform(.4, .68, len(p)) * (1 - .3 * (np.abs(p[:, 0]) > .5)); return [cards(grow(S, p, n, f, L, 4, .26, clear=.14, curl=.06, rng=rng), .20 / k ** .5, rng, ao=(.4, 1)), sides(S, int(240 * k), 17, .22, .2 / k ** .5)]


def swept(S, k):
    """Thinning grey hair combed back, high at the temples."""
    p, n, phi, rng = scalp(S, int(300 * k), 25, .07, keep=lambda p, a: (p[:, 1] > 16.55)); f = lambda q, m, t: np.concatenate([q[:, :1] * .3, -.1 - .3 * t + 0 * q[:, :1], -1 + 0 * q[:, :1]], 1); return [cards(grow(S, p, n, f, rng.uniform(.35, .6, len(p)), 5, .16, gravity=.7, clear=.08, rng=rng), .2 / k ** .5, rng, ao=(.5, 1)), sides(S, int(250 * k), 27, .26, .2 / k ** .5, 16.8)]


def curls(S, k):
    """Full head of tight curls."""
    out = []
    for j, (cl, L) in enumerate(((.10, .36), (.24, .44))):
        p, n, phi, rng = scalp(S, int(230 * k), 35 + j, .02); f = lambda q, m, t: unit(q - C) * .8 + np.array([0, -.35, -.1]); h = 1 - .35 * ss(16.4, 15.6, p[:, 1]); out.append(cards(grow(S, p, n, f, L * h * rng.uniform(.8, 1.2, len(p)), 5, .7, clear=cl * h, curl=.55, rng=rng, stiff=.5), .26 / k ** .5, rng, col=(5, 8), ao=(.3, 1), twist=.8))
    return out


def long(S, k, L0=2.6, part=.18, seed=45, layers=((.05, .8), (.12, .9), (.22, 1.)), wave=.05):
    """Shoulder-length hair falling from a parting."""
    out = []
    for j, (cl, s) in enumerate(layers):
        p, n, phi, rng = scalp(S, int(125 * k), seed + j, .0 if j else -.01)
        def f(q, m, t): sx = np.where(q[:, :1] > part, 1., -1.); up = ss(16.6, 17.0, q[:, 1])[:, None]; fr = ss(.7, 1.2, q[:, 2])[:, None]; return np.concatenate([sx * (.75 * up + .22 * fr), -1 + .55 * up, -.28 - .25 * fr - .1 * up], 1)
        L = (L0 - (17.2 - p[:, 1]) * .8) * s * rng.uniform(.88, 1.06, len(p)); out.append(cards(grow(S, p, n, f, L, 9, .12, gravity=.5, clear=cl, curl=wave, rng=rng, body=True), .30 / k ** .5, rng, ao=(.35, 1), taper=.5, twist=.12))
    return out


def bob(S, k): return long(S, k, 1.75, -.15, 55, ((.06, .85), (.14, 1.), (.24, 1.)), .07)


def tied(S, k, knot, tail=0.):
    """Hair drawn back to a knot, with an optional tail."""
    out = []; K = np.array(knot)
    for j, cl in enumerate((.04, .09)):
        p, n, phi, rng = scalp(S, int(190 * k), 65 + j, -.005 if j else .02); f = lambda q, m, t: unit(K - q) + np.array([0, .10, 0]) * (1 - t); L = np.linalg.norm(p - K, axis=1) * 1.10; out.append(cards(grow(S, p, n, f, L, 6, .05, clear=cl, rng=rng, stiff=.2), .22 / k ** .5, rng, ao=(.5, .95), taper=.5, twist=.05, vtop=.8))
    rng = np.random.default_rng(9); m = int((60 if tail else 90) * k); a = rng.random(m) * 6.28; r = unit(rng.normal(size=(m, 3)))
    if tail:
        s = np.linspace(0, 1, 8)[None, :, None]; o = rng.normal(size=(m, 1, 3)) * [.09, .05, .07]; L = tail * rng.uniform(.75, 1.05, (m, 1, 1)); pts = K + o * (1 + 1.6 * s * (1 - s * .6)) + np.array([0, .1, -.45]) * np.sqrt(s) * .75 + np.array([0, -1, .02]) * L * s ** 1.35; out.append(cards(pts, .22 / k ** .5, rng, ao=(.6, 1), taper=.6, twist=.5))
    else:
        s = np.linspace(0, 1, 6)[None, :, None]; e = unit(np.cross(r, rng.normal(size=(m, 3)))); R = rng.uniform(.24, .31, (m, 1, 1)); th = s * 2.4; pts = K + np.array([0, .03, -.16]) + (r[:, None] * np.cos(th) + e[:, None] * np.sin(th)) * R * [1, .95, .8]; c = cards(pts, .17 / k ** .5, rng, ao=(.65, 1), taper=.2, twist=.1); q = unit(c["v"] - K - [0, .03, -.16]); c["n"] = q; out.append(c)
    return out


def fringe(S, k): p, n, phi, rng = scalp(S, int(60 * k), 95, -.02, keep=lambda p, a: (a > 45) & (a < 80)); f = lambda q, m, t: np.concatenate([np.sign(q[:, :1]) * .2, -1 + 0 * q[:, :1], -.12 + 0 * q[:, :1]], 1); return cards(grow(S, p, n, f, rng.uniform(.5, 1.0, len(p)), 5, .3, clear=.05, curl=.15, rng=rng), .1, rng, ao=(.7, 1), taper=.7)


STYLES = dict(quiff=quiff, crop=crop, swept=swept, curls=curls, long=long, bob=bob, bun=lambda S, k: tied(S, k, (0, 16.75, -.78)) + [fringe(S, k)], tail=lambda S, k: tied(S, k, (0, 16.72, -.74), 1.9) + [fringe(S, k)], under=lambda S, k: [sides(S, int(200 * k), 7, .15, .19 / k ** .5, 16.5)])


def lashes(base, S):
    """The base mesh's lash strips, mapped to the lash column of the strand sheet."""
    full = S.full; out = []
    for s in "lr":
        for r in (1, 2):
            q0 = base.quads(f"helper-{s}-eyelashes-{r}"); u0 = base.quads(f"helper-{s}-eyelashes-{r}", True); q, keep = g.compact(q0); v = full[keep]; uv = np.zeros((len(v), 2)); uv[q.ravel()] = base.vt[u0].reshape(-1, 2); uv = (uv - uv.min(0)) / np.ptp(uv, axis=0); e = S.J[f"eye.{s.upper()}"]; r_ = np.linalg.norm(v - e, axis=1); r_ = (r_ - r_.min()) / np.ptp(r_); up = v[:, 1] > e[1]
            out.append(dict(v=v, n=unit(v - e), uv=np.stack([.805 + .19 * (uv[:, 0] if np.ptp(v[:, 0][uv[:, 0] > .9]) < .1 else uv[:, 1]), .98 - .96 * r_], 1), t=g.tris(q), ao=np.full(len(v), .5), along=r_, rnd=np.zeros(len(v))))
    return merge(out)


COVER = dict(cap=16.50, hat=16.62)


def under_hat(S, c, rim):
    """Press hair flat beneath a brim and drop the strands nobody can see."""
    v = c["v"]; tree = cKDTree(S.v); n = g.normals(S.v, preview.tris(S.q)); i = tree.query(v)[1]; k = ss(rim - .45, rim - .02, v[:, 1])[:, None]; c["v"] = v * (1 - k) + (S.v[i] + n[i] * .035) * k; t = c["t"]; t = t[(v[t][:, :, 1] < rim + .12).any(1)]; c["t"], keep = g.compact(t)
    for a in c:
        if a != "t": c[a] = c[a][keep]
    return c


def build(style, base, S):
    name, _, cover = style.partition("."); levels = [under_hat(S, merge(STYLES[name](S, k)), COVER[cover]) if cover else merge(STYLES[name](S, k)) for k in (.72, .28, .11)]; lash = lashes(base, S); n0 = len(levels[0]["v"]); levels[0] = merge([levels[0], lash]); W = rig.weight_matrix(base); out = merge(levels); lids = np.zeros(len(out["v"]), bool); lids[n0:n0 + len(lash["v"])] = True
    idx, o = [], 0
    for l in levels: idx.append(l["t"] + o); o += len(l["v"])
    w = np.zeros((len(out["v"]), len(rig.NAMES))); y = out["v"][:, 1]; loose = ss(15.75, 14.6, y) * .8 + ss(-.75, -1.1, out["v"][:, 2]) * .45 * (name == "tail"); loose = np.clip(loose, 0, .9); w[:, rig.INDEX["head"]] = 1 - loose; w[:, rig.INDEX["hair"]] = loose
    if lids.any(): tree = cKDTree(S.v); d, i = tree.query(out["v"][lids], k=6); q = 1 / (d + .003) ** 2; w[lids] = (W[i] * (q / q.sum(1, keepdims=True))[..., None]).sum(1)
    return dict(out, idx=idx, W=w, lids=lids)


def export(style, base, S, fit, pk, store, pos, nor, top4, cached, log):
    style = style or "under"
    H = cached("hair-" + style, lambda: build(style, base, S))
    if style not in store:
        i, w = top4(H["W"]); store[style] = dict(n=len(H["v"]), uv=pk.add(H["uv"] * 65535, np.uint16, True), bi=pk.add(i, np.uint8, True), bw=pk.add(w, np.uint8, True), aux=pk.add(np.stack([H["along"] * 255, H["rnd"] * 255, H["ao"] * 255, H["lids"] * 255], 1), np.uint8, True), idx=[pk.add(t.ravel(), np.uint16, True) for t in H["idx"]]); log("hair", style, [len(t) for t in H["idx"]], len(H["v"]))
    head = S.v[:, 1] > 14.7; tree = cKDTree(S.v[head]); D = (fit.body - S.v)[head]; d, i = tree.query(H["v"], k=20); w = np.exp(-(d / (d[:, :1] + .10)) ** 2); w /= w.sum(1, keepdims=True); v = H["v"] + (D[i] * w[..., None]).sum(1); return dict(style=style, pos=pos(v), nor=nor(H["n"]))


def sheet(size=1024):
    """Strand sheet: ten columns, eight of hair clumps and two of lashes. Panels: alpha, shade, unused."""
    q = 4; M = size * q; al = Image.new("L", (M, M), 0); sh = Image.new("L", (M, M), 128); da, ds = ImageDraw.Draw(al), ImageDraw.Draw(sh); rng = np.random.default_rng(4); cw = M / 10
    for c in range(8):
        n = [120, 105, 90, 74, 60, 95, 80, 64][c]; wave = 0 if c < 5 else .10
        for i in range(n):
            x0 = rng.uniform(.06, .94); end = rng.uniform(.62, 1.0) if c > 1 else rng.uniform(.85, 1); drift = rng.normal(0, .05) + (.5 - x0) * rng.uniform(0, .35); ph = rng.uniform(0, 6.28); k = np.linspace(0, end, 22); x = x0 + drift * k ** 1.5 + wave * np.sin(ph * .3 + k * 11) * (.3 + k); x = np.clip(x, .02, .98); tone = int(np.clip(rng.normal(128, 30), 40, 230)); w = rng.uniform(1.1, 2.6) * q * size / 1024
            for a, b in zip(range(21), range(1, 22)):
                r = (1 - (k[a] / end) ** 3 * .75) * w; L = [(c + x[a]) * cw, k[a] * M, (c + x[b]) * cw, k[b] * M + 1]; da.line(L, fill=255, width=max(1, round(r))); ds.line(L, fill=tone, width=max(1, round(r)) + 2)
    for i in range(46):
        x0 = .81 + .18 * (i + rng.uniform(0, .6)) / 46; ln = rng.uniform(.75, 1.); lean = (x0 - .9) * .5; k = np.linspace(0, ln, 14); x = x0 + lean * k ** 2 * .35
        for a in range(13): da.line([x[a] * M, k[a] * M, x[a + 1] * M, k[a + 1] * M], fill=255, width=max(1, round((1 - (k[a] / ln) ** 1.5) * 9 * q * size / 1024)))
    da.rectangle([.8 * M, 0, M, .05 * M], fill=255); f = lambda im: np.asarray(im.resize((size, size), Image.LANCZOS)); a, s = f(al), f(sh); return Image.fromarray(np.vstack([np.hstack([a, s]), np.hstack([a * 0, a * 0])]))
