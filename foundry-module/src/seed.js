// Start a plan from what is on an existing sheet. The sheet doesn't say at which level a feat or
// talent was taken, so those are left for the player to pick again.
import { CLASSES_BY_NAME, SPECIES_BY_NAME, FORCE_POWERS_BY_NAME, WEAPONS_BY_NAME, ARMOR_BY_NAME, EQUIPMENT_BY_NAME, DESTINIES } from "../../src/rules/data.js";
import { DEFAULT_CH } from "../../src/rules/legacy.js";
import { KNOWN_SKILLS } from "../../src/rules/house-rules.js";

export function planFromActor(actor) {
  const sys = actor.system ?? {};
  const items = (type) => actor.items.filter((i) => i.type === type);
  const ch = structuredClone(DEFAULT_CH);
  ch.name = actor.name ?? "";

  const species = items("species")[0]?.name;
  if (SPECIES_BY_NAME.has(species)) ch.species = species;
  for (const ab of Object.keys(ch.abilityScores)) {
    const base = sys.abilities?.[ab]?.base;
    if (Number.isFinite(base)) ch.abilityScores[ab] = base;
  }

  for (const cls of items("class")) {
    if (!CLASSES_BY_NAME.has(cls.name)) continue;
    for (const level of cls.system?.levelsTaken ?? []) {
      if (level >= 1 && level <= 20) ch.levelPlan[level] = { classId: cls.name };
    }
  }
  const levels = Object.keys(ch.levelPlan).map(Number);
  ch.level = Math.max(1, ...levels);

  ch.trainedSkills = Object.entries(sys.skills ?? {}).filter(([name, s]) => s?.trained && KNOWN_SKILLS.includes(name)).map(([name]) => name);
  ch.forcePowers = items("forcePower").map((i) => i.name).filter((n) => FORCE_POWERS_BY_NAME.has(n));
  const owned = (type, table) => items(type).filter((i) => table.has(i.name))
    .map((i) => ({ id: i.name, name: i.name, cost: table.get(i.name).cost || 0, given: true, equipped: false }));
  ch.weapons = owned("weapon", WEAPONS_BY_NAME);
  ch.armor = owned("armor", ARMOR_BY_NAME);
  ch.gear = owned("equipment", EQUIPMENT_BY_NAME);
  const destiny = items("destiny")[0]?.name;
  if (DESTINIES.some((d) => d.name === destiny)) ch.destiny = destiny;
  ch.credits = Number(sys.credits) || 0;
  ch.darkSideScore = Number(sys.darkside?.value) || 0;

  const notes = levels.length
    ? ["This plan was started from the character sheet. The sheet doesn't record the level each feat and talent was taken at, so pick those again. The sheet itself is not changed."]
    : [];
  return { ch, notes };
}
