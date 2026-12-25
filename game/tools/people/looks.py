"""Bodies, faces and outfits. Colours live in js/engine/people-looks.js."""
REF = dict(m=dict(race=(.6, .3, .1)), f=dict(gender="female", race=(.6, .3, .1), cup=.1))
OUTFITS = dict(casual="m", waistcoat="m", work="m", baker="f", jeans="f", smart="f", tactical="m", exo="m", flight="m", race="m", beach="m", sundress="f", wetsuit="m", dive="m")


def who(outfit, hair, gender="male", face=None, **body): return dict(outfit=outfit, hair=hair, body=dict(gender=gender, detail=face or {}, **body))
def her(outfit, hair, face=None, **body): return who(outfit, hair, "female", face, **body)


HERO = dict(age=.08, race=(.62, .16, .22), weight=.22, muscle=.05, height=.05, face={"nose/nose-hump-incr": .25, "head/head-round": .35})
LOOKS = dict(
    hero=who("casual", "quiff", **HERO),
    # Neighbours
    mira=her("baker", "bun", {"head/head-round": .6, "*cheek/@cheek-volume-incr": .5, "nose/nose-volume-incr": .3, "mouth/mouth-scale-horiz-incr": .3}, age=.30, race=(.85, .05, .10), weight=.55, cup=.35, height=-.3),
    tomas=who("waistcoat", "swept", face={"head/head-square": .5, "nose/nose-volume-incr": .55, "chin/chin-width-incr": .5, "neck/neck-double-incr": .4}, age=.42, race=(.95, 0, .05), weight=.62, muscle=.1, height=-.1),
    lea=her("smart", "long", {"head/head-oval": .5, "*cheek/@cheek-bones-incr": .5, "nose/nose-scale-horiz-decr": .4, "chin/chin-width-decr": .3}, age=.10, race=(.80, .15, .05), weight=-.25, height=.15),
    otto=who("waistcoat", "crop", face={"head/head-rectangular": .6, "nose/nose-hump-incr": .7, "*cheek/@cheek-volume-decr": .5, "chin/chin-prominent-incr": .3}, age=.62, race=(1, 0, 0), weight=-.45, muscle=-.35, height=.15),
    nia=her("jeans", "curls", {"mouth/mouth-upperlip-volume-incr": .3, "head/head-diamond": .3, "*eyes/@eye-scale-incr": .3}, age=.04, race=(.12, .08, .80), weight=-.05, height=-.1),
    soren=who("casual", "crop", face={"head/head-triangular": .3, "nose/nose-scale-horiz-decr": .3, "chin/chin-prominent-incr": .4}, age=.12, race=(1, 0, 0), weight=-.3, muscle=-.1, height=.1),
    bram=her("work", "bob.cap", {"head/head-square": .5, "nose/nose-scale-horiz-incr": .3, "chin/chin-width-incr": .4}, age=.45, race=(.55, .40, .05), weight=.30, muscle=.2, height=-.2),
    pia=her("jeans", "tail", {"head/head-oval": .3, "nose/nose-base-up": .3}, age=.15, race=(.10, .85, .05), weight=-.05, height=-.05),
    hugo=who("work", "under.cap", face={"head/head-square": .4, "nose/nose-volume-incr": .4, "chin/chin-jaw-drop-incr": .3}, age=.32, race=(.35, .05, .60), weight=.35, muscle=.4, height=.1),
    rafi=who("casual", "curls", face={"nose/nose-hump-incr": .5, "head/head-oval": .3, "chin/chin-width-decr": .2}, age=.05, race=(.70, .15, .15), weight=-.2, muscle=.05, height=.05),
    # Field
    soldier1=who("tactical", "under", face={"head/head-square": .5, "chin/chin-width-incr": .4}, age=.12, race=(.8, .1, .1), weight=.05, muscle=.5, height=.2),
    soldier2=who("tactical", "under", face={"nose/nose-scale-horiz-incr": .4, "*cheek/@cheek-bones-incr": .4}, age=.08, race=(.2, .1, .7), weight=0, muscle=.4, height=.1),
    soldier3=her("tactical", "bun", {"chin/chin-width-incr": .2}, age=.10, race=(.4, .5, .1), weight=-.05, muscle=.4, height=.15),
    team1=her("exo", "under", {"*cheek/@cheek-bones-incr": .4}, age=.08, race=(.5, .3, .2), weight=-.25, muscle=.25, height=.35),
    team2=who("exo", "under", face={"chin/chin-prominent-incr": .3}, age=.08, race=(.4, .3, .3), weight=-.3, muscle=.25, height=.3),
    pilot1=her("flight", "under", {"head/head-oval": .3}, age=.14, race=(.7, .2, .1), weight=-.1, muscle=.15, height=.1),
    pilot2=who("flight", "under", face={"head/head-rectangular": .4, "nose/nose-hump-incr": .3}, age=.22, race=(.65, .15, .2), weight=.05, muscle=.2, height=.1),
    racer1=who("race", None, age=.1, race=(.6, .2, .2), weight=-.25, muscle=.1),
    racer2=her("race", None, age=.1, race=(.6, .3, .1), weight=-.15, muscle=.1, height=.1),
    beach1=who("beach", "crop", face={"head/head-oval": .3}, age=.1, race=(.6, .2, .2), weight=-.05, muscle=.25, height=.1),
    beach2=her("sundress", "long.hat", {"head/head-round": .3}, age=.08, race=(.8, .1, .1), weight=-.1, height=.05),
    beach3=who("beach", "swept", face={"head/head-round": .5, "nose/nose-volume-incr": .4}, age=.45, race=(.9, .05, .05), weight=.6, height=-.1),
    beach4=her("sundress", "curls.hat", {"mouth/mouth-lowerlip-volume-incr": .3}, age=.12, race=(.2, .05, .75), weight=.15, cup=.2),
    diver1=who("wetsuit", "crop", age=.12, race=(.6, .25, .15), weight=-.15, muscle=.25, height=.1),
    diver2=her("wetsuit", "tail", age=.1, race=(.5, .3, .2), weight=-.15, muscle=.2, height=.1),
    gear=dict(who("dive", None, **HERO), gear=True),
)
GROUPS = dict(core=["hero"], town=["mira", "tomas", "lea", "otto", "nia", "soren", "bram", "pia", "hugo", "rafi"], field=["soldier1", "soldier2", "soldier3"], team=["team1", "team2"], air=["pilot1", "pilot2"], track=["racer1", "racer2"], beach=["beach1", "beach2", "beach3", "beach4"], dive=["diver1", "diver2", "gear"])
