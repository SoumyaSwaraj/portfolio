"""Outfit recipes: each returns the pieces worn, built and draped on one reference body."""
import numpy as np
import geom as g, garments as G, parts as P, rig
import preview
from scipy.spatial import cKDTree
from raster import smooth, fbm

R = G.ramp


def casual(fit):
    """Polo shirt over chinos, belt and trainers."""
    sho, lift = P.shoes(fit, shaft=.42, sole=.2, paint=boot_paint(fit), out=.055); tr = G.trousers(fit, legs=(0, .99, 1, .72, 2, .60), hem=.22, along=1.06, col=G.over(fit, sho)); col = G.outer(fit, tr)
    sh = G.top(fit, sleeve=.62, hem=.5, col=col, body=R(8, 1.47, 10, 1.37, 12, 1.40), arms=(0, .66, .6, .70, 1, .68), along=1.055)
    out = [P.from_cloth(fit, "trousers", tr, legs=True, slot="bottom", tris=2300, paint=trouser_paint(fit)), P.from_cloth(fit, "shirt", sh, slot="top", tris=2900, paint=polo_paint(fit)), P.collar(fit, sh, slot="trim", stand=.22, fall=.40)] + sho + P.glasses(fit)
    ride(out[1], out[0]); tuck(out[0], out[1:2]); return with_rims(out), lift


def tuck(p, covers, keep=.55, press=.05):
    """Remove what another garment hides, and press the overlap flat so it cannot poke through when a joint bends."""
    v = np.concatenate([c.v for c in covers]); o = np.cumsum([0] + [len(c.v) for c in covers[:-1]]); s = preview.scene(v, np.concatenate([c.t + k for c, k in zip(covers, o)])); n = g.normals(p.v, p.t); r = s.run((p.v - n * .1).astype(np.float32), n.astype(np.float32), output=1); cov = (r["primID"] >= 0) & (r["tfar"] < 1.1)
    if not cov.any(): return p
    d = cKDTree(p.v[~cov]).query(p.v[cov])[0]; deep = np.zeros(len(p.v), bool); deep[np.where(cov)[0]] = d > keep; p.v[cov] -= n[cov] * (press * np.clip(d / .15, 0, 1))[:, None]; m = ~deep[p.t].all(1); t, k = g.compact(p.t[m]); p.t, p.v, p.W = t, p.v[k], p.W[k]
    for a in ("panel", "down"):
        if getattr(p, a) is not None: setattr(p, a, getattr(p, a)[m])
    return p


def ride(p, inner, reach=.7):
    """Overlapping cloth bends exactly like the layer beneath it, so the two never cross."""
    d, i = cKDTree(inner.v).query(p.v, k=10); w = 1 / (d + .04) ** 2; W = (inner.W[i] * (w / w.sum(1, keepdims=True))[..., None]).sum(1); k = np.clip((reach - d[:, 0]) / (reach * .5), 0, 1)[:, None]; p.W = p.W * (1 - k) + W * k; return p


def with_rims(ps):
    return ps + [r for r in (P.hem_rims(p) for p in ps if p.mode == "cloth" and p.slot not in ("shoes",)) if r]


def dash(s, k=17): return smooth(.1, .35, np.abs(np.sin(s * k)))


def seams(h, m, c, depth=.012, offset=.075):
    """Panel edges: a pressed seam with a stitch line beside it."""
    e = c["edge"]; h -= depth * smooth(.035, .0, e); h -= depth * .55 * smooth(.014, .004, np.abs(e - offset)) * dash(c["uv"][..., 0] + c["uv"][..., 1]); return h, m


def bump(d, w): return np.clip(1 - np.abs(d) / w, 0, 1)


def patch(P_, front, x, y, w, h, c):
    """Signed raised rectangle on the front or back of a garment: returns height and border stitch."""
    on = (c["N"][..., 2] > .1) if front else (c["N"][..., 2] < -.1); d = np.maximum(np.abs(P_[..., 0] - x) - w / 2, np.abs(P_[..., 1] - y) - h / 2)
    return on * (.018 * smooth(.012, -.012, d) - .008 * smooth(.012, .003, np.abs(d + .05)) * dash(P_[..., 0] + P_[..., 1]))


def polo_paint(fit):
    ny = fit.neck[1]
    def f(c):
        p, h, m = c["P"], np.zeros(c["P"].shape[:2]), np.zeros(c["P"].shape[:2]); h, m = seams(h, m, c); front = c["N"][..., 2] > .2
        pl = front * (p[..., 1] > ny - 2.1); d = np.abs(p[..., 0]) - .15; h += pl * (.016 * smooth(.012, -.012, d) - .01 * smooth(.012, .003, np.abs(d + .03)) * dash(p[..., 1])); h -= pl * .012 * smooth(.012, .0, np.abs(p[..., 0] - .02))
        for y in (ny - .85, ny - 1.25, ny - 1.65):
            r = np.hypot(p[..., 0] + .03, p[..., 1] - y); h += front * .02 * smooth(.062, .05, r) - front * .012 * smooth(.018, .008, np.abs(r - .035)); m = np.maximum(m, front * smooth(.064, .056, r) * .9)
        return h, m
    return f


def trouser_paint(fit, pockets=True):
    top = fit.crotch + 1.95
    def f(c):
        p, h, m = c["P"], np.zeros(c["P"].shape[:2]), np.zeros(c["P"].shape[:2]); h, m = seams(h, m, c); x, y, z = np.moveaxis(p, -1, 0); front = c["N"][..., 2] > -.2
        h += .016 * smooth(-.012, .012, y - (top - .38)); h -= .01 * smooth(.012, .003, np.abs(y - (top - .42))) * dash(np.arctan2(x, z) * 1.5)
        s = (np.abs(x) - 1.0) * .8 + (y - (top - .95)) * .6; h -= front * .014 * smooth(.03, 0, np.abs(s)) * (y < top - .4) * (y > top - 1.75); h += front * .01 * smooth(0, .04, s) * (y < top - .4) * (y > top - 1.75)
        fly = np.abs(x - .12 + .1 * smooth(top - 1.3, top - 1.7, y)); h -= front * (z > 0) * .012 * smooth(.02, .004, fly) * (y < top - .4) * (y > top - 1.75)
        for q in (-1, 1): h += patch(p, False, q * .78, top - 1.25, .95, 1.0, c)
        return h, m
    return f


# Paint helpers ----------------------------------------------------------------
blank = lambda c: (np.zeros(c["P"].shape[:2]), np.zeros(c["P"].shape[:2]))
line = lambda d, w: smooth(w, w * .25, np.abs(d))


def seams_only(c): h, m = blank(c); return seams(h, m, c)


def words(rows, cx, cy, w, h, front=True):
    """Stencilled lettering projected on the front or back."""
    from PIL import Image, ImageDraw, ImageFont
    K = 220; im = Image.new("L", (int(w * K), int(h * K)), 0); d = ImageDraw.Draw(im); rh = im.size[1] / len(rows)
    for i, t in enumerate(rows):
        s = int(rh * .86); font = lambda s: ImageFont.truetype("DejaVuSans-Bold.ttf", s)
        while d.textlength(t, font=font(s)) > im.size[0] * .94: s -= 1
        d.text((im.size[0] / 2, rh * (i + .5)), t, fill=255, font=font(s), anchor="mm")
    a = np.asarray(im) / 255
    def f(c):
        p = c["P"]; u = (p[..., 0] - cx) * (1 if front else -1) / w + .5; v = .5 - (p[..., 1] - cy) / h; ok = (u > 0) & (u < 1) & (v > 0) & (v < 1) & ((c["N"][..., 2] > 0) == front); return blank(c)[0], np.where(ok, a[np.clip((v * a.shape[0]).astype(int), 0, a.shape[0] - 1), np.clip((u * a.shape[1]).astype(int), 0, a.shape[1] - 1)], 0)
    return f


def shirt_paint(fit, pocket=True):
    ny = fit.neck[1]
    def f(c):
        p = c["P"]; h, m = seams(*blank(c), c); front = c["N"][..., 2] > .15; d = np.abs(p[..., 0]) - .16; h += front * (.014 * smooth(.012, -.012, d) - .01 * line(d + .035, .012) * dash(p[..., 1]))
        for k in np.arange(ny - 6.4, ny - .4, .92): r = np.hypot(p[..., 0], p[..., 1] - k); h += front * (.02 * smooth(.06, .048, r) - .012 * line(r - .032, .014)); m = np.maximum(m, front * smooth(.062, .054, r))
        return h + (patch(p, True, .82, ny - 2.35, .92, 1.05, c) if pocket else 0), m
    return f


def vest_paint(fit):
    ny = fit.neck[1]
    def f(c):
        p = c["P"]; h, m = seams(*blank(c), c); front = c["N"][..., 2] > .1; h += front * (p[..., 1] < ny - 2.0) * .02 * smooth(-.01, .01, p[..., 0] - .10)
        for k in np.arange(ny - 4.6, ny - 2.1, .62): r = np.hypot(p[..., 0] + .02, p[..., 1] - k); h += front * .03 * smooth(.075, .06, r); m = np.maximum(m, front * smooth(.078, .068, r))
        return h + sum(patch(p, True, q * .9, ny - 3.9, .85, .16, c) for q in (-1, 1)), m
    return f


def jacket_paint(fit):
    ny, cr = fit.neck[1], fit.crotch
    def f(c):
        p = c["P"]; h, m = seams(*blank(c), c, .018, .09); front = c["N"][..., 2] > .1; d = np.abs(p[..., 0]); h += front * (.012 * smooth(.08, .06, d) - .02 * line(d - .09, .012) + smooth(.03, .022, d) * .012 * (np.sin(p[..., 1] * 150) > 0))
        for q in (-1, 1): h += patch(p, True, q * .85, ny - 2.35, 1.0, 1.15, c) + patch(p, True, q * .85, ny - 1.86, 1.04, .34, c) + patch(p, True, q * .95, cr + 1.45, 1.15, 1.25, c) + patch(p, True, q * .95, cr + 2.0, 1.2, .3, c)
        return h, m
    return f


def cargo_paint(fit):
    base = trouser_paint(fit); L, hip = fit.J["lowerleg01.L"], fit.J["upperleg01.L"]; yk = (L[1] + hip[1]) / 2 - .1
    def f(c):
        h, m = base(c); x, y, z = np.moveaxis(c["P"], -1, 0); side = np.abs(c["N"][..., 0]) > .45; d = np.maximum(np.abs(z - np.interp(y, [L[1], hip[1]], [L[2], hip[2]]) - .05) - .75, np.abs(y - yk) - .85); h += side * (.035 * smooth(.02, -.02, d) - .01 * line(d + .06, .012) * dash(y + z)); h += side * .022 * smooth(.02, -.02, np.maximum(np.abs(z - .15) - .78, np.abs(y - yk - .72) - .2))
        kn = np.maximum(np.abs(np.abs(x) - L[0]) - .62, np.abs(y - L[1]) - 1.0); return h + (c["N"][..., 2] > .15) * (.018 * smooth(.02, -.02, kn) - .01 * line(kn + .06, .012) * dash(y + x)), m
    return f


def boot_paint(fit):
    """Tongue, laces, toe cap and heel counter."""
    a, b = fit.J["foot.L"], fit.J["toe2-1.L"]
    def f(c):
        h, m = blank(c); x, y, z = np.moveaxis(c["P"], -1, 0); u = np.abs(x) - np.interp(z, [a[2], b[2]], [a[0], b[0]]); front = (z > a[2] + .05) & (c["N"][..., 1] + c["N"][..., 2] > .55) & (z < b[2] + .02); t = np.where(y > .95, y * 3.2, z * -3.2 + 6); cord = front & (np.abs(u) < .22); lace = cord * smooth(.3, .8, np.sin(t * 2 * np.pi))
        h += front * (.02 * smooth(.24, .22, np.abs(u)) - .03 * line(np.abs(u) - .23, .015)) + .028 * lace; m = np.maximum(m, lace); cap = z - b[2] - .12 + u ** 2 * .9; h += .012 * smooth(-.01, .02, cap) - .018 * line(cap, .02) - .016 * line(z - a[2] + .12 + (y - .3) * .3, .02); return h, m
    return f


# Wardrobe -----------------------------------------------------------------------
def layered(shirt, trousers): ride(shirt, trousers); tuck(trousers, [shirt])


def waistcoat(fit):
    """Shirt with rolled sleeves tucked in under a buttoned waistcoat, leather shoes."""
    sho, lift = P.shoes(fit, shaft=.35, sole=.18, paint=boot_paint(fit), out=.045); sh = G.top(fit, sleeve=1.32, hem=1.45, body=R(8, 1.42, 12, 1.42), arms=(0, .68, .7, .66, 1.4, .56), along=1.07, pin_hem=True, margin=.04)
    tr = G.trousers(fit, legs=(0, .99, 1, .74, 2, .62), hem=.2, along=1.06, margin=.08, col=G.over(fit, sho)); ve = G.top(fit, sleeve=-.22, hem=1.25, col=G.outer(fit, sh, tr), vee=2.0, wide=.62, neck=.0, body=R(8, 1.44, 10, 1.40, 12, 1.44), margin=.07, bend=.5, along=1.0, across=1.0)
    ps = [P.from_cloth(fit, "trousers", tr, legs=True, slot="bottom", tris=2100, paint=trouser_paint(fit)), P.from_cloth(fit, "shirt", sh, slot="top", tris=2300, paint=shirt_paint(fit, False)), P.from_cloth(fit, "vest", ve, slot="vest", tris=1300, paint=vest_paint(fit)), P.collar(fit, sh, slot="top", stand=.26, fall=.42)]
    ride(ps[2], ps[1]); return with_rims(ps) + sho, lift


def work(fit):
    """Field jacket, cargo trousers, boots and a cap."""
    boots, lift = P.shoes(fit, shaft=1.15, sole=.26, paint=boot_paint(fit), out=.06); tr = G.trousers(fit, legs=(0, 1.04, 1, .84, 2, .74), hem=.25, along=1.06, col=G.over(fit, boots)); ja = G.top(fit, sleeve=1.93, hem=.75, col=G.outer(fit, tr), body=R(8, 1.56, 10, 1.52, 12, 1.52), arms=(0, .78, 1, .72, 2, .58), along=1.05, margin=.10, bend=.3)
    ps = [P.from_cloth(fit, "trousers", tr, legs=True, slot="bottom", tris=2100, paint=cargo_paint(fit)), P.from_cloth(fit, "jacket", ja, slot="top", tris=3000, paint=jacket_paint(fit)), P.collar(fit, ja, slot="top", stand=.24, fall=.50, gap=.12)]; layered(ps[1], ps[0]); return with_rims(ps) + boots + cap(), lift


def cap(slot="cap"):
    d = P.dome("cap", slot, lambda a: 16.62 - .16 * smooth(60, 140, a), (.89, 1.12, 1.24), rows=8, n=32, power=2.2, tris=260, paint=lambda c: (-.02 * line(np.sin(np.arctan2(c["P"][..., 0], c["P"][..., 2] - .4) * 3), .05), blank(c)[1])); a = np.linspace(-1.02, 1.02, 15); r = np.cos(a * .95) ** .5
    rows = [np.stack([np.sin(a) * (.80 + o * .12), 16.60 + dy - .16 * np.sin(a) ** 2, .40 + np.cos(a) * 1.14 + o * r], 1) for o, dy in ((-.02, 0), (.28, -.02), (.62, -.10), (.68, -.14), (.62, -.15), (.0, -.05))]; v, t = P.strip(np.array(rows)); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if f[:20, 1].mean() > 0 else t[:, ::-1]; return d + [P.Piece("brim", v, t, P.bone_weights(len(v), head=1), slot=slot, mode="strip", tris=130, rigid="head", smooth=0)]


def apron_paint(fit): return lambda c: ((lambda h, m: (h + patch(c["P"], True, 0, fit.crotch + .55, 1.5, .85, c), m))(*seams(*blank(c), c)))


def baker(fit):
    """Blouse, gathered skirt and a bib apron."""
    sho, lift = P.shoes(fit, shaft=.05, sole=.16, out=.035); bl = G.top(fit, sleeve=.95, hem=1.3, neck=-.12, body=R(8, 1.3, 10, 1.22, 12, 1.28), arms=(0, .62, .6, .70, 1, .60), along=1.08, pin_hem=True, margin=.04); sk = P.skirt(fit, .66, 1.0, col=G.outer(fit, bl)); b = P.from_cloth(fit, "blouse", bl, slot="top", tris=2300, paint=seams_only); w = fit.crotch + 1.75; ny = fit.neck[1]
    ap = P.overlay(sk, lambda p: np.minimum.reduce([1.35 - np.abs(p[:, 0]), p[:, 2] - .35, w - p[:, 1], p[:, 1] - fit.J["lowerleg01.L"][1] - .15]), .045, "apron", "apron", 420, apron_paint(fit)); bib = P.overlay(b, lambda p: np.minimum.reduce([.95 - np.abs(p[:, 0]), p[:, 2] - .3, ny - 1.75 - p[:, 1], p[:, 1] - w + .2]), .05, "bib", "apron", 260, seams_only); col = g.Collider(b.v, g.normals(b.v, b.t)); n = ny - 1.8
    strap = [P.strap(fit, f"strap{q}", col, [[q * .8, n, 1.2], [q * .74, n + .7, 1.1], [q * .72, n + 1.35, .65], [q * .72, n + 1.6, .1], [q * .60, n + 1.0, -.7], [q * .1, n + .3, -1.0]], "apron", 12, .07, .035, 90) for q in (-1, 1)]
    return with_rims([sk, b]) + ap + bib + strap + P.belt(fit, dict(v=sk.v), w - .05, h=.26, slot="apron", buckle=False) + [P.collar(fit, bl, "crew", slot="top")] + sho, lift


def jeans(fit):
    """T-shirt, slim jeans and canvas trainers."""
    sho, lift = P.shoes(fit, shaft=.42, sole=.2, paint=boot_paint(fit)); tr = G.trousers(fit, legs=(0, .96, 1, .64, 2, .48), hem=.24, along=1.06, margin=.035, col=G.over(fit, sho)); te = G.top(fit, sleeve=.52, hem=.85, neck=-.14, col=G.outer(fit, tr), body=R(8, 1.38, 10, 1.26, 12, 1.30), arms=(0, .60, .6, .62), along=1.06)
    ps = [P.from_cloth(fit, "jeans", tr, legs=True, slot="bottom", tris=2300, paint=trouser_paint(fit)), P.from_cloth(fit, "tee", te, slot="top", tris=2400, paint=seams_only), P.collar(fit, te, "crew", slot="trim")]; layered(ps[1], ps[0]); return with_rims(ps) + sho, lift


def smart(fit):
    """Long-sleeved blouse worn loose over straight trousers, ankle boots."""
    sho, lift = P.shoes(fit, shaft=.7, sole=.2, out=.035); tr = G.trousers(fit, legs=(0, .99, 1, .74, 2, .68), hem=.18, along=1.05, col=G.over(fit, sho)); bl = G.top(fit, sleeve=1.9, hem=.75, col=G.outer(fit, tr), body=R(8, 1.44, 10, 1.28, 12, 1.34), arms=(0, .62, 1, .60, 1.7, .62, 2, .40), along=1.09, bend=.08)
    ps = [P.from_cloth(fit, "trousers", tr, legs=True, slot="bottom", tris=2000, paint=trouser_paint(fit)), P.from_cloth(fit, "blouse", bl, slot="top", tris=3000, paint=shirt_paint(fit, False)), P.collar(fit, bl, slot="top", stand=.2, fall=.42, gap=.2)]; layered(ps[1], ps[0]); return with_rims(ps) + sho, lift


def head_box(n, c, s, slot, r=.03): p = P.box(n, np.array(c, float), s, r, dict(head=1), slot, tris=30, seg=1); p.rigid = "head"; return p


def carrier_paint(c):
    p = c["P"]; h, m = blank(c); y = np.abs((p[..., 1] * 3.1) % 1 - .5); return h + .022 * smooth(.04, .06, y * .6) * (np.abs(p[..., 0]) < 1.1) - .012 * smooth(.05, .02, np.abs((p[..., 0] * 2.9) % 1 - .5)) * (y > .2), m


def carrier(fit, margin, slot, col, wide=1.62, drop=2.35, **k):
    """Armour or survival vest: open at the sides of the neck and arms."""
    ny, cr = fit.neck[1], fit.crotch; ax = lambda p: np.abs(p[:, 0]); return P.shell(fit, "carrier", lambda p: np.minimum.reduce([p[:, 1] - cr - drop, 1.18 - ax(p) + np.clip(ny - 2.2 - p[:, 1], 0, 1) * .9, wide - ax(p), np.maximum(ny - np.where(p[:, 2] > fit.neck[2], 1.15, .75) - p[:, 1], (ax(p) - .74) * 2)]), margin, slot, 40, col=col, round_=14, **k)


def surface(p):
    """Depth of a piece's front (s=1) or back (s=-1) near (x, y)."""
    v = p.v
    def at(x, y, s=1): q = v[(np.abs(v[:, 0] - x) < .26) & (np.abs(v[:, 1] - y) < .26) & (v[:, 2] * s > 0)][:, 2]; return q.max() if s > 0 else q.min()
    return at


def tactical(fit):
    """Combat shirt and trousers bloused into boots, plate carrier, pouches, pack, helmet, gloves and carbine."""
    boots, lift = P.shoes(fit, shaft=1.35, sole=.28, paint=boot_paint(fit), out=.06); tr = G.trousers(fit, legs=(0, 1.06, 1, .86, 1.75, .80, 1.95, .56), hem=.95, along=1.10); sh = G.top(fit, sleeve=1.97, hem=1.4, body=R(8, 1.48, 12, 1.46), arms=(0, .72, 1, .68, 1.7, .56, 2, .44), along=1.05, pin_hem=True, margin=.05); ny, cr = fit.neck[1], fit.crotch
    ps = [P.from_cloth(fit, "trousers", tr, legs=True, slot="bottom", tris=2100, paint=cargo_paint(fit)), P.from_cloth(fit, "shirt", sh, slot="top", tris=1900, paint=seams_only), P.collar(fit, sh, "stand", slot="top", stand=.34)]; vest = carrier(fit, .17, "vest", G.outer(fit, sh, tr), thick=.13, depth=.1, tris=1100, paint=carrier_paint); z = surface(vest[0]); at = lambda x, y, d, s=1: np.array([x, y, z(x, y, s) + s * d]); ch = dict(chest=.75, spine2=.25); low = dict(spine2=.6, spine=.4); gear = []
    for x in (-.78, -.26, .26, .78): gear += [P.box(f"mag{x}", at(x, ny - 4.15, .10), (.46, .95, .26), .06, low, "pouch", tris=60), P.box(f"flap{x}", at(x, ny - 3.76, .13), (.49, .36, .28), .06, low, "pouch", tris=50)]
    gear += [P.box("radio", at(.98, ny - 2.35, .09), (.42, .85, .3), .06, ch, "pouch"), P.box("admin", at(-.62, ny - 2.55, .05), (.8, .55, .16), .05, ch, "pouch"), P.tube("aerial", [at(.98, ny - 1.95, .1), at(.98, ny - 1.95, .1) + [.05, .9, -.1]], .025, "gun", ch, 6, tris=24), P.box("pack", at(0, ny - 2.75, .42, -1), (2.0, 2.6, .85), .22, ch, "pack", tris=140), P.box("packtop", at(0, ny - 2.1, .72, -1), (1.7, .95, .4), .14, ch, "pack", tris=70), P.box("packlow", at(0, ny - 3.35, .78, -1), (1.6, 1.0, .42), .14, ch, "pack", tris=70)]
    gear += [P.box(f"knee{s}", fit.J[f"lowerleg01.{s}"] + [0, -.05, .93], (.92, 1.10, .36), .16, {f"shin{s}": .6, f"thighT{s}": .4}, "pouch", tris=70) for s in "LR"] + [P.box("holster", fit.J["upperleg01.R"] + [-.78, -1.5, .05], (.26, 1.25, .62), .08, dict(thighR=1), "pouch", tris=60)]
    zb = at(0, ny - 2.1, .94, -1); gear += [P.box("patch", at(.0, ny - 1.62, .035), (1.5, .42, .05), .02, ch, "patch", tris=24, scale=1.6, paint=words(["AWS DEFENSE FORCE"], 0, ny - 1.62, 1.42, .34)), P.box("patch2", zb, (1.55, .5, .05), .02, ch, "patch", tris=24, scale=1.4, paint=words(["AWS DEFENSE", "FORCE"], 0, ny - 2.1, 1.45, .46, False))]
    hel = P.dome("helmet", "helmet", lambda a: 16.60 - .62 * smooth(50, 88, a) + .06 * smooth(100, 130, a) - .12 * smooth(130, 180, a), (.98, 1.20, 1.26), centre=np.array([0, 16.22, .36]), rows=11, n=44, power=2.25, tris=620, thick=.10, paint=lambda c: (.012 * line(np.sin(c["P"][..., 2] * 5), .05), blank(c)[1])) + [head_box("nvg", (0, 16.92, 1.50), (.34, .30, .14), "gun"), head_box("railL", (.97, 16.38, .42), (.08, .16, .85), "gun"), head_box("railR", (-.97, 16.38, .42), (.08, .16, .85), "gun")]
    hel += [P.tube(f"chin{x}", [[x * .84, 16.05, .72], [x * .72, 15.55, .95], [x * .40, 15.10, 1.22], [0, 15.0, 1.30]], .05, "gun", dict(head=.6, jaw=.4), 6, tris=50, flat=.4, rigid="head") for x in (1, -1)]
    ride(ps[1], ps[0], .4); tuck(ps[0], [ps[1]]); return with_rims(ps) + P.belt(fit, sh, cr + 1.62, .5, .06, slot="pouch", margin=.12) + vest + gear + hel + P.gloves(fit) + boots + P.rifle(fit), lift


def onesie(fit, margin, legs=(0, 0, 2, 0), arms=(0, 0, 2, 0), along=1.02, bend=.35, sleeve=1.9, hem=.35, body=None):
    """One-piece suit from collar to ankle."""
    ny, nz = fit.neck[1], fit.neck[2]; low = fit.ankle + hem; A = lambda M: np.asarray(M @ fit.arm).ravel(); lens = lambda p: np.where(p[:, 0] > 0, fit.along(p, fit.chain("L", "arm")), fit.along(p, fit.chain("R", "arm"))); neck = lambda p: ny + .16 - .62 * (p[:, 2] - nz) - p[:, 1]; ac = lambda p, M: np.where(A(M) > .3, (sleeve - lens(p)) * 2.8, 1)
    return G.cloth(fit, lambda p, M: np.minimum.reduce([p[:, 1] - low + .6, ac(p, M) + .4, ny + 1.2 - p[:, 1]]), lambda p, M: np.minimum.reduce([p[:, 1] - low, ac(p, M), neck(p)]), dict(torso=body, arm=R(*arms), leg=R(*legs)), fit.collider, margin, bend=bend, along=along, pin=lambda x: neck(x) < .2, frames=60)


def one_piece(fit, cloth, tris, paint):
    """Split a suit at the waist so each half unwraps like the garment it is."""
    return P.from_cloth(fit, "suit", cloth, legs=True, slot="suit", tris=tris, paint=paint)


def suit_paint(fit, ribs=True):
    L, E, cr = fit.J["lowerleg01.L"][1], fit.J["lowerarm01.L"][1], fit.crotch
    def f(c):
        h, m = seams(*blank(c), c, .02, .08); x, y, _ = np.moveaxis(np.abs(c["P"]), -1, 0); soft = np.maximum(smooth(.9, .5, np.abs(y - L)) * (x < 2.0), smooth(.8, .45, np.abs(y - E)) * (x > 1.95)); belly = smooth(1.0, .6, np.abs(y - cr - 2.6)) * (x < 1.7)
        if ribs: return h + .016 * smooth(.2, .8, np.sin(y * 22)) * np.maximum(soft, belly), m
        side = (x > np.interp(y, [cr, cr + 2, cr + 5], [1.05, .95, 1.15])) & (x < 1.9) & (y > cr); return h - .02 * line(soft - .5, .3), np.maximum(m, side * 1.0)
    return f


def exo(fit):
    """Slim undersuit with hard shell plates, a cowl and a wrap visor."""
    ny, cr, J = fit.neck[1], fit.crotch, fit.J; boots, lift = P.shoes(fit, shaft=.95, sole=.24, out=.05, paint=lambda c: (.02 * line(c["P"][..., 2] - J["toe2-1.L"][2] + .1, .03), blank(c)[1])); body = onesie(fit, .035); b = one_piece(fit, body, 3600, suit_paint(fit)); ax = lambda p: np.abs(p[:, 0]); z = surface(b)
    lens = lambda p: np.where(p[:, 0] > 0, fit.along(p, fit.chain("L", "arm")), fit.along(p, fit.chain("R", "arm"))); legs = lambda p: np.interp(-p[:, 1], [-J["upperleg01.L"][1], -J["lowerleg01.L"][1], -J["foot.L"][1]], [0, 1, 2]); arm = lambda p: ax(p) > np.interp(p[:, 1], [8, 12, 13.6, 14.6], [2.0, 1.85, 1.78, 1.5]); on = lambda p, x: p[:, 0] * x
    plate = lambda n, f, slot="plate", m=.13, tris=260, bone=None, rnd=10: P.shell(fit, n, f, m, slot, 24, .10, .06, tris=tris, round_=rnd, bone=bone, paint=lambda c: (.0015 * fbm(c["P"], 3, 3, 4), blank(c)[1])); trunk = lambda *f: (lambda p: np.where(arm(p), -1, np.minimum.reduce([q(p) for q in f])))
    pl = plate("breast", trunk(lambda p: ny - .78 - .15 * ax(p) - p[:, 1], lambda p: p[:, 1] - ny + 2.95 + .55 * ax(p), lambda p: 1.42 - ax(p), lambda p: p[:, 2] - .45), m=.17, tris=420) + plate("back", trunk(lambda p: ny - .75 - p[:, 1], lambda p: p[:, 1] - ny + 3.4 + .5 * ax(p), lambda p: 1.38 - ax(p), lambda p: -p[:, 2] - .15), m=.17, tris=360)
    pl += plate("belly", trunk(lambda p: cr + 3.0 - p[:, 1], lambda p: p[:, 1] - cr - 1.65 + .5 * ax(p), lambda p: .78 - ax(p), lambda p: p[:, 2] - .4), "trim", tris=160) + plate("hips", trunk(lambda p: cr + 1.75 - p[:, 1], lambda p: p[:, 1] - cr - .55, lambda p: ax(p) - 1.12), m=.15)
    for s, x in (("L", 1), ("R", -1)):
        kn = J[f"lowerleg01.{s}"]; limb = lambda f, x=x: (lambda p: np.where(arm(p) & (on(p, x) > 0), f(p, x), -1)); leg = lambda f, x=x: (lambda p: np.where((on(p, x) > .15) & (p[:, 1] < cr + .3), f(p), -1))
        pl += plate(f"shoulder{s}", limb(lambda p, x: np.minimum.reduce([.62 - lens(p), lens(p) + .22, on(p, x) - np.interp(p[:, 1], [10, 14.4], [2.55, 1.35])])), m=.19, bone={f"arm{s}": .7, f"clav{s}": .3}, rnd=24) + plate(f"forearm{s}", limb(lambda p, x: np.minimum.reduce([1.82 - lens(p), lens(p) - 1.18, on(p, x) - np.interp(p[:, 1], [8.5, 11.2], [2.62, 2.42])])), m=.12, tris=220, bone={f"fore{s}": .55, f"foreT{s}": .45})
        pl += plate(f"thigh{s}", leg(lambda p: np.minimum.reduce([.80 - legs(p), legs(p) - .22, p[:, 2] - .15])), m=.14, tris=300) + plate(f"shin{s}", leg(lambda p: np.minimum.reduce([1.80 - legs(p), legs(p) - 1.16, p[:, 2] - np.interp(p[:, 1], [J[f"foot.{s}"][1], kn[1]], [J[f"foot.{s}"][2], kn[2]]) - .05])), m=.12) + [P.box(f"kneecap{s}", kn + [0, 0, .70], (.72, .82, .26), .13, {f"shin{s}": .5, f"thighT{s}": .5}, "trim", tris=70)]
    c = np.array([0, 16.22, .37]); cowl = P.dome("cowl", "plate", lambda a: 16.42 - .95 * smooth(56, 80, a), (.95, 1.14, 1.27), centre=c, rows=13, n=48, power=2.15, tris=640, thick=.07); a = np.linspace(-1.42, 1.42, 23)
    rows = [np.stack([np.sin(a) * r * 1.03, np.full(23, y), c[2] + np.cos(a) * r * 1.30 - .02], 1) for y, r in ((16.46, .92), (16.42, .975), (16.20, 1.0), (15.98, .985), (15.90, .96), (15.91, .92))]; v, t = P.strip(np.array(rows)); vis = [P.Piece("visor", v, P.outward(v, t, c), P.bone_weights(len(v), head=1), slot="visor", mode="strip", tris=230, rigid="head", smooth=0)] + [head_disc(f"ear{x}", (x * .97, 16.12, .30), x, "trim") for x in (1, -1)]
    ch = dict(chest=1); gear = [P.box(f"spine{i}", np.array([0, ny - 1.15 - i * .46, z(0, ny - 1.15 - i * .46, -1) - .20]), (.42, .36, .20), .08, ch if i < 5 else dict(spine2=1), "trim", tris=44) for i in range(7)] + [P.box("cell", np.array([0, ny - 2.5, z(0, ny - 2.5, -1) - .42]), (1.15, 1.35, .45), .16, ch, "plate", tris=110), P.box("light", np.array([0, ny - 1.55, z(0, ny - 1.55) + .20]), (.34, .10, .05), .03, ch, "glow", tris=24), P.box("patch", np.array([0, ny - 2.25, z(0, ny - 2.5, -1) - .66]), (1.02, .34, .04), .015, ch, "patch", tris=24, scale=1.6, paint=words(["CLAUDE", "SUPER TEAM"], 0, ny - 2.25, .98, .30, False))]
    return with_rims([b]) + [P.collar(fit, body, "stand", slot="suit", stand=.40)] + pl + cowl + vis + gear + P.gloves(fit) + boots + P.rifle(fit), lift


def head_disc(n, c, x, slot): c = np.array(c, float); return P.tube(n, [c - [x * .08, 0, 0], c, c + [x * .05, 0, 0]], [.26, .25, .17], slot, dict(head=1), 16, tris=90, rigid="head")


def coverall_paint(fit, race=False):
    ny, cr, kn = fit.neck[1], fit.crotch, fit.J["lowerleg01.L"][1]
    def f(c):
        p = c["P"]; h, m = seams(*blank(c), c, .016, .085); x, y, z = np.moveaxis(p, -1, 0); d = np.abs(x); h += (c["N"][..., 2] > .1) * (y > cr + .2) * (.012 * smooth(.09, .07, d) - .016 * line(d - .10, .012) + smooth(.03, .02, d) * .014 * (np.sin(y * 150) > 0))
        if race: arm = d > np.interp(y, [8, 12, 14.4], [2.0, 1.85, 1.5]); m = np.maximum.reduce([m, (~arm & (y > cr + .3)) * smooth(-.02, .02, d - 1.05 - .25 * np.sin((y - cr) * .45)), (y < cr + .3) & (c["N"][..., 0] * np.sign(x) > .55), arm * smooth(.1, .2, c["N"][..., 0] * np.sign(x))]); return h + .006 * line(np.sin((x + y) * 9), .12) * (y > cr), m
        for q in (-1, 1): h += patch(p, True, q * .82, ny - 2.35, .95, 1.0, c) + patch(p, True, q * .85, kn - 1.3, .95, 1.4, c) + patch(p, True, q * .85, cr - 1.6, .95, 1.5, c)
        return h, m
    return f


def flight(fit):
    """Flight suit with survival vest, harness, gloves, boots and a helmet with the visor raised."""
    ny = fit.neck[1]; boots, lift = P.shoes(fit, shaft=1.25, sole=.26, paint=boot_paint(fit), out=.055); s = onesie(fit, .05, (0, 1.04, 1, .84, 1.7, .76, 1.95, .52), (0, .74, 1, .66, 1.8, .56, 2, .44), 1.05, .2, hem=1.0, body=R(8, 1.5, 10, 1.44, 12, 1.46)); b = one_piece(fit, s, 4300, coverall_paint(fit)); vest = carrier(fit, .10, "vest", G.outer(fit, s), 1.58, 2.5, thick=.07, depth=.1, tris=900, paint=lambda c: (.02 * smooth(.02, -.01, np.abs(c["P"][..., 0]) - .08), blank(c)[1])); z = surface(vest[0]); ch = dict(chest=.7, spine2=.3)
    gear = [P.box(f"pouch{x}{i}", np.array([x, ny - 3.05 - i * .95, z(x, ny - 3.05 - i * .95) + .09]), (.72, .72, .24), .07, ch, "vest", tris=60) for x in (-.75, .75) for i in (0, 1)]; col = g.Collider(np.vstack([vest[0].v, b.v]), np.vstack([g.normals(vest[0].v, vest[0].t), g.normals(b.v, b.t)])); loop = lambda x: np.array([[x * 1.05, ny - .75, .0], [x * .92, ny - 1.0, 1.0], [x * .72, ny - 2.2, 1.5], [x * .35, ny - 3.4, 1.5]])
    gear += [P.strap(fit, f"strap{x}", col, loop(x), "strap", 12, .11, .04, 90) for x in (-1, 1)] + [P.box("clip", np.array([0, ny - 2.55, z(0, ny - 2.55) + .07]), (.42, .30, .10), .04, ch, "metal", tris=40), P.box("patch", np.array([.72, ny - 1.75, z(.72, ny - 1.75) + .02]), (.78, .28, .04), .015, dict(chest=1), "patch", tris=24, scale=1.6, paint=words(["AIR DEFENSE"], .72, ny - 1.75, .74, .2))]
    c = np.array([0, 16.24, .36]); hel = P.dome("helmet", "helmet", lambda a: 16.68 - .95 * smooth(42, 72, a) - .10 * smooth(100, 180, a), (1.06, 1.22, 1.30), centre=c, rows=13, n=48, power=2.2, tris=680, thick=.12, paint=lambda k: (blank(k)[0], (np.abs(k["P"][..., 0]) < .16) * (k["P"][..., 2] < 1.2) * 1.0)); a = np.linspace(-1.05, 1.05, 17); rows = [np.stack([np.sin(a) * r * 1.02, np.full(17, y), c[2] + np.cos(a) * r * 1.26], 1) for y, r in ((17.18, .86), (17.10, .93), (16.90, 1.05), (16.70, 1.115), (16.64, 1.12), (16.64, 1.07))]
    v, t = P.strip(np.array(rows)); hel += [P.Piece("visor", v, P.outward(v, t, c), P.bone_weights(len(v), head=1), slot="visor", mode="strip", tris=170, rigid="head", smooth=0), P.tube("mic", [[.90, 15.85, .85], [.70, 15.52, 1.30], [.32, 15.38, 1.66], [.10, 15.38, 1.74]], [.03, .03, .035, .07], "strap", dict(jaw=.5, head=.5), 7, tris=60, rigid="head")] + [head_disc(f"ear{x}", (x * 1.05, 16.0, .42), x, "helmet") for x in (1, -1)]
    return with_rims([b]) + [P.collar(fit, s, slot="suit", stand=.22, fall=.42, gap=.16)] + vest + gear + hel + P.gloves(fit) + boots, lift


def race(fit):
    """Racing overalls, gloves, driving boots and a full-face helmet."""
    ny = fit.neck[1]; boots, lift = P.shoes(fit, shaft=.95, sole=.14, out=.03, paint=lambda c: (.02 * line(c["P"][..., 1] - 1.0, .03), blank(c)[1])); s = onesie(fit, .045, (0, 1.0, 1, .76, 1.8, .60, 1.95, .47), (0, .68, 1, .60, 1.8, .50, 2, .40), 1.045, .25, hem=.8, body=R(8, 1.44, 10, 1.36, 12, 1.42)); b = one_piece(fit, s, 4600, coverall_paint(fit, True)); z = surface(b)
    hel = P.dome("helmet", "helmet", lambda a: 14.86 + .34 * smooth(60, 110, a) - .06 * smooth(130, 180, a), (1.06, 1.48, 1.38), centre=np.array([0, 15.96, .42]), rows=20, n=64, power=2.6, tris=1100, thick=.14, window=lambda a, y: abs(a) < 72 and 15.93 < y < 16.62, paint=lambda k: (-.03 * line(k["P"][..., 1] - 15.62, .03) * (k["P"][..., 2] > 1), np.clip(smooth(.30, .27, np.abs(k["P"][..., 0]) - .10 * (k["P"][..., 1] - 16)) * (k["P"][..., 1] > 16.6) + (k["P"][..., 1] < 15.75), 0, 1)))
    hel += [head_box("vent", (0, 15.55, 1.76), (.62, .16, .10), "sole"), head_box("chinv", (0, 15.25, 1.70), (.5, .12, .08), "sole")] + [head_disc(f"pivot{x}", (x * 1.04, 16.28, .75), x, "sole") for x in (1, -1)]; word = P.box("patch", np.array([0, ny - 1.9, z(0, ny - 1.9, -1) - .05]), (1.7, .4, .04), .015, dict(chest=1), "patch", tris=24, scale=1.4, paint=words(["SWARAJ RACING"], 0, ny - 1.9, 1.6, .34, False))
    return with_rims([b]) + [P.collar(fit, s, "stand", slot="suit", stand=.40)] + P.belt(fit, s, fit.crotch + 1.75, h=.42, slot="belt", buckle=False) + hel + [word] + P.gloves(fit) + boots, lift


def flops(fit):
    out = []
    for s, x in (("L", 1), ("R", -1)):
        a, b = fit.J[f"foot.{s}"], fit.J[f"toe2-1.{s}"]; q = fit.body[(fit.body[:, 0] * x > 0) & (fit.body[:, 1] < .28)]; h = q[P.ConvexHull(q[:, [0, 2]]).vertices]; o = P.resample(h * [1, 0, 1], 40, closed=True); c = o.mean(0); o = c + (o - c) * 1.05; W = lambda v: P.stiffen(fit, v, P.knn_weights(fit, v)); ring = lambda k, y: c + (o - c) * k + P.UP * y
        v, t = P.strip(np.array([ring(.02, .01), ring(.6, .01), ring(.96, .02), ring(1, 0), ring(1, -.12), ring(.97, -.16), ring(.02, -.16)]), closed=True); t = P.outward(v, t, c - P.UP * .07); out.append(P.Piece(f"flop{s}", v, t, W(v), slot="shoes", mode="box", tris=190, smooth=0, scale=.6)); toe = b + [x * -.14, .16, .32]
        for q in (-1, 1): e = np.array([b[0] + q * .36, .18, a[2] + .45]); m = (toe + e) / 2 + [0, .42, 0]; out.append(P.tube(f"thong{s}{q}", P.resample(np.array([toe, m * .7 + toe * .3 + [0, .05, 0], m, e * .5 + m * .5, e]), 7), .045, "sole", None, 6, tris=50, flat=.6, W=W))
    return out, .16


def beach(fit):
    """Short-sleeved shirt over swim shorts, flip-flops."""
    def pleats(c): p = c["P"]; h, m = seams(*blank(c), c); return h + .02 * smooth(.3, .8, np.sin(np.arctan2(p[..., 0], p[..., 2] - .1) * 60)) * (p[..., 1] > fit.crotch + 1.4), m
    tr = G.trousers(fit, rise=1.75, legs=(0, 1.06, 1, 1.02, 2, .9), hem=4.75, along=1.03); sh = G.top(fit, sleeve=.66, hem=.75, col=G.outer(fit, tr), vee=.55, body=R(8, 1.58, 10, 1.50, 12, 1.50), arms=(0, .72, .7, .80, 1, .8), along=1.05, bend=.07); ps = [P.from_cloth(fit, "shorts", tr, legs=True, slot="bottom", tris=1500, paint=pleats), P.from_cloth(fit, "shirt", sh, slot="top", tris=2700, paint=shirt_paint(fit)), P.collar(fit, sh, slot="top", stand=.16, fall=.48, gap=.42)]; layered(ps[1], ps[0]); flo, lift = flops(fit); return with_rims(ps) + flo, lift


def sundress(fit):
    """Sleeveless top flowing into a short skirt, flip-flops and a sun hat."""
    bl = G.top(fit, sleeve=-.12, hem=1.3, neck=-.30, body=R(8, 1.3, 10, 1.16, 12, 1.25), along=1.02, pin_hem=True, margin=.035, bend=.2); sk = P.skirt(fit, .40, 1.25, col=G.outer(fit, bl), slot="top", bend=.06); b = P.from_cloth(fit, "bodice", bl, slot="top", tris=1700, paint=seams_only); flo, lift = flops(fit); c = np.array([0, 16.2, .36]); hat = P.dome("hat", "hat", lambda a: 16.70 - .12 * smooth(90, 180, a), (.90, 1.10, 1.17), centre=c, rows=8, n=36, power=2.6, tris=240); a = np.linspace(-np.pi, np.pi, 36, endpoint=False); y = 16.70 - .12 * smooth(90, 180, np.degrees(np.abs(a)))
    rows = [np.stack([np.sin(a) * (.80 + r), y + dy + .05 * np.sin(a * 3 + 1) * r - .10 * r * np.abs(np.sin(a)), c[2] + np.cos(a) * (1.05 + r)], 1) for r, dy in ((0, .0), (.35, -.02), (.78, -.10), (.82, -.13), (.76, -.14), (0, -.05))]; v, t = P.strip(np.array(rows), closed=True); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if f[:30, 1].mean() > 0 else t[:, ::-1]; hat.append(P.Piece("hat-brim", v, t, P.bone_weights(len(v), head=1), slot="hat", mode="box", tris=260, rigid="head", smooth=0))
    return with_rims([sk, b]) + P.belt(fit, dict(v=sk.v), fit.crotch + 1.72, h=.24, slot="trim", buckle=False) + flo + P.on_head(fit, hat), lift


def dive(fit):
    """Mask and fins alone, worn over other clothes in the water."""
    f, lift = P.fins(fit); return P.mask(fit) + f, lift


def wetsuit(fit):
    """Panelled wetsuit, gloves, mask, fins and a small tank."""
    s = onesie(fit, .035, along=1.01); b = one_piece(fit, s, 4200, suit_paint(fit, False)); f, lift = P.fins(fit); ny = fit.neck[1]; back = surface(b)(0, ny - 2.9, -1); col = g.Collider(b.v, g.normals(b.v, b.t)); loop = lambda x: np.array([[x * .95, ny - 3.6, -.9], [x * 1.0, ny - 1.6, -.95], [x * 1.0, ny - .62, .0], [x * .92, ny - 1.4, 1.1], [x * 1.0, ny - 2.8, 1.2], [x * 1.3, ny - 3.6, .7]])
    har = [P.strap(fit, f"strap{x}", col, loop(x), "mask", 18, .11, .04, 150) for x in (-1, 1)]; return with_rims([b]) + [P.collar(fit, s, "stand", slot="suit", stand=.34)] + har + P.belt(fit, s, fit.crotch + 1.7, h=.34, slot="mask") + P.tank(fit, back, ny) + P.gloves(fit, slot="mask") + P.mask(fit) + f, lift
