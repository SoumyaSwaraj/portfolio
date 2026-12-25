"""Everything worn that is not draped cloth: collars, belts, shoes, armour, helmets, props."""
import numpy as np
import scipy.sparse as sp
from scipy.spatial import ConvexHull, cKDTree
import geom as g, garments as G, rig

UP = np.array([0, 1., 0])


class Piece:
    """A mesh with its colour slot, unwrap hints and paint function."""
    def __init__(self, name, v, t, W=None, slot=None, panel=None, down=None, mode="cloth", tris=500, paint=None, scale=1.0, lift=0.0, rigid=None, smooth=2, inner=False):
        self.name, self.v, self.t, self.W, self.slot = name, np.asarray(v, float), np.asarray(t, int), W, slot or name
        self.panel, self.down, self.mode, self.tris, self.paint, self.scale, self.rigid, self.smooth, self.inner = panel, down, mode, tris, paint, scale, rigid, smooth, inner; self.exact = False; self.seams = None


def bone_weights(n, **k):
    W = np.zeros((n, len(rig.NAMES)))
    for b, w in k.items(): W[:, rig.INDEX[b]] = w
    return W


def knn_weights(fit, p, k=12, mask=None):
    idx = np.arange(13380) if mask is None else np.where(mask)[0]; d, i = cKDTree(fit.body[idx]).query(p, k=k); w = 1 / (d + .02) ** 2
    return (fit.W[idx[i]] * (w / w.sum(1, keepdims=True))[..., None]).sum(1)


def from_cloth(fit, name, c, legs=False, **k):
    """Wrap a draped garment: front and back panels per limb, seams cut as real edges, weave running down each limb."""
    M0 = c["M"]; t, x, v = c["t"], c["x"], c["v"]; I = sp.identity(len(x), format="csr"); arm = np.asarray(M0 @ fit.arm).ravel(); tors = lambda y: np.interp(y, [0, fit.crotch, fit.J["spine01"][1]], [.2, fit.J["root"][2] + .1, fit.J["spine01"][2] + .2])
    leg = lambda p: np.interp(-p[:, 1], [-fit.crotch - 1, -fit.J["lowerleg01.L"][1], -fit.J["foot.L"][1]], [fit.J["root"][2] + .1, fit.J["lowerleg01.L"][2], fit.J["foot.L"][2]])
    side = lambda p, a: np.where(a > .5, np.sign(p[:, 0]) * (p[:, 0] - limb_x(fit, p, np.where(p[:, 0] > 0, 1, 2))), p[:, 2] - (leg(p) if legs else tors(p[:, 1])))
    fields = [lambda p, a: a - .5, side] + ([lambda p, a: p[:, 0] + 1e-5] if legs else [])
    L = g.laplacian(t, len(x))
    for _ in range(12): arm = L @ arm
    for f in fields:
        t, I, _ = g.split(t, f(np.asarray(I @ x), np.asarray(I @ arm).ravel()), I)
    x, v, M = np.asarray(I @ x), np.asarray(I @ v), I @ M0; arm = np.asarray(I @ arm).ravel(); cen = x[t].mean(1); ac = arm[t].mean(1); front = side(cen, ac) > 0; lab = np.where(ac > .5, 1 + (cen[:, 0] < 0), 0)
    if legs: lab = np.where(lab == 0, 3 + (cen[:, 0] < 0), lab)
    down = np.tile(-UP, (len(t), 1))
    for i, s in enumerate("LR"):
        d = fit.J[f"wrist.{s}"] - fit.J[f"upperarm01.{s}"]; down[lab == 1 + i] = d / np.linalg.norm(d)
    p = Piece(name, v, t, np.asarray(M @ fit.W), panel=lab * 2 + front, down=down, **k); p.exact = True; p.seams = seam_points(v, t, lab * 2 + front, lab); return p


def seam_points(v, t, panel, lab):
    """Points along sewn edges: panel borders and open hems, but not the unwrap cut along a sleeve."""
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); f = np.tile(np.arange(len(t)), 3); o = np.lexsort((e[:, 1], e[:, 0])); e, f = e[o], f[o]; same = (e[1:] == e[:-1]).all(1); i = np.where(same)[0]
    a, b = f[i], f[i + 1]; sewn = (panel[a] != panel[b]) & ~((lab[a] == lab[b]) & (lab[a] > 0) & (lab[a] < 3)); lone = np.ones(len(e), bool); lone[i] = lone[i + 1] = False; k = np.concatenate([e[i[sewn]], e[lone]]); s = np.linspace(0, 1, 5)[:-1, None, None]
    return (v[k[:, 0]] * (1 - s) + v[k[:, 1]] * s).reshape(-1, 3)


def limb_x(fit, c, l):
    out = np.zeros(len(c))
    for i, s in enumerate("LR"):
        a, b, w = (fit.J[f"{k}.{s}"] for k in ("upperarm01", "lowerarm01", "wrist")); m = l == 1 + i
        out[m] = np.interp(-c[m, 1], [-a[1], -b[1], -w[1]], [a[0], b[0], w[0]])
    return out


def hem_rims(p, depth=.3, inset=.05):
    """Turn every open hem inwards so no garment looks like paper."""
    n = g.normals(p.v, p.t); V, T, WW, o = [], [], [], 0
    for l in g.loops(p.t):
        if len(l) < 12: continue
        l = l[::max(1, len(l) // 44)]; a = p.v[l]; m = len(l); e = np.roll(a, -1, 0) - np.roll(a, 1, 0); nn = n[l]
        for _ in range(3): nn = (np.roll(nn, 1, 0) + nn + np.roll(nn, -1, 0)) / 3
        into = np.cross(nn, e); into /= np.maximum(np.linalg.norm(into, axis=1, keepdims=True), 1e-9)  # boundary edges keep the cloth on their left
        for _ in range(3): into = (np.roll(into, 1, 0) + into + np.roll(into, -1, 0)) / 3
        b = a - nn * inset; r = b + into * depth - nn * inset * .6; V.append(np.concatenate([a, b, r])); i = np.arange(m); j = (i + 1) % m
        q = np.concatenate([np.stack([i, i + m, j + m, j], 1), np.stack([i + m, i + 2 * m, j + 2 * m, j + m], 1)]) + o; T.append(g.tris(q)); WW.append(np.tile(p.W[l], (3, 1))); o += 3 * m
    if not V: return None
    T = np.concatenate(T); return Piece(p.name + "-rim", np.concatenate(V), T, np.concatenate(WW), slot=p.slot, mode="strip", tris=len(T) // 2, scale=.35, inner=True)


def strip(rows, closed=False, flip=False):
    """Grid of rows (r, n, 3) to triangles."""
    rows = np.asarray(rows); r, n = rows.shape[:2]; a = np.arange(r - 1)[:, None] * n; i = np.arange(n if closed else n - 1); j = (i + 1) % n
    q = np.stack([a + i, a + j, a + n + j, a + n + i], -1).reshape(-1, 4); return rows.reshape(-1, 3), g.tris(q[:, ::-1] if flip else q)


def resample(p, n, closed=False):
    if closed: p = np.vstack([p, p[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; u = np.linspace(0, s[-1], n + 1)[:-1] if closed else np.linspace(0, s[-1], n)
    return np.stack([np.interp(u, s, p[:, i]) for i in range(3)], 1)


def collar(fit, cloth, kind="shirt", stand=.26, fall=.42, gap=.10, name="collar", slot=None, n=72):
    """A two-part collar grown from the garment's neck edge."""
    ls = g.loops(cloth["t"]); y = [cloth["v"][l][:, 1].mean() if len(l) > 40 else -9 for l in ls]; l = ls[int(np.argmax(y))]; p = cloth["v"][l]
    c = p.mean(0); a = np.arctan2(p[:, 0] - c[0], p[:, 2] - c[2]); p = p[np.argsort(a)]; a = np.sort(a); th = np.linspace(-np.pi + 1e-3, np.pi - 1e-3, n); ring = np.stack([np.interp(th, a, p[:, i], period=2 * np.pi) for i in range(3)], 1)
    for _ in range(6): ring = (np.roll(ring, 1, 0) + ring * 2 + np.roll(ring, -1, 0)) / 4
    ring = np.roll(ring, n // 2, 0); th = np.roll(th, n // 2)  # starts and ends at the throat
    out = ring - ring.mean(0); out[:, 1] = 0; out /= np.linalg.norm(out, axis=1, keepdims=True); front = np.clip(np.cos(th), 0, 1) ** 2; k = np.linspace(0, 1, n)
    if kind == "crew":
        rows = [ring - UP * .08 + out * .035, ring - UP * .07 + out * .05, ring + out * .035 + UP * .06, ring + out * .01 + UP * .075, ring - out * .01 + UP * .05, ring - out * .02 - UP * .05]
        v, t = strip(rows, closed=True); return Piece(name, v, t, knn_weights(fit, v), slot=slot, mode="strip", tris=420, scale=.8)
    lean = out * (-.10 * (1 - front) - .02)[:, None]; e = np.clip(np.minimum(k, 1 - k) / .04, 0, 1)[:, None]
    if kind == "stand":
        rows = [ring - UP * .04 + out * .03, ring + out * .05 + UP * .08, ring + lean + UP * stand + out * .05, ring + lean + UP * (stand + .02) + out * .01, ring + lean * .8 + UP * (stand - .06) - out * .02, ring - out * .02]
        v, t = strip(rows); return Piece(name, v, t, knn_weights(fit, v), slot=slot, mode="strip", tris=520, scale=.8)
    ang = np.abs(th); drop = fall * (1 + .45 * front); flare = .13 + .10 * front; sg = np.sign(th)[:, None] * np.array([1., 0, 0])
    top = ring + lean + UP * (stand * (1 - .35 * front))[:, None]; rows = [ring - UP * .03 + out * .02, ring + lean * .6 + UP * stand * .5 + out * .02, top + out * .02, top + out * .055 + UP * .03]
    for s in (.25, .55, .85, 1): rows.append(top + out * (.06 + flare * s ** .8)[:, None] - UP * (drop * s)[:, None] + sg * (front * s * gap * 1.6)[:, None])
    rows.append(rows[-1] - out * .035 + UP * .01); rows.append(rows[-3] - out * .035)
    rows = np.array(rows); keep = ang > gap; keep = (k > 0) & (k < 1) & keep
    v, t = strip(rows[:, keep], flip=True); sh = g.Collider(cloth["v"], g.normals(cloth["v"], cloth["t"])); v2 = sh.push(v, .035); outer_ = np.repeat(np.arange(len(rows)) >= 5, keep.sum()); v[outer_] = v2[outer_]
    return Piece(name, v, t, knn_weights(fit, v), slot=slot, mode="strip", tris=900, scale=1.2, smooth=1)


def belt(fit, cloth, y, h=.36, thick=.06, name="belt", slot=None, buckle=True, margin=.07, n=64):
    """A band around the clothed waist, following its cross-section."""
    p = cloth["v"]; m = (np.abs(p[:, 1] - y) < max(h * .6, .24)) & (np.abs(p[:, 0]) < (1.75 if "label" in cloth else 9)); q = p[m]; c = np.array([0, y, (q[:, 2].max() + q[:, 2].min()) / 2]); th = np.linspace(-np.pi, np.pi, n, endpoint=False)
    a = np.arctan2(q[:, 0], q[:, 2] - c[2]); r = np.hypot(q[:, 0], q[:, 2] - c[2]); rr = np.array([r[np.abs(np.angle(np.exp(1j * (a - x)))) < .24].max() for x in th])
    for _ in range(3): rr = (np.roll(rr, 1) + 2 * rr + np.roll(rr, -1)) / 4
    d = np.stack([np.sin(th), 0 * th, np.cos(th)], 1); ring = c + d * (rr + margin)[:, None]
    rows = [ring + UP * h * a_ + d * b for a_, b in ((-.5, -thick), (-.48, 0), (-.4, .012), (.4, .012), (.48, 0), (.5, -thick))]
    v, t = strip(rows, closed=True, flip=False); W = knn_weights(fit, v); out = [Piece(name, v, t, W, slot=slot, mode="strip", tris=300, smooth=0)]
    if buckle:
        z = ring[n // 2] + d[n // 2] * .02; out.append(box("buckle", z, (.42, h * 1.12, .07), .05, bones=dict(pelvis=.6, spine=.4), slot="metal", tris=60))
    return out


def rbox(size, r, seg=2):
    """Rounded box centred on the origin."""
    s = np.array(size) / 2; r = min(r, *(s * .98)); V, T, o = [], [], 0
    grid = np.unique(np.concatenate([np.linspace(-1, -1 + .28, seg + 1), np.linspace(1 - .28, 1, seg + 1), [0]]))
    n = len(grid); a, b = np.meshgrid(grid, grid, indexing="ij")
    for ax in range(3):
        for sg in (1, -1):
            p = np.zeros((n, n, 3)); p[..., ax] = sg; p[..., (ax + 1) % 3] = a; p[..., (ax + 2) % 3] = b
            q = p.reshape(-1, 3) * s; core = np.clip(q, -(s - r), s - r); d = q - core; l = np.linalg.norm(d, axis=1, keepdims=True); q = core + d / np.maximum(l, 1e-9) * r
            i = np.arange(n - 1)[:, None] * n + np.arange(n - 1); f = np.stack([i, i + n, i + n + 1, i + 1], -1).reshape(-1, 4); V.append(q); T.append((f if sg > 0 else f[:, ::-1]) + o); o += n * n
    return np.concatenate(V), g.tris(np.concatenate(T))


def weld(v, t, eps=1e-5):
    k = np.round(v / eps).astype(np.int64); _, i, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); t = inv.reshape(-1)[t]
    return v[i], t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def box(name, centre, size, r, bones, slot, rot=None, tris=80, paint=None, seg=2, scale=1.0):
    v, t = weld(*rbox(size, r, seg)); v = v if rot is None else v @ rot.T; return Piece(name, v + centre, t, bone_weights(len(v), **bones), slot=slot, mode="box", tris=tris, paint=paint, smooth=0, scale=scale)


def shoes(fit, shaft=.55, margin=.07, sole=.26, steps=45, slot="shoes", sole_slot="sole", paint=None, out=.07, heel=0.0, box_toe=.1, tris=420):
    """Uppers shrink-wrapped over the foot on a moulded sole."""
    top = fit.ankle + shaft - .25; region = lambda p, M: np.minimum(top + .3 - p[:, 1], np.asarray(M @ fit.leg).ravel() - .5); pieces = []
    t, M = G.suit(fit, region); x = np.asarray(M @ fit.v); lab = fit.label(M, x); edge = np.unique(np.concatenate(g.loops(t)))
    x = g.taut(x, t, fit.collider, margin, lab, steps, fix=edge); L = g.laplacian(t, len(x)); toe = fit.J["toe2-1.L"][2]
    # Smooth the toes away, then give the toe box its height back.
    f = np.clip((x[:, 2] - toe + .5) / .5, 0, 1)[:, None]
    for _ in range(90): y = x + .6 * (L @ x - x); x = x + f * (y - .62 * (L @ y - y) - x)
    n = g.normals(x, t); up = np.clip((x[:, 2] - toe + .3) / .6, 0, 1); x += n * (.03 * up)[:, None]; x[:, 1] += box_toe * up * np.clip(n[:, 1] + .3, 0, 1); x[:, 1] = np.maximum(x[:, 1], .02)
    t, C, _ = g.clip(t, top + .12 * (x[:, 2] - fit.J["foot.L"][2]) - x[:, 1], sp.identity(len(x), format="csr")); x = np.asarray(C @ x); M = C @ M; W = np.asarray(M @ fit.W)
    pieces.append(Piece("shoes", x, t, stiffen(fit, x, W), slot=slot, mode="box", tris=tris * 2, paint=paint, scale=1.3))
    for i, s in enumerate("LR"):
        p = x[(x[:, 0] > 0) == (i == 0)]; q = p[p[:, 1] < .5]; h = q[ConvexHull(q[:, [0, 2]]).vertices]; o = resample(h * [1, 0, 1], 56, closed=True)
        for _ in range(3): o = (np.roll(o, 1, 0) + 2 * o + np.roll(o, -1, 0)) / 4
        e = np.roll(o, -1, 0) - np.roll(o, 1, 0); d = np.stack([e[:, 2], 0 * e[:, 0], -e[:, 0]], 1); d /= np.linalg.norm(d, axis=1, keepdims=True); d *= np.sign((d * (o - o.mean(0))).sum())
        u = (o[:, 2] - o[:, 2].min()) / np.ptp(o[:, 2]); inner = np.clip(-(o[:, 0] - o.mean(0)[0]) * (1 if i == 0 else -1) * 4, 0, 1)
        o = o - d * (.14 * np.exp(-((u - .42) / .2) ** 2) * inner)[:, None]; spring = (.14 * np.clip((u - .72) / .28, 0, 1) ** 2 + .05 * np.clip((.12 - u) / .12, 0, 1))[:, None] * UP
        low = -sole * np.where(u > .45, 1 - heel, 1)[:, None] * UP
        rows = [o - d * .12 + UP * .17, o + d * out * .55 + UP * .165, o + d * out + UP * .11, o + d * out * 1.05 + low * .5 + spring * .7, o + d * out * .9 + low * .88 + spring, o + d * (out - .05) + low + spring, o * .5 + o.mean(0) * .5 + low + spring * .3]
        v, f = strip(np.array(rows), closed=True); n = len(o); v = np.vstack([v, o.mean(0) + UP * -sole]); f = np.vstack([f, np.stack([np.arange(n) + 6 * n, (np.arange(n) + 1) % n + 6 * n, np.full(n, 7 * n)], 1)])
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        if (fn * (v[f].mean(1) - o.mean(0) + UP * sole * .5)).sum() < 0: f = f[:, ::-1]
        pieces.append(Piece(f"sole{s}", v, f, stiffen(fit, v, knn_weights(fit, v)), slot=sole_slot, mode="box", tris=260, smooth=1, scale=.8))
    return pieces, sole


def stiffen(fit, v, W):
    """Footwear only bends at the ball of the foot and the ankle."""
    out = np.zeros_like(W); shin = W[:, [rig.INDEX[f"{b}{s}"] for b in ("shin", "shinT", "thigh", "thighT") for s in "LR"]].sum(1)
    for s, x in (("L", 1), ("R", -1)):
        m = v[:, 0] * x > 0; toe = np.clip((v[:, 2] - fit.J[f"toe2-1.{s}"][2] + .15) / .5, 0, 1); a = np.where(v[:, 1] > .5, shin, 0)
        out[m, rig.INDEX[f"shinT{s}"]] = a[m]; out[m, rig.INDEX[f"toe{s}"]] = ((1 - a) * toe)[m]; out[m, rig.INDEX[f"foot{s}"]] = ((1 - a) * (1 - toe))[m]
    return out


def eyes(fit):
    """Eyeballs; the unwrap is the angle from the pupil so the shader can draw iris and cornea."""
    out = []
    for s in "LR":
        q = fit.base.quads(f"helper-{s.lower()}-eye"); q, keep = g.compact(q); v = fit.v[keep]; c = fit.J[f"eye.{s}"]; r = np.linalg.norm(v - c, axis=1).max(); p = (v - c) / np.linalg.norm(v - c, axis=1, keepdims=True)
        a = np.arccos(np.clip(p[:, 2], -1, 1)); k = a / np.maximum(np.hypot(p[:, 0], p[:, 1]), 1e-6) / np.pi; uv = np.stack([.5 + p[:, 0] * k * .5, .5 + p[:, 1] * k * .5], 1)
        out.append((v, g.tris(q), uv, bone_weights(len(v), **{f"eye{s}": 1})))
    return out


# Rigid and shell-like gear ----------------------------------------------------
HEAD = np.array([0, 16.22, .40])  # skull centre used when modelling headgear on the reference body
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)


def head_frame(fit):
    """Centre and half-extents of the skull, so headgear fits every head."""
    p = fit.body; e = fit.J["eye.L"]; q = p[(p[:, 1] > e[1] - .1) & (np.abs(p[:, 0]) < 1.2)]; band = q[q[:, 1] > e[1] + .35]
    return np.array([0, e[1], (band[:, 2].max() + band[:, 2].min()) / 2]), np.array([band[:, 0].max(), q[:, 1].max() - e[1], np.ptp(band[:, 2]) / 2])


def place_rigid(ref, fit, p):
    if ref is fit: return p.v
    if p.rigid == "head":
        (a, s), (b, t) = head_frame(ref), head_frame(fit); return (p.v - a) * (t / s) + b
    return p.v - ref.J["root"] + fit.J["root"]  # held props live around the root


def outward(v, t, centre):
    """Wind a closed or shell-like mesh so it faces away from a centre (point or per-vertex)."""
    f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); c = centre[t[:, 0]] if np.ndim(centre) == 2 else centre; return t if (f * (v[t].mean(1) - c)).sum() > 0 else t[:, ::-1]


def shell(fit, name, region, margin, slot, steps=30, thick=.06, depth=.08, tris=500, col=None, round_=8, paint=None, scale=1.0, bone=None):
    """A stiff panel cut from the suit, pulled taut and lifted off the body, with a rolled edge."""
    t, M = G.suit(fit, lambda p, M: region(p) + .35); x = np.asarray(M @ fit.v); lab = fit.label(M, x); col = col or fit.collider; x = g.taut(x, t, col, margin, lab, steps); L = g.laplacian(t, len(x))
    for _ in range(round_): x = x + .5 * (L @ x - x)
    x = col.push(x, margin, lab); t, C, _ = g.clip(t, region(x), sp.identity(len(x), format="csr")); x = np.asarray(C @ x); W = np.asarray(C @ M @ fit.W) if bone is None else bone_weights(len(x), **bone); f = np.cross(x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]])
    p = Piece(name, x, t, W, slot=slot, tris=tris, paint=paint, scale=scale, panel=(f[:, 2] < 0).astype(int), down=np.tile(-UP, (len(t), 1))); r = hem_rims(p, depth, thick); r.inner = False; r.name = name + "-edge"; return [p, r]


def dome(name, slot, rim, radii, centre=HEAD, rows=10, n=40, power=2.0, thick=.06, tris=420, paint=None, window=None, wslot="visor", scale=1.0):
    """Helmet shell: rows from crown to a rim whose height is a function of azimuth (0 front, 180 back)."""
    az = np.linspace(-np.pi, np.pi, n, endpoint=False); low = np.array([rim(np.degrees(abs(a))) for a in az]); d = np.stack([np.sin(az), np.cos(az)], 1); top = centre[1] + radii[1] * .9999
    def ring(y): r = (1 - np.abs(np.clip((y - centre[1]) / radii[1], -1, 1)) ** power) ** (1 / power); return np.stack([centre[0] + d[:, 0] * r * radii[0], y, centre[2] + d[:, 1] * r * radii[2]], 1)
    V = np.array([ring(low + (top - low) * np.cos(k / (rows - 1) * np.pi / 2)) for k in range(rows)]); f = np.zeros((rows - 1, n), bool)
    if window: f = np.array([[window(np.degrees(az[i] + np.pi / n), (V[k, i, 1] + V[k + 1, (i + 1) % n, 1]) / 2) for i in range(n)] for k in range(rows - 1)])
    a = np.arange(rows - 1)[:, None] * n; i = np.arange(n); q = np.stack([a + i, a + n + i, a + n + (i + 1) % n, a + (i + 1) % n], -1); flat = V.reshape(-1, 3); e = unit(V[-1] - centre); out = []
    def part(nm, v, q, slot, tris, **k): v, t = weld(v, g.tris(q.reshape(-1, 4))); t, keep = g.compact(t); v = v[keep]; out.append(Piece(nm, v, outward(v, t, centre), bone_weights(len(v), head=1), slot=slot, mode="box", tris=tris, rigid="head", smooth=0, **k))
    part(name, flat, q[~f], slot, tris, paint=paint, scale=scale)
    rows_ = np.array([V[-1], V[-1] - e * thick * .5 - UP * .03, V[-1] - e * thick * 1.2 + UP * .02, V[-1] - e * thick * 1.2 + UP * .30]); v, t = strip(rows_, closed=True); c = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if (c[v[t].mean(1)[:, 1] < np.repeat(V[-1][:, 1], 1).max()] * -UP).sum() > 0 else t[:, ::-1]
    out.append(Piece(name + "-edge", v, t, bone_weights(len(v), head=1), slot=slot, mode="strip", tris=n * 4, rigid="head", scale=.6))
    if f.any(): part(name + "-window", flat - unit(flat - centre) * .035, q[f], wslot, 140, scale=.8)
    return out


def tube(name, pts, r, slot, bone=None, n=8, closed=False, tris=120, flat=1.0, rigid=None, W=None, face=None):
    """Round (or flattened) bar along a polyline; `face` gives the surface normals a strap lies flat on."""
    p = np.asarray(pts, float); T = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)) if closed else unit(np.gradient(p, axis=0)); u = np.array([0, 1., 0]) if abs(T[0][1]) < .9 else np.array([1., 0, 0]); a = np.linspace(0, 2 * np.pi, n, endpoint=False)[:, None]; rows = []; r = np.broadcast_to(r, len(p))
    for i in range(len(p)): s = unit(np.cross(T[i], u)) if face is None else unit(face[i] - T[i] * (face[i] @ T[i])); u = unit(np.cross(s, T[i])); rows.append(p[i] + (s * np.cos(a) * flat + u * np.sin(a)) * r[i])
    if closed: rows.append(rows[0]); p = np.vstack([p, p[:1]])
    v, t = strip(np.array(rows), closed=True); t = outward(v, t, np.repeat(p, n, 0))
    if not closed:
        m = len(v); v = np.vstack([v, p[0], p[-1]]); i = np.arange(n); j = (i + 1) % n; e = (len(p) - 1) * n
        for tri, ax in ((np.stack([i, j, i * 0 + m], 1), -T[0]), (np.stack([e + j, e + i, i * 0 + m + 1], 1), T[-1])): f = np.cross(v[tri[:, 1]] - v[tri[:, 0]], v[tri[:, 2]] - v[tri[:, 0]]).sum(0); t = np.vstack([t, tri if f @ ax > 0 else tri[:, ::-1]])
    return Piece(name, v, t, bone_weights(len(v), **bone) if W is None else W(v), slot=slot, mode="strip", tris=tris, smooth=0, rigid=rigid, scale=.6)


def gloves(fit, slot="gloves", margin=.028, cuff=.25, tris=520, paint=None):
    """Hand skin lifted into a glove, ending above the wrist."""
    out = []
    for s, x in (("L", 1), ("R", -1)):
        hand = fit.group([f"{b}{s}" for b in ("hand", "thumb1", "thumb2", "index1", "index2", "mid1", "mid2", "ring1", "ring2", "pinky1", "pinky2")])[:13380]; w = fit.J[f"wrist.{s}"]; d = unit(w - fit.J[f"lowerarm01.{s}"]); al = (fit.body - w) @ d; ok = ((al > -cuff - .15) & (fit.body[:, 0] * x > .9) & (fit.arm[:13380] > .5)) | (hand > .5)
        q = fit.base.quads("body"); t = g.tris(q[ok[q].all(1)]); t, k = g.compact(t); v = fit.body[k]; v = v + fit.body_n[k] * (margin + .05 * np.clip(-al[k] / cuff, 0, 1))[:, None]; L = g.laplacian(t, len(v))
        for _ in range(3): v = v + .4 * (L @ v - v)
        t, C, _ = g.clip(t, (v - w) @ d + cuff, sp.identity(len(v), format="csr")); v = np.asarray(C @ v); p = Piece(f"glove{s}", v, t, np.asarray(C @ fit.W[k]), slot=slot, mode="box", tris=tris, paint=paint, scale=1.1, smooth=1); r = hem_rims(p, .12, .04); out += [p] + ([r] if r else [])
    return out


def skirt(fit, length=.62, flare=1.0, slot="skirt", col=None, rise=1.9, tris=1500, paint=None, bend=.10, name="skirt"):
    """Gathered skirt hung from the waist. length: 0 hip, 1 ankle."""
    top = fit.crotch + rise; low = np.interp(length, [0, 1], [fit.crotch, fit.ankle + .2]); col = col or fit.collider; t, M = G.suit(fit, lambda p, M: np.minimum(top + .3 - p[:, 1], p[:, 1] - low + .6), 2, "helper-skirt"); x = np.asarray(M @ fit.v); zero = np.zeros(len(x), int); both = g.Collider(col.v, col.n, np.ones((1, len(col.v)), bool)); x = g.taut(x, t, both, .10, zero, 20)
    c = np.array([0, 0, fit.J["root"][2] + .1]); k = np.clip((top - x[:, 1]) / (top - low), 0, 1); f = 1 + flare * .42 * k ** .9; x[:, 0] *= f; x[:, 2] = c[2] + (x[:, 2] - c[2]) * (f + .10 * k); t, C, _ = g.clip(t, np.minimum(top - x[:, 1], x[:, 1] - low), sp.identity(len(x), format="csr")); x = np.asarray(C @ x); a = np.arctan2(x[:, 0], x[:, 2] - c[2]); k = np.clip((top - x[:, 1]) / (top - low), 0, 1)
    pins = np.where(x[:, 1] > top - .2)[0]; w = x.copy(); r = .10 * np.sin(a * 13 + np.sin(a * 5) * 1.5) * np.clip(k * 3, 0, 1); w[:, 0] += np.sin(a) * r; w[:, 2] += np.cos(a) * r; rest = lambda e: np.linalg.norm(w[e[:, 0]] - w[e[:, 1]], axis=1) * 1.01
    y = g.drape(w, t, rest, both, .06, np.zeros(len(x), int), pins, bend=bend, frames=60); L = g.laplacian(t, len(y)); m = (np.clip(.75 - np.abs(y[:, 0]), 0, .5) * 2 * (y[:, 2] < c[2]))[:, None]
    for _ in range(60): y = y + m * .6 * (L @ y - y)
    W = np.zeros((len(y), len(rig.NAMES))); kk = np.clip((top - .4 - y[:, 1]) / 2.2, 0, 1); front = np.clip(.5 + (y[:, 2] - c[2]) / .9, 0, 1); th = np.clip((fit.crotch + .6 - y[:, 1]) / 2.5, 0, 1) * .34; side = np.clip(.5 + y[:, 0] / 1.2, 0, 1); ix = rig.INDEX
    for n, q in (("pelvis", 1 - kk), ("tailF", kk * front * (1 - th)), ("tailB", kk * (1 - front) * (1 - th)), ("thighL", kk * th * side), ("thighR", kk * th * (1 - side))): W[:, ix[n]] = q
    panel = (x[t].mean(1)[:, 2] > c[2]).astype(int); p = Piece(name, y, t, W, slot=slot, panel=panel, down=np.tile(-UP, (len(t), 1)), tris=tris, paint=paint); p.seams = seam_points(y, t, panel, np.zeros(len(t), int)); return p


def overlay(p, field, lift, name, slot, tris=300, paint=None, thick=.03):
    """A second layer (apron, bib) copied from part of a garment and lifted off it."""
    n = g.normals(p.v, p.t); L = g.laplacian(p.t, len(p.v))
    for _ in range(10): n = L @ n
    v = p.v + unit(n) * lift; t, C, _ = g.clip(p.t, field(p.v), sp.identity(len(v), format="csr")); v = np.asarray(C @ v); o = Piece(name, v, t, np.asarray(C @ p.W), slot=slot, tris=tris, paint=paint, panel=np.zeros(len(t), int), down=np.tile(-UP, (len(t), 1))); o.exact = True; o.seams = np.concatenate([np.concatenate([v[l], (v[l] + v[np.roll(l, 1)]) / 2]) for l in g.loops(t)]); return [o, hem_rims(o, .05, thick)]


def strap(fit, name, col, pts, slot, n=16, r=.10, lift=.03, tris=130):
    """Webbing that lies flat on whatever is worn."""
    p = col.push(resample(np.asarray(pts, float), n), lift)
    for _ in range(4): p[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4; p = col.push(p, lift)
    return tube(name, p, r, slot, None, 6, tris=tris, flat=.25, W=lambda v: knn_weights(fit, v), face=col.plane(p)[0])


def on_head(fit, pieces):
    """Headgear is modelled on one skull; move it to this one."""
    a, s = np.array([0, 16.155, .4998]), np.array([.7009, 1.0823, .9983]); b, t = head_frame(fit)
    for p in pieces: p.v = (p.v - a) * (t / s) + b
    return pieces


def glasses(fit, slot="frame"):
    """Full-rim spectacles resting on the nose and ears."""
    e = fit.J["eye.L"]; out = []; b = fit.body; z = b[(np.abs(b[:, 0]) < .06) & (np.abs(b[:, 1] - e[1] - .02) < .06)][:, 2].max() + .03; a = np.linspace(0, 2 * np.pi, 28, endpoint=False)
    def rim(x): c, s = np.cos(a), np.sin(a); r = (np.abs(c) ** 3.4 + np.abs(s) ** 3.4) ** (-1 / 3.4); px = x * (e[0] + .02) + c * r * .255; return np.stack([px, e[1] - .035 + s * r * .20 - .015 * (s < 0), z - .02 - (np.abs(px) / .62) ** 2 * .16], 1)
    for x in (1, -1):
        hinge = np.array([x * (e[0] + .285), e[1] + .06, z - .255]); ear = np.array([x * .765, e[1] + .06, .52]); out += [tube(f"rim{x}", rim(x), .021, slot, dict(head=1), 6, True, 230, rigid="head"), tube(f"temple{x}", [hinge, hinge * .4 + ear * .6, ear, ear + [0, -.14, -.16]], .018, slot, dict(head=1), 6, tris=60, rigid="head")]
    return out + [tube("bridge", [[-.075, e[1] + .03, z - .02], [0, e[1] + .055, z + .012], [.075, e[1] + .03, z - .02]], .018, slot, dict(head=1), 6, tris=40, rigid="head")]


def rifle(fit):
    """Compact carbine around the prop bone: butt at the pivot, barrel along +z. Sizes in metres."""
    o = fit.J["root"]; w = dict(prop=1); out = []
    def bx(n, z0, z1, y0, y1, wd, r=.05, slot="gun", rot=0, tris=44): p = box(n, o + np.array([0, y0 + y1, z0 + z1]) * 5, (wd * 10, (y1 - y0) * 10, (z1 - z0) * 10), r, w, slot, rot=rig.rot((1, 0, 0), rot), tris=tris, seg=1, scale=.8); p.rigid = "prop"; out.append(p)
    def cy(n, z0, z1, y, r, seg=8, tris=48): out.append(tube(n, [o + [0, y * 10, z * 10] for z in (z0, z1)], r * 10, "gun", w, seg, tris=tris, rigid="prop"))
    bx("receiver", .215, .43, -.002, .058, .038); bx("upper", .20, .45, .045, .078, .034, .1); bx("stock", .0, .10, -.055, .062, .036, .1, "gunfab"); bx("tube", .09, .21, .022, .052, .028, .12); bx("cheek", .03, .15, .045, .07, .032, .1, "gunfab"); bx("handguard", .44, .655, .012, .07, .046, .12, "gunfab", tris=60); bx("rail", .22, .65, .076, .086, .020, .02)
    cy("barrel", .64, .77, .043, .0085); cy("brake", .755, .80, .043, .0125); cy("optic", .285, .40, .118, .021, 10, 80); bx("mount", .31, .375, .084, .10, .022, .03); bx("mag", .315, .372, -.165, .01, .024, .06, "gunfab", rot=.16); bx("grip", .212, .25, -.105, .005, .029, .08, "gunfab", rot=-.32); bx("guard", .25, .312, -.032, -.026, .014, .02); bx("light", .56, .63, .012, .036, .024, .05); return out


# Diving ---------------------------------------------------------------------
def mask(fit, slot="mask"):
    """Low-volume diving mask: a skirt that follows the face, a stiff front rim, open where the clear glass would be, and a strap."""
    b, e = fit.body, fit.J["eye.L"]; a = np.linspace(0, 2 * np.pi, 40, endpoint=False); c, s = np.cos(a), np.sin(a); r = (np.abs(c) ** 3 + np.abs(s) ** 3) ** (-1 / 3); x = c * r * .60; y = e[1] + .02 + s * r * np.where(s > 0, .27, .43); x *= 1 - .34 * np.clip(-s, 0, 1) ** 2
    head = b[b[:, 1] > e[1] - 1.2]; near = cKDTree(head[head[:, 2] > .6][:, :2]); face = lambda x, y: head[head[:, 2] > .6][near.query(np.stack([x, y], 1), k=5)[1]][:, :, 2].max(1); zf = face(x, y)
    for _ in range(6): zf = (np.roll(zf, 1) + 2 * zf + np.roll(zf, -1)) / 4
    nose = head[np.abs(head[:, 0]) < .1][:, 2].max(); front = nose + .10 - (x / .6) ** 2 * .10; mid = np.array([0, e[1] - .05, 0])
    def row(k, z): q = np.stack([x, y, 0 * x], 1); q[:, :2] = mid[:2] + (q[:, :2] - mid[:2]) * k; q[:, 2] = z; return q
    v, t = strip(np.array([row(1.06, zf - .02), row(1.12, zf + .05), row(1.04, zf * .5 + front * .5), row(1.06, front - .05), row(1.05, front), row(.95, front + .015), row(.92, front - .02), row(.93, zf + .06)]), closed=True); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); m = v[t].mean(1); sel = np.arange(len(t)) % (len(t) // 2) < 160; d = (f * (m - np.array([0, e[1] - .05, 0]) * 1) * [1, 1, 0])[sel].sum(); t = t if d > 0 else t[:, ::-1]
    th = np.linspace(.62, 2 * np.pi - .62, 26); q = np.stack([np.sin(th) * .95, np.full(26, e[1] + .03), .35 + np.cos(th) * 1.25], 1); sk = g.Collider(b, fit.body_n, np.ones((1, len(b)), bool)); n, pl = sk.plane(q); inner = pl + n * .09; end = np.array([.60, e[1] + .02, front[0] - .12]); inner = np.vstack([end, inner[1:-1], end * [-1, 1, 1]])
    for _ in range(3): inner[1:-1] = (inner[:-2] + 2 * inner[1:-1] + inner[2:]) / 4
    return [Piece("mask", v, t, bone_weights(len(v), head=1), slot=slot, mode="strip", tris=520, rigid="head", smooth=1)] + [tube("mask-strap", inner, .10, slot, dict(head=1), 6, tris=200, flat=.22, rigid="head")]


def fins(fit, slot="fin", length=3.6):
    """Full-foot fins: a rubber pocket, two rails and a flexing blade."""
    out, lift = shoes(fit, shaft=.62, sole=.12, slot="pocket", sole_slot="pocket", out=.05, tris=360)
    for s, sx in (("L", 1), ("R", -1)):
        a, b = fit.J[f"foot.{s}"], fit.J[f"toe2-1.{s}"]; d = unit((b - a) * [1, 0, 1]); side = np.array([d[2], 0, -d[0]]); rows = []
        for u in np.linspace(0, 1, 12):
            w = np.interp(u, [0, .15, .6, .94, 1], [.46, .56, .82, .98, .90]); th = np.interp(u, [0, .2, 1], [.30, .10, .035]); rail = np.interp(u, [0, .2, 1], [.34, .22, .06]); c = b + d * (.10 + u * length) + UP * (.18 - b[1] - .28 * u); notch = d * -.35 * u ** 6
            rows.append([c + side * x * w + UP * y + d * 0 + (notch * .35 if abs(x) < .3 else 0) for x, y in ((-1, rail), (-.90, rail), (-.84, th), (0, th), (.84, th), (.90, rail), (1, rail), (1, -rail), (.90, -rail), (.84, -th), (0, -th), (-.84, -th), (-.90, -rail), (-1, -rail))])
        v, t = strip(np.array(rows), closed=True); m = len(rows[0]); t = outward(v, t, np.repeat(np.array(rows).mean(1), m, 0)); W = bone_weights(len(v), **{f"toe{s}": 1}); cap = np.stack([np.zeros(m - 2, int), np.arange(1, m - 1), np.arange(2, m)], 1) + 11 * m; f = np.cross(v[cap[:, 1]] - v[cap[:, 0]], v[cap[:, 2]] - v[cap[:, 0]]).sum(0); t = np.vstack([t, cap if f @ d > 0 else cap[:, ::-1]])
        out.append(Piece(f"blade{s}", v, t, W, slot=slot, mode="box", tris=300, smooth=0))
    return out, lift


def tank(fit, back, ny):
    """A small cylinder on a harness plate, with a valve, hose and mouthpiece."""
    ch = dict(chest=.8, spine2=.2); z = back - .62; y = ny - 2.9; e = fit.J["eye.L"]; b = fit.body; lips = np.array([0, e[1] - .72, b[(np.abs(b[:, 0]) < .12) & (np.abs(b[:, 1] - e[1] + .72) < .12)][:, 2].max()])
    cyl = tube("tank", [[0, y + k * 1.9, z] for k in (-1, -.98, -.9, .78, .92, 1.0, 1.02)], [.30, .46, .55, .55, .42, .18, .12], "tank", ch, 16, tris=260); reg = box("reg", lips + [0, -.02, .20], (.46, .36, .26), .12, dict(head=.75, jaw=.25), "mask", tris=70); reg.rigid = "head"
    hose = tube("hose", resample(np.array([[0, y + 2.05, z + .05], [-.55, y + 2.35, z + .35], [-1.02, ny - .42, .05], [-.95, ny - .55, .95], [-.55, e[1] - 1.05, 1.55], [-.20, lips[1] - .03, lips[2] + .16]]), 14), .055, "mask", None, 6, tris=150, W=lambda v: np.where((v[:, 1] > ny + .35)[:, None], bone_weights(len(v), head=1), bone_weights(len(v), **ch)))
    return [cyl, box("valve", (0, y + 2.08, z), (.34, .24, .24), .05, ch, "metal", tris=40), box("plate", (0, y + .15, back - .06), (1.05, 2.5, .10), .05, ch, "mask", tris=50), box("band", (0, y - .4, z + .02), (1.18, .22, 1.16), .10, ch, "mask", tris=50), box("band2", (0, y + .8, z + .02), (1.18, .22, 1.16), .10, ch, "mask", tris=50), hose, reg]
