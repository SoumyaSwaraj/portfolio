"""Builds game/assets/people. Usage: python build.py [--only look,look] (needs numpy scipy pillow numba embreex meshoptimizer cloudpickle).
Outputs one binary per group (gzip, see people-assets.js for the layout) and WebP maps."""
import argparse, gzip, json, os, time
import cloudpickle as pickle
import numpy as np
from scipy.spatial import cKDTree
import mh, rig, geom as g, garments as G, parts, outfits, bake, skin, looks, preview
import hair as H

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "../../assets/people"); os.makedirs(OUT, exist_ok=True)
Q = 3200.0  # position units per decimetre; origin sits at (0, 9.5, 0)


class Pack:
    def __init__(self): self.buf, self.n = [], 0
    def add(self, a, dtype, delta=False):
        a = np.ascontiguousarray(a); a = np.round(a) if a.dtype.kind == "f" else a; a = a.astype(dtype); pad = -self.n % 4
        if pad: self.buf.append(b"\0" * pad); self.n += pad
        if delta:  # planar byte-split deltas compress to about half
            u = {2: np.uint16, 1: np.uint8}[a.itemsize]; b = a.view(u).reshape(len(a), -1); d = np.diff(b, axis=0, prepend=b[:1] * 0).astype(u); raw = d.T.tobytes()
            if a.itemsize == 2: r = np.frombuffer(raw, np.uint8); raw = np.concatenate([r[0::2], r[1::2]]).tobytes()
        else: raw = a.tobytes()
        o = self.n; self.buf.append(raw); self.n += len(raw); return [o, a.size, {"int16": 0, "uint16": 1, "int8": 2, "uint8": 3}[str(np.dtype(dtype))], (a.shape[1] if a.ndim > 1 else 1) * (1 if delta else 0)]
    def write(self, path, head):
        h = json.dumps(head, separators=(",", ":")).encode(); h += b" " * (-len(h) % 4); raw = np.uint32([len(h)]).tobytes() + h + b"".join(self.buf)
        with open(path, "wb") as f: f.write(gzip.compress(raw, 9, mtime=0))
        return os.path.getsize(path)


def octahedral(n):
    n = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9); s = np.where(n[:, :2] >= 0, 1, -1); p = np.where(n[:, 2:] < 0, (1 - np.abs(n[:, 1::-1])) * s, n[:, :2]); return p * 127


def top4(W):
    i = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, i, 1); w = w / w.sum(1, keepdims=True); q = np.floor(w * 255); q[:, 0] += 255 - q.sum(1); return np.where(q > 0, i, 0), q


def tidy(v, lods):
    """Vertex order that follows the near mesh, so deltas stay small; drops vertices no level uses."""
    seq = np.concatenate([np.ascontiguousarray(l.ravel()) for l in lods]); _, first = np.unique(seq, return_index=True); keep = seq[np.sort(first)]; m = np.full(len(v), -1); m[keep] = np.arange(len(keep)); return keep, [m[l] for l in lods]


def order_tris(t):
    import meshoptimizer as mo
    if not len(t): return t
    out = np.zeros(t.size, np.uint32); mo.optimize_vertex_cache(out, np.ascontiguousarray(t.ravel(), np.uint32), t.size, int(t.max()) + 1); return out.reshape(-1, 3).astype(int)


def skin_part(base, S):
    """Skin levels of detail: the face keeps its density, everything else is thinned."""
    v = S.v[S.src]; t = preview.tris(S.faces); lab = np.tile(np.arange(len(S.faces)), 2); q = np.concatenate([S.faces[:, [0, 1, 2]], S.faces[:, [0, 2, 3]]]); ok = (q[:, 0] != q[:, 1]) & (q[:, 1] != q[:, 2]) & (q[:, 0] != q[:, 2]); lab = lab[ok]; t = q[ok]
    fs = S.face_src[lab]; n = g.normals(S.v, preview.tris(S.q))[S.src]; P = S.part; c = S.v[S.q].mean(1); arms = P["torso"] & (np.abs(c[:, 0]) > 1.75) & (c[:, 1] > 8)
    face = S.head & (c[:, 2] > .55) & (c[:, 1] > 14.95); groups = [("face", face, 3300, 620, 120), ("head", S.head & ~face, 850, 230, 60), ("inner", S.inner, 200, 0, 0)] + [(f"sock{s}", P[f"sock{s}"], 170, 0, 0) for s in "LR"]
    groups += [(f"hand{s}", P[f"hand{s}"], 900, 200, 40) for s in "LR"] + [(f"foot{s}", P[f"foot{s}"], 480, 110, 26) for s in "LR"] + [("arms", arms & ~S.head, 600, 210, 60), ("trunk", P["torso"] & ~S.head & ~arms, 1200, 360, 100)]
    lods = [[], [], []]; region = S.region()
    for _, m, *goal in groups:
        cur = t[m[fs]]; at = np.concatenate([n, S.uv[S.src * 0 + np.arange(len(v))] * 6], 1)
        for i, k in enumerate(goal):
            cur = bake.simplify(v, cur, k, at, [.5, .5, .5, .12, .12], err=[.03, .2, 1][i]) if 0 < k < len(cur) else cur[:0] if k == 0 else cur; lods[i].append(cur)
    lods = [np.concatenate(l) for l in lods]; keep, lods = tidy(v, lods); return dict(src=S.src[keep], uv=S.uv[keep], region=region[keep], ao=S.ao[S.src[keep]], lods=[order_tris(l) for l in lods])


def transfer(ref, fit, p, W=None, rigid=False, k=16):
    """Carry clothing from the body it was draped on to another body by averaging nearby skin motion."""
    if ref is fit: return p
    d, i = ref.tree.query(p, k=k); w = np.exp(-(d / (d[:, :1] + .12)) ** 2); w /= w.sum(1, keepdims=True); D = fit.body - ref.body; return p + (D[i] * w[..., None]).sum(1)


def separate(fit, v, n, lift=.02):
    """Final safety push so transferred cloth never dips under skin."""
    d, i = fit.tree.query(v); h = ((v - fit.dressed[i]) * fit.body_n[i]).sum(1); m = (d < .5) & (h < lift); v = v.copy(); v[m] += fit.body_n[i[m]] * np.minimum(lift - h[m], .12)[:, None]; return v


def hidden(fit, S, sk, meshes, reach=1.7):
    """Skin faces fully covered by clothing."""
    v = np.concatenate([m[0] for m in meshes]); o, T = 0, []
    for m in meshes: T.append(m[1] + o); o += len(m[0])
    s = preview.scene(v, np.concatenate(T)); b = fit.body; n = fit.body_n; cov = np.ones(len(b), bool); rng = np.random.default_rng(5)
    for j in range(5):
        d = n + rng.normal(size=n.shape) * (0 if j == 0 else .28); d /= np.linalg.norm(d, axis=1, keepdims=True); r = s.run((b - n * .02).astype(np.float32), d.astype(np.float32), output=1); cov &= (r["primID"] >= 0) & (r["tfar"] < reach)
    L = g.laplacian(preview.tris(S.q), len(b))
    fit.pressed = b - n * (.07 * np.asarray(L @ cov.astype(float)).ravel() * cov)[:, None]  # skin just inside an opening must not poke out
    cov = cov & (np.asarray(L @ cov.astype(float)).ravel() > .999); c = cov[sk["src"]]; return [~c[l].all(1) for l in sk["lods"]]


def cached(name, make):
    f = os.path.join(mh.CACHE, "stage", name + ".pkl"); os.makedirs(os.path.dirname(f), exist_ok=True)
    if os.path.exists(f): return pickle.load(open(f, "rb"))
    v = make(); pickle.dump(v, open(f, "wb")); return v


def save(img, name, quality):
    f = os.path.join(OUT, name); img.save(f, "WEBP", quality=quality, method=6); return os.path.getsize(f)


def fit_of(base, spec):
    f = G.Fit(base, mh.morph(base, **spec)); f.tree = cKDTree(f.body); return f


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--only"); ap.add_argument("--no-maps", action="store_true"); ap.add_argument("--skin", action="store_true"); a = ap.parse_args(); base = mh.Base(); t0 = time.time(); S = skin.Skin(base); sk = skin_part(base, S); W = rig.weight_matrix(base)
    log = lambda *x: print(f"{time.time() - t0:6.1f}s", *x, flush=True)
    if a.skin or not os.path.exists(os.path.join(OUT, "skin-color.webp")):
        from PIL import Image
        m = S.paint(2048); log("skin", save(Image.fromarray(np.round(m["color"] * 255).astype(np.uint8)), "skin-color.webp", 86), save(skin.panels(m, ["nx", "ny", "hair", "rough"]), "skin-maps.webp", 62), save(H.sheet(512), "hair.webp", 80))
    log("skin levels", [len(l) for l in sk["lods"]], len(sk["src"]))
    want = a.only.split(",") if a.only else None; report = {}
    for group, ids in looks.GROUPS.items():
        ids = [i for i in ids if not want or i in want]
        if not ids: continue
        pk = Pack(); wi, wq = top4(W[:13380][sk["src"]]); eye = parts.eyes(fit_of(base, dict(race=(.5, .35, .15))))
        head = dict(bones=rig.NAMES, parent=[-1 if rig.BONES[n][0] is None else rig.INDEX[rig.BONES[n][0]] for n in rig.NAMES], q=Q, outfits={}, hair={}, people={})
        if group == "core": head["skin"] = dict(n=len(sk["src"]), uv=pk.add(sk["uv"] * 65535, np.uint16, True), bi=pk.add(wi, np.uint8, True), bw=pk.add(wq, np.uint8, True), aux=pk.add(np.stack([sk["region"] * 255, sk["ao"] * 255], 1), np.uint8, True), idx=[pk.add(l.ravel(), np.uint16, True) for l in sk["lods"]])
        ev, et, eu, ew = (np.concatenate(x) for x in zip(eye[0], (eye[1][0], eye[1][1] + len(eye[0][0]), eye[1][2], eye[1][3]))); ei, eq = top4(ew)
        if group == "core": head["eyes"] = dict(n=len(ev), uv=pk.add(eu * 65535, np.uint16, True), bi=pk.add(ei, np.uint8, True), bw=pk.add(eq, np.uint8, True), idx=pk.add(et.ravel(), np.uint16, True))
        fits = {}
        for i in ids:
            L = looks.LOOKS[i]; kind = L["outfit"]; ref = fits.setdefault(("ref", looks.OUTFITS[kind]), fit_of(base, looks.REF[looks.OUTFITS[kind]])); fit = fit_of(base, L["body"])
            pieces, lift = cached(kind, lambda: getattr(outfits, kind)(ref)); slots = list(dict.fromkeys(p.slot for p in pieces))
            if kind not in head["outfits"]:
                o = cached(kind + ".mesh", lambda: bake.Outfit(pieces, slots))
                if not a.no_maps: log(kind, "maps", save(skin.panels(o.bake(1024, (ref.body, ref.skin)), ["nx", "ny", "ao", "mask"]), f"{kind}.webp", 78))
                keep, lods = tidy(o.v, o.lods); piece = np.concatenate([np.full(b - a_, j) for j, (_, a_, b, _) in enumerate(o.ranges)]); lods = [order_tris(l) for l in lods]; o.keep, o.kept = keep, lods; ci, cq = top4(o.W[keep])
                head["outfits"][kind] = dict(n=len(keep), side=o.side / 10, slots=slots, uv=pk.add(o.uv[keep] * 65535, np.uint16, True), bi=pk.add(ci, np.uint8, True), bw=pk.add(cq, np.uint8, True), slot=pk.add(o.slot[keep], np.uint8, True), idx=[pk.add(l.ravel(), np.uint16, True) for l in lods]); fits[kind] = (o, ref, lift); log(kind, "side", round(o.side, 1), [len(l) for l in lods], len(keep))
            o, ref, lift = fits[kind]; joints = rig.joints(fit.J); P, N, meshes = [], [], []
            for p, a_, b, src in o.ranges:
                if p.rigid: v = parts.place_rigid(ref, fit, p)
                else: v = transfer(ref, fit, p.v)
                if p.mode == "cloth" and ref is not fit: v = separate(fit, v, None)
                P.append(v[src]); N.append(bake.smooth_normals(v, p.t, p.smooth)[src]); meshes.append((v, p.t))
            P, N = np.concatenate(P)[o.keep], np.concatenate(N)[o.keep]
            if L.get("gear"): head["people"][i] = dict(outfit=kind, lift=round(lift / 10, 4), cloth=dict(pos=pk.add((P - [0, 9.5, 0]) * Q, np.int16, True), nor=pk.add(octahedral(N), np.int8, True))); continue
            show = hidden(fit, S, sk, meshes); used = np.zeros(len(sk["src"]), bool); used[np.concatenate([l[m].ravel() for l, m in zip(sk["lods"], show)])] = True
            pos = lambda v: pk.add((v - [0, 9.5, 0]) * Q, np.int16, True); nor = lambda n: pk.add(octahedral(n), np.int8, True); bits = lambda m: pk.add(np.packbits(m, bitorder="little"), np.uint8)
            r = dict(outfit=kind, lift=round(lift / 10, 4), joints=np.round(joints / 10, 5).ravel().tolist(), height=round(float(fit.body[:, 1].max()) / 10, 3), skin=dict(pos=pos(fit.pressed[sk["src"]][used]), nor=nor(fit.body_n[sk["src"]][used]), used=bits(used), show=[bits(m) for m in show]), cloth=dict(pos=pos(P), nor=nor(N)))
            e2 = parts.eyes(fit); r["eyes"] = dict(pos=pos(np.concatenate([e2[0][0], e2[1][0]])), nor=nor(np.concatenate([(e[0] - fit.J[f"eye.{s}"]) / .14 for e, s in zip(e2, "LR")])))
            r["hair"] = H.export(L.get("hair"), base, S, fit, pk, head["hair"], pos, nor, top4, cached, log); head["people"][i] = r
            log(i, "visible skin", [int(m.sum()) for m in show])
        log(group, "bytes", pk.write(os.path.join(OUT, f"{group}.bin"), head))


if __name__ == "__main__": main()
