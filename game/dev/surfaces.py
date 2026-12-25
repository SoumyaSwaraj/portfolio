"""Builds assets/textures/surfaces/*.webp: de-lit, tileable albedo on top, height below.

    python surfaces.py <folder with the CC0 1K diffuse JPGs> <output folder>

Normals, roughness and occlusion are derived from height and albedo when the
game loads (js/engine/materials.js), so only these two channels are shipped.
Needs numpy, scipy and Pillow.
"""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SRC, OUT = sys.argv[1], sys.argv[2]
N = 1024
rs = np.random.RandomState

def load(name, size=(N, N)):
    im = Image.open(os.path.join(SRC, name)).convert("RGB").resize(size, Image.LANCZOS)
    return (np.asarray(im, np.float32) / 255) ** 2.2
def blur(a, s): return nd.gaussian_filter(a, (s, s) + (0,) * (a.ndim - 2), mode="wrap")
def lum(a): return a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
def norm(a, lo=1, hi=99):
    p, q = np.percentile(a, [lo, hi]); return np.clip((a - p) / (q - p + 1e-9), 0, 1)
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * (t[..., None] if a.ndim == 3 and np.ndim(t) == 2 else t)
def col(r, g, b): return np.array([r, g, b], np.float32) ** 2.2
def noise(seed, beta=2.0, lo=1, stretch=(1, 1)):
    """Tileable 1/f noise, 0..1."""
    f = np.fft.fft2(rs(seed).randn(N, N))
    ky, kx = np.meshgrid(np.fft.fftfreq(N) * N * stretch[1], np.fft.fftfreq(N) * N * stretch[0], indexing="ij")
    k = np.hypot(kx, ky); k[0, 0] = 1
    f *= np.where(k < lo, 0, k ** (-beta / 2))
    return norm(np.real(np.fft.ifft2(f)).astype(np.float32), 0.5, 99.5)
def edt(mask):
    big = np.tile(mask, (3, 3))[N // 2:-N // 2, N // 2:-N // 2]
    return nd.distance_transform_edt(big)[N // 2:-N // 2, N // 2:-N // 2].astype(np.float32)
def delight(a, s=90, keep=0.35):
    """Removes slow lighting drift while keeping some of the natural patchiness."""
    l = blur(lum(a), s); return a * (l.mean() / l)[..., None] ** (1 - keep)
def warp(a, dx, dy):
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    c = [(y + dy) % N, (x + dx) % N]
    if a.ndim == 2: return nd.map_coordinates(a, c, order=1, mode="wrap")
    return np.stack([nd.map_coordinates(a[..., i], c, order=1, mode="wrap") for i in range(a.shape[-1])], -1)
def sat(a, k): l = lum(a)[..., None]; return np.clip(l + (a - l) * k, 0, 1)
def match(a, mean):
    """Scale to a target linear mean per channel."""
    return a * (np.asarray(mean, np.float32) / a.reshape(-1, 3).mean(0))

ONLY = sys.argv[3:]
def save(name, albedo, height):
    if ONLY and name not in ONLY: return
    a = np.clip(albedo, 0.004, 0.86) ** (1 / 2.2)
    h = np.repeat(np.clip(height, 0, 1)[..., None], 3, -1)
    im = Image.fromarray((np.concatenate([a, h]) * 255 + 0.5).astype(np.uint8))
    im.save(f"{OUT}/{name}.webp", quality=74, method=6)
    im.resize((512, 1024), Image.LANCZOS).save(f"{OUT}/{name}-s.webp", quality=74, method=6)
    print(name, os.path.getsize(f"{OUT}/{name}.webp") // 1024, os.path.getsize(f"{OUT}/{name}-s.webp") // 1024, "KB")

# ---- Lime plaster. Kept pale: the building's limewash colour is a tint. ----
photo = load("plaster_diff_1k.jpg")
grain = lum(photo); grain = grain / blur(grain, 7); grain = np.clip(grain / grain.mean(0, keepdims=True), 0.8, 1.2)
trowel = noise(3, 2.6, 2, (1, 2.2)); cloud = noise(4, 3.2, 1); fine = noise(5, 1.1, 24)
crackle = np.abs(noise(6, 2.5, 3) - 0.5); crackle2 = np.abs(noise(16, 2.5, 4) - 0.5)
crack = (1 - sm(0.0, 0.006, crackle)) * sm(0.52, 0.72, noise(7, 3, 1)) + (1 - sm(0, 0.004, crackle2)) * sm(0.6, 0.75, noise(8, 3, 1))
crack = np.clip(blur(crack, 0.7), 0, 1)
stain = sm(0.55, 0.95, noise(9, 2.4, 2))
base = np.ones((N, N, 3), np.float32) * np.array([0.70, 0.685, 0.655], np.float32)
plaster = base * (0.80 + 0.26 * cloud + 0.10 * (trowel - 0.5))[..., None] * (grain[..., None] ** 1.5) * (0.96 + 0.08 * fine)[..., None]
plaster = mix(plaster, plaster * np.array([0.86, 0.79, 0.68]), stain * 0.55) * (1 - 0.5 * crack)[..., None]
hp = np.clip(0.55 + 0.22 * (trowel - 0.5) + 0.10 * (fine - 0.5) + 0.9 * (grain - 1) - 0.30 * crack, 0, 1)
save("plaster", plaster, hp)

# ---- Plaster that has blown off in places, over coursed brick. ----
brick = delight(load("brick_diff_1k.jpg"), 120, 0.5)
bl = lum(brick); sat_b = (brick.max(-1) - brick.min(-1)) / (brick.max(-1) + 1e-4)
brick_mask = sm(0.86, 1.02, blur(sat_b, 1.0) / blur(sat_b, 16))
hb = np.clip(0.12 + 0.66 * blur(brick_mask, 1.8) + 0.22 * (norm(blur(bl, 1)) - 0.4), 0, 1)
patch = noise(21, 3.0, 2) + 0.10 * noise(22, 1.6, 12)
hole = sm(0.735, 0.755, patch); lip = sm(0.66, 0.74, patch) * (1 - hole)
worn = plaster * (1 - 0.18 * lip)[..., None]
under = mix(match(sat(brick, 0.75), [0.40, 0.235, 0.165]), base * 0.62, sm(0.5, 0.8, noise(23, 2.2, 4)) * 0.65)
save("plasterworn", mix(worn, under, hole), np.clip(mix(0.62 + (hp - 0.55) * 0.5 + 0.05 * lip, 0.12 + 0.30 * hb, hole), 0, 1))

# ---- Brick ----
tone = noise(31, 2.8, 1)
save("brick", np.clip(sat(brick, 0.82) * (0.80 + 0.36 * tone)[..., None], 0, 1), hb)
old = delight(load("castle_diff_1k.jpg"), 110, 0.6); ol = lum(old)
joint = norm(blur(ol, 1.6) / blur(ol, 26), 3, 85)
save("oldbrick", sat(old, 0.85) * 1.1, np.clip(0.12 + 0.72 * blur(joint, 1.2) + 0.2 * (norm(ol) - 0.4), 0, 1))

# ---- Stone. Block layouts are drawn; the faces come from the limestone photo. ----
lime = load("marble_diff_1k.jpg"); face = lum(lime)
seams = blur((face < blur(face, 9) * 0.86).astype(np.float32), 0.8)
ruled = nd.binary_opening(face < blur(face, 9) * 0.93, np.ones((1, 61))) | nd.binary_opening(face < blur(face, 9) * 0.93, np.ones((61, 1)))
ruled = blur(nd.binary_dilation(ruled, iterations=9).astype(np.float32), 3)
veins = np.clip(face / blur(face, 14), 0.55, 1.35)
clean = mix(veins, np.ones_like(veins), np.clip(ruled * 1.6, 0, 1))
pits = sm(0.62, 0.9, noise(41, 0.9, 30)) * sm(0.4, 0.8, noise(42, 2.4, 3))

def courses(seed, rows, wmin, wmax, jitter=0.0):
    """Coursed blocks: returns id map and distance to the nearest joint in pixels."""
    r = rs(seed); ids = np.zeros((N, N), np.int32); edges = np.zeros((N, N), bool)
    hs = r.uniform(1 - jitter, 1 + jitter, rows); ys = np.round(np.cumsum(hs) / hs.sum() * N).astype(int); y0 = 0; n = 0
    for y1 in ys:
        ws = []
        while sum(ws) < N: ws.append(r.uniform(wmin, wmax))
        ws = np.round(np.cumsum(ws) / sum(ws) * N).astype(int); off = r.randint(N); x0 = 0
        for x1 in ws:
            ids[y0:y1, np.arange(x0, x1) + off - ((np.arange(x0, x1) + off) // N) * N] = n
            edges[y0:y1, (x0 + off) % N] = True; x0 = x1; n += 1
        edges[y0 % N, :] = True; y0 = y1
    return ids, edges, n

def masonry(seed, rows, wmin, wmax, jitter, joint, wobble, palette, rough, mortar, dome):
    ids, edges, n = courses(seed, rows, wmin, wmax, jitter)
    dx = (noise(seed + 1, 2.2, 5) - 0.5) * wobble; dy = (noise(seed + 2, 2.2, 5) - 0.5) * wobble
    d = warp(edt(~edges), dx, dy)
    y, x = np.mgrid[0:N, 0:N]
    ids = ids[((y + dy).round().astype(int)) % N, ((x + dx).round().astype(int)) % N]
    d = d + (noise(seed + 3, 1.6, 20) - 0.5) * joint * 1.3
    inside = sm(joint * 0.55, joint * 1.5, d)
    r = rs(seed + 4); pal = np.array(palette, np.float32) ** 2.2
    c = pal[r.randint(len(pal), size=n)] * r.uniform(0.82, 1.16, (n, 1)); lift = r.uniform(-1, 1, n)
    tilt = r.uniform(-1, 1, (n, 2))
    detail = noise(seed + 5, 1.7, 6)
    a = c[ids] * clean[..., None] * (0.80 + 0.40 * detail)[..., None] * (1 - 0.35 * pits)[..., None]
    a *= (0.60 + 0.40 * sm(joint, joint * 3.2, d))[..., None]
    a = mix(np.ones((N, N, 3)) * col(*mortar) * (0.75 + 0.5 * fine)[..., None], a, inside)
    cy = nd.mean(y, ids, np.arange(n)); cx = nd.mean(x, ids, np.arange(n))
    slope = (np.clip((x - cx[ids]) / 200, -1, 1) * tilt[ids, 0] + np.clip((y - cy[ids]) / 120, -1, 1) * tilt[ids, 1]) * 0.05
    h = inside * (0.62 + 0.10 * lift[ids] + dome * sm(0, 38, d) + rough * (detail - 0.5) + 0.10 * (clean - 1) + slope - 0.12 * pits) + (1 - inside) * (0.22 + 0.08 * fine)
    return a.astype(np.float32), np.clip(h, 0, 1).astype(np.float32), inside, d

warm = [(.74, .68, .57), (.70, .64, .54), (.77, .72, .62), (.66, .61, .53), (.72, .66, .58), (.68, .65, .59)]
a, h, inside, d = masonry(50, 8, 150, 290, 0.10, 3.4, 7, warm, 0.10, (.60, .56, .49), 0.05)
soot = sm(0.5, 0.95, noise(51, 2.6, 2))
save("ashlar", mix(a, a * np.array([0.66, 0.65, 0.64]), soot * 0.6), h)
grey = [(.62, .58, .51), (.55, .53, .49), (.68, .62, .52), (.50, .48, .45), (.60, .54, .46), (.65, .61, .55), (.47, .46, .45)]
a, h, inside, d = masonry(60, 13, 55, 175, 0.38, 6.5, 34, grey, 0.30, (.63, .59, .51), 0.20)
moss = sm(0.62, 0.9, noise(61, 2.3, 3)) * (1 - inside * 0.6)
save("rubble", mix(a, np.ones_like(a) * col(.33, .35, .20) * (0.7 + 0.6 * fine)[..., None], moss * 0.75), h)

# ---- Roof tiles: photo with the algae pulled back towards fired clay. ----
roof = delight(load("roof_diff_1k.jpg"), 100, 0.25); rl = lum(roof)
dark = 1 - norm(blur(rl, 1.3) / blur(rl, 22), 2, 60)
def phase(sig, axis):
    """Position 0..1 across each tile, following the wobble of the real courses."""
    line = sig - blur(sig, 40); f = np.abs(np.fft.fft(line, axis=axis)).mean(1 - axis)[9:24]; k = 9 + int(f.argmax())
    t = np.arange(N) / N * 2 * np.pi * k; t = t[None, :] if axis else t[:, None]
    re, im = blur((line * np.cos(t)).astype(np.float32), 20), blur((line * -np.sin(t)).astype(np.float32), 20)
    print("  courses", k); return ((t + np.arctan2(im, re)) / (2 * np.pi)) % 1
gx = phase(np.repeat(dark.mean(0, keepdims=True), N, 0) * 0.4 + dark, 1); gy = phase(dark, 0)
barrel = np.sin(np.pi * gx) ** 0.8; lap = gy
gap = blur(dark, 0.8)
green = np.clip((roof[..., 1] - roof[..., 0]) / (rl + 1e-3) * 2.4 + 0.35, 0, 1)
clay = rl[..., None] / rl.mean() * np.array([0.36, 0.172, 0.103], np.float32)
clay *= (0.72 + 0.55 * noise(71, 2.2, 3))[..., None]
keepg = green * sm(0.35, 0.85, noise(72, 2.4, 2))
rooft = mix(clay * 0.62 + sat(roof, 1.0) * 1.5 * 0.38, sat(roof, 0.8) * 1.6, keepg * 0.75)
save("rooftile", np.clip(rooft, 0, 1), np.clip(0.04 + 0.52 * barrel + 0.30 * lap + 0.12 * norm(blur(rl, 1.5)), 0, 1) * (1 - 0.45 * sm(0.55, 1.0, gap)))

# ---- Slate: thin staggered courses, each overlapping the one below. ----
sl = lum(load("stone_diff_1k.jpg")); sl = sl / blur(sl, 10)
rows, y, x = 12, *np.mgrid[0:N, 0:N].astype(np.float32)
rh = N / rows; ri = np.floor(y / rh).astype(int); r = rs(80); A = np.zeros((N, N)); H = np.zeros((N, N)); G = np.zeros((N, N))
for k in range(rows):
    n = 11; w = r.uniform(0.8, 1.2, n); e = np.cumsum(w) / w.sum() * N; off = r.uniform(0, N)
    xs = (x[0] + off) % N; idx = np.searchsorted(e, xs, side="right") % n; lo = np.concatenate([[0], e])[idx]; hi = e[idx]
    side = np.minimum(xs - lo, hi - xs); drop = r.uniform(-3.5, 3.5, n)[idx]; shade = r.uniform(0.74, 1.26, n)[idx]; tl = r.uniform(-.07, .07, n)[idx]
    m = ri == k; yy = (y - k * rh)
    for_row = lambda v: np.broadcast_to(v, (N, N))[m]
    t = np.clip((yy[m] + for_row(drop)) / rh, 0, 1)
    A[m] = for_row(shade); H[m] = 0.25 + 0.55 * t + for_row(tl); G[m] = np.minimum(sm(0.4, 2.2, for_row(side)), sm(0, 3.0, yy[m] + for_row(drop) + 0.4))
detail = noise(81, 1.8, 8); lich = sm(0.72, 0.9, noise(82, 1.7, 10))
slate = np.ones((N, N, 3)) * col(.40, .42, .45) * (A * (0.72 + 0.5 * detail) * np.clip(sl, 0.6, 1.5))[..., None]
slate = mix(slate, np.ones((N, N, 3)) * col(.60, .60, .52), lich * 0.45) * (0.30 + 0.70 * G)[..., None]
save("slate", slate.astype(np.float32), np.clip(H * (0.45 + 0.55 * G) + 0.10 * (detail - 0.5), 0, 1).astype(np.float32))

# ---- Timber. Grain runs along u so beams can be mapped along their length. ----
wood = np.asarray(Image.open(os.path.join(SRC, "wood_diff_1k.jpg")).convert("RGB").rotate(90, expand=True).resize((N, N), Image.LANCZOS), np.float32) / 255
wl = lum(wood ** 2.2); wl = wl / blur(wl, 60)
fibre = noise(91, 1.5, 4, (18, 1)); fibre2 = noise(92, 1.2, 20, (26, 1)); shake = 1 - sm(0, 0.035, np.abs(noise(93, 2.2, 3, (11, 1)) - 0.5))
shake *= sm(0.5, 0.75, noise(94, 2.4, 2, (3, 1)))
g = np.clip(wl, 0.35, 1.7) ** 0.55 * (0.62 + 0.52 * fibre + 0.24 * fibre2) * (1 - 0.72 * shake)
save("oak", np.clip(np.ones((N, N, 3)) * np.array([0.44, 0.375, 0.30]) * g[..., None], 0, 1), np.clip(0.5 + 0.35 * (fibre - 0.5) + 0.2 * (fibre2 - 0.5) + 0.12 * (np.clip(wl, .5, 1.5) - 1) - 0.42 * shake, 0, 1))
chips = sm(0.80, 0.84, noise(95, 1.7, 6, (3, 1)) * 0.8 + 0.25 * fibre2)
paint = np.ones((N, N, 3)) * 0.70 * (0.86 + 0.16 * noise(96, 2.6, 2) + 0.08 * (fibre2 - 0.5))[..., None]
save("paint", mix(paint, np.ones((N, N, 3)) * np.array([0.30, 0.26, 0.21]) * (0.6 + 0.6 * fibre)[..., None], chips), np.clip(0.62 + 0.16 * (fibre2 - 0.5) + 0.12 * (fibre - 0.5) - 0.28 * chips, 0, 1))
fl = delight(np.rot90(load("woodfloor_diff_1k.jpg")).copy(), 200, 0.6); ll = lum(fl); fj = ll / blur(ll, 8)
fseam = sm(0.62, 0.80, blur(fj, 0.6))
save("boards", fl * 1.12 * (0.86 + 0.2 * noise(97, 2.6, 2))[..., None], np.clip(0.15 + 0.62 * blur(fseam, 0.8) + 0.2 * (np.clip(fj, .6, 1.4) - 1), 0, 1))

# ---- Paving ----
cob = delight(load("cobble_diff_1k.jpg"), 130, 0.5); cl = lum(cob)
veg = np.clip((cob[..., 1] - 0.55 * (cob[..., 0] + cob[..., 2])) / (cl + 0.02), 0, 1); yel = (cob[..., 0] - cob[..., 2]) / (cl + 0.02)
stone = norm(blur(cl, 1.6) / blur(cl, 40), 8, 70) * (1 - sm(0.42, 0.95, blur(yel, 1.6))) * (1 - sm(0.05, 0.25, blur(veg, 1.2)))
solid = nd.binary_opening(np.tile(blur(stone, 1.4) > 0.36, (3, 3)), iterations=4)[N:2 * N, N:2 * N]
solid = nd.binary_fill_holes(np.tile(solid, (3, 3)))[N:2 * N, N:2 * N]
dd = edt(solid); dome = np.sqrt(np.clip(1 - (1 - np.clip(dd / 24, 0, 1)) ** 2, 0, 1))
grit = col(.36, .32, .26) * (0.55 + 0.8 * noise(101, 1.2, 10))[..., None]
calm = mix(cob, grit, (1 - blur(solid.astype(np.float32), 1.5)) * 0.62)
hc = np.clip(0.10 + 0.10 * noise(102, 1.4, 12) + 0.62 * blur(dome, 1.5) + 0.18 * solid * (np.clip(cl / blur(cl, 12), .5, 1.5) - 0.9), 0, 1)
save("cobble", np.clip(sat(calm, 0.8) * 0.95, 0, 1), hc)
fg = delight(lime, 160, 0.7); jt = blur(seams, 0.8); jj = 1 - sm(0.10, 0.45, jt)
flag = match(sat(fg, 0.42), [0.37, 0.345, 0.30]) * (0.70 + 0.55 * noise(111, 2.4, 2))[..., None]
flag = mix(np.ones((N, N, 3)) * col(.34, .31, .25), flag, jj) * (1 - 0.3 * pits)[..., None]
save("flagstone", flag, np.clip(0.12 + 0.62 * blur(jj, 1.6) + 0.22 * (noise(112, 2.0, 4) - 0.5) + 0.12 * (clean - 1), 0, 1))
smooth = np.ones((N, N, 3)) * np.array([0.60, 0.56, 0.48]) * (np.clip(np.roll(clean, 311, 0), .7, 1.2) * (0.80 + 0.34 * noise(121, 2.4, 2)) * (1 - 0.40 * pits))[..., None]
save("limestone", smooth, np.clip(0.6 + 0.20 * (noise(122, 1.8, 5) - 0.5) - 0.25 * pits + 0.1 * (np.roll(clean, 311, 0) - 1), 0, 1))

# ---- Metal and cloth, both neutral for tinting ----
rust = sm(0.66, 0.82, noise(131, 1.7, 5)); scr = noise(132, 1.3, 10, (6, 1))
save("metal", mix(np.ones((N, N, 3)) * 0.60 * (0.84 + 0.22 * noise(133, 2.2, 3) + 0.08 * (scr - 0.5))[..., None], np.ones((N, N, 3)) * np.array([0.34, 0.20, 0.13]), rust * 0.45), np.clip(0.6 + 0.10 * (scr - 0.5) + 0.12 * (noise(134, 1.6, 10) - 0.5) - 0.12 * rust, 0, 1))
weave = 0.5 + 0.25 * np.sin(x / N * 2 * np.pi * 128) * np.sign(np.sin(y / N * 2 * np.pi * 64)) + 0.25 * np.sin(y / N * 2 * np.pi * 128)
save("canvas", np.ones((N, N, 3)) * 0.66 * (0.84 + 0.16 * noise(141, 2.6, 1) + 0.10 * (weave - 0.5))[..., None], np.clip(0.4 + 0.3 * (weave - 0.5) + 0.35 * (noise(142, 2.8, 2) - 0.5), 0, 1).astype(np.float32))
