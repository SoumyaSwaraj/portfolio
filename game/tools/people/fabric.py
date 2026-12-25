"""Tileable weave, leather, pore and print layers. Column 0 is height, column 1 is shade (or pattern value)."""
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

N = 256
y, x = np.mgrid[0:N, 0:N] / N
rng = np.random.default_rng(12)
TAU = 2 * np.pi
saw = lambda a: a - np.floor(a)


def noise(lo, hi, seed, ax=1.0, ay=1.0):
    """Periodic band-limited noise, unit variance."""
    r = np.random.default_rng(seed).normal(size=(N, N)); f = np.fft.fftfreq(N) * N; fx, fy = np.meshgrid(f * ax, f * ay); k = np.hypot(fx, fy); g = np.fft.ifft2(np.fft.fft2(r) * np.exp(-((k - (lo + hi) / 2) / max((hi - lo) / 2, .5)) ** 2)).real; return g / g.std()


norm = lambda a, lo=1, hi=99: np.clip((a - np.percentile(a, lo)) / (np.percentile(a, hi) - np.percentile(a, lo)), 0, 1)
sh = lambda a, k: np.clip(.5 + a * k, 0, 1)


def weave(nx, ny, over):
    """Threads with a rounded profile; `over(i, j)` says when the warp is on top."""
    u, v = x * nx, y * ny; i, j = np.floor(u).astype(int), np.floor(v).astype(int); fu, fv = saw(u) - .5, saw(v) - .5; o = over(i, j)
    warp = np.sqrt(np.clip(1 - (fu * 2) ** 2, 0, 1)) * (.6 + .4 * np.cos(fv * np.pi)); weft = np.sqrt(np.clip(1 - (fv * 2) ** 2, 0, 1)) * (.6 + .4 * np.cos(fu * np.pi)); return np.where(o, warp, weft), o


def layers():
    out = []
    # Pique knit: a honeycomb of small dimples.
    k = 14; a = np.cos(TAU * x * k) * np.cos(TAU * y * k); b = np.abs(np.sin(TAU * x * k * 2)); h = norm(a * .7 + b * .3 + noise(40, 90, 1) * .08); out.append((h, sh(noise(3, 9, 2), .05) - (1 - h) * .16 + .06))
    # Cotton twill: fine diagonal ribs.
    d = saw((x * 22 + y * 22)); r = np.sin(d * np.pi) ** .7; h = norm(r + .25 * np.sin(TAU * y * 66) + noise(30, 90, 3) * .1); out.append((h, sh(noise(2, 8, 4), .045) - (1 - h) * .14 + .05))
    # Denim: warp-faced twill with white weft flecks and slubs.
    w, o = weave(48, 48, lambda i, j: (i + j) % 4 != 0); slub = noise(2, 30, 5, 5, .5); out.append((norm(w), np.clip(.46 + slub * .05 + np.where(o, 0, .22) + noise(1, 4, 6) * .03, 0, 1)))
    # Poplin shirting.
    w, o = weave(56, 56, lambda i, j: (i + j) % 2 == 0); out.append((norm(w), sh(noise(2, 40, 7, 3, .6), .03) + sh(noise(2, 40, 8, .6, 3), .03) - .5))
    # Chunky wool rib.
    k = 10; c = saw(x * k) - .5; v = saw(y * 16 + np.abs(c) * 1.3); h = np.sqrt(np.clip(1 - (c * 2) ** 2, 0, 1)) * (.55 + .45 * np.sin(v * np.pi)); h = norm(h + noise(40, 100, 9) * .06); out.append((h, sh(noise(2, 20, 10), .06) - (1 - h) * .25 + .08))
    # Leather grain: cells with creases.
    p = rng.random((420, 2)); D = np.full((N, N), 9.); D2 = D.copy()
    for ox in (-1, 0, 1):
        for oy in (-1, 0, 1):
            for a, b in p:
                q = np.hypot(x - a - ox, y - b - oy); m = q < D; D2 = np.where(m, D, np.minimum(D2, q)); D = np.minimum(D, q)
    h = norm(np.minimum((D2 - D) * 60, 1) + noise(20, 60, 11) * .08 + noise(2, 6, 12) * .12); out.append((h, sh(noise(1, 6, 13), .06) - (1 - h) * .14 + .03))
    # Ripstop nylon: fine plain weave with a raised grid.
    w, o = weave(72, 72, lambda i, j: (i + j) % 2 == 0); gx = np.maximum(np.exp(-((saw(x * 6) - .5) / .06) ** 2), np.exp(-((saw(y * 6) - .5) / .06) ** 2)); out.append((norm(w * .5 + gx * .9), sh(noise(2, 8, 14), .03) + gx * .07))
    # Moulded plastic and rubber.
    out.append((norm(noise(40, 100, 15) + noise(10, 30, 16) * .4), sh(noise(1, 5, 17), .05)))
    # Skin: pores and fine criss-cross lines.
    p = rng.random((520, 2)); P = np.full((N, N), 9.)
    for ox in (-1, 0, 1):
        for oy in (-1, 0, 1):
            for a, b in p: P = np.minimum(P, np.hypot(x - a - ox, y - b - oy))
    h = np.clip(P * 48, 0, 1); lines = np.abs(noise(14, 30, 18, .5, 1.6)) * .5 + np.abs(noise(14, 30, 19, 1.6, .5)) * .5; out.append((norm(h * .8 + np.minimum(lines, 1) * .5), sh(noise(3, 20, 20), .05) - (1 - h) * .10 + .03))
    # Prints: the shade column picks between a slot's three colours.
    a, b = noise(1, 4.5, 21, 1.5, 1), noise(1.5, 5.5, 22, 1.5, 1); c = noise(6, 14, 24) * .18; v = np.where(a + c > .45, 1.0, np.where(b + c > .35, .5, 0.)); v = np.where((noise(4, 9, 23, 2, 1) + c > 1.35), .75, v); out.append((v * 0 + .5, gaussian_filter(v, .6, mode="wrap")))
    out.append((v * 0 + .5, leaves()))
    t = lambda u, c, w: (np.abs(saw(u - c + .5) - .5) < w / 2) * 1.; pu = np.clip(t(x, .25, .32) * .42 + t(x, .7, .10) * .42 + t(x, .5, .02) * .5, 0, 1); pv = np.clip(t(y, .25, .32) * .42 + t(y, .7, .10) * .42 + t(y, .5, .02) * .5, 0, 1); out.append((v * 0 + .5, np.clip(pu + pv, 0, 1)))
    out.append((v * 0 + .5, (saw(y * 4) < .5) * 1.))
    w, o = weave(26, 26, lambda i, j: ((i // 2) + (j // 2)) % 2 == 0); out.append((norm(w), sh(noise(2, 40, 25, 4, .5), .09) - (1 - norm(w)) * .3 + .1))
    return out


def leaves(S=4):
    """Botanical print: overlapping palm and monstera leaves."""
    M = N * S; im = Image.new("L", (M, M), 0); d = ImageDraw.Draw(im); r = np.random.default_rng(8); spots = [(i, j) for i in range(4) for j in range(4)]; r.shuffle(spots)
    for n, (i, j) in enumerate(spots):
        cx, cy = (i + .5 + r.uniform(-.25, .25) + (j % 2) * .5) / 4 * M, (j + .5 + r.uniform(-.2, .2)) / 4 * M; a = r.uniform(0, TAU); L = r.uniform(.13, .19) * M; tone = 255 if n % 5 == 2 else 128; palm = n % 2 == 0
        for ox in (-M, 0, M):
            for oy in (-M, 0, M):
                bx, by = cx + ox, cy + oy
                if not (-L * 1.6 < bx < M + L * 1.6 and -L * 1.6 < by < M + L * 1.6): continue
                ux, uy = np.cos(a), np.sin(a); K = 15 if palm else 7
                for k in range(K):
                    t = k / (K - 1); px, py = bx + ux * L * (t * 1.7 - .85), by + uy * L * (t * 1.7 - .85); ln = L * (.95 * np.sin(np.pi * (.12 + .8 * t)) if palm else .78 * np.sin(np.pi * (.15 + .75 * t)))
                    for s in (-1, 1):
                        an = a + s * (1.15 - .55 * t); w = L * (.045 if palm else .115); ex, ey = px + np.cos(an) * ln, py + np.sin(an) * ln; nx_, ny_ = -np.sin(an) * w, np.cos(an) * w; mx, my = px + (ex - px) * .45, py + (ey - py) * .45
                        d.polygon([(px, py), (mx + nx_, my + ny_), (ex, ey), (mx - nx_, my - ny_)], fill=tone); d.line([(px, py), (ex, ey)], fill=0, width=max(1, S // 2))
                d.line([(bx - ux * L * .95, by - uy * L * .95), (bx + ux * L * .85, by + uy * L * .85)], fill=tone, width=S * 2)
    return np.asarray(im.resize((N, N), Image.LANCZOS)) / 255


def sheet(): return Image.fromarray(np.vstack([np.hstack([np.round(np.clip(a, 0, 1) * 255) for a in l]) for l in layers()]).astype(np.uint8))


if __name__ == "__main__":
    import os, sys
    im = sheet(); f = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets/people/fabric.webp"); im.save(f, "WEBP", quality=72, method=6); print(im.size, os.path.getsize(f))
    if len(sys.argv) > 1: im.save(sys.argv[1])
