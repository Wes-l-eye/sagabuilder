// Evaluates the Foundry SWSE system's prerequisite trees against a builder character snapshot.
//
// ctx = {
//   level, bab, abilities: {str..cha} (final scores), trained: Set<skill>,
//   feats: Set<feat id, e.g. "Weapon Proficiency (Pistols)">, talents: Set<name>,
//   species: name, speciesTraits: Set<name>, size, classes: Map<className, levels>,
//   forcePowers: Set<name>, forceTechniques: number, forceSecrets: number, darkSide: number|null,
// }
//
// Returns { ok, unmet: [text], manual: [text] }. "manual" lists requirements the builder cannot
// check (tradition membership, equipment, special conditions); they never block a pick.
const ABILITY_KEYS = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
const MANUAL = new Set(["TRADITION", "SPECIAL", "Special", "EQUIPPED", "LANGUAGE"]);

const sub = (s, payload) => (payload ? String(s).replace(/#payload#/g, payload) : String(s));

function hasNamed(set, name) {
  if (set.has(name)) return true;
  // A requirement without a choice ("Weapon Focus") is met by any variant ("Weapon Focus (Rifles)").
  if (!/\(.*\)$/.test(name)) for (const x of set) if (x.startsWith(`${name} (`)) return true;
  return false;
}

function evalNode(node, ctx, payload) {
  if (!node) return { ok: true, unmet: [], manual: [] };
  const text = sub(node.text || "", payload);
  const req = sub(node.requirement ?? "", payload);
  const res = (ok) => ({ ok, unmet: ok ? [] : [text], manual: [] });
  switch (node.type) {
    case "AND": {
      const kids = (node.children || []).map((c) => evalNode(c, ctx, payload));
      return { ok: kids.every((k) => k.ok), unmet: kids.flatMap((k) => k.unmet), manual: kids.flatMap((k) => k.manual) };
    }
    case "OR": {
      const kids = (node.children || []).map((c) => evalNode(c, ctx, payload));
      const ok = kids.some((k) => k.ok);
      return { ok, unmet: ok ? [] : [text], manual: kids.flatMap((k) => k.manual) };
    }
    case "BASE ATTACK BONUS": return res(ctx.bab >= Number(req));
    case "CHARACTER LEVEL": return res(ctx.level >= Number(req));
    case "ATTRIBUTE": {
      const m = /^(\w+)\s+(\d+)/.exec(req);
      if (!m) return { ok: true, unmet: [], manual: [text] };
      const key = ABILITY_KEYS[m[1].toLowerCase()];
      return res((ctx.abilities?.[key] ?? 0) >= Number(m[2]));
    }
    case "TRAINED SKILL": return res(ctx.trained.has(req));
    case "FEAT": return res(hasNamed(ctx.feats, req));
    case "TALENT": return res(hasNamed(ctx.talents, req));
    case "FORCE POWER": return res(ctx.forcePowers.has(req));
    case "FORCE TECHNIQUE": return res(ctx.forceTechniques >= (Number(req) || 1));
    case "FORCE SECRET": return res(ctx.forceSecrets >= (Number(req) || 1));
    case "SPECIES": return res(ctx.species === req || ctx.species?.startsWith(`${req} `));
    case "TRAIT": return res(ctx.speciesTraits.has(req) || ctx.size === req);
    case "CLASS": return res((ctx.classes.get(req) || 0) > 0);
    case "PROFICIENCY": {
      if (/armor/i.test(req)) return { ok: true, unmet: [], manual: [text] };
      return res(hasNamed(ctx.feats, `Weapon Proficiency (${req})`) || hasNamed(ctx.feats, `Exotic Weapon Proficiency (${req})`));
    }
    case "DARK SIDE SCORE": {
      if (ctx.darkSide === null || ctx.darkSide === undefined) return { ok: true, unmet: [], manual: [text] };
      const need = req === "@WISTOTAL" ? ctx.abilities.wis : Number(req);
      return res(ctx.darkSide >= need);
    }
    default:
      if (MANUAL.has(node.type)) return { ok: true, unmet: [], manual: [text] };
      return { ok: true, unmet: [], manual: [text] };
  }
}

export function checkPrereq(tree, ctx, payload = "") {
  return evalNode(tree, ctx, payload);
}

// Requirements the system enforces through a choice list rather than the prerequisite tree.
const IMPLIED = {
  "Double Attack": (p) => ({ type: "FEAT", text: `Weapon Focus (${p})`, requirement: `Weapon Focus (${p})` }),
};

export function checkFeat(feat, ctx) {
  if (!feat) return { ok: false, unmet: ["Unknown feat"], manual: [] };
  const nodes = [feat.prereq];
  if (feat.payload && IMPLIED[feat.base]) nodes.push(IMPLIED[feat.base](feat.payload));
  if (feat.base === "Force Training" || feat.base === "Force Sensitivity") {
    if (ctx.droid) return { ok: false, unmet: ["Droids cannot be Force-sensitive"], manual: [] };
  }
  const results = nodes.filter(Boolean).map((n) => checkPrereq(n, ctx, feat.payload));
  return {
    ok: results.every((r) => r.ok),
    unmet: results.flatMap((r) => r.unmet),
    manual: results.flatMap((r) => r.manual),
  };
}

// A short, readable "Requires: ..." line from a tree.
export function describePrereq(tree, payload = "") {
  if (!tree) return null;
  return sub(tree.text || "", payload) || null;
}
