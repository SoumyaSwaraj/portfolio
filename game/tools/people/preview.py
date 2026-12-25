"""Clay render of triangle meshes with embree, for judging shapes during the build."""
import numpy as np
from PIL import Image
from embreex import rtcore_scene as rtcs
from embreex.mesh_construction import TriangleMesh


def tris(q):
    q = np.asarray(q)
    if q.shape[1] == 3: return q
    t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def vnormals(v, t):
    n = np.zeros_like(v); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for i in range(3): np.add.at(n, t[:, i], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def scene(v, t):
    s = rtcs.EmbreeScene(); TriangleMesh(s, v[t].astype(np.float32)); return s


def render(parts, centre, size, yaw=0, w=500, h=700, pitch=0):
    """parts: [(verts, faces, colour)]; orthographic view covering `size` units of height."""
    V, T, C, N, o = [], [], [], [], 0
    for v, f, c in parts:
        t = tris(f); V.append(v); T.append(t + o); C.append(np.broadcast_to(c, (len(t), 3))); N.append(vnormals(v, t)); o += len(v)
    V, T, C, N = map(np.concatenate, (V, T, C, N)); s = scene(V, T)
    cy, sy, cp, sp = np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch)
    fwd = -np.array([sy * cp, sp, cy * cp]); right = np.array([cy, 0, -sy]); up = np.cross(right, fwd)
    ys, xs = np.mgrid[0:h, 0:w]; px = size / h
    o3 = centre + ((xs.ravel() - w / 2) * px)[:, None] * right + ((h / 2 - ys.ravel()) * px)[:, None] * up - fwd * 50
    hit = s.run(o3.astype(np.float32), np.broadcast_to(fwd, o3.shape).astype(np.float32).copy(), output=1)
    ok = hit["primID"] >= 0; pid = hit["primID"][ok]; u, vv = hit["u"][ok], hit["v"][ok]
    n = N[T[pid]]; n = n[:, 0] * (1 - u - vv)[:, None] + n[:, 1] * u[:, None] + n[:, 2] * vv[:, None]
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); n *= np.where((n @ fwd) > 0, -1, 1)[:, None]
    p = o3[ok] + fwd * hit["tfar"][ok][:, None]
    L = right * .55 + up * .6 - fwd * .6; L /= np.linalg.norm(L)
    sh = s.run((p + n * .02).astype(np.float32), np.broadcast_to(L, p.shape).astype(np.float32).copy(), query="OCCLUDED")
    lit = np.clip(n @ L, 0, 1) * np.where(np.asarray(sh) >= 0, 0.0, 1)
    col = C[pid] * (0.95 * lit + 0.22 + 0.16 * (n @ up))[:, None]
    img = np.full((h * w, 3), .32); img[ok] = np.clip(col, 0, 1) ** (1 / 2.2)
    return Image.fromarray((img.reshape(h, w, 3) * 255).astype(np.uint8))


def sheet(images, file, cols=None):
    cols = cols or len(images); w, h = images[0].size; rows = -(-len(images) // cols)
    out = Image.new("RGB", (w * cols, h * rows))
    for i, im in enumerate(images): out.paste(im, (i % cols * w, i // cols * h))
    out.save(file)
