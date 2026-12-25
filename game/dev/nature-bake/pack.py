"""Builds assets/nature/*.bin from the baked PNGs and the photographic sources.

python pack.py <work dir> <ez-tree package dir>
Every texture is stored as its own mip chain (WebP per level). Alpha of each
level is rescaled per region so thin leaves keep their coverage in the distance.
"""
import io, json, math, os, struct, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

work, ez = sys.argv[1:3]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets/nature")
rgba = lambda f: np.asarray(Image.open(f).convert("RGBA"), np.float32) / 255
lin = lambda c: np.power(np.clip(c, 0, 1), 2.2)
srgb = lambda c: np.power(np.clip(c, 0, 1), 1 / 2.2)


def bleed(rgb, a):
    """Fill transparent texels with the nearest opaque colour, then soften."""
    idx = nd.distance_transform_edt(a < 0.4, return_distances=False, return_indices=True)
    return np.where(a[..., None] > 0.4, rgb, rgb[tuple(idx)])


def shrink(x):
    h, w = x.shape[:2]
    return x[: h // 2 * 2, : w // 2 * 2].reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3)) if h > 1 and w > 1 else x


def chain(rgb, a, regions, linear=False, cut=0.5):
    """Mip levels as uint8 RGBA. rgb is averaged in linear light, weighted by coverage."""
    out, c, w = [], rgb if linear else lin(rgb), a.copy()
    want = [(a[y0:y1, x0:x1] > cut).mean() for x0, y0, x1, y1 in regions]
    level = 0
    while True:
        al = w.copy()
        if level:
            for (x0, y0, x1, y1), t in zip(regions, want):
                s = slice(y0 >> level, max((y0 >> level) + 1, y1 >> level)), slice(x0 >> level, max((x0 >> level) + 1, x1 >> level))
                q = w[s]
                if t <= 0 or q.size < 4: continue
                lo, hi = 0.0, 1.0
                for _ in range(14):
                    m = (lo + hi) / 2
                    if (q > m).mean() > t: lo = m
                    else: hi = m
                al[s] = np.clip(q * cut / max(hi, 0.02), 0, 1)
        img = np.dstack([c if linear else srgb(c), al])
        out.append((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
        if min(w.shape) == 1: return out
        weight = np.maximum(w, 0.02)[..., None]
        n = shrink(weight)
        c, w = shrink(c * weight) / n, shrink(w[..., None])[..., 0]
        level += 1


def webp(img, q, alpha=92):
    f = io.BytesIO()
    small = min(img.shape[:2]) < 16
    Image.fromarray(img).save(f, "WEBP", quality=100 if small else q, lossless=small, method=6, exact=True, alpha_quality=alpha)
    return f.getvalue()


def container(path, items, trees=None):
    head, blob = [], b""
    for name, level, img, q in items:
        d = webp(img, q); head.append([name, level, img.shape[1], img.shape[0], len(blob), len(d)]); blob += d
    j = json.dumps({"images": head, "trees": trees}, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    with open(path, "wb") as f: f.write(struct.pack("<4sI", b"NAT1", len(j)) + j + blob)
    print(os.path.basename(path), len(blob) // 1024, "KB", {n: sum(h[5] for h in head if h[0] == n) // 1024 for n in dict.fromkeys(h[0] for h in head)})


# ---- Leaf atlas -----------------------------------------------------------
S = 512
CELLS = {"oak": (0, 0, 1, 1), "ash": (1, 0, 1, 1), "birch": (2, 0, 1, 1), "spruce": (3, 0, 1, 1), "stonepine": (0, 1, 1, 1), "cypress": (1, 1, 1, 1),
         "fern": (2, 1, 1, 1), "shrub": (3, 1, 1, 1), "palm": (0, 2, .5, 2), "reed": (.5, 2, .5, 2), "grass": (1, 2, 1, 1), "dune": (2, 2, 1, 1),
         "daisy": (3, 2, 1, 1), "sward": (0, 4, 1, 1), "weeds": (1, 4, 1, 1), "straw": (2, 4, 1, 1), "border": (3, 4, 1, 1), "poppy": (1, 3, 1, 1), "heather": (2, 3, 1, 1), "wrack": (3, 3, .5, .5), "shells": (3.5, 3, .5, .5), "litter": (3, 3.5, .5, .5), "twigs": (3.5, 3.5, .5, .5)}
PHOTO = {"oak": "oak", "ash": "ash", "birch": "aspen", "spruce": "pine"}


def photo(name, w, h):
    im = Image.open(f"{ez}/src/lib/assets/leaves/{PHOTO[name]}_color.png").convert("RGBA")
    box = im.getchannel("A").point(lambda v: 255 if v > 100 else 0).getbbox()
    x = np.asarray(im.crop(box), np.float32) / 255
    k = min(w * 0.96 / x.shape[1], h * 0.975 / x.shape[0])
    if name == "ash": k = min(w * 0.96 / x.shape[1], h * 0.975 / x.shape[0])
    a, c = x[..., 3], bleed(x[..., :3], x[..., 3])
    size = (max(1, round(x.shape[1] * k)), max(1, round(x.shape[0] * k)))
    rs = lambda ch: np.asarray(Image.fromarray(ch.astype(np.float32)).resize(size, Image.LANCZOS))
    c, a = np.dstack([rs(c[..., i]) for i in range(3)]), np.clip(rs(a), 0, 1)
    if name == "birch":  # autumn photograph to summer green, keeping its shading
        l = c @ np.array([0.35, 0.55, 0.1]); wood = np.clip((0.42 - l) * 6, 0, 1)[..., None] * np.clip((0.62 - (c[..., 0] - c[..., 2])) * 5, 0, 1)[..., None]
        c = np.dstack([l * 0.62, l * 0.86, l * 0.24]) * (1 - wood) + c * wood
    tone = {"oak": (.80, .82, .66), "ash": (.76, .80, .64), "birch": (.74, .76, .95), "spruce": (.80, .86, .84)}[name]
    c = c * np.array(tone)
    rgb, al = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32)
    x0, y0 = (w - size[0]) // 2, h - size[1]
    rgb[y0:, x0:x0 + size[0]], al[y0:, x0:x0 + size[0]] = c, a
    lum = bleed(rgb, al).mean(2)
    height = nd.gaussian_filter(al, 7) * 9 + nd.gaussian_filter(lum, 1.2) * 13
    nx, ny = -nd.sobel(height, 1) / 8, nd.sobel(height, 0) / 8
    n = np.dstack([nx, ny, np.ones_like(nx)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return bleed(rgb, al), al, n * .5 + .5


col, alp, nrm = np.zeros((S * 5, S * 4, 3), np.float32), np.zeros((S * 5, S * 4), np.float32), np.full((S * 5, S * 4, 3), .5, np.float32)
regions = []
for name, (cx, cy, cw, ch) in CELLS.items():
    x, y, w, h = (int(v * S) for v in (cx, cy, cw, ch))
    if name in PHOTO: c, a, n = photo(name, w, h)
    else:
        C, N = rgba(f"{work}/sprays/{name}_c.png"), rgba(f"{work}/sprays/{name}_n.png")
        a4 = C[..., 3]; c4, n4 = bleed(C[..., :3], a4), bleed(N[..., :3], a4)
        while c4.shape[1] > w: c4, n4, a4 = srgb(shrink(lin(c4))), shrink(n4), shrink(a4[..., None])[..., 0]
        c, a, n = c4, np.clip(a4 * 1.12, 0, 1), n4
    col[y:y + h, x:x + w], alp[y:y + h, x:x + w], nrm[y:y + h, x:x + w] = c, a, n
    regions.append((x, y, x + w, y + h))
flora = chain(col, alp, regions)
flat = chain(nrm, np.ones_like(alp), [], linear=True)
Image.fromarray(flora[0]).save(f"{work}/flora.png")

# ---- Bark and rock --------------------------------------------------------
B = 512
rng = np.random.default_rng(5)


def tile_noise(freq, seed, n=B, fy=None):
    """Periodic gradient-free noise: random spectrum limited to a band."""
    r = np.random.default_rng(seed); f = np.fft.fft2(r.standard_normal((n, n)))
    u = np.fft.fftfreq(n) * n; k = np.hypot(u[None, :] / freq, u[:, None] / (fy or freq))
    v = np.fft.ifft2(f * np.exp(-((k - 1) ** 2) * 3)).real
    return v / v.std()


def worley(cells, seed, n=B, stretch=1, warp=0):
    r = np.random.default_rng(seed); p = r.random((cells, 2)) * n
    p = np.concatenate([p + np.array([i, j]) * n for i in (-1, 0, 1) for j in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    yy, xx = np.mgrid[0:n, 0:n]
    yy, xx = (yy + warp * (tile_noise(5, seed + 90) + .4 * tile_noise(17, seed + 91))), (xx + warp * (tile_noise(5, seed + 92) + .4 * tile_noise(17, seed + 93)))
    q = np.stack([yy.ravel() / stretch, xx.ravel()], 1); t = cKDTree(p / np.array([stretch, 1]))
    d, i = t.query(q, k=2)
    return (d[:, 1] - d[:, 0]).reshape(n, n), (i[:, 0] % cells).reshape(n, n)


def relief(h, strength):
    dx, dy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    ao = np.clip(1 - (nd.gaussian_filter(h, 7, mode="wrap") - h) * strength * 0.09, 0.25, 1)
    return np.dstack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, ao])


def bark(name):
    base = f"{ez}/src/lib/assets/bark/{name}_"
    g = lambda s: np.asarray(Image.open(f"{base}{s}_1k.jpg").convert("RGB").resize((B, B), Image.LANCZOS), np.float32) / 255
    n, ao = g("normal"), g("ao")[..., 0]
    return g("color"), np.dstack([n[..., 0], n[..., 1], ao])


def palm_bark():
    y = np.arange(B)[:, None] / B; warp = tile_noise(3, 1) * 0.005 + tile_noise(9, 9) * 0.002
    saw = (y * 9 + warp * 9) % 1.0
    ring = np.clip(saw * 1.15, 0, 1) ** 2.5 - np.clip((saw - .93) * 14, 0, 1)
    fibre = tile_noise(60, 2, fy=5) * .5 + tile_noise(110, 3, fy=9) * .4
    h = ring * 3.2 + fibre * .35 + tile_noise(14, 4) * .3
    t = np.clip(.52 + ring * .16 + fibre * .06 + tile_noise(5, 7) * .05, 0, 1)[..., None]
    return np.array([.30, .24, .18]) * (1 - t) + np.array([.68, .60, .50]) * t, relief(h, .55)


def rock():
    # Weathered stone: stacked fracture facets, bedding, pits, staining, lichen.
    e1, id1 = worley(26, 11, stretch=.5, warp=13); e2, id2 = worley(150, 12, stretch=.6, warp=6)
    tilt = np.random.default_rng(3).random(400)
    big = sum(tile_noise(f, 20 + f) * f ** -.62 for f in (3, 6, 12, 24, 48, 96, 160))
    joint = np.exp(-e1 / 5) * np.clip(tile_noise(4, 27) * .6 + .5, 0, 1) + np.exp(-e2 / 2) * .3 * np.clip(tile_noise(6, 28), 0, 1)
    pits = np.clip(tile_noise(40, 26) - 1.3, 0, 2) * .5
    h = big * 2.4 + nd.gaussian_filter(tilt[id1], 1.2, mode="wrap") * 2.3 + nd.gaussian_filter(tilt[id2 + 40], .8, mode="wrap") * .9 - joint * 1.5 - pits + np.abs(tile_noise(1.3, 29, fy=20)) * .35
    h = (h - h.mean()) / h.std()
    t = np.clip(.5 + h * .1 + (tilt[id1] - .5) * .16 + tile_noise(110, 31) * .035 + tile_noise(4, 35) * .06, 0, 1)[..., None]
    c = np.array([.25, .235, .22]) * (1 - t) + np.array([.62, .59, .54]) * t
    iron = np.clip(tile_noise(3, 32) * .3 + tile_noise(20, 36) * .1 - .12, 0, .32)[..., None]
    c = c * (1 - iron) + np.array([.47, .37, .27]) * iron
    lichen = np.clip((tile_noise(9, 33) * .8 + tile_noise(34, 34) * .6 + tile_noise(90, 37) * .5 - 1.35) * 1.3, 0, 1)[..., None]
    c = c * (1 - lichen * .5) + np.array([.66, .67, .57]) * lichen * .5
    c *= (1 - np.clip(joint, 0, 1) * .4)[..., None]
    return np.clip(c, 0, 1), relief(h, .85)


layers = [bark("oak"), bark("pine"), bark("birch"), bark("willow"), palm_bark(), rock()]
bark_c = (np.concatenate([np.clip(c, 0, 1) for c, _ in layers]) * 255 + .5).astype(np.uint8)
bark_n = (np.concatenate([np.clip(n, 0, 1) for _, n in layers]) * 255 + .5).astype(np.uint8)
Image.fromarray(np.concatenate([bark_c.reshape(6, B, B, 3)[i] for i in (4, 5)], 1)).save(f"{work}/bark.png")

items = [("bark", 0, bark_c, 80), ("barkn", 0, bark_n, 84)]
items += [("flora", i, m, 84) for i, m in enumerate(flora) if i] + [("floran", i, m[..., :3], 84) for i, m in enumerate(flat[1:])]
high = [("flora", 0, flora[0], 82)]

# ---- Impostors ------------------------------------------------------------
if os.path.exists(f"{work}/imp/tree15_n.png"):
    G, F, P = 4, 6, 128
    T = F * P
    ic, ia, inm = np.zeros((G * T, G * T, 3), np.float32), np.zeros((G * T, G * T), np.float32), np.zeros((G * T, G * T, 3), np.float32)
    dep = np.zeros_like(ia); rg = []
    for i in range(G * G):
        C, N = rgba(f"{work}/imp/tree{i}_c.png"), rgba(f"{work}/imp/tree{i}_n.png")
        a = C[..., 3]; c, n = bleed(C[..., :3], a), bleed(N[..., :3], a)
        while c.shape[1] > T: c, n, a = srgb(shrink(lin(c))), shrink(n), shrink(a[..., None])[..., 0]
        y, x = i // G * T, i % G * T
        ic[y:y + T, x:x + T], ia[y:y + T, x:x + T], inm[y:y + T, x:x + T] = c, np.clip(a * 1.15, 0, 1), n
        rg += [(x + u * P, y + v * P, x + u * P + P, y + v * P + P) for u in range(F) for v in range(F)]
    imp, impn = chain(ic, ia, rg), chain(inm, np.ones_like(ia), [], linear=True)
    Image.fromarray(imp[0]).save(f"{work}/imp.png")
    items += [("imp", i, m, 82) for i, m in enumerate(imp) if i] + [("impn", i, m[..., :3], 82) for i, m in enumerate(impn[1:])]
    high += [("imp", 0, imp[0], 78)]
os.makedirs(OUT, exist_ok=True)
boxes = f"{work}/imp/boxes.json"
container(f"{OUT}/nature.bin", items, json.load(open(boxes)) if os.path.exists(boxes) else None)
container(f"{OUT}/nature-hi.bin", high)
