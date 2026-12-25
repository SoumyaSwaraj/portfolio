"""Atlas packing, level-of-detail meshes and normal/occlusion baking for one outfit."""
import ctypes
import numpy as np
import scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from scipy.ndimage import distance_transform_edt, gaussian_filter
import meshoptimizer as mo
import geom as g, preview
from raster import Raster, smooth


def charts(p):
    """Split a piece into flat panels. Returns new vertices' source index, faces, chart id per face and uv in decimetres."""
    v, t = p.v, p.t; f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); f /= np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-12)
    if p.mode == "box": key = np.argmax(np.abs(f) * [1, 1.02, 1.04], axis=1) * 2 + (np.take_along_axis(f, np.argmax(np.abs(f) * [1, 1.02, 1.04], axis=1)[:, None], 1)[:, 0] > 0)
    elif p.panel is not None: key = p.panel.astype(int)
    else: key = np.zeros(len(t), int)
    if p.mode == "strip" and p.panel is None: c = v[t].mean(1); key = (c[:, 0] > 0).astype(int) + 2 * (c[:, 2] > v[:, 2].mean()) if len(t) > 40 else key
    key = settle(t, key, len(v)) if p.mode != "strip" and not p.exact else key
    # Split faces of one key into connected pieces.
    e = np.concatenate([np.stack([t[:, i] + len(v) * (key - key.min()), t[:, (i + 1) % 3] + len(v) * (key - key.min())], 1) for i in range(3)]); n = len(v) * (key.max() - key.min() + 1)
    _, lab = connected_components(sp.csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), False); cid = lab[t[:, 0] + len(v) * (key - key.min())]; _, cid = np.unique(cid, return_inverse=True)
    src, T, UV, o = [], np.zeros_like(t), [], 0
    for c in range(cid.max() + 1):
        m = cid == c; k, inv = np.unique(t[m], return_inverse=True); T[m] = inv.reshape(-1, 3) + o; q = v[k]; src.append(k); o += len(k); lt = inv.reshape(-1, 3)
        if p.mode == "box" or len(lt) < 6:
            nn = f[m].mean(0); nn /= max(np.linalg.norm(nn), 1e-9); up = np.array([0, 1., 0]) if abs(nn[1]) < .8 else np.array([0, 0, -1.]); s = np.cross(up, nn); s /= np.linalg.norm(s); up = np.cross(nn, s); uv = np.stack([q @ s, -(q @ up)], 1)
        else:
            d = p.down[m] if p.down is not None else np.tile([0, -1., 0], (m.sum(), 1)) + f[m] * 0
            uv = g.flatten(q, lt, d)
        UV.append((uv - uv.min(0)) * p.scale)
    return np.concatenate(src), T, cid, UV


def settle(t, key, n):
    """Majority vote so panel borders do not zigzag."""
    for _ in range(4):
        k = key.max() + 1; H = np.zeros((n, k))
        for i in range(3): np.add.at(H, (t[:, i], key), 1)
        key = (H[t].sum(1) + np.eye(k)[key] * 2).argmax(1)
    return key


def pack(uvs, pad):
    """Shelf packing; returns offsets and the side of the square in decimetres. Panels stay upright so the weave does too."""
    sz = np.array([u.max(0) for u in uvs]) + pad; order = np.argsort(-sz[:, 1]); lo, hi = np.sqrt(sz.prod(1).sum()), np.sqrt(sz.prod(1).sum()) * 3
    def attempt(S):
        off = np.zeros((len(uvs), 2)); sky = np.zeros(256); u = S / 256
        for i in order:
            w = int(np.ceil(sz[i, 0] / u)); best = None
            if w > 256: return None
            win = np.lib.stride_tricks.sliding_window_view(sky, w).max(1); j = int(np.argmin(win)); y = win[j]
            if y + sz[i, 1] > S: return None
            off[i] = [j * u + pad / 2, y + pad / 2]; sky[j:j + w] = y + sz[i, 1]
        return off
    for _ in range(18):
        mid = (lo + hi) / 2
        if attempt(mid) is None: lo = mid
        else: hi = mid
    return attempt(hi), hi


_simplify = mo.simplifier.lib.meshopt_simplifyWithAttributes
_u, _f, _z = ctypes.POINTER(ctypes.c_uint), ctypes.POINTER(ctypes.c_float), ctypes.c_size_t
_simplify.argtypes = [_u, _u, _z, _f, _z, _z, _f, _z, _f, _z, ctypes.POINTER(ctypes.c_ubyte), _z, ctypes.c_float, ctypes.c_uint, _f]; _simplify.restype = _z


def simplify(v, t, target, attrs, weights, err=.2, options=0):
    idx = np.ascontiguousarray(t.ravel(), np.uint32); out = np.zeros_like(idx); v, attrs, w = (np.ascontiguousarray(a, np.float32) for a in (v, attrs, weights)); p = lambda a, k: a.ctypes.data_as(k)
    n = _simplify(p(out, _u), p(idx, _u), len(idx), p(v, _f), len(v), 12, p(attrs, _f), attrs.shape[1] * 4, p(w, _f), len(w), None, int(target) * 3, err, options, None)
    return out[:n].reshape(-1, 3).astype(int)


def smooth_normals(v, t, k):
    n = g.normals(v, t)
    if k:
        L = g.laplacian(t, len(v))
        for _ in range(k): n = n * .4 + .6 * (L @ n); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    return n


class Outfit:
    """Joined pieces: fine mesh, atlas uv, three index buffers and baked maps."""
    def __init__(self, pieces, slots, pad=.10):
        self.pieces = pieces; self.slots = slots; off, UV, parts, no = 0, [], [], 0
        for p in pieces:
            src, t, cid, uv = charts(p); parts.append((p, src, t, cid, uv)); UV += uv
        place, S = pack(UV, pad); self.side = S; k = 0
        V, T, UVS, N, W, SL, IN, self.ranges, self.lods, C, Q = [], [], [], [], [], [], [], [], [[], [], []], [], []
        for p, src, t, cid, uv in parts:
            u = np.concatenate([a + place[k + i] for i, a in enumerate(uv)]); k += len(uv); v = p.v[src]; n = smooth_normals(p.v, p.t, p.smooth)[src]
            u = u / S; u[:, 1] = 1 - u[:, 1]; attrs = np.concatenate([n, u * 4], 1); lod = []; cur = t
            for i, f in enumerate((.76, .26, .07)):
                goal = max(int(p.tris * f), 12 if i < 2 else 6)
                if goal < len(cur): cur = simplify(v, cur, goal, attrs, [.35, .35, .35, .15, .15], err=.05 if i == 0 else .25 if i == 1 else 1.0)
                lod.append(cur)
            if p.inner: lod[1] = lod[1][:0]; lod[2] = lod[2][:0]
            for L, l in zip(self.lods, lod): L.append(l + off)
            V.append(v); T.append(t + off); UVS.append(u); N.append(n); W.append(p.W[src]); SL.append(np.full(len(v), slots.index(p.slot))); self.ranges.append((p, off, off + len(v), src)); C.append(cid + no); no += cid.max() + 1; off += len(v)
        self.v, self.t, self.uv, self.n, self.W, self.slot, self.chart = map(np.concatenate, (V, T, UVS, N, W, SL, C)); self.lods = [np.concatenate(l) for l in self.lods]

    def bake(self, size, body, rays=48):
        """nx, ny, occlusion and mask. The normal map holds what the near mesh lost: folds, seams, stitching."""
        fine = Raster(self.uv, self.t, size); low = Raster(self.uv, self.lods[0], size); px = self.side / size; P = fine.sample(self.v)
        NF = np.concatenate([g.normals(p.v, p.t)[src] for p, _, _, src in self.ranges]); nf = fine.sample(NF); nl = low.sample(self.n); norm = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9); nf, nl = norm(nf), norm(nl)
        # Panel-space axes from the position map; panels are laid out with v running down the cloth.
        cid = np.where(fine.mask, self.chart[fine.pid], -1); piece = np.zeros(len(self.v), int)
        for i, (_, a, b, _) in enumerate(self.ranges): piece[a:b] = i
        pid = np.where(fine.mask, piece[self.t[fine.pid][..., 0]], -1); h = np.zeros((size, size)); mask = np.zeros((size, size))
        yy, xx = np.mgrid[0:size, 0:size]; uvd = np.stack([xx, yy], -1) * px
        for i, (p, _, _, _) in enumerate(self.ranges):
            m = pid == i
            if not m.any() or p.paint is None: continue
            ys, xs = np.where(m); b = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1)); s = p.scale
            e = np.full(m[b].shape, 9.); e[m[b]] = cKDTree(p.seams).query(P[b][m[b]], distance_upper_bound=.4)[0] if p.seams is not None else 9.; hh, mm = p.paint(dict(P=P[b], N=nf[b], edge=np.minimum(e, 9), uv=uvd[b] / s)); h[b] = np.where(m[b], hh * s, h[b]); mask[b] = np.where(m[b], mm, mask[b])
        grad = lambda a, ax: (np.roll(a, -1, ax) - np.roll(a, 1, ax)) * .5
        tx = norm(grad(P, 1)); ty = -grad(P, 0); tx = norm(tx - nl * (tx * nl).sum(-1, keepdims=True)); ty = norm(np.cross(nl, tx)); flip = np.sign((ty * -grad(P, 0)).sum(-1, keepdims=True)); ty = ty * np.where(flip == 0, 1, flip)
        inside = distance_transform_edt(fine.mask) > 1.5; dx, dy = grad(h, 1) / px, -grad(h, 0) / px; lim = lambda a: np.clip(np.where(inside, a, 0), -.8, .8); dx, dy = lim(dx), lim(dy)
        z = np.maximum((nf * nl).sum(-1), .2); nx, ny = (nf * tx).sum(-1) / z, (nf * ty).sum(-1) / z; nx, ny = np.where(inside, nx, 0) - dx, np.where(inside, ny, 0) - dy; l = np.sqrt(nx ** 2 + ny ** 2 + 1); nx, ny = nx / l, ny / l
        # Occlusion against the whole dressed figure at a quarter of the resolution.
        q = max(size // 4, 128); r = Raster(self.uv, self.t, q); m = r.mask; o = r.sample(self.v)[m]; n = norm(r.sample(NF))[m]; vb, tb = body; s = preview.scene(np.vstack([self.v, vb]), np.vstack([self.t, tb + len(self.v)])); rng = np.random.default_rng(1); acc = np.zeros(len(o))
        for _ in range(rays):
            d = rng.normal(size=o.shape); d /= np.linalg.norm(d, axis=1, keepdims=True); d = d + n * 1.02; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9); hit = s.run((o + n * .025).astype(np.float32), d.astype(np.float32), output=1); acc += np.where(hit["primID"] >= 0, 1 - np.clip(hit["tfar"] / 2.2, 0, 1) ** .6, 0)
        ao = np.ones((q, q)); ao[m] = 1 - acc / rays; ao = ao[r.near[0], r.near[1]]
        from PIL import Image
        ao = np.asarray(Image.fromarray(gaussian_filter(ao, .8).astype(np.float32)).resize((size, size), 2)); ao = ao * (1 - .35 * smooth(.0, -.012, h * 1.0))
        k = lambda a: np.clip(fine.pad(a), 0, 1)
        return dict(nx=k(nx * .5 + .5), ny=k(ny * .5 + .5), ao=k(ao), mask=k(mask))
