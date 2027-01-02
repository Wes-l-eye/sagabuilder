// Evaluates the Foundry SWSE system's prerequisite trees against a builder character snapshot.
//
// ctx = {
//   level, bab, abilities: {str..cha} (final scores), trained: Set<skill>,
//   feats: Set<feat id, e.g. "Weapon Proficiency (Pistols)">, talents: Set<name>,
//   talentGroups: [[tree and class-tree names of each talent taken]] (one entry per pick),
//   species: name, speciesTraits: Set<name>, classFeatures: Set<name>, size, classes: Map<className, levels>,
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

// The data's wording for a few requirements differs from the names of the feats. A choice that is still open
// ("Weapon Focus (#payload#)", "Exotic Weapon Proficiency (Any)") is met by any variant.
const nameOf = (req) => req.replace("(Advanced Melee Weapon)", "(Advanced Melee Weapons)")
  .replace(/ \((#payload#|Any)\)$/i, "").replace("Armor Proficiency with Armor", "Armor Proficiency");
// Next to named choices ("Double Attack (Lightsabers)"), the open one stands for an exotic weapon, not for any group.
const choices = (children) => children.filter((c) => !/ \(#payload#\)$/.test(c.requirement) || children.every((o) => o === c || !String(o.requirement).startsWith(c.requirement.replace("#payload#)", ""))));

/** How many picks meet a requirement: 3 for three Force talents, otherwise 1 or 0. */
const TALENT_TREE = / Talent Trees?$/;
const talentCount = (ctx, req) => (TALENT_TREE.test(req)
  ? (ctx.talentGroups || []).filter((groups) => groups.includes(req) || groups.includes(req.replace(TALENT_TREE, ""))).length
  : Number(hasNamed(ctx.talents, nameOf(req)) || hasNamed(ctx.feats, nameOf(req))));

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
      const options = payload ? node.children || [] : choices(node.children || []);
      const kids = options.map((c) => evalNode(c, ctx, payload));
      // "At least three Force Talents" is an OR with a count; each talent counts once.
      const met = options.reduce((n, c, i) => n + (c.type === "TALENT" ? talentCount(ctx, sub(c.requirement, payload)) : Number(kids[i].ok)), 0);
      const ok = met >= (node.count || 1);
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
    case "TRAINED SKILL": return res(ctx.trained.has(req) || (req === "Chosen Skill" && ctx.trained.size > 0));
    case "FEAT": return res(hasNamed(ctx.feats, nameOf(req)) || ctx.trained.has(req) || hasNamed(ctx.talents, nameOf(req)));
    case "TALENT": return res(talentCount(ctx, req) > 0);
    case "FORCE POWER": return res(ctx.forcePowers.has(req));
    case "FORCE TECHNIQUE": return res(ctx.forceTechniques >= (Number(req) || 1));
    case "FORCE SECRET": return res(ctx.forceSecrets >= (Number(req) || 1));
    case "SPECIES": return res(ctx.species === req || ctx.species?.startsWith(`${req} `));
    case "TRAIT": return res(ctx.speciesTraits.has(req) || ctx.size === req || !!ctx.classFeatures?.has(req));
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
