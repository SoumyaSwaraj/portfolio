"""Relaxed standing bind pose and the reduced 61-bone game skeleton."""
import numpy as np

S = ("L", "R")
# game bone: (parent, MakeHuman bone whose head is the pivot, MakeHuman bones whose weight it takes)
BONES = {
    "pelvis": (None, "root", ["root", "pelvis.L", "pelvis.R"]),
    "spine": ("pelvis", "spine05", ["spine05", "spine04"]),
    "spine2": ("spine", "spine03", ["spine03"]),
    "chest": ("spine2", "spine02", ["spine02", "spine01", "breast.L", "breast.R"]),
    "neck": ("chest", "neck01", ["neck01", "neck02"]),
    "head": ("neck", "neck03", None),  # takes whatever is left
    "jaw": ("head", "jaw", ["jaw", "special04", "oris01", "oris02", "oris06.L", "oris06.R", "oris07.L", "oris07.R"]),
}
for s in S:
    BONES |= {
        f"eye{s}": ("head", f"eye.{s}", [f"eye.{s}"]),
        f"lidU{s}": ("head", f"eye.{s}", [f"orbicularis03.{s}"]),
        f"lidD{s}": ("head", f"eye.{s}", [f"orbicularis04.{s}"]),
    }
for s in S:
    BONES |= {
        f"clav{s}": ("chest", f"clavicle.{s}", [f"clavicle.{s}", (f"shoulder01.{s}", .5)]),
        f"arm{s}": (f"clav{s}", f"upperarm01.{s}", [f"upperarm01.{s}", (f"shoulder01.{s}", .5)]),
        f"armT{s}": (f"arm{s}", f"upperarm02.{s}", [f"upperarm02.{s}"]),
        f"fore{s}": (f"armT{s}", f"lowerarm01.{s}", [f"lowerarm01.{s}"]),
        f"foreT{s}": (f"fore{s}", f"lowerarm02.{s}", [f"lowerarm02.{s}"]),
        f"hand{s}": (f"foreT{s}", f"wrist.{s}", [f"wrist.{s}"] + [f"metacarpal{i}.{s}" for i in range(1, 5)]),
    }
    for i, n in enumerate(("thumb", "index", "mid", "ring", "pinky"), 1):
        BONES[f"{n}1{s}"] = (f"hand{s}", f"finger{i}-1.{s}", [f"finger{i}-1.{s}"])
        BONES[f"{n}2{s}"] = (f"{n}1{s}", f"finger{i}-2.{s}", [f"finger{i}-2.{s}", f"finger{i}-3.{s}"])
for s in S:
    BONES |= {
        f"thigh{s}": ("pelvis", f"upperleg01.{s}", [f"upperleg01.{s}"]),
        f"thighT{s}": (f"thigh{s}", f"upperleg02.{s}", [f"upperleg02.{s}"]),
        f"shin{s}": (f"thighT{s}", f"lowerleg01.{s}", [f"lowerleg01.{s}"]),
        f"shinT{s}": (f"shin{s}", f"lowerleg02.{s}", [f"lowerleg02.{s}"]),
        f"foot{s}": (f"shinT{s}", f"foot.{s}", [f"foot.{s}"]),
        f"toe{s}": (f"foot{s}", f"toe2-1.{s}", [f"toe{i}-{j}.{s}" for i in range(1, 6) for j in range(1, 4)]),
    }
# Spring bones (hair at the nape, front and back of skirts and coats), then whatever is held.
BONES |= {"hair": ("head", "neck03", []), "tailF": ("pelvis", "root", []), "tailB": ("pelvis", "root", []), "prop": ("chest", "root", [])}
NAMES = list(BONES)
INDEX = {n: i for i, n in enumerate(NAMES)}


def rot(axis, a):
    x, y, z = np.asarray(axis, float) / np.linalg.norm(axis); c, s = np.cos(a), np.sin(a); t = 1 - c
    return np.array([[t*x*x+c, t*x*y-s*z, t*x*z+s*y], [t*x*y+s*z, t*y*y+c, t*y*z-s*x], [t*x*z-s*y, t*y*z+s*x, t*z*z+c]])


def between(a, b, k=1.0):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); ax = np.cross(a, b); n = np.linalg.norm(ax)
    return np.eye(3) if n < 1e-8 else rot(ax, np.arctan2(n, a @ b) * k)


def relax(base, v):
    """Skin the A-pose mesh into a natural standing pose. Returns vertices and posed MakeHuman joints."""
    J = {b: base.joint(v, b) for b in base.bones}; T = {b: base.joint(v, b, "tail") for b in base.bones}
    order = []
    def visit(b):
        if b in order: return
        p = base.bones[b]["parent"]
        if p: visit(p)
        order.append(b)
    for b in base.bones: visit(b)
    R, P = {}, {}
    d = lambda a, b: J[b] - J[a]
    for b in order:
        p = base.bones[b]["parent"]
        pr = R[p] if p else np.eye(3)
        P[b] = P[p] + pr @ (J[b] - J[p]) if p else J[b].copy()
        r = pr; s = b[-1]; x = 1 if s == "L" else -1
        if b[:-2] == "clavicle": r = pr @ rot((0, 0, 1), -.05 * x)
        elif b[:-2] == "shoulder01": r = between(d(f"upperarm01.{s}", f"lowerarm01.{s}"), np.array([x * .36, -1, .02]), .38) @ pr
        elif b[:-2] == "upperarm01": r = between(pr @ d(b, f"lowerarm01.{s}"), np.array([x * .34, -1, -.03])) @ pr
        elif b[:-2] == "lowerarm01": r = between(pr @ d(b, f"wrist.{s}"), np.array([x * .15, -1, .24])) @ pr
        elif b[:-2] == "wrist": r = between(pr @ d(b, f"finger3-1.{s}"), np.array([x * .06, -1, .2]), .8) @ pr
        elif b[:-2] == "upperleg01": r = between(pr @ d(b, f"lowerleg01.{s}"), np.array([x * .035, -1, .012])) @ pr
        elif b[:-2] == "lowerleg01": r = between(pr @ d(b, f"foot.{s}"), np.array([x * .02, -1, -.045])) @ pr
        elif b[:-2] == "foot":
            f = d(b, f"toe2-1.{s}"); h = np.array([f[0], 0, f[2]]); r = between(h, np.array([x * .16, 0, 1.0]))
        elif b.startswith("finger") and b[7] == "-":
            r = pr @ rot(np.array([0, 0, 1.0]) if b[6] != "1" else np.array([0, 1, .3]), (-.10 if b[6] != "1" else .04) * x)
        R[b] = r
    out = np.zeros_like(v); total = np.zeros(len(v))
    for b, w in base.weights.items():
        i, k = w[:, 0].astype(int), w[:, 1]
        out[i] += k[:, None] * ((v[i] - J[b]) @ R[b].T + P[b]); total[i] += k
    out /= total[:, None]
    ground = out[:13380, 1].min(); out[:, 1] -= ground
    for b in P: P[b] = P[b] - [0, ground, 0]
    return out, P


def weight_matrix(base):
    """(vertices, bones) for the reduced skeleton."""
    W = np.zeros((len(base.v), len(NAMES))); used = {}
    for n, (_, _, src) in BONES.items():
        for m in src or []:
            m, k = m if isinstance(m, tuple) else (m, 1.0)
            w = base.weights.get(m)
            if w is None: continue
            W[w[:, 0].astype(int), INDEX[n]] += w[:, 1] * k; used[m] = 1
    for m, w in base.weights.items():
        if m not in used: W[w[:, 0].astype(int), INDEX["head"]] += w[:, 1]
    return W / W.sum(1, keepdims=True)


def joints(P):
    return np.array([P[BONES[n][1]] for n in NAMES])
