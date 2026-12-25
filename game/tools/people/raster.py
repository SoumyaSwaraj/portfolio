"""UV-space rasteriser: per-texel triangle id and barycentrics, with gutter filling."""
import numpy as np
from numba import njit
from scipy.ndimage import distance_transform_edt


@njit(cache=True)
def _fill(uv, t, size, pid, bary):
    for f in range(len(t)):
        a, b, c = uv[t[f, 0]], uv[t[f, 1]], uv[t[f, 2]]
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-14: continue
        x0, x1 = int(max(min(a[0], b[0], c[0]) - 1, 0)), int(min(max(a[0], b[0], c[0]) + 2, size))
        y0, y1 = int(max(min(a[1], b[1], c[1]) - 1, 0)), int(min(max(a[1], b[1], c[1]) + 2, size))
        for y in range(y0, y1):
            for x in range(x0, x1):
                px, py = x + .5, y + .5
                v = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / d
                w = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / d
                if v >= -1e-6 and w >= -1e-6 and v + w <= 1 + 1e-6: pid[y, x] = f; bary[y, x, 0] = 1 - v - w; bary[y, x, 1] = v; bary[y, x, 2] = w


class Raster:
    """uv in 0..1 with v up; images are stored top row first like any texture file."""
    def __init__(self, uv, t, size):
        self.t, self.size = t, size; p = np.stack([uv[:, 0], 1 - uv[:, 1]], 1) * size
        self.pid = np.full((size, size), -1, np.int64); self.bary = np.zeros((size, size, 3)); _fill(p.astype(float), t.astype(np.int64), size, self.pid, self.bary)
        self.mask = self.pid >= 0; self.near = distance_transform_edt(~self.mask, return_distances=False, return_indices=True)

    def sample(self, attr):
        attr = np.asarray(attr, float); out = np.zeros((self.size, self.size) + attr.shape[1:]); f = self.t[self.pid[self.mask]]; b = self.bary[self.mask]
        out[self.mask] = np.einsum("ij...,ij->i...", attr[f], b); return out[self.near[0], self.near[1]]

    def pad(self, img): return img[self.near[0], self.near[1]]


def height_normal(h, pos, strength=1.0):
    """Tangent-space normal (x right, y up) of a height map in the same units as the position map."""
    def grad(a, ax): return (np.roll(a, -1, ax) - np.roll(a, 1, ax)) * .5
    sx = np.linalg.norm(grad(pos, 1), axis=-1); sy = np.linalg.norm(grad(pos, 0), axis=-1); lim = lambda s: np.clip(s, max(np.percentile(s, 10), 1e-5), np.percentile(s, 95))
    nx, ny = -grad(h, 1) / lim(sx) * strength, grad(h, 0) / lim(sy) * strength; l = np.sqrt(nx * nx + ny * ny + 1)
    return np.stack([nx / l, ny / l, 1 / l], -1)


@njit(cache=True)
def _hash(x, y, z, s):
    h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 144665) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF) / 16777215.0


@njit(cache=True)
def noise3(p, seed):
    out = np.empty(len(p))
    for i in range(len(p)):
        x, y, z = p[i]; ix, iy, iz = int(np.floor(x)), int(np.floor(y)), int(np.floor(z)); fx, fy, fz = x - ix, y - iy, z - iz
        ux, uy, uz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz); s = 0.
        for a in range(2):
            for b in range(2):
                for c in range(2):
                    s += _hash(ix + a, iy + b, iz + c, seed) * (ux if a else 1 - ux) * (uy if b else 1 - uy) * (uz if c else 1 - uz)
        out[i] = s
    return out


@njit(cache=True)
def cells3(p, seed):
    """Distance to the nearest random point per unit cell, and that point's random value."""
    d = np.empty(len(p)); r = np.empty(len(p))
    for i in range(len(p)):
        x, y, z = p[i]; ix, iy, iz = int(np.floor(x)), int(np.floor(y)), int(np.floor(z)); best = 9.; val = 0.
        for a in range(-1, 2):
            for b in range(-1, 2):
                for c in range(-1, 2):
                    X, Y, Z = ix + a, iy + b, iz + c
                    q = (X + _hash(X, Y, Z, seed) - x) ** 2 + (Y + _hash(X, Y, Z, seed + 1) - y) ** 2 + (Z + _hash(X, Y, Z, seed + 2) - z) ** 2
                    if q < best: best = q; val = _hash(X, Y, Z, seed + 3)
        d[i] = np.sqrt(best); r[i] = val
    return d, r


def fbm(p, freq, octaves=4, seed=1):
    """Fractal noise in -1..1 for any (..., 3) array."""
    q = p.reshape(-1, 3); s = np.zeros(len(q)); a = .5; t = 0
    for o in range(octaves): s += a * (noise3(q * freq * 2 ** o + 17.3 * o, seed + o) * 2 - 1); t += a; a *= .5
    return (s / t).reshape(p.shape[:-1])


def cells(p, freq, seed=1):
    d, r = cells3(p.reshape(-1, 3) * freq, seed); return d.reshape(p.shape[:-1]), r.reshape(p.shape[:-1])


smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
