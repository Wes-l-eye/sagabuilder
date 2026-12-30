// Writes the five characters used for the Foundry v14 import test, plus the import macro, to
// test/fixtures/foundry-import/. Run with `node scripts/make-import-fixtures.mjs`.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { calculateTimeline } from "../src/rules/engine.js";
import { buildFoundryExport, FOUNDRY_IMPORT_MACRO } from "../src/rules/foundry-export.js";
import { DEFAULT_CH } from "../src/rules/legacy.js";

const make = (o) => ({ ...DEFAULT_CH, ...o, abilityScores: { ...DEFAULT_CH.abilityScores, ...o.abilityScores } });
const plan = (...levels) => Object.fromEntries(levels.map((l, i) => [i + 1, l]));

export const FIXTURES = {
  "1-jedi-1": make({
    name: "Test 1 Jedi 1", species: "Human", level: 1,
    abilityScores: { str: 12, dex: 14, con: 12, int: 10, wis: 12, cha: 14 },
    trainedSkills: ["Use the Force", "Acrobatics", "Perception"], forcePowers: ["Move Object", "Battle Strike"],
    weapons: [{ id: "Lightsaber", qty: 1 }],
    levelPlan: plan({ classId: "Jedi", talent: "Block", generalFeat: "Weapon Focus (Lightsabers)", humanBonusFeat: "Force Training" }),
  }),
  "2-jedi-knight-8": make({
    name: "Test 2 Jedi Knight 8", species: "Human", level: 8,
    abilityScores: { str: 12, dex: 14, con: 12, int: 10, wis: 12, cha: 14 },
    trainedSkills: ["Use the Force", "Acrobatics", "Perception"], forcePowers: ["Move Object", "Battle Strike"],
    weapons: [{ id: "Lightsaber", qty: 1 }],
    levelPlan: plan(
      { classId: "Jedi", talent: "Block", generalFeat: "Weapon Focus (Lightsabers)", humanBonusFeat: "Force Training" },
      { classId: "Jedi", bonusFeat: "Dodge" },
      { classId: "Jedi", talent: "Deflect", generalFeat: "Weapon Finesse" },
      { classId: "Jedi", bonusFeat: "Mobility", asi1: "dex", asi2: "wis" },
      { classId: "Jedi", talent: "Elusive Target" },
      { classId: "Jedi", bonusFeat: "Quick Draw", generalFeat: "Skill Focus (Use the Force)" },
      { classId: "Jedi", talent: "Redirect Shot" },
      { classId: "Jedi Knight", talent: "Force Warning", asi1: "dex", asi2: "cha" },
    ),
  }),
  "3-bothan-noble-negative-con": make({
    name: "Test 3 Bothan Noble 3 (Con 4)", species: "Bothan", level: 3,
    abilityScores: { str: 10, dex: 12, con: 6, int: 14, wis: 12, cha: 16 },
    trainedSkills: ["Persuasion", "Deception", "Gather Information", "Knowledge (Galactic Lore)", "Perception", "Knowledge (Bureaucracy)", "Use Computer", "Initiative"],
    weapons: [{ id: "Blaster Pistol", qty: 1 }],
    levelPlan: plan(
      { classId: "Noble", talent: "Inspire Confidence", generalFeat: "Skill Focus (Persuasion)" },
      { classId: "Noble", bonusFeat: "Cut the Red Tape" },
      { classId: "Noble", talent: "Bolster Ally", generalFeat: "Point-Blank Shot" },
    ),
  }),
  "4-droid-soldier-2": make({
    name: "Test 4 Droid Soldier 2", species: "4th-Degree Droid Model", level: 2,
    abilityScores: { str: 14, dex: 14, con: 10, int: 12, wis: 10, cha: 8 },
    trainedSkills: ["Mechanics", "Perception", "Initiative"],
    weapons: [{ id: "Blaster Rifle", qty: 1 }],
    levelPlan: plan({ classId: "Soldier", talent: "Armored Defense", generalFeat: "Point-Blank Shot" }, { classId: "Soldier", bonusFeat: "Weapon Focus (Rifles)" }),
  }),
  "5-scoundrel-soldier-multiclass": make({
    name: "Test 5 Scoundrel 1 Soldier 3", species: "Human", level: 4,
    abilityScores: { str: 12, dex: 14, con: 12, int: 13, wis: 10, cha: 12 },
    trainedSkills: ["Deception", "Stealth", "Perception", "Mechanics", "Pilot", "Initiative"],
    weapons: [{ id: "Blaster Pistol", qty: 1 }], armor: [{ id: "Blast Helmet and Vest" }],
    levelPlan: plan(
      { classId: "Scoundrel", talent: "Knack", generalFeat: "Precise Shot", humanBonusFeat: "Skill Focus (Stealth)" },
      { classId: "Soldier", startingFeat: "Armor Proficiency (Light)", talent: "Armored Defense" },
      { classId: "Soldier", bonusFeat: "Weapon Focus (Pistols)", generalFeat: "Toughness" },
      { classId: "Soldier", asi1: "int", asi2: "dex", talent: "Indomitable" },
    ),
  }),
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const dir = path.resolve("test/fixtures/foundry-import");
  fs.mkdirSync(dir, { recursive: true });
  const summary = [];
  for (const [file, ch] of Object.entries(FIXTURES)) {
    const t = calculateTimeline(ch);
    const bad = t.filter((s) => !s.isChoiceValid).map((s) => `L${s.level}: ${s.invalidReason}`);
    if (bad.length) { console.error(file, bad); process.exitCode = 1; }
    const e = buildFoundryExport(ch);
    fs.writeFileSync(path.join(dir, `${file}.json`), JSON.stringify(e, null, 2) + "\n");
    summary.push(`${file}: ${JSON.stringify(e.expected)} warnings=${e.warnings.length}`);
  }
  fs.writeFileSync(path.join(dir, "import-macro.js"), FOUNDRY_IMPORT_MACRO + "\n");
  console.log(summary.join("\n"));
}
