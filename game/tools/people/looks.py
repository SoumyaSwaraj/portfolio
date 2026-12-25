"""Bodies, faces and outfits. Colours live in js/engine/people-looks.js."""
REF = dict(m=dict(race=(.6, .3, .1)), f=dict(gender="female", race=(.6, .3, .1), cup=.1))
OUTFITS = dict(casual="m", waistcoat="m", work="m", baker="f", jeans="f", smart="f", tactical="m", exo="m", flight="m", race="m", beach="m", sundress="f", wetsuit="m", dive="m")
LOOKS = dict(
    hero=dict(outfit="casual", hair="quiff", body=dict(gender="male", age=.08, race=(.62, .16, .22), weight=.22, muscle=.05, height=.05, detail={"nose/nose-hump-incr": .25, "head/head-round": .35})),
)
GROUPS = dict(core=["hero"])
