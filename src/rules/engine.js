// Character progression and derived statistics, following the Saga Edition Core Rulebook.
// Pure functions: everything is computed from the saved character object `ch`.
import {
  ABILITIES, CLASSES_BY_NAME, SIZE_TABLE, SPECIES, SPECIES_BY_NAME, TALENTS_BY_NAME,
  featById, FORCE_SECRETS, FORCE_TECHNIQUES, ARMOR_BY_NAME, armorProficiency, droidSpeed,
  CARRY_BY_SIZE, EQUIPMENT_BY_NAME, TEAM_FEATS, WEAPONS_BY_NAME,
} from "./data.js";
import { checkFeat, checkPrereq } from "./prereq.js";
import { featsWithParts, focusBonus, KNOWN_SKILLS, skillInUse, skillsFor, trainedIn, withParts } from "./house-rules.js";

export const mod = (score) => (score === null || score === undefined ? 0 : Math.floor((score - 10) / 2));
export const ASI_LEVELS = [4, 8, 12, 16, 20];

// Point buy (Core Rulebook ch. 1): 25 points, scores start at 8. 28 points is the book's
// higher-powered option (used by the Dawn of Defiance campaign).
export const PB_COSTS = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 6, 15: 8, 16: 10, 17: 13, 18: 16 };
export const pointBuySpent = (scores) => Object.values(scores).reduce((s, v) => s + (PB_COSTS[v] ?? 0), 0);

// Hit points after 1st level: the book rolls the class hit die. "average" (half the die + 1) is the
// common table rule; "max" takes the full die.
export const HP_METHODS = {
  average: { label: "Average (half die + 1)", perLevel: (die) => Math.floor(die / 2) + 1 },
  max: { label: "Maximum", perLevel: (die) => die },
  half: { label: "Half die (rounded down)", perLevel: (die) => Math.floor(die / 2) },
};

// Condition track (Core Rulebook ch. 9): each step's penalty applies to all Defenses, attack rolls,
// ability checks and skill checks. The last step is helpless (unconscious or disabled).
export const CONDITION_TRACK = [
  { label: "Normal", penalty: 0 },
  { label: "−1 step", penalty: -1 },
  { label: "−2 steps", penalty: -2 },
  { label: "−5 steps", penalty: -5 },
  { label: "−10 steps", penalty: -10 },
  { label: "Helpless", penalty: -10 },
];

// Trained skills on the character that are not Saga Edition skills (e.g. typed by hand in an old save).
export function unknownSkills(ch) {
  return (ch.trainedSkills || []).filter((s) => !KNOWN_SKILLS.includes(s));
}

export function speciesOf(ch) {
  return SPECIES_BY_NAME.get(ch.species) || SPECIES_BY_NAME.get("Human") || SPECIES[0];
}

export function asiBonuses(ch, upToLevel) {
  const b = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
  for (const l of ASI_LEVELS) {
    if (l > upToLevel) break;
    const p = ch.levelPlan?.[l];
    if (p?.asi1 && b[p.asi1] !== undefined) b[p.asi1] += 1;
    if (p?.asi2 && p.asi2 !== p.asi1 && b[p.asi2] !== undefined) b[p.asi2] += 1;
  }
  return b;
}

export function scoresAt(ch, level) {
  const sp = speciesOf(ch);
  const asi = asiBonuses(ch, level);
  const out = {};
  for (const ab of ABILITIES) out[ab] = (ch.abilityScores?.[ab] ?? 10) + (sp.mods?.[ab] || 0) + asi[ab];
  if (sp.droid) out.con = null; // droids have no Constitution score
  return out;
}

// What one class level grants, from the class's level table in the Foundry system.
export function levelGrants(cls, classLevel) {
  const row = cls?.levels?.[classLevel - 1];
  const provides = row?.provides || [];
  return {
    bab: row?.bab || 0,
    talentProviders: provides.filter((p) => / Talent Trees$/.test(p)),
    bonusFeat: provides.some((p) => p === `${cls?.name} Bonus Feats`),
    forceTechnique: provides.includes("Force Technique"),
    forceSecret: provides.includes("Force Secret"),
    other: provides.filter((p) => !/ Talent Trees$| Bonus Feats$|^Force Technique$|^Force Secret$/.test(p)),
  };
}

function prereqContext(ch, state) {
  const sp = speciesOf(ch);
  return {
    level: state.level, bab: state.bab, abilities: state.scores,
    trained: withParts(ch, trainedIn(ch)), feats: featsWithParts(ch, state.feats), talents: new Set(state.talents),
    talentGroups: state.talents.map((n) => TALENTS_BY_NAME.get(n)).filter(Boolean).map((t) => [t.tree, ...t.providers]),
    species: sp.name, speciesTraits: new Set(sp.traits), size: sp.size, droid: sp.droid,
    classFeatures: new Set(Object.entries(state.classCounts).flatMap(([name, n]) => CLASSES_BY_NAME.get(name)?.levels.slice(0, n).flatMap((l) => l.grants) ?? [])),
    classes: new Map(Object.entries(state.classCounts)), forcePowers: new Set(ch.forcePowers || []),
    forceTechniques: state.techniques.length, forceSecrets: state.secrets.length,
    darkSide: Number.isFinite(ch.darkSideScore) ? ch.darkSideScore : null,
  };
}

export function classEligibility(cls, ch, prevState) {
  if (!cls) return { ok: false, unmet: ["Unknown class"], manual: [] };
  const sp = speciesOf(ch);
  if (sp.droid && cls.forceSensitive) return { ok: false, unmet: ["Droids cannot take Force-using classes"], manual: [] };
  if (!cls.prestige) return { ok: true, unmet: [], manual: [] };
  if (!prevState || prevState.level < 1) return { ok: false, unmet: ["Prestige classes cannot be taken at 1st level"], manual: [] };
  return checkPrereq(cls.prereq, prereqContext(ch, prevState));
}

export function talentEligibility(talent, ch, state) {
  if (!talent) return { ok: false, unmet: ["Unknown talent"], manual: [] };
  if (!talent.multiple && state.talents.includes(talent.name)) return { ok: false, unmet: ["Already taken"], manual: [] };
  return checkPrereq(talent.prereq, prereqContext(ch, state));
}

export function featEligibility(featId, ch, state) {
  const f = featById(featId);
  if (!f) return { ok: false, unmet: ["Unknown feat"], manual: [] };
  if (state.feats.includes(f.id) && !(f.multiple && !f.payload)) return { ok: false, unmet: ["Already taken"], manual: [] };
  // Skill Focus (Climb) and Skill Focus (Athletics) are the same feat once those are merged.
  const focus = (id) => /^Skill Focus \((.*)\)$/.exec(id)?.[1];
  if (focus(f.id) && state.feats.some((x) => focus(x) && skillInUse(ch, focus(x)) === skillInUse(ch, focus(f.id)))) return { ok: false, unmet: ["Already taken"], manual: [] };
  return checkFeat(f, prereqContext(ch, state));
}

// Species bonus feats that need a condition: Skill Focus (X) needs X trained; others their own prerequisites.
function conditionalFeatMet(name, ch, state) {
  const sf = /^Skill Focus \((.*)\)$/.exec(name);
  if (sf) return trainedIn(ch).includes(skillInUse(ch, sf[1]));
  const f = featById(name);
  return f ? checkFeat(f, prereqContext(ch, state)).ok : false;
}

export function calculateTimeline(ch) {
  const sp = speciesOf(ch);
  const hpMethod = HP_METHODS[ch.hpMethod] || HP_METHODS.average;
  const out = [];
  const state = {
    level: 0, bab: 0, hp: 0, feats: [], talents: [], techniques: [], secrets: [],
    classCounts: {}, classesHistory: [], defenses: { fort: 0, ref: 0, will: 0 }, fpBase: 0,
    scores: scoresAt(ch, 0),
  };

  for (let lvl = 1; lvl <= (ch.level || 1); lvl++) {
    const plan = ch.levelPlan?.[lvl] || {};
    const prev = { ...state, feats: [...state.feats], talents: [...state.talents], classCounts: { ...state.classCounts } };
    const cls = CLASSES_BY_NAME.get(plan.classId) || null;
    const problems = [];
    const manual = [];
    let grants = null, classLevel = 0, multiclassOptions = null;

    state.level = lvl;
    state.scores = scoresAt(ch, lvl);
    const conMod = sp.droid ? 0 : mod(state.scores.con);

    if (cls) {
      const elig = classEligibility(cls, ch, lvl === 1 ? null : prev);
      if (lvl === 1 && cls.prestige) problems.push("Prestige classes cannot be taken at 1st level");
      else if (!elig.ok) problems.push(`${cls.name} needs: ${elig.unmet.join("; ")}`);
      manual.push(...elig.manual);

      state.classCounts[cls.name] = (state.classCounts[cls.name] || 0) + 1;
      state.classesHistory.push(cls.name);
      classLevel = state.classCounts[cls.name];
      grants = levelGrants(cls, classLevel);
      state.bab += grants.bab;
      for (const k of ["fort", "ref", "will"]) state.defenses[k] = Math.max(state.defenses[k], cls.defenses[k] || 0);
      state.fpBase = Math.max(state.fpBase, cls.forcePoints || 0);

      // Hit points
      // A negative Con modifier lowers HP at 1st level and on every level-up, but each level gives at least 1.
      if (lvl === 1) state.hp = Math.max(1, (cls.firstLevelHP || cls.hitDie * 3) + conMod);
      else state.hp += Math.max(1, hpMethod.perLevel(cls.hitDie) + conMod);

      // Starting feats: all of them at 1st level; one of them when multiclassing into a base class.
      if (lvl === 1) {
        for (const f of cls.startingFeats) if (!state.feats.includes(f)) state.feats.push(f);
        for (const f of sp.grantedFeats) if (!state.feats.includes(f)) state.feats.push(f);
      } else if (classLevel === 1 && !cls.prestige) {
        multiclassOptions = cls.startingFeats.flatMap((f) => (f === "Skill Focus" ? [] : [f])).filter((f) => !state.feats.includes(f));
        if (plan.startingFeat) {
          if (!cls.startingFeats.includes(plan.startingFeat)) problems.push(`${plan.startingFeat} is not a ${cls.name} starting feat`);
          else if (!state.feats.includes(plan.startingFeat)) state.feats.push(plan.startingFeat);
        }
      }
    } else if (lvl === 1 || plan.classId) {
      problems.push(plan.classId ? `Unknown class "${plan.classId}"` : "Choose a class");
    }

    // Species conditional bonus feats (e.g. Bothan Skill Focus (Gather Information) if trained).
    if (lvl === 1) for (const f of sp.conditionalFeats) if (!state.feats.includes(f) && conditionalFeatMet(f, ch, state)) state.feats.push(f);

    // Slots this level offers. Force Sensitivity lets any talent be a Force talent instead (Core Rulebook).
    const talentProviders = [...(grants?.talentProviders || [])];
    if (talentProviders.length && state.feats.includes("Force Sensitivity") && !talentProviders.includes("Force Talent Trees")) talentProviders.push("Force Talent Trees");
    const slots = {
      talentProviders,
      classFeat: grants?.bonusFeat ? cls.name : null,
      general: lvl === 1 || lvl % 3 === 0,
      species: lvl === 1 && sp.bonusFeat,
      technique: !!grants?.forceTechnique,
      secret: !!grants?.forceSecret,
      multiclassOptions,
      asi: ASI_LEVELS.includes(lvl),
      other: grants?.other || [],
    };

    // Picks are checked against the character as it stands at the end of this level, minus the pick itself
    // (so two picks at the same level can build on each other, as at the table).
    const picks = [];
    if (plan.talent) { state.talents.push(plan.talent); picks.push(["talent", plan.talent]); }
    for (const key of ["bonusFeat", "generalFeat", "humanBonusFeat"]) if (plan[key]) { state.feats.push(plan[key]); picks.push([key, plan[key]]); }
    if (plan.forceTechnique) state.techniques.push(plan.forceTechnique);
    if (plan.forceSecret) state.secrets.push(plan.forceSecret);
    const without = (list, item) => { const i = list.lastIndexOf(item); return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)]; };

    for (const [key, id] of picks) {
      if (key === "talent") {
        const t = TALENTS_BY_NAME.get(id);
        if (!slots.talentProviders.length) problems.push(`No talent at this level (${id})`);
        else if (!t || !t.providers.some((p) => slots.talentProviders.includes(p))) problems.push(`${id} is not in a talent tree this class level offers`);
        else {
          const r = talentEligibility(t, ch, { ...state, talents: without(state.talents, id) });
          if (!r.ok) problems.push(r.unmet.includes("Already taken") ? `Talent ${t.name}: you already have it` : `Talent ${t.name}: needs ${r.unmet.join("; ")}`);
          manual.push(...r.manual);
        }
        continue;
      }
      const f = featById(id);
      const label = key === "bonusFeat" ? "Bonus feat" : key === "generalFeat" ? "Feat" : "Species feat";
      if (key === "bonusFeat") {
        if (!slots.classFeat) problems.push(`No class bonus feat at this level (${id})`);
        else if (f && !f.bonusFeatFor.includes(slots.classFeat)) problems.push(`${f.name} is not on the ${slots.classFeat} bonus feat list`);
      }
      if (key === "generalFeat" && !slots.general) problems.push(`No general feat at this level (${id})`);
      if (key === "humanBonusFeat" && !slots.species) problems.push(`No species bonus feat (${id})`);
      const r = featEligibility(id, ch, { ...state, feats: without(state.feats, id) });
      if (!r.ok) problems.push(r.unmet.includes("Already taken") ? `${label} ${id}: you already have it` : `${label} ${id}: needs ${r.unmet.join("; ")}`);
      manual.push(...r.manual);
    }
    if (plan.forceTechnique && !slots.technique) problems.push(`No Force technique at this level (${plan.forceTechnique})`);
    if (plan.forceSecret && !slots.secret) problems.push(`No Force secret at this level (${plan.forceSecret})`);
    if (slots.asi && plan.asi1 && plan.asi1 === plan.asi2) problems.push("Ability increases must go to two different abilities");

    const toughness = state.feats.filter((f) => f === "Toughness").length;
    const forceTrainings = state.feats.filter((f) => f === "Force Training").length;
    const mods = {};
    for (const ab of ABILITIES) mods[ab] = mod(state.scores[ab]);

    out.push({
      level: lvl, activeClass: cls, classLevel, slots,
      snapshotScores: { ...state.scores }, snapshotMods: mods,
      feats: [...state.feats], talents: [...state.talents],
      forceTechniques: [...state.techniques], forceSecrets: [...state.secrets],
      classesHistory: [...state.classesHistory], classCounts: { ...state.classCounts },
      bab: state.bab,
      totalHP: state.hp + toughness * lvl,
      classDefenses: { ...state.defenses },
      forcePoints: state.fpBase ? state.fpBase + Math.floor(lvl / 2) : 0,
      // Force Training: 1 + Wisdom modifier powers each time (minimum 1).
      forcePowerSlots: forceTrainings * Math.max(1, 1 + mods.wis),
      hasASI: slots.asi,
      isChoiceValid: problems.length === 0,
      invalidReason: problems.join(" · ") || null,
      manualChecks: [...new Set(manual)],
    });
  }
  return out;
}

// Trained skills (Core Rulebook ch. 4): first class's trained skills + Int modifier (minimum 1),
// plus species bonus trained skills and Skill Training feats. Multiclassing adds no trained skills,
// and a later Int increase does not add any either (no retroactive skills, unlike D&D 3.5).
export function calcSkillSlots(ch, timeline, upToLevel) {
  const first = CLASSES_BY_NAME.get(ch.levelPlan?.[1]?.classId);
  if (!first || upToLevel < 1) return 0;
  const sp = speciesOf(ch);
  const int1 = mod(scoresAt(ch, 1).int);
  let slots = Math.max(1, first.trainedSkills + int1) + (sp.bonusTrainedSkills || 0);
  const snap = timeline[Math.min(upToLevel, timeline.length) - 1];
  if (snap) {
    slots += snap.feats.filter((f) => f === "Skill Training" || f.startsWith("Skill Training (")).length;
  }
  return slots;
}

// Class skills: the union of the class skill lists of every base class taken (prestige classes add none).
// Force Sensitivity makes Use the Force a class skill.
export function classSkillsFor(ch, timeline = calculateTimeline(ch)) {
  const set = new Set();
  for (const p of Object.values(ch.levelPlan || {})) {
    const c = CLASSES_BY_NAME.get(p?.classId);
    if (!c || c.prestige) continue;
    c.classSkills.forEach((s) => set.add(skillInUse(ch, s)));
    for (const s of skillsFor(ch)) if (s.classes?.includes(c.name)) set.add(s.name);
  }
  if (timeline[timeline.length - 1]?.feats.includes("Force Sensitivity")) set.add("Use the Force");
  return set;
}

// ── Derived sheet numbers ───────────────────────────────────────────────────────────────────────
// Weights are text, such as "18 Kilograms". A weight that depends on a droid's cost factor is part of the droid.
function kilograms(text, droid) {
  if (/cost factor/i.test(text || "") && droid) return 0;
  const n = parseFloat(/[\d.]+/.exec(String(text || "").replace(/,/g, ""))?.[0]) || 0;
  return /tons?\b/i.test(text || "") ? n * 1000 : n;
}

// Encumbrance (Core Rulebook p. 140): a heavy load is (half Strength) squared kilograms, doubled it strains you,
// and above Strength squared you can't move.
export function loadOf(ch, snap) {
  const sp = speciesOf(ch);
  const sum = (list, byName) => (list || []).reduce((t, i) => t + kilograms(byName.get(i.id)?.weight, sp.droid) * (i.qty || 1), 0);
  const weight = sum(ch.armor, ARMOR_BY_NAME) + sum(ch.weapons, WEAPONS_BY_NAME) + sum(ch.gear, EQUIPMENT_BY_NAME);
  const most = (snap.snapshotScores.str || 0) ** 2 * (CARRY_BY_SIZE[sp.size] || 1);
  const heavyAt = most / 4;
  return { weight: Math.round(weight * 10) / 10, heavyAt, heavy: weight > 0 && weight >= heavyAt, strained: weight > most / 2, overloaded: weight > most };
}

export function deriveStats(ch, snap) {
  const sp = speciesOf(ch);
  const size = SIZE_TABLE[sp.size] || SIZE_TABLE.Medium;
  const m = snap.snapshotMods;
  const level = snap.level;
  const ct = CONDITION_TRACK[ch.conditionTrack || 0]?.penalty || 0;
  const equipped = (ch.armor || []).find((a) => a.equipped);
  const armor = equipped ? ARMOR_BY_NAME.get(equipped.id) : null;
  const armorProf = armor ? armorProficiency(armor) : null;
  const proficient = !armor || (armorProf && snap.feats.includes(armorProf));
  const has = (f) => snap.feats.includes(f);
  const hasTalent = (t) => snap.talents.includes(t);
  const improved = has("Improved Defenses") ? 1 : 0;

  // Reflex: heroic level, or the armor's bonus (Armored Defense: the higher; Improved Armored
  // Defense: the higher of armor + half level, or level).
  let refBase = level;
  if (armor) {
    if (hasTalent("Improved Armored Defense")) refBase = Math.max(level, armor.reflex + Math.floor(level / 2));
    else if (hasTalent("Armored Defense")) refBase = Math.max(level, armor.reflex);
    else refBase = armor.reflex;
  }
  const load = loadOf(ch, snap);
  const armorDex = armor && armor.maxDex !== null ? Math.min(m.dex, armor.maxDex) : m.dex;
  const dexToRef = load.strained ? Math.min(armorDex, 0) : armorDex;
  const fortAbility = sp.droid ? m.str : m.con;
  const reflex = 10 + refBase + dexToRef + snap.classDefenses.ref + size.ref + (sp.defense?.ref || 0) + (sp.defense?.naturalArmor || 0) + improved + ct;
  const fortitude = 10 + level + fortAbility + snap.classDefenses.fort + (sp.defense?.fort || 0) + (armor && proficient ? armor.fort : 0) + improved + ct;
  const will = 10 + level + m.wis + snap.classDefenses.will + (sp.defense?.will || 0) + improved + ct;
  const damageThreshold = fortitude + size.dt + (sp.dtBonus || 0) + 5 * snap.feats.filter((f) => f === "Improved Damage Threshold").length;

  // Armor check penalty: -2 light (non-proficient only), -5 medium, -10 heavy when not proficient.
  let acp = 0;
  if (armor && !proficient) acp = /Heavy/.test(armor.type) ? -10 : /Medium/.test(armor.type) ? -5 : -2;

  const trained = new Set(trainedIn(ch));
  const halfLevel = Math.floor(level / 2);
  const skills = skillsFor(ch).map((s) => {
    const abilityMod = s.ability === "con" && sp.droid ? 0 : m[s.ability];
    const isTrained = trained.has(s.name);
    const focused = [s.name, ...(s.parts || [])].some((n) => has(`Skill Focus (${n})`));
    const focus = focused ? focusBonus(ch, level) : 0;
    const sizeMod = s.name === "Stealth" ? size.stealth : 0;
    const team = isTrained && snap.feats.some((f) => TEAM_FEATS[f] === s.name) ? 3 : 0;
    const total = halfLevel + abilityMod + (isTrained ? 5 : 0) + focus + team + sizeMod + (s.armorPenalty ? acp + (load.heavy ? -10 : 0) : 0) + ct;
    return { ...s, total, trained: isTrained, focus: focused };
  });

  return {
    reflex, fortitude, will, damageThreshold,
    flatFooted: reflex - Math.max(0, dexToRef),
    grapple: snap.bab + Math.max(m.str, m.dex) + size.grapple + ct,
    initiative: skills.find((s) => s.name === "Initiative").total,
    perception: skills.find((s) => s.name === "Perception").total,
    speed: (() => {
      const base = sp.droid ? droidSpeed(ch.droidLocomotion || "Walking", sp.size) : sp.speed;
      if (load.overloaded) return 0;
      if (load.strained) return Math.min(base, 1);
      if (armor && /Medium|Heavy/.test(armor.type) && base >= 6) return base - 2;
      return load.heavy && !(armor && /Medium|Heavy/.test(armor.type)) ? Math.floor(base * 3 / 4) : base;
    })(),
    secondWind: Math.max(Math.floor(snap.totalHP / 4), sp.droid ? 0 : (snap.snapshotScores.con || 0)),
    skills, armor, armorProficient: proficient, armorCheckPenalty: acp, load, conditionPenalty: ct, size: sp.size,
  };
}

// Attack and damage for a weapon (Core Rulebook ch. 9): attack = BAB + Str (melee) or Dex (ranged)
// + Weapon Focus; damage adds half heroic level, plus Str for melee (x2 two-handed is left to the table).
export function weaponLine(ch, snap, weapon, { proficiencyFor, weaponFocusGroup }) {
  const m = snap.snapshotMods;
  const ct = CONDITION_TRACK[ch.conditionTrack || 0]?.penalty || 0;
  const melee = !weapon.ranged;
  const finesse = melee && snap.feats.includes("Weapon Finesse") && (weapon.group === "Lightsabers" || weapon.size === "Small" || weapon.size === "Tiny");
  const atkAbility = melee ? (finesse ? Math.max(m.str, m.dex) : m.str) : m.dex;
  const prof = proficiencyFor(weapon);
  const proficient = !prof || snap.feats.includes(prof);
  const group = weaponFocusGroup(weapon);
  const focus = snap.feats.includes(`Weapon Focus (${group})`) ? 1 : 0;
  // Armor you are not proficient with applies its armor check penalty to attack rolls.
  const acp = deriveStats(ch, snap).armorCheckPenalty;
  const atk = snap.bab + atkAbility + (proficient ? 0 : -5) + focus + acp + ct;
  const dmgBonus = Math.floor(snap.level / 2) + (melee ? m.str : 0);
  const dmg = weapon.damage ? `${weapon.damage}${dmgBonus ? (dmgBonus > 0 ? `+${dmgBonus}` : dmgBonus) : ""}` : "—";
  return { atk, dmg, proficient, focus, prof };
}

export const forceTechniqueOptions = () => FORCE_TECHNIQUES;
export const forceSecretOptions = () => FORCE_SECRETS;
