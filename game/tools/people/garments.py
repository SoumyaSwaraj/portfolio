"""Clothes cut from the base mesh's suit and skirt helpers, then draped with a cloth solver."""
import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree
import geom as g, rig


class Fit:
    """One posed body with its limb landmarks. Everything is in decimetres, y up."""
    def __init__(self, base, verts):
        self.base = base; self.v, self.J = rig.relax(base, verts); self.W = rig.weight_matrix(base)
        q = base.quads("body"); self.skin = g.tris(q); self.body = self.v[:13380]
        self.crotch = self.v[base.quads("helper-tights")].reshape(-1, 3)
        x = self.body; mid = (np.abs(x[:, 0]) < .12) & (x[:, 1] > 6) & (x[:, 1] < 9); self.crotch = x[mid, 1].min()
        self.waist = self.J["spine04"][1]; self.neck = self.J["neck01"]; self.ankle = self.J["foot.L"][1]
        self.group = lambda names: self.W[:, [rig.INDEX[n] for n in names]].sum(1)
        self.arm = self.group([f"{b}{s}" for s in "LR" for b in ("arm", "armT", "fore", "foreT", "hand")])
        self.leg = self.group([f"{b}{s}" for s in "LR" for b in ("thigh", "thighT", "shin", "shinT", "foot", "toe")])
        self.side = np.where(self.v[:, 0] > 0, 0, 1); b = slice(0, 13380)
        near = lambda w, lo: np.array([w[b] < 1 - lo] + [(w[b] > lo) & (self.side[b] == s) for s in (0, 1)])
        A, L = near(self.arm, .02), near(self.leg, .02); foot = self.v[b, 1] < self.ankle - .5
        self.member = np.array([A[0] & (self.leg[b] < .97), A[1], A[2], L[1], L[2]])
        # Cloth rests on a slightly idealised torso, as it would over underclothes.
        c = self.body.copy(); m = np.where((c[:, 1] > self.crotch + 3.4) & (c[:, 1] < self.neck[1] - .9) & (c[:, 2] > .5) & (self.arm[b] < .3), 1., 0.); L = g.laplacian(self.skin, len(c)); m = L @ (L @ m)
        for _ in range(40): c = c + (m * .6)[:, None] * (L @ c - c)
        n = g.normals(c, self.skin); h = np.maximum(((self.body - c) * n).sum(1), 0); e = np.concatenate([self.skin[:, [0, 1]], self.skin[:, [1, 2]], self.skin[:, [2, 0]]])
        for _ in range(7): k = h.copy(); np.maximum.at(k, e[:, 0], h[e[:, 1]]); np.maximum.at(k, e[:, 1], h[e[:, 0]]); h = k
        for _ in range(12): h = L @ h
        self.dressed = c + n * h[:, None]  # a smooth envelope that never dips below the skin
        self.body_n = g.normals(self.body, self.skin); self.collider = g.Collider(self.dressed, g.normals(self.dressed, self.skin), self.member)

    def label(self, M, x):
        """0 torso, 1 and 2 arms, 3 and 4 legs."""
        a, l = (np.asarray(M @ w).ravel() for w in (self.arm, self.leg)); s = (x[:, 0] < 0).astype(int)
        return np.where(a > .5, 1 + s, np.where(l > .5, 3 + s, 0))

    def chain(self, s, kind):
        return [f"{b}.{s}" for b in (("upperarm01", "lowerarm01", "wrist") if kind == "arm" else ("upperleg01", "lowerleg01", "foot"))]

    def along(self, p, bones):
        """Distance fraction along a joint chain, 0 at the first joint and 1 per bone after it."""
        out = np.full(len(p), np.inf); best = np.full(len(p), np.inf)
        for i, (a, b) in enumerate(zip(bones, bones[1:])):
            A, B = self.J[a], self.J[b]; d = B - A; t = ((p - A) @ d) / (d @ d); lo = -9 if i == 0 else 0; hi = 9 if i == len(bones) - 2 else 1
            tc = np.clip(t, lo, hi); dist = np.linalg.norm(p - A - tc[:, None] * d, axis=1); m = dist < best; best[m] = dist[m]; out[m] = i + tc[m]
        return out


def suit(fit, region, level=2, helper="helper-tights"):
    """Subdivided piece of the suit helper where region(vertices, map) > 0, cut on the exact line."""
    q = fit.base.quads(helper); q, keep = g.compact(q); n = len(keep)
    M = sp.csr_matrix((np.ones(n), (np.arange(n), keep)), (n, len(fit.base.v)))
    for _ in range(level): q, S = g.subdivide(q, M.shape[0]); M = S @ M
    t = g.tris(q); f = region(np.asarray(M @ fit.v), M); t, M, _ = g.clip(t, f, M)
    return t, M


def tailor(fit, x, M, torso=None, arm=None, leg=None):
    """Inflate the suit to a tailored tube: each spec maps limb position to a target radius in decimetres."""
    a, l = (np.asarray(M @ w).ravel() for w in (fit.arm, fit.leg)); out = x.copy()
    def tube(w, t, axis, spec, keep=None):
        c = axis(t); r = np.linalg.norm(x - c, axis=1); m = w > .5; bins = np.linspace(t[m].min(), t[m].max(), 40)
        k = np.digitize(t, bins); mean = np.array([r[m & (k == i)].mean() if (m & (k == i)).any() else np.nan for i in range(42)])
        ok = np.isfinite(mean) & (np.arange(42) < (np.digitize(1.9, bins) if keep else 42)); mean = np.interp(np.arange(42), np.where(ok)[0], mean[ok]); mean = np.convolve(np.pad(mean, 2, "edge"), np.ones(5) / 5, "valid")
        f = np.maximum(spec(t) / np.interp(t, np.r_[bins, bins[-1] + .01], mean[1:]), 1.0)
        d = (x - c) * (f - 1)[:, None] * w[:, None]
        if keep: d[:, 0] = np.where((w > 0) & ((x[:, 0] + d[:, 0]) * keep < .04), keep * .04 - x[:, 0], d[:, 0])
        return d
    for i, s in enumerate("LR"):
        side = (x[:, 0] > 0) if i == 0 else (x[:, 0] <= 0)
        for w, spec, kind in ((a, arm, "arm"), (l, leg, "leg")):
            if spec is None: continue
            ch = fit.chain(s, kind); P = np.array([fit.J[b] for b in ch]); t = fit.along(x, ch); ww = np.where(side, np.clip(w * 1.6 - .3, 0, 1), 0)
            def axis(t): u = np.clip(t, -1, 3); k = np.clip(np.floor(u), 0, 1).astype(int); return P[k] + (P[k + 1] - P[k]) * (u - k)[:, None]
            if ww.max() > .5: out += tube(ww, t, axis, spec, (1 if i == 0 else -1) if kind == "leg" else None)
    if torso is not None:
        zc = lambda y: np.interp(y, [fit.crotch, fit.J["spine03"][1], fit.J["spine01"][1]], [fit.J["root"][2], fit.J["spine03"][2] + .35, fit.J["spine01"][2] + .3])
        w = (1 - a) * (1 - .5 * l) * np.clip((fit.J["spine01"][1] + 1.2 - x[:, 1]) / 1.2, 0, 1); out += tube(w, x[:, 1], lambda y: np.stack([0 * y, y, zc(y)], 1), torso)
    return out


def rest_length(fit, v, M, across=1.02, along=1.03):
    """Target edge lengths from the tailored shape, with a little extra cloth along the limb so it can sag."""
    arm = np.asarray(M @ fit.arm).ravel(); axis = np.tile([0, 1., 0], (len(v), 1))
    for s, x in (("L", 1), ("R", -1)):
        d = fit.J[f"wrist.{s}"] - fit.J[f"upperarm01.{s}"]; d /= np.linalg.norm(d); m = (arm > .5) & (v[:, 0] * x > 0); axis[m] = -d
    al = np.broadcast_to(along, len(v)); ac = np.broadcast_to(across, len(v))
    def rest(e):
        d = v[e[:, 1]] - v[e[:, 0]]; ax = axis[e[:, 0]]; p = (d * ax).sum(1); o = np.linalg.norm(d - p[:, None] * ax, axis=1)
        return np.hypot(p * al[e].mean(1), o * ac[e].mean(1))
    return rest


def cloth(fit, region, cut, spec, col, margin, across=1.02, along=1.03, bend=.12, pin=None, taut=45, level=2, frames=70, final=None, **kw):
    """Region of the suit -> membrane -> tailored tube -> clean hem cut -> drape."""
    t, M = suit(fit, region, level); x = np.asarray(M @ fit.v); lab = fit.label(M, x)
    x = g.taut(x, t, col, margin, lab, taut); x = tailor(fit, x, M, **spec); x = g.taut(x, t, col, margin, lab, 4, k=.3)
    if cut is not None:
        n = len(x); t, C, _ = g.clip(t, cut(x, M), sp.identity(n, format="csr")); x = np.asarray(C @ x); M = C @ M
    lab = fit.label(M, x); pins = np.where(pin(x))[0] if pin else None
    y = g.drape(x, t, rest_length(fit, x, M, across, along), col, margin, lab, pins, bend=bend, frames=frames, **kw)
    # Hems hang as one line: smooth each open edge and pull its neighbours along.
    for l in g.loops(t):
        if len(l) < 12: continue
        o = y[l].copy()
        for _ in range(30): o = (np.roll(o, 1, 0) + 2 * o + np.roll(o, -1, 0)) / 4
        m = np.median(o[:, 1]); d = o - y[l]; d[:, 1] = np.maximum(o[:, 1], m - .10 if np.ptp(o[:, 1]) < .9 else -9) - y[l][:, 1]
        if pins is not None and np.isin(l, pins).mean() > .5: continue
        q, i = cKDTree(y[l]).query(y, k=6); near = q[:, 0] < .35; w = 1 / (q[near] + .02) ** 2; y[near] += (d[i[near]] * (w / w.sum(1, keepdims=True))[..., None]).sum(1) * ((1 - q[near, 0] / .35) ** 1.5)[:, None]
    return dict(v=y, t=t, M=M, x=x, label=lab)


def outer(fit, *garments):
    """Collider that includes clothes already worn."""
    col = fit.collider
    for c in garments:
        m = np.zeros((5, len(c["v"])), bool); m[c["label"], np.arange(len(c["v"]))] = True; m[0] |= (c["label"] > 2) & (c["v"][:, 1] > fit.crotch - .6)
        col = col.add(c["v"], g.normals(c["v"], c["t"]), m)
    return col


def over(fit, shoes):
    """Collider that lets trouser hems break over footwear."""
    col = fit.collider
    for p in shoes: m = np.zeros((5, len(p.v)), bool); m[3], m[4] = p.v[:, 0] > 0, p.v[:, 0] < 0; col = col.add(p.v, g.normals(p.v, p.t), m)
    return col


ramp = lambda *kv: (lambda t: np.interp(t, kv[::2], kv[1::2]))


def trousers(fit, rise=1.95, hem=.1, legs=(.0, .98, 1., .72, 2., .62), col=None, bend=.12, along=1.03, margin=.05):
    top = fit.crotch + rise; low = fit.ankle + hem
    region = lambda p, M: np.minimum.reduce([top + .5 - p[:, 1], p[:, 1] - low + .8, .5 - np.asarray(M @ fit.arm).ravel()])
    cut = lambda p, M: np.minimum(top - p[:, 1], p[:, 1] - low - .16 * (fit.J["foot.L"][2] - p[:, 2]) * -1)
    return cloth(fit, region, cut, dict(leg=ramp(*legs)), col or fit.collider, margin, bend=bend, along=along, pin=lambda x: x[:, 1] > top - .3)


def top(fit, sleeve=.5, hem=.35, neck=.0, vee=0., arms=(.0, .62, 1., .56, 2., .48), body=None, col=None, bend=.12, margin=.06, along=1.03, across=1.02, pin_hem=False, wide=None, **kw):
    """Shirts, jackets and vests. sleeve: 0 shoulder, 1 elbow, 2 wrist. hem: decimetres above the crotch."""
    low = fit.crotch + hem; ny, nz = fit.neck[1], fit.neck[2]
    lens = lambda p: np.where(p[:, 0] > 0, fit.along(p, fit.chain("L", "arm")), fit.along(p, fit.chain("R", "arm")))
    A = lambda M: np.asarray(M @ fit.arm).ravel()
    def collar(p):  # a tilted ring around the base of the neck, with an optional V at the front
        front = np.clip((p[:, 2] - nz) / .9, 0, 1.3); return ny + .16 + neck - .62 * (p[:, 2] - nz) - p[:, 1] - vee * np.clip(front - np.abs(p[:, 0]) / (wide or max(vee, .4) / .9), 0, 2)
    def arm_cut(p, M): return (.45 - A(M)) * 2 if sleeve < .1 else np.where(A(M) > .3, (sleeve - lens(p)) * 2.8, 1)
    region = lambda p, M: np.minimum.reduce([p[:, 1] - low + .5, arm_cut(p, M) + .4, ny + 1.2 - p[:, 1]])
    sh = fit.J["upperarm01.L"]; hole = lambda p: sh[0] * .97 - np.abs(p[:, 0]) + np.clip(sh[1] - 1.3 - p[:, 1], 0, 1) * 1.5 if sleeve < .1 else np.ones(len(p))
    cut = lambda p, M: np.minimum.reduce([p[:, 1] - low, arm_cut(p, M), hole(p), collar(p)])
    pin = lambda x: (collar(x) < .2) | (pin_hem & (x[:, 1] < low + .12))
    return cloth(fit, region, cut, dict(torso=body, arm=ramp(*arms)), col or fit.collider, margin, bend=bend, along=along, across=across, pin=pin, **kw)
