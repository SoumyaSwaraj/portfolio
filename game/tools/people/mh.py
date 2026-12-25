"""MakeHuman HM08 base mesh, morph targets and rig (CC0 assets), fetched on demand and cached."""
import json, os, tempfile, urllib.request
import numpy as np

URL = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
CACHE = os.environ.get("MH_CACHE", os.path.join(tempfile.gettempdir(), "makehuman-cache"))


def fetch(path):
    file = os.path.join(CACHE, path)
    if not os.path.exists(file):
        os.makedirs(os.path.dirname(file), exist_ok=True)
        with urllib.request.urlopen(URL + path) as r, open(file, "wb") as out:
            out.write(r.read())
    return file


class Base:
    """Vertices in decimetres, y up, facing +z. Faces are quads kept per group."""

    def __init__(self):
        v, vt, groups, name = [], [], {}, None
        for line in open(fetch("3dobjs/base.obj")):
            p = line.split()
            if not p: continue
            if p[0] == "v": v.append([float(x) for x in p[1:4]])
            elif p[0] == "vt": vt.append([float(x) for x in p[1:3]])
            elif p[0] == "g": name = p[1]
            elif p[0] == "f":
                c = [[int(i) - 1 for i in q.split("/")[:2]] for q in p[1:]]
                if len(c) == 3: c.append(c[2])
                groups.setdefault(name, []).append(c)
        self.v, self.vt = np.array(v), np.array(vt)
        self.groups = {k: np.array(g) for k, g in groups.items()}  # (n, 4, [v, vt])
        rig = json.load(open(fetch("rigs/default.mhskel")))
        self.bones, self.joints = rig["bones"], rig["joints"]
        w = json.load(open(fetch("rigs/default_weights.mhw")))["weights"]
        self.weights = {b: np.array(l, dtype=float).reshape(-1, 2) for b, l in w.items()}

    def quads(self, name, uv=False):
        return self.groups[name][:, :, 1 if uv else 0]

    def joint(self, v, bone, end="head"):
        return v[self.joints[f"{bone}____{end}"]].mean(0)


_targets = {}
def target(name):
    if name not in _targets:
        idx, d = [], []
        for line in open(fetch(f"targets/{name}.target")):
            if line[0] in "#\n": continue
            p = line.split()
            idx.append(int(p[0])); d.append([float(x) for x in p[1:4]])
        _targets[name] = (np.array(idx, int), np.array(d).reshape(-1, 3))
    return _targets[name]


def add(v, name, k):
    if abs(k) < 1e-4: return
    i, d = target(name)
    v[i] += d * k


def morph(base, *, gender="male", age=0.0, race=(1, 0, 0), muscle=0.0, weight=0.0, height=0.0, ideal=0.5, cup=0.0, detail=None):
    """age 0 young .. 1 old; race = (caucasian, asian, african) mix; muscle and weight and height -1..1."""
    v = base.v.copy()
    race = np.array(race, float) / sum(race)
    ages = [(a, k) for a, k in (("young", 1 - age), ("old", age)) if k > 1e-3]
    side = lambda x, lo, hi, mid: [(n, k) for n, k in ((mid, 1 - abs(x)), (hi if x > 0 else lo, abs(x))) if k > 1e-3]
    ms, ws = side(muscle, "minmuscle", "maxmuscle", "averagemuscle"), side(weight, "minweight", "maxweight", "averageweight")
    for a, ka in ages:
        for r, kr in zip(("caucasian", "asian", "african"), race): add(v, f"macrodetails/{r}-{gender}-{a}", ka * kr)
        for m, km in ms:
            for w, kw in ws:
                k = ka * km * kw
                add(v, f"macrodetails/universal-{gender}-{a}-{m}-{w}", k)
                if height: add(v, f"macrodetails/height/{gender}-{a}-{m}-{w}-{'max' if height > 0 else 'min'}height", k * abs(height))
                if ideal: add(v, f"macrodetails/proportions/{gender}-{a}-{m}-{w}-idealproportions", k * ideal)
                if cup: add(v, f"breast/{gender}-{a}-{m}-{w}-{'max' if cup > 0 else 'min'}cup-averagefirmness", k * abs(cup))
    for name, k in (detail or {}).items():
        # "nose/nose-hump" with a signed amount picks the -incr / -decr style pair.
        both = name.startswith("*")
        for side_ in (("l-", "r-") if both else ("",)):
            n = name[1:].replace("@", side_) if both else name
            add(v, n, k)
    return v
