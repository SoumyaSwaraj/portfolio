"""Shared skin atlas: a face-weighted head unwrap plus painted albedo, pores, creases and hair masks."""
import numpy as np
import scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from PIL import Image
import geom as g, mh, rig, preview
from raster import Raster, height_normal, fbm, cells, smooth

HAIRLINE = np.array([(0, 16.93), (22, 16.95), (38, 16.86), (52, 16.72), (62, 16.45), (70, 16.12), (76, 15.93), (83, 15.98), (90, 16.33), (104, 16.36), (116, 16.1), (126, 15.72), (145, 15.42), (180, 15.33)], float)


def islands(uvq, n):
    e = np.concatenate([uvq[:, [0, 1]], uvq[:, [1, 2]], uvq[:, [2, 3]]]); _, l = connected_components(sp.csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), False)
    _, inv = np.unique(l[uvq[:, 0]], return_inverse=True); return inv


class Skin:
    """The neutral head every other face is a morph of, with its unwrap and per-vertex region masks."""
    def __init__(self, base):
        self.base = base; v = mh.morph(base, race=(.5, .35, .15)); self.full, self.J = rig.relax(base, v); self.v = self.full[:13380]
        self.q, uvq = base.quads("body"), base.quads("body", True); isl = islands(uvq, len(base.vt)); 
        self.part = {name: isl == k for k, name in enumerate(("head", "inner", "torso", "sockL", "handL", "footL", "sockR", "handR", "footR"))}
        self.inner = self.part["inner"]; neck = self.J["neck01"]; c = self.v[self.q].mean(1); self.head = self.part["head"]
        # The unwrap of the head runs down to the collar line so no seam shows above a shirt.
        self.head = self.head | self.part["torso"] & (c[:, 1] > neck[1] + .32 - .55 * (c[:, 2] - neck[2])) & (np.abs(c[:, 0]) < .75)
        self.faces, self.uv, self.src = self.unwrap(base.vt, uvq)
        self.masks()

    def unwrap(self, mhuv, uvq):
        """Returns quads over new corner vertices, their uv and the body vertex each came from."""
        F, U, S, n = [], [], [], 0
        def put(sel, corner, uv):
            nonlocal n
            c, inv = np.unique(corner, return_inverse=True); f = inv.reshape(-1, 4) + n; F.append((sel, f)); n += len(c); return c
        # Head: cut along the back midline, then flatten.
        sel = np.where(self.head)[0]; q = self.q[sel]; cen = self.v[q].mean(1); back = cen[:, 2] < self.J["neck03"][2] + .2; nb = 13380
        cut = (np.abs(self.v[q][:, :, 0]) < 1e-4) & back[:, None] & (cen[:, 0] < 0)[:, None]; crown = self.v[:, 1].max()
        corner = q + cut * nb; c = put(sel, corner, None); f = F[-1][1]; pv = self.v[c % nb]; t = g.tris(f)
        cen = pv[t].mean(1); out = cen - [0, 16.1, .45]; r = np.linalg.norm(out[:, [0, 2]], axis=1); down = np.tile([0, -1., 0], (len(t), 1))
        top = smooth(16.75, 17.1, cen[:, 1])[:, None]; rad = np.stack([out[:, 0], 0 * r, out[:, 2] + .5], 1); rad /= np.linalg.norm(rad, axis=1, keepdims=True); down = down * (1 - top) + rad * top
        uv = g.flatten(pv, t, down); uv[:, 0] -= (uv[:, 0].max() + uv[:, 0].min()) / 2
        W = np.abs(uv[:, 0]).max() * 1.004; s = uv[:, 0] / W; u = .5 + .5 * s * 1.75 / (1 + .75 * np.abs(s)); d = uv[:, 1]; lo, hi = d.min(), d.max()
        U.append(np.stack([u, 1 - (d - lo) / (hi - lo) * .545], 1)); S.append(c % nb); self.head_uv = (W, hi - lo)
        def isl(names, x0, y0, k, ox, oy):
            sel = np.where(np.any([self.part[n] for n in names], 0) & ~self.head)[0]; corner = uvq[sel]; c = put(sel, corner, None); src = np.zeros(len(mhuv), int); src[uvq[sel].ravel()] = self.q[sel].ravel()
            U.append((mhuv[c] - [x0, y0]) * k + [ox, oy]); S.append(src[c])
        isl(["inner"], .755, .01, .8, .78, .01); isl(["handL", "handR"], .358, .005, 1.45, .37, .165); isl(["footL", "footR"], .02, .005, .95, .36, .005)
        isl(["sockL"], .01, .545, .9, .705, .01); isl(["sockR"], .085, .545, .9, .925, .01); isl(["torso"], 0, .13, .505, .003, .005)
        order = np.concatenate([a for a, _ in F]); f = np.concatenate([b for _, b in F]); self.face_src = order
        return f, np.concatenate(U), np.concatenate(S)

    def masks(self):
        n = 13380; J = self.J; v = self.v
        def m(*names, both=False):
            o = np.zeros(n)
            for k in names:
                for s in (("l-", "r-") if both else ("",)):
                    i, d = mh.target(k.replace("@", s)); d = np.linalg.norm(d, axis=1); ok = i < n; o[i[ok]] = np.maximum(o[i[ok]], d[ok] / d.max())
            return o
        self.lip = np.maximum(m("mouth/mouth-upperlip-volume-incr"), m("mouth/mouth-lowerlip-volume-incr"))
        self.cheek = m("cheek/@cheek-volume-incr", both=True); self.nose = m("nose/nose-volume-incr"); self.bag = m("eyes/@eye-bag-incr", both=True)
        self.fold = m("eyes/@eye-eyefold-up", both=True); self.ear = m("ears/@ear-wing-incr", both=True)
        W = rig.weight_matrix(self.base)[:n]; w = lambda *b: W[:, [rig.INDEX[k + s] for k in b for s in "LR"]].sum(1)
        self.tip = w("thumb2", "index2", "mid2", "ring2", "pinky2"); self.hand = w("hand", "thumb1", "index1", "mid1", "ring1", "pinky1") + self.tip
        self.foot = w("foot", "toe"); self.eyes = w("lidU", "lidD")
        self.ao = self.occlusion()

    def occlusion(self, rays=160, reach=1.2):
        t = preview.tris(self.q); s = preview.scene(self.v, t); n = g.normals(self.v, t); rng = np.random.default_rng(3); o = np.zeros(len(self.v))
        for _ in range(rays):
            d = rng.normal(size=self.v.shape); d /= np.linalg.norm(d, axis=1, keepdims=True); d = d + n; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
            h = s.run((self.v + n * .006).astype(np.float32), d.astype(np.float32), output=1); o += np.where((h["primID"] >= 0) & (h["tfar"] < reach), 1 - np.clip(h["tfar"] / reach, 0, 1) ** .5, 0)
        return 1 - o / rays

    def paint(self, size):
        t = preview.tris(self.faces); r = Raster(self.uv, t, size); S = lambda a: r.sample(a[self.src]); P = S(self.v); ax = np.abs(P[..., 0]); y, z = P[..., 1], P[..., 2]
        head = y > 14.85; phi = np.degrees(np.arctan2(ax, z - .35)); lip = S(self.lip); cheek = S(self.cheek); nose = S(self.nose); ear = smooth(.03, .14, S(self.ear))
        bag, fold, eyes, hand, tip, foot, ao = map(S, (self.bag, self.fold, self.eyes, self.hand, self.tip, self.foot, self.ao))
        n1, n2, n3 = fbm(P, 1.6, 4, 5), fbm(P, 7, 4, 9), fbm(P, 40, 3, 13); col = np.ones(P.shape)
        def tint(rgb, a): nonlocal col; col *= 1 + (np.array(rgb) - 1) * np.clip(a, 0, 1)[..., None]
        tint((1.05, .84, .82), smooth(.1, .8, cheek + n2 * .25) * .75); tint((1.04, .82, .80), smooth(.05, .8, nose) * .8); tint((1.03, .78, .76), ear * .8)
        tint((1.02, 1.0, .92), smooth(16.45, 16.8, y) * .6); tint((.90, .83, .88), smooth(.1, .8, bag) * .75); tint((.93, .82, .81), np.maximum(smooth(.1, .9, fold), smooth(.35, .9, eyes)) * .65)
        lm = smooth(.10, .26, lip + n3 * .02) * head; line = smooth(.055, .0, np.abs(y - 15.415 - .02 * np.cos(ax * 9)))
        tint((.90, .66, .66), lm * .9); tint((.66, .54, .56), lm * line * .7); tint((1.05, 1.07, 1.06), smooth(.45, .9, lip) * smooth(15.4, 15.3, y) * .45)
        J = self.J
        def joint(name, rad): return sum(smooth(rad, rad * .25, np.linalg.norm(P - J[f"{name}.{s}"], axis=-1)) for s in "LR")
        for i in range(1, 6):
            for k in (1, 2, 3): tint((1.02, .80, .78), joint(f"finger{i}-{k}", .13) * .55)
        tint((.97, .82, .80), joint("lowerarm01", .55) * .45 + joint("lowerleg01", .75) * .4); tint((1.02, .86, .85), hand * .25 + foot * .3)
        d, rnd = cells(P, 5.5, 31); tint((.62, .5, .45), smooth(.09, .05, d + n3 * .02) * (rnd > .93)); d, rnd = cells(P, 16, 37); tint((.86, .76, .7), smooth(.24, .1, d) * (rnd > .72) * (.35 + .5 * smooth(.1, .6, cheek + nose)))
        col *= (1 + n1 * .055 + n2 * .05 + n3 * .035)[..., None]; col[..., 1:] *= (1 + n1 * -.03 - np.abs(n2) * .035)[..., None]
        # Nails sit on the back of each fingertip.
        dorsal = np.zeros(P.shape[:2]); nail_edge = np.zeros(P.shape[:2])
        for x, s in ((1, "L"), (-1, "R")):
            for i in range(1, 6):
                a, b = J[f"finger{i}-3.{s}"], J[f"finger{i}-3.{s}"] * 2 - J[f"finger{i}-2.{s}"]
                ax_ = b - a; L = np.linalg.norm(ax_); ax_ = ax_ / L; back = np.array([x, .1, .25]) if i > 1 else np.array([x * .35, 0, 1.]); back = back - ax_ * (back @ ax_); back /= np.linalg.norm(back); side = np.cross(ax_, back)
                q = P - a; al, bk, sd = q @ ax_ / L, q @ back, q @ side; near = smooth(.35, .2, np.linalg.norm(q - ax_ * L * .5, axis=-1))
                e = np.maximum(np.abs(sd) / .062, np.abs(al - .62) / .36); w = smooth(1.02, .93, e) * (bk > .02) * near; dorsal = np.maximum(dorsal, w); nail_edge = np.maximum(nail_edge, smooth(.12, .02, np.abs(e - 1.0)) * (bk > .02) * near)
        tint((1.06, .97, .96), dorsal); tint((.8, .66, .62), nail_edge * .6)
        # Hair coverage: brows, beard and scalp share one channel, told apart by the vertex region.
        ex = J["eye.L"]; bx = np.clip((ax - .085) / .47, 0, 1); by = ex[1] + .185 + .055 * np.sin(np.clip(bx * 1.2, 0, 1.2) * np.pi * .72) - .075 * smooth(.55, 1, bx)
        th = .068 * (1 - .6 * bx ** 1.8) * smooth(-.02, .12, ax - .085 + .03); slant = P.copy(); slant[..., 0] = ax * 34 + (y - by) * (26 - 52 * bx); slant[..., 1] = y * 9 + ax * 7; slant[..., 2] = 0
        strands = fbm(slant, 1, 3, 51); brow = smooth(1.25, .35, np.abs(y - by) / np.maximum(th, 1e-3) + strands * .55) * (ax > .06) * (ax < .585) * smooth(.605, .5, ax) * (z > .7)
        line = np.interp(phi, HAIRLINE[:, 0], HAIRLINE[:, 1]); flow = fbm(P * [1, .35, 1], 26, 3, 61); scalp = smooth(-.06, .10, y - line + flow * .07) * head
        cheekline = np.interp(ax, [0, .2, .3, .45, .6, .7, .8], [15.72, 15.70, 15.56, 15.62, 15.82, 16.05, 16.2]); low = np.interp(phi, [0, 40, 75, 100], [14.86, 14.95, 15.25, 15.55])
        beard = smooth(.05, -.07, y - cheekline + flow * .05) * smooth(-.05, .1, y - low + flow * .06) * smooth(102, 86, phi) * (z > .1) * (1 - smooth(.0, .06, lip)); beard *= 1 - .8 * smooth(.09, .03, np.hypot((ax - .13) * .8, y - 15.24)); beard *= (1 - ear)
        fine = fbm(P * [1, .45, 1], 95, 2, 63); beard = np.clip(beard, 0, 1) * (.62 + .38 * smooth(-.35, .35, fine)) * (.86 + .14 * n2)
        above = y > cheekline + .02; hair = np.where(brow > .02, brow, np.where(above & (y > 15.9) | (phi > 88), scalp, beard)) * (1 - ear)
        # Height in decimetres: pores, creases, lip lines, knuckles.
        dp, _ = cells(P, 95, 71); skin = 1 - lm; h = -.0011 * smooth(.42, .1, dp) * skin * (.55 + .6 * smooth(.05, .6, cheek + nose)) * np.where(head, 1, .5) + fbm(P, 38, 2, 77) * .0009 * skin
        groove = P * [58, 9, 20]; h += lm * (fbm(groove, 1, 3, 81) * .0045 + .002)
        fore = smooth(16.45, 16.6, y) * smooth(16.95, 16.85, y) * (phi < 55); h += fore * -.0022 * smooth(.45, .95, np.sin(y * 62 + n1 * 3.5 + ax * 1.5)) * smooth(-.3, .5, n1 + .2)
        neckl = (y < 15.0) & (y > 14.3); h += neckl * -.0028 * smooth(.6, .98, np.sin(y * 24 + n1 * 2.5))
        for s in "LR":
            for i in range(1, 6):
                for k in (2, 3):
                    c = J[f"finger{i}-{k}.{s}"]; dd = J[f"finger{i}-{k}.{s}"] - J[f"finger{i}-{k-1}.{s}"]; dd /= np.linalg.norm(dd); q = P - c; al = q @ dd; h -= .004 * smooth(.12, .05, np.linalg.norm(q, axis=-1)) * smooth(.5, 1, np.cos(al * 130 + n2)) * smooth(.06, .03, np.abs(al))
        h += dorsal * .006
        nrm = height_normal(h, P)
        rough = .56 + n2 * .05 - .13 * smooth(16.3, 16.7, y) * head - .15 * smooth(.05, .5, nose) - .16 * lm - .22 * dorsal + .06 * smooth(.42, .1, dp) - .05 * smooth(.3, .9, cheek)
        k = lambda a: r.pad(a)
        self.r = r
        return dict(color=k(np.clip(col * .5, 0, 1)), rough=k(np.clip(rough, .2, .9)), nx=k(nrm[..., 0] * .5 + .5), ny=k(nrm[..., 1] * .5 + .5), ao=k(np.clip(ao, 0, 1)), hair=k(np.clip(hair, 0, 1)))

    def region(self):
        """Per atlas vertex: 0 beard zone, 0.5 brow zone, 1 scalp zone."""
        p = self.v[self.src]; ax = np.abs(p[:, 0]); phi = np.degrees(np.arctan2(ax, p[:, 2] - .35)); r = np.zeros(len(p)); y = p[:, 1]
        r[(phi < 62) & (y > 16.18)] = .5; r[(y > 16.62) | ((phi >= 62) & (y > 16.0)) | (phi > 90)] = 1; return r


def panels(img, names):
    """Four grey channels as a 2x2 contact sheet, which WebP stores without colour bleeding."""
    a = [np.round(img[n] * 255).astype(np.uint8) for n in names]; return Image.fromarray(np.vstack([np.hstack(a[:2]), np.hstack(a[2:])]))
