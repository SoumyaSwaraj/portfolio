export const LOOKS = {
  hero: { pack: "core", ids: ["hero"], skin: [[0.31, 0.165, 0.095]], hair: [[0.012, 0.009, 0.008]], eyes: [0.055, 0.028, 0.014], beard: 0.55, stubble: 0.7,
    wear: { top: [["#1d3a30", "#1d3a30", "#b98a3c"], 0.82, 0, "knit", 0], trim: [["#121714", "#b98a3c"], 0.85, 0, "knit"], bottom: [["#8a7a60"], 0.86, 0, "twill"], shoes: [["#d9d6cf"], 0.6, 0, "leather"], sole: [["#c9c3b8"], 0.75, 0, "rubber"], frame: [["#0b0b0c"], 0.3, 0, "rubber"] } },
};

// Every other look wears the finished body in its own skin, hair, clothes and height.
const SKINS = [[0.31, 0.165, 0.095], [0.47, 0.28, 0.18], [0.2, 0.1, 0.058], [0.56, 0.37, 0.27], [0.38, 0.21, 0.125], [0.14, 0.072, 0.044]];
const HAIRS = [[0.012, 0.009, 0.008], [0.055, 0.028, 0.014], [0.16, 0.08, 0.035], [0.3, 0.27, 0.24], [0.02, 0.014, 0.012]];
const TOPS = [["#7a2f2a", "#e8dfcf"], ["#c9bfa8", "#5b5344"], ["#2f4a63", "#d9d6cf"], ["#8a8f6a", "#33382a"], ["#d8d4ca", "#2b2f33"], ["#a8683a", "#3a2a1e"], ["#3b3f45", "#9a9fa5"], ["#5d6f86", "#e4dccb"]];
const LEGS = [["#2e3a4a", "denim"], ["#6b604c", "twill"], ["#34363a", "wool"], ["#8b8272", "twill"], ["#46505c", "denim"]];
const SHOES = ["#3a2a20", "#d9d6cf", "#1e1f21", "#6e4a2e"];
const wear = (top, weave, legs, legWeave, shoes, print) => ({ top: [[top[0], top[0], top[1]], 0.84, 0, weave, 0, print], trim: [[top[1]], 0.85, 0, "knit"], bottom: [[legs], 0.86, 0, legWeave], shoes: [[shoes], 0.6, 0, "leather"], sole: [["#3c3a37"], 0.8, 0, "rubber"], frame: LOOKS.hero.wear.frame });
const CREW = {
  soldier: s => ({ wear: wear(["#59603f", "#2f3324"], "twill", "#59603f", "twill", "#2a241d", "camo"), glasses: false }),
  cloudforce: s => ({ wear: wear(["#1f2b3a", "#ff9a2e"], "nylon", "#1b232d", "nylon", "#15181c"), glasses: s % 3 === 0 }),
  claudeteam: s => ({ wear: wear(["#c4663f", "#f3ead9"], "nylon", "#3a332c", "twill", "#26211d"), glasses: s % 2 === 0 }),
  pilot: s => ({ wear: wear(["#4c5540", "#c98b3a"], "nylon", "#4c5540", "nylon", "#1c1a18"), glasses: false }),
  racer: s => ({ wear: wear([["#b3231f", "#1f4f9c", "#e2b21f", "#1f7a4a"][s % 4], "#f2f2ee"], "nylon", "#1c1e22", "nylon", "#e8e6e0"), glasses: false }),
  beachgoer: s => ({ wear: wear([["#e9e3d3", "#2f7a86", "#d9764a", "#e7c24f"][s % 4], "#ffffff"], "poplin", ["#c8b48c", "#3e6b7a"][s % 2], "poplin", "#a37b4f", s % 2 ? "leaves" : "stripe"), glasses: false }),
};
const cache = new Map();
export function lookFor(name, seed = 1) {
  if (LOOKS[name]) return LOOKS[name];
  const s = Math.abs(Math.floor(seed)) || 1, key = name + s; if (cache.has(key)) return cache.get(key);
  const [legs, legWeave] = LEGS[(s * 3) % LEGS.length], shaved = s % 2 === 0;
  const look = { ...LOOKS.hero, skin: [SKINS[s % SKINS.length]], hair: [HAIRS[(s * 2) % HAIRS.length]], beard: shaved ? 0 : 0.3 + (s % 5) * 0.12, stubble: shaved ? 0.12 : 0.5, glasses: s % 4 === 0, height: 1.64 + ((s * 37) % 23) / 100,
    ...(CREW[name]?.(s) || { wear: wear(TOPS[(s * 5) % TOPS.length], ["knit", "poplin", "twill"][s % 3], legs, legWeave, SHOES[s % SHOES.length], s % 5 === 1 ? "plaid" : s % 5 === 3 ? "stripe" : undefined) }) };
  cache.set(key, look); return look;
}
