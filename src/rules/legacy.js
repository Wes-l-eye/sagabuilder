// Upgrades characters saved by the old builder (schema 1, internal ids) to schema 2 (compendium names).
// Anything the old builder invented that has no Saga Edition equivalent is dropped and reported.
import LEGACY from "./legacy-ids.json" with { type: "json" };
import { CLASSES_BY_NAME, SPECIES_BY_NAME, featById, TALENTS_BY_NAME, FORCE_POWERS_BY_NAME, WEAPONS_BY_NAME, ARMOR_BY_NAME, EQUIPMENT_BY_NAME, DESTINIES } from "./data.js";
import { KNOWN_SKILLS } from "./house-rules.js";

export const SCHEMA_VERSION = 2;

export const DEFAULT_CH = {
  schema: SCHEMA_VERSION,
  name: "", species: "Human", level: 1,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  pointBuy: 25, hpMethod: "average",
  trainedSkills: [], forcePowers: [], levelPlan: {},
  forcePointsUsed: 0, darkSideScore: 0, conditionTrack: 0, secondWindUsed: 0, destinyPoints: 0,
  currentHP: null, destiny: null, droidLocomotion: "Walking",
  credits: 0, weapons: [], armor: [], gear: [],
  houseRules: {},
};

const pick = (table, id, exists) => {
  if (id === null || id === undefined || id === "") return null;
  if (exists(id)) return id;               // already a compendium name
  const mapped = LEGACY[table]?.[id];
  return mapped && exists(mapped) ? mapped : undefined; // undefined = could not map
};

function dropUnknownSkills(ch, notes) {
  const bad = (ch.trainedSkills || []).filter((sk) => !KNOWN_SKILLS.includes(sk));
  if (bad.length) {
    ch.trainedSkills = ch.trainedSkills.filter((sk) => KNOWN_SKILLS.includes(sk));
    notes.push(`Removed trained skills that aren't Saga Edition skills: ${bad.join(", ")}`);
  }
  return { ch, notes };
}

export function migrateCharacter(raw) {
  const notes = [];
  if (!raw || typeof raw !== "object") return { ch: { ...DEFAULT_CH }, notes };
  if (raw.schema === SCHEMA_VERSION) return dropUnknownSkills({ ...DEFAULT_CH, ...raw }, notes);
  if (!raw.levelPlan && !raw.name) return { ch: { ...DEFAULT_CH }, notes };

  const ch = { ...DEFAULT_CH, name: raw.name || "", level: Math.min(20, Math.max(1, parseInt(raw.level, 10) || 1)) };
  ch.abilityScores = { ...DEFAULT_CH.abilityScores, ...(raw.abilityScores || {}) };
  ch.trainedSkills = Array.isArray(raw.trainedSkills) ? [...raw.trainedSkills] : [];
  ch.credits = raw.credits || 0;
  ch.conditionTrack = raw.conditionTrack || 0;
  ch.darkSideScore = raw.darkSidePoints || 0;
  ch.currentHP = null;
  // The old builder used a 28-point buy; keep characters that spent more than 25 legal under it.
  ch.pointBuy = 28;

  const sp = pick("species", raw.species || "human", (n) => SPECIES_BY_NAME.has(n));
  if (sp) ch.species = sp; else { ch.species = "Human"; notes.push(`Species "${raw.species}" is not in the Saga Edition books, so it was changed to Human.`); }
  if (raw.humanAsiChoice && ch.species === "Human") notes.push("Humans get no ability score bonus in Saga Edition, so the old +2 was removed.");

  const mapList = (list, table, exists, label) => (list || []).map((x) => {
    const id = typeof x === "object" && x ? x.id : x;
    const v = pick(table, id, exists);
    if (v === undefined) notes.push(`${label} "${id}" has no Saga Edition match and was removed.`);
    return v ? (typeof x === "object" ? { ...x, id: v } : v) : null;
  }).filter(Boolean);

  ch.forcePowers = mapList(raw.forcePowers, "forcePowers", (n) => FORCE_POWERS_BY_NAME.has(n), "Force power");
  ch.weapons = mapList(raw.weapons, "weapons", (n) => WEAPONS_BY_NAME.has(n), "Weapon");
  ch.armor = mapList(raw.armor, "armor", (n) => ARMOR_BY_NAME.has(n), "Armor");
  ch.gear = mapList(raw.gear, "gear", (n) => EQUIPMENT_BY_NAME.has(n), "Gear");
  if (raw.destiny) {
    const d = pick("destinies", raw.destiny, (n) => DESTINIES.some((x) => x.name === n));
    if (d) ch.destiny = d; else notes.push(`Destiny "${raw.destiny}" is not a Saga Edition destiny and was removed.`);
  }

  const feat = (id, where) => {
    const v = pick("feats", id, (n) => !!featById(n));
    if (v === undefined) notes.push(`${where}: feat "${id}" has no Saga Edition match and was removed.`);
    return v || null;
  };
  for (const [lvlStr, p] of Object.entries(raw.levelPlan || {})) {
    const lvl = parseInt(lvlStr, 10);
    if (!p || !lvl) continue;
    const np = {};
    if (p.classId) {
      const c = pick("classes", p.classId, (n) => CLASSES_BY_NAME.has(n));
      if (c) np.classId = c; else notes.push(`Level ${lvl}: class "${p.classId}" is not in the Saga Edition books and was cleared.`);
    }
    if (p.talent) {
      const t = pick("talents", p.talent, (n) => TALENTS_BY_NAME.has(n));
      if (t) np.talent = t; else notes.push(`Level ${lvl}: talent "${p.talent}" is not a Saga Edition talent and was removed.`);
    }
    // Old builder: level 1 "bonusFeat" was the starting general feat.
    if (lvl === 1 && p.bonusFeat) np.generalFeat = feat(p.bonusFeat, `Level ${lvl}`);
    else if (p.bonusFeat) np.bonusFeat = feat(p.bonusFeat, `Level ${lvl}`);
    if (p.generalFeat) np.generalFeat = feat(p.generalFeat, `Level ${lvl}`);
    if (p.humanBonusFeat) np.humanBonusFeat = feat(p.humanBonusFeat, `Level ${lvl}`);
    if (p.asi1) np.asi1 = p.asi1;
    if (p.asi2) np.asi2 = p.asi2;
    if (p.assignedSecret) notes.push(`Level ${lvl}: the old Force secret pick was removed; choose again where a class grants one.`);
    for (const k of Object.keys(np)) if (np[k] === null) delete np[k];
    ch.levelPlan[lvl] = np;
  }
  notes.unshift("This character was saved by an older version of Saga Builder and has been updated to the Saga Edition rules. Check each level.");
  return dropUnknownSkills(ch, notes);
}
