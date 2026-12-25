"""Mesh helpers: subdivision, clipping, taut hulls, cloth simulation, flattening."""
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import factorized
from scipy.spatial import cKDTree
from numba import njit


def compact(f, *attrs):
    """Drop unused vertices. Returns faces and the kept index list."""
    keep = np.unique(f); m = np.full(f.max() + 1, -1); m[keep] = np.arange(len(keep))
    return m[f], keep


def tris(q):
    q = np.asarray(q)
    if q.shape[1] == 3: return q
    alt = (np.arange(len(q)) % 2 == 0)[:, None]
    a = np.where(alt, q[:, [0, 1, 2]], q[:, [0, 1, 3]]); b = np.where(alt, q[:, [0, 2, 3]], q[:, [1, 2, 3]])
    t = np.concatenate([a, b]); return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def normals(v, t):
    n = np.zeros((len(v), 3)); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for i in range(3): np.add.at(n, t[:, i], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def edges(f):
    k = f.shape[1]; e = np.sort(np.concatenate([f[:, [i, (i + 1) % k]] for i in range(k)]), 1)
    u, inv, cnt = np.unique(e, axis=0, return_inverse=True, return_counts=True)
    return u, inv.reshape(k, -1).T, cnt


def subdivide(q, n):
    """Catmull-Clark on quads. Returns new quads and the sparse matrix from old to new vertices."""
    e, fe, cnt = edges(q); nf, ne = len(q), len(e)
    F = sp.csr_matrix((np.full(nf * 4, .25), (np.repeat(np.arange(nf), 4), q.ravel())), (nf, n))
    M = sp.csr_matrix((np.full(ne * 2, .5), (np.repeat(np.arange(ne), 2), e.ravel())), (ne, n))
    inner = cnt == 2
    EF = sp.csr_matrix((np.ones(nf * 4), (fe.ravel(), np.repeat(np.arange(nf), 4))), (ne, nf))
    D = lambda x: sp.diags(x)
    E = D(np.where(inner, .5, 1.)) @ M + D(np.where(inner, .25, 0.)) @ EF @ F
    val = np.bincount(e.ravel(), minlength=n).astype(float); vb = np.bincount(e[~inner].ravel(), minlength=n) > 0
    VF = sp.csr_matrix((np.ones(nf * 4), (q.ravel(), np.repeat(np.arange(nf), 4))), (n, nf))
    VE = sp.csr_matrix((np.ones(ne * 2), (e.ravel(), np.repeat(np.arange(ne), 2))), (n, ne))
    cf = np.maximum(np.asarray(VF.sum(1)).ravel(), 1); vv = np.maximum(val, 1)
    smooth = D(1 / vv) @ (D(1 / cf) @ VF @ F + 2 * D(1 / vv) @ VE @ M) + D((vv - 3) / vv)
    VEb = VE @ D((~inner).astype(float)); border = .5 * D(1. / np.maximum(np.asarray(VEb.sum(1)).ravel(), 1)) @ VEb @ M + .5 * sp.identity(n)
    V = D((~vb).astype(float)) @ smooth + D(vb.astype(float)) @ border
    a, b, c, d = q.T; ab, bc, cd, da = (fe[:, i] + n for i in range(4)); o = np.arange(nf) + n + ne
    nq = np.concatenate([np.stack(x, 1) for x in ((a, ab, o, da), (b, bc, o, ab), (c, cd, o, bc), (d, da, o, cd))])
    return nq, sp.vstack([V, E, F]).tocsr()


def clip(t, field, M):
    """Keep field > 0, cutting triangles on the zero line. M maps source vertices to mesh vertices."""
    inside = field > 0; k = inside[t].sum(1); out = [t[k == 3]]; new, cache = [], {}
    n = len(field)
    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cache:
            a, b = key; s = field[a] / (field[a] - field[b]); cache[key] = n + len(new); new.append((a, b, s))
        return cache[key]
    extra = []
    for tri in t[(k == 1) | (k == 2)]:
        ins = inside[tri]
        r = int(np.argmax(ins)) if ins.sum() == 1 else (int(np.argmin(ins)) + 1) % 3
        a, b, c = tri[r], tri[(r + 1) % 3], tri[(r + 2) % 3]
        if ins.sum() == 1: extra.append((a, cut(a, b), cut(a, c)))
        else: x, y = cut(b, c), cut(a, c); extra += [(a, b, x), (a, x, y)]
    if extra: out.append(np.array(extra))
    t = np.concatenate(out)
    if new:
        a, b, s = np.array([x[:2] for x in new]).T[0], np.array([x[:2] for x in new]).T[1], np.array([x[2] for x in new])
        M = sp.vstack([M, sp.diags(1 - s) @ M[a] + sp.diags(s) @ M[b]]).tocsr()
        field = np.concatenate([field, np.zeros(len(new))])
    t, keep = compact(t); return t, M[keep], field[keep]


def split(t, field, M):
    """Insert the zero line of a field as mesh edges, keeping both sides."""
    field = np.where(np.abs(field) < 1e-6, 1e-6, field); ins = field > 0; k = ins[t].sum(1); keep = t[(k == 0) | (k == 3)]; cut = t[(k == 1) | (k == 2)]
    if not len(cut): return t, M, field
    lone = np.where(ins[cut].sum(1) == 1, ins[cut].argmax(1), (~ins[cut]).argmax(1)); r = np.arange(len(cut)); a, b, c = (cut[r, (lone + i) % 3] for i in range(3)); n = len(field)
    e = np.sort(np.concatenate([np.stack([a, b], 1), np.stack([a, c], 1)]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.reshape(-1) + n; ab, ac = inv[:len(cut)], inv[len(cut):]
    s = field[u[:, 0]] / (field[u[:, 0]] - field[u[:, 1]]); new = sp.diags(1 - s) @ M[u[:, 0]] + sp.diags(s) @ M[u[:, 1]]
    return np.concatenate([keep, np.stack([a, ab, ac], 1), np.stack([ab, b, c], 1), np.stack([ab, c, ac], 1)]), sp.vstack([M, new]).tocsr(), np.concatenate([field, np.zeros(len(u))])


def laplacian(t, n):
    e, _, _ = edges(t); i, j = np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]]
    A = sp.csr_matrix((np.ones(len(i)), (i, j)), (n, n)); return sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A


def loops(t):
    """Ordered boundary vertex loops, following face winding."""
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); s = {(a, b) for a, b in e.tolist()}
    nxt = {a: b for a, b in s if (b, a) not in s}; out = []
    while nxt:
        a = next(iter(nxt)); loop = []
        while a in nxt: loop.append(a); a = nxt.pop(a)
        out.append(np.array(loop))
    return out


class Collider:
    """Nearest-surface push-out. With labels, cloth on one limb never sticks to another."""
    def __init__(self, v, n, member=None):
        self.v, self.n = v, n; member = np.ones((1, len(v)), bool) if member is None else member
        self.sets = [np.where(m)[0] for m in member]; self.trees = [cKDTree(v[s]) if len(s) else None for s in self.sets]

    def add(self, v, n, member):
        k = [np.zeros(len(self.v), bool) for _ in self.sets]
        for m, s in zip(k, self.sets): m[s] = True
        return Collider(np.concatenate([self.v, v]), np.concatenate([self.n, n]), np.concatenate([np.array(k), member], 1))

    def plane(self, x, label=None):
        label = np.zeros(len(x), int) if label is None else label; n = np.zeros_like(x); p = np.zeros_like(x)
        for l in np.unique(label):
            m = label == l; d, i = self.trees[l].query(x[m], k=4, workers=-1); i = self.sets[l][i]
            w = 1 / (d + 1e-3) ** 2; w = (w / w.sum(1, keepdims=True))[..., None]; n[m] = (self.n[i] * w).sum(1); p[m] = (self.v[i] * w).sum(1)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), p

    def push(self, x, margin, label=None):
        n, p = self.plane(x, label); return x + n * np.maximum(margin - ((x - p) * n).sum(1), 0)[:, None]


def taut(v, t, col, margin, label=None, steps=40, fix=None, k=.5):
    """Shrink a surface like a stretched membrane until it rests on the collider."""
    L = laplacian(t, len(v)); x = v.copy()
    for _ in range(steps):
        y = x + k * (L @ x - x)
        if fix is not None: y[fix] = v[fix]
        x = col.push(y, margin, label)
    return x


@njit(cache=True)
def _steps(x, vel, w, e, r, k, order, p, n, margin, mu, g, h, damp, subs):
    """Small-step position-based dynamics: many tiny steps with one constraint sweep each."""
    prev = x.copy()
    for _ in range(subs):
        for i in range(len(x)):
            if w[i] == 0: vel[i] = 0
            else: vel[i, 1] -= g * h
            for j in range(3): vel[i, j] *= damp; prev[i, j] = x[i, j]; x[i, j] += vel[i, j] * h
        for q in order:
            a, b = e[q, 0], e[q, 1]; s = w[a] + w[b]
            if s == 0: continue
            dx, dy, dz = x[a, 0] - x[b, 0], x[a, 1] - x[b, 1], x[a, 2] - x[b, 2]
            l = np.sqrt(dx * dx + dy * dy + dz * dz)
            if l < 1e-9: continue
            c = k[q] * (l - r[q]) / l / s
            x[a, 0] -= w[a] * c * dx; x[a, 1] -= w[a] * c * dy; x[a, 2] -= w[a] * c * dz
            x[b, 0] += w[b] * c * dx; x[b, 1] += w[b] * c * dy; x[b, 2] += w[b] * c * dz
        for i in range(len(x)):
            if w[i] == 0: continue
            d = (x[i, 0] - p[i, 0]) * n[i, 0] + (x[i, 1] - p[i, 1]) * n[i, 1] + (x[i, 2] - p[i, 2]) * n[i, 2] - margin[i]
            if d < 0:
                m0, m1, m2 = x[i, 0] - prev[i, 0], x[i, 1] - prev[i, 1], x[i, 2] - prev[i, 2]
                mn = m0 * n[i, 0] + m1 * n[i, 1] + m2 * n[i, 2]; tl = np.sqrt(max(m0 * m0 + m1 * m1 + m2 * m2 - mn * mn, 1e-18))
                f = min(1.0, mu * -d / tl); push = min(-d, .02)
                x[i, 0] += n[i, 0] * push - f * (m0 - mn * n[i, 0]); x[i, 1] += n[i, 1] * push - f * (m1 - mn * n[i, 1]); x[i, 2] += n[i, 2] * push - f * (m2 - mn * n[i, 2])
            for j in range(3): vel[i, j] = min(max((x[i, j] - prev[i, j]) / h, -12.), 12.)


def drape(v, t, rest, col, margin=.02, label=None, pins=None, frames=70, subs=20, bend=.02, mu=.5, seed=1, gravity=98., damp=.996, grow=1.):
    """Cloth settling under gravity. `rest` gives target edge lengths; units are decimetres and seconds."""
    rng = np.random.default_rng(seed); x = v + rng.normal(0, .008, v.shape); vel = np.zeros_like(x)
    e, fe, _ = edges(t); rl = rest(e)
    opp = t[:, [2, 0, 1]]; pair = np.full((len(e), 2), -1)
    for i in range(3):
        for q, o in zip(fe[:, i], opp[:, i]): pair[q, 0 if pair[q, 0] < 0 else 1] = o
    be = pair[(pair >= 0).all(1)]; br = np.linalg.norm(v[be[:, 0]] - v[be[:, 1]], axis=1) * grow
    E = np.concatenate([e, be]); R = np.concatenate([rl, br]); K = np.concatenate([np.full(len(e), .95), np.full(len(be), bend)])
    w = np.ones(len(v))
    if pins is not None: w[pins] = 0; x[pins] = v[pins]
    margin = np.broadcast_to(margin, len(v)).astype(float).copy(); order = rng.permutation(len(E))
    for _ in range(frames):
        n, p = col.plane(x, label); _steps(x, vel, w, E, R, K, order, p, n, margin, mu, gravity, 1 / 60 / subs, damp, subs)
    return col.push(x, margin * .8, label)


def flatten(v, t, down, stretch=None):
    """Near-isometric unwrap of one panel whose v axis follows the `down` direction field."""
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]; n = np.cross(b - a, c - a); A2 = np.linalg.norm(n, axis=1); n /= np.maximum(A2, 1e-12)[:, None]
    d = down - n * (down * n).sum(1)[:, None]; ln = np.linalg.norm(d, axis=1); d /= np.maximum(ln, 1e-6)[:, None]; s = np.cross(d, n)
    W = np.sqrt(A2) * (.05 + np.clip(ln, 0, 1)); G = []
    for x in (s, d):
        rows = np.repeat(np.arange(len(t)), 3)
        g = [np.cross(n, e) / np.maximum(A2, 1e-12)[:, None] for e in (c - b, a - c, b - a)]
        G.append((rows, t.ravel(), np.stack([(gi * x).sum(1) for gi in g], 1).ravel()))
    m, nv = len(t), len(v); D = lambda q: sp.csr_matrix((q[2] * W[q[0]], (q[0], q[1])), (m, nv))
    Gs, Gd = D(G[0]), D(G[1]); H = (Gs.T @ Gs + Gd.T @ Gd + sp.identity(nv) * 1e-9).tocsc(); solve = factorized(H)
    one = W if stretch is None else W * stretch
    return np.stack([solve(Gs.T @ one), solve(Gd.T @ W)], 1)
