// Rules data for the builder, generated from the Foundry SWSE system's compendium
// (see scripts/generate-rules-data.mjs). Everything is keyed by its compendium name, which is
// also the name the Foundry system resolves on import.
import RULES from "../data/rules.json" with { type: "json" };

export const RULES_META = RULES.meta;

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
export const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

// SWSE skills and their key abilities (Core Rulebook, ch. 4).
export const ALL_SKILLS = [
  { name: "Acrobatics", ability: "dex", armorPenalty: true },
  { name: "Climb", ability: "str", armorPenalty: true },
  { name: "Deception", ability: "cha" },
  { name: "Endurance", ability: "con", armorPenalty: true },
  { name: "Gather Information", ability: "cha" },
  { name: "Initiative", ability: "dex", armorPenalty: true },
  { name: "Jump", ability: "str", armorPenalty: true },
  { name: "Knowledge (Bureaucracy)", ability: "int" },
  { name: "Knowledge (Galactic Lore)", ability: "int" },
  { name: "Knowledge (Life Sciences)", ability: "int" },
  { name: "Knowledge (Physical Sciences)", ability: "int" },
  { name: "Knowledge (Social Sciences)", ability: "int" },
  { name: "Knowledge (Tactics)", ability: "int" },
  { name: "Knowledge (Technology)", ability: "int" },
  { name: "Mechanics", ability: "int" },
  { name: "Perception", ability: "wis" },
  { name: "Persuasion", ability: "cha" },
  { name: "Pilot", ability: "dex" },
  { name: "Ride", ability: "dex" },
  { name: "Stealth", ability: "dex", armorPenalty: true },
  { name: "Survival", ability: "wis" },
  { name: "Swim", ability: "str", armorPenalty: true },
  { name: "Treat Injury", ability: "wis" },
  { name: "Use Computer", ability: "int" },
  { name: "Use the Force", ability: "cha" },
];
export const SKILL_NAMES = ALL_SKILLS.map((s) => s.name);
// Skills that only exist under house rules, see house-rules.js.
export const HOUSE_SKILLS = ["Agility", "Athletics", "Diplomacy", "Knowledge (Force)"];
const KNOWLEDGE = SKILL_NAMES.filter((s) => s.startsWith("Knowledge ("));

// Size modifiers (Core Rulebook, ch. 9 "Size"): Reflex, Stealth, grapple, damage threshold.
export const SIZE_TABLE = {
  Fine: { ref: 10, stealth: 20, grapple: -20, dt: 0 },
  Diminutive: { ref: 5, stealth: 15, grapple: -15, dt: 0 },
  Tiny: { ref: 2, stealth: 10, grapple: -10, dt: 0 },
  Small: { ref: 1, stealth: 5, grapple: -5, dt: 0 },
  Medium: { ref: 0, stealth: 0, grapple: 0, dt: 0 },
  Large: { ref: -1, stealth: -5, grapple: 5, dt: 5 },
  Huge: { ref: -2, stealth: -10, grapple: 10, dt: 10 },
  Gargantuan: { ref: -5, stealth: -15, grapple: 15, dt: 20 },
  Colossal: { ref: -10, stealth: -20, grapple: 20, dt: 50 },
};

// How much more or less than a Medium creature each size can carry.
export const CARRY_BY_SIZE = { Fine: 0.01, Diminutive: 0.25, Tiny: 0.5, Small: 0.75, Medium: 1, Large: 2, Huge: 5, Gargantuan: 10, Colossal: 20 };

// Team feats (Galaxy at War): +3 competence bonus on one skill. Allies nearby add more at the table.
export const TEAM_FEATS = {
  "Aquatic Specialists": "Swim", "Ascension Specialists": "Climb", "Covert Operatives": "Stealth", "Medical Team": "Treat Injury",
  "Mounted Regiment": "Ride", "Nimble Team": "Acrobatics", "Slicer Team": "Use Computer", "Technical Experts": "Mechanics",
  "Tireless Squad": "Endurance", "Unhindered Approach": "Jump", "Unified Squadron": "Pilot", "Wary Sentries": "Perception",
  "Wilderness Specialists": "Survival",
};

// Droid locomotion (Core Rulebook ch. 12, "Locomotion"), matching the speed traits the SWSE system's
// droid species grant once that locomotion system is installed. Speeds by size group.
const SMALLER = ["Fine", "Diminutive", "Tiny", "Small"];
const LARGER = ["Large", "Huge", "Gargantuan", "Colossal"];
export const DROID_LOCOMOTION = {
  Walking: { small: 4, medium: 6, large: 8 },
  Wheeled: { small: 6, medium: 8, large: 10 },
  Tracked: { small: 4, medium: 6, large: 8 },
  Hovering: { small: 6, medium: 6, large: 6 },
  Flying: { small: 9, medium: 12, large: 12 },
  Stationary: { small: 0, medium: 0, large: 0 },
};
export function droidSpeed(locomotion, size) {
  const row = DROID_LOCOMOTION[locomotion] || DROID_LOCOMOTION.Walking;
  return SMALLER.includes(size) ? row.small : LARGER.includes(size) ? row.large : row.medium;
}

// ── Species ───────────────────────────────────────────────────────────────────────────────────
export const SPECIES = RULES.species;
export const SPECIES_BY_NAME = new Map(SPECIES.map((s) => [s.name, s]));

// ── Classes ───────────────────────────────────────────────────────────────────────────────────
function expandClassSkills(list) {
  const out = [];
  for (const s of list) {
    if (/^Knowledge \(all/i.test(s)) out.push(...KNOWLEDGE);
    else if (SKILL_NAMES.includes(s)) out.push(s);
  }
  return [...new Set(out)];
}
const CLASS_LOOK = {
  Jedi: ["⚡", "#60a5fa"], Noble: ["👑", "#c084fc"], Scoundrel: ["🎲", "#f472b6"], Scout: ["🧭", "#34d399"],
  Soldier: ["🎖️", "#f87171"], Technician: ["🔧", "#fbbf24"], "Force Prodigy": ["✨", "#a78bfa"],
};
const babLabel = (levels) => {
  const at = (n) => levels.slice(0, n).reduce((s, l) => s + l.bab, 0);
  const n = Math.min(levels.length, 4);
  const v = at(n);
  return v >= n ? "full" : v >= Math.floor(n * 0.75) ? "threequarters" : "half";
};
export const CLASSES = RULES.classes.map((c) => ({
  ...c,
  compendiumId: c.id, id: c.name, type: c.prestige ? "Prestige" : "Core",
  icon: (CLASS_LOOK[c.name] || ["🜲"])[0], color: (CLASS_LOOK[c.name] || [null, "#94a3b8"])[1],
  babType: babLabel(c.levels), descPrereq: c.prereq?.text || null,
  classSkills: expandClassSkills(c.classSkills),
  forceSensitive: c.startingFeats.includes("Force Sensitivity"),
  // Talent sources a level of this class can provide, e.g. "Jedi Talent Trees".
  talentProviders: [...new Set(c.levels.flatMap((l) => l.provides).filter((p) => / Talent Trees$/.test(p)))],
}));
export const CLASSES_BY_NAME = new Map(CLASSES.map((c) => [c.name, c]));
export const BASE_CLASSES = CLASSES.filter((c) => !c.prestige);

// ── Talents ───────────────────────────────────────────────────────────────────────────────────
export const TALENTS = RULES.talents;
export const TALENTS_BY_NAME = new Map(TALENTS.map((t) => [t.name, t]));
const talentsByProvider = new Map();
for (const t of TALENTS) for (const p of t.providers) {
  if (!talentsByProvider.has(p)) talentsByProvider.set(p, []);
  talentsByProvider.get(p).push(t);
}
export const talentsFor = (provider) => talentsByProvider.get(provider) || [];

// ── Feats, expanded into the choices the system resolves by name ("Skill Focus (Perception)") ───
export const WEAPON_GROUPS = ["Simple Weapons", "Pistols", "Rifles", "Heavy Weapons", "Advanced Melee Weapons", "Lightsabers"];
export const WEAPONS = RULES.weapons;
export const EXOTIC_WEAPONS = WEAPONS.filter((w) => /^Exotic/.test(w.group)).map((w) => w.name);

const CHOICE_OPTIONS = {
  weaponGroup: WEAPON_GROUPS,
  proficientWeapon: WEAPON_GROUPS,
  focusedWeapon: WEAPON_GROUPS,
  doubleAttackWeapon: WEAPON_GROUPS,
  trainedSkill: [...SKILL_NAMES, ...HOUSE_SKILLS],
  exoticWeapon: EXOTIC_WEAPONS,
};
export const FEAT_BASES = RULES.feats;
export const FEAT_BASES_BY_NAME = new Map(FEAT_BASES.map((f) => [f.name, f]));
export const FEATS = [];
for (const f of FEAT_BASES) {
  const options = CHOICE_OPTIONS[f.choice];
  if (options) {
    for (const o of options) FEATS.push({ ...f, id: `${f.name} (${o})`, base: f.name, payload: o, name: `${f.name} (${o})` });
  } else {
    FEATS.push({ ...f, id: f.name, base: f.name, payload: "" });
  }
}
export const FEATS_BY_ID = new Map(FEATS.map((f) => [f.id, f]));
export const featById = (id) => {
  if (FEATS_BY_ID.has(id)) return FEATS_BY_ID.get(id);
  if (FEAT_BASES_BY_NAME.has(id)) return { ...FEAT_BASES_BY_NAME.get(id), id, base: id, payload: "" };
  const m = /^(.*?) \((.*)\)$/.exec(id || "");   // e.g. "Skill Training (Mechanics)" granted by a species
  if (m && FEAT_BASES_BY_NAME.has(m[1])) return { ...FEAT_BASES_BY_NAME.get(m[1]), id, name: id, base: m[1], payload: m[2] };
  return null;
};

// ── Force powers, techniques, secrets ──────────────────────────────────────────────────────────
export const FORCE_POWERS = RULES.forcePowers;
export const FORCE_TECHNIQUES = RULES.forceTechniques;
export const FORCE_SECRETS = RULES.forceSecrets;
export const FORCE_POWERS_BY_NAME = new Map(FORCE_POWERS.map((p) => [p.name, p]));

// ── Equipment and destinies ───────────────────────────────────────────────────────────────────
export const ARMOR = RULES.armor.filter((a) => /^(Light|Medium|Heavy) Armor$/.test(a.type));
export const ARMOR_BY_NAME = new Map(RULES.armor.map((a) => [a.name, a]));
export const WEAPONS_BY_NAME = new Map(WEAPONS.map((w) => [w.name, w]));
export const EQUIPMENT = RULES.equipment;
export const EQUIPMENT_BY_NAME = new Map(EQUIPMENT.map((e) => [e.name, e]));
export const DESTINIES = RULES.destinies;

// Proficiency feat that covers a weapon (Core Rulebook, ch. 8 weapon groups).
export function proficiencyFor(weapon) {
  const g = weapon.group || "";
  if (/^Simple/.test(g) || g === "Grenades") return "Weapon Proficiency (Simple Weapons)";
  if (/^Exotic/.test(g)) return `Exotic Weapon Proficiency (${weapon.name})`;
  if (WEAPON_GROUPS.includes(g)) return `Weapon Proficiency (${g})`;
  return null; // mines, explosives: no attack roll
}
export function weaponFocusGroup(weapon) {
  const g = weapon.group || "";
  if (/^Simple/.test(g) || g === "Grenades") return "Simple Weapons";
  if (/^Exotic/.test(g)) return weapon.name;
  return g;
}
export function armorProficiency(armor) {
  const m = /^(Light|Medium|Heavy) Armor$/.exec(armor.type || "");
  return m ? `Armor Proficiency (${m[1]})` : null;
}
