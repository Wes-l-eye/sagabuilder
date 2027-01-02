// Rules and export checks. Run with `npm test`.
// Set SWSE_SYSTEM=/path/to/Foundry-VTT-StarWars-SagaEdition to also check the export against that checkout.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  SPECIES_BY_NAME, CLASSES_BY_NAME, CLASSES, FEATS, FEAT_BASES_BY_NAME, featById, TALENTS, TALENTS_BY_NAME, SKILL_NAMES, talentsFor, WEAPONS_BY_NAME, FORCE_POWERS,
} from "../src/rules/data.js";
import { calculateTimeline, calcSkillSlots, classEligibility, classSkillsFor, deriveStats, featEligibility, talentEligibility } from "../src/rules/engine.js";
import { buildFoundryExport, FOUNDRY_IMPORT_MACRO } from "../src/rules/foundry-export.js";
import { pointBuyTotal, skillsFor, slotsUsed, toggleTrained, trainedIn } from "../src/rules/house-rules.js";
import { checkPrereq } from "../src/rules/prereq.js";
import { DEFAULT_CH, migrateCharacter } from "../src/rules/legacy.js";

const make = (over) => ({ ...DEFAULT_CH, ...over, abilityScores: { ...DEFAULT_CH.abilityScores, ...(over.abilityScores || {}) } });
const last = (t) => t[t.length - 1];

// ── Data checks against the Saga Edition Core Rulebook ─────────────────────────────────────────
test("core species ability modifiers and sizes", () => {
  const expect = {
    Bothan: { dex: 2, con: -2 }, Cerean: { int: 2, wis: 2, dex: -2 }, Duros: { dex: 2, int: 2, con: -2 },
    Ewok: { dex: 2, str: -2 }, Gamorrean: { str: 2, dex: -2, int: -2 }, Gungan: { dex: 2, int: -2, cha: -2 },
    Human: {}, Ithorian: { wis: 2, cha: 2, dex: -2 }, "Kel Dor": { dex: 2, wis: 2, con: -2 },
    "Mon Calamari": { int: 2, wis: 2, con: -2 }, Quarren: { con: 2, wis: -2, cha: -2 }, Rodian: { dex: 2, wis: -2, cha: -2 },
    Sullustan: { dex: 2, con: -2 }, Trandoshan: { str: 2, dex: -2 }, "Twi'lek": { cha: 2, wis: -2 },
    Wookiee: { str: 4, con: 2, dex: -2, wis: -2, cha: -2 }, Zabrak: {},
    "1st-Degree Droid Model": { int: 2, wis: 2, str: -2 }, "2nd-Degree Droid Model": { int: 2, cha: -2 },
    "3rd-Degree Droid Model": { wis: 2, cha: 2, str: -2 }, "4th-Degree Droid Model": { dex: 2, int: -2, cha: -2 },
    "5th-Degree Droid Model": { str: 4, int: -4, cha: -4 },
  };
  for (const [name, mods] of Object.entries(expect)) {
    const s = SPECIES_BY_NAME.get(name);
    assert.ok(s, `${name} missing`);
    assert.deepEqual(s.mods, mods, name);
  }
  assert.equal(SPECIES_BY_NAME.get("Wookiee").size, "Medium");
  assert.equal(SPECIES_BY_NAME.get("Ewok").size, "Small");
  assert.equal(SPECIES_BY_NAME.get("Ewok").speed, 4);
  assert.deepEqual(SPECIES_BY_NAME.get("Zabrak").defense, { fort: 1, ref: 1, will: 1, naturalArmor: 0 });
  const human = SPECIES_BY_NAME.get("Human");
  assert.ok(human.bonusFeat && human.bonusTrainedSkills === 1);
});

test("base classes: hit points, defenses, trained skills, starting feats, credits", () => {
  const expect = {
    Jedi: [10, 30, { fort: 1, ref: 1, will: 1 }, 2, ["Force Sensitivity", "Weapon Proficiency (Lightsabers)", "Weapon Proficiency (Simple Weapons)"], 750],
    Noble: [6, 18, { fort: 0, ref: 1, will: 2 }, 6, ["Linguist", "Weapon Proficiency (Pistols)", "Weapon Proficiency (Simple Weapons)"], 3000],
    Scoundrel: [6, 18, { fort: 0, ref: 2, will: 1 }, 4, ["Point-Blank Shot", "Weapon Proficiency (Pistols)", "Weapon Proficiency (Simple Weapons)"], 1875],
    Scout: [8, 24, { fort: 1, ref: 2, will: 0 }, 5, ["Shake It Off", "Weapon Proficiency (Pistols)", "Weapon Proficiency (Rifles)", "Weapon Proficiency (Simple Weapons)"], 1875],
    Soldier: [10, 30, { fort: 2, ref: 1, will: 0 }, 3, ["Armor Proficiency (Light)", "Armor Proficiency (Medium)", "Weapon Proficiency (Pistols)", "Weapon Proficiency (Rifles)", "Weapon Proficiency (Simple Weapons)"], 1875],
  };
  for (const [name, [die, hp, def, ts, feats, credits]] of Object.entries(expect)) {
    const c = CLASSES_BY_NAME.get(name);
    assert.equal(c.hitDie, die, name); assert.equal(c.firstLevelHP, hp, name);
    assert.deepEqual(c.defenses, def, name); assert.equal(c.trainedSkills, ts, name);
    assert.deepEqual([...c.startingFeats].sort(), [...feats].sort(), name);
    assert.equal(c.startingCredits.average, credits, name);
    assert.equal(c.forcePoints, 5, name);
  }
  const bab20 = (n) => CLASSES_BY_NAME.get(n).levels.reduce((s, l) => s + l.bab, 0);
  assert.equal(bab20("Jedi"), 20); assert.equal(bab20("Soldier"), 20);
  assert.equal(bab20("Noble"), 15); assert.equal(bab20("Scoundrel"), 15); assert.equal(bab20("Scout"), 15);
  assert.ok(CLASSES_BY_NAME.get("Jedi").classSkills.includes("Knowledge (Galactic Lore)"));
  assert.ok(!CLASSES_BY_NAME.get("Jedi").classSkills.includes("Stealth"));
});

test("every name the builder can export exists in the system compendium data", () => {
  for (const c of CLASSES) for (const f of c.startingFeats) assert.ok(featById(f), `${c.name} starting feat ${f}`);
  for (const s of SPECIES_BY_NAME.values()) for (const f of [...s.grantedFeats, ...s.conditionalFeats]) assert.ok(featById(f), `${s.name}: ${f}`);
  for (const t of TALENTS) assert.ok(t.providers.length > 0, t.name);
  assert.equal(new Set(FEATS.map((f) => f.id)).size, FEATS.length, "feat ids are unique");
  // Feats with a choice are exported as their compendium name plus the choice.
  for (const f of FEATS) assert.ok(FEAT_BASES_BY_NAME.has(f.payload ? f.base : f.name), f.name);
});

// ── Progression rules ─────────────────────────────────────────────────────────────────────────
const jedi = (level, plan = {}) => make({
  name: "Jedi", species: "Human", level, abilityScores: { str: 12, dex: 14, con: 12, int: 10, wis: 12, cha: 14 },
  trainedSkills: ["Use the Force", "Acrobatics", "Perception"],
  levelPlan: Object.fromEntries([...Array(level)].map((_, i) => [i + 1, { classId: "Jedi", ...(plan[i + 1] || {}) }])),
});

test("1st-level Jedi", () => {
  const t = calculateTimeline(jedi(1));
  const s = t[0];
  assert.equal(s.totalHP, 31); // 30 + Con 1
  assert.equal(s.bab, 1);
  assert.equal(s.forcePoints, 5);
  assert.deepEqual(s.slots.talentProviders, ["Jedi Talent Trees", "Force Talent Trees"]); // Force Sensitivity
  assert.ok(s.slots.general && s.slots.species && !s.slots.classFeat);
  const d = deriveStats(jedi(1), s);
  assert.equal(d.reflex, 10 + 1 + 2 + 1); assert.equal(d.fortitude, 10 + 1 + 1 + 1); assert.equal(d.will, 10 + 1 + 1 + 1);
  assert.equal(calcSkillSlots(jedi(1), t, 1), 3); // 2 + Int 0 + Human 1
  assert.ok(classSkillsFor(jedi(1)).has("Use the Force"));
});

test("Jedi Knight needs BAB +7 before the level is taken", () => {
  const ch7 = jedi(8);
  ch7.levelPlan[7] = { classId: "Jedi Knight" };
  assert.match(calculateTimeline(ch7)[6].invalidReason, /Base Attack Bonus 7/);
  const ok = jedi(8); ok.levelPlan[8] = { classId: "Jedi Knight" };
  const t = calculateTimeline(ok);
  assert.equal(t[7].isChoiceValid, true, t[7].invalidReason);
  assert.equal(t[7].forcePoints, 6 + 4);
  assert.ok(t[7].manualChecks.some((m) => /Jedi Force Tradition|Lightsaber/.test(m)));
});

test("feat prerequisites and class bonus feat lists", () => {
  const ch = jedi(4, { 2: { bonusFeat: "Power Attack" }, 4: { bonusFeat: "Weapon Focus (Lightsabers)" } });
  const t = calculateTimeline(ch);
  assert.match(t[1].invalidReason, /Strength 13/);
  assert.equal(t[3].isChoiceValid, true, t[3].invalidReason);
  const bad = jedi(2, { 2: { bonusFeat: "Armor Proficiency (Heavy)" } });
  assert.match(calculateTimeline(bad)[1].invalidReason, /not on the Jedi bonus feat list/);
});

test("Force Training gives 1 + Wisdom modifier powers", () => {
  const ch = jedi(1, { 1: { generalFeat: "Force Training" } });
  ch.abilityScores.wis = 16;
  assert.equal(last(calculateTimeline(ch)).forcePowerSlots, 4);
});

test("neither multiclassing nor a later Int increase adds trained skills", () => {
  const ch = make({ species: "Human", level: 4, abilityScores: { int: 13 },
    levelPlan: { 1: { classId: "Scoundrel" }, 2: { classId: "Soldier", startingFeat: "Armor Proficiency (Light)" }, 3: { classId: "Soldier" }, 4: { classId: "Soldier", asi1: "int", asi2: "dex" } } });
  const t = calculateTimeline(ch);
  assert.equal(calcSkillSlots(ch, t, 3), 4 + 1 + 1); // Scoundrel 4 + Int 1 + Human 1
  assert.equal(calcSkillSlots(ch, t, 4), 6); // Int 13 -> 14 at level 4 adds none
  assert.ok(t[1].feats.includes("Armor Proficiency (Light)"));
  assert.ok(!t[1].feats.includes("Armor Proficiency (Medium)"));
  assert.equal(t[1].isChoiceValid, true, t[1].invalidReason);
});

test("negative Con lowers HP every level, with at least 1 per level", () => {
  const ch = make({ species: "Bothan", level: 3, hpMethod: "average", abilityScores: { con: 4 },
    levelPlan: { 1: { classId: "Noble" }, 2: { classId: "Noble" }, 3: { classId: "Noble" } } });
  const t = calculateTimeline(ch);
  assert.equal(t[0].totalHP, 18 - 4); // Con 2 -> -4
  assert.equal(t[1].totalHP, 18 - 4 + 1); // 4 - 4 = 0, raised to 1
  assert.equal(t[2].totalHP, 18 - 4 + 2);
});

test("multiclassing into Jedi with Force Sensitivity makes Use the Force a class skill, still untrained", () => {
  const ch = make({ species: "Human", level: 2,
    levelPlan: { 1: { classId: "Scoundrel" }, 2: { classId: "Jedi", startingFeat: "Force Sensitivity" } } });
  const t = calculateTimeline(ch);
  assert.ok(t[1].feats.includes("Force Sensitivity"));
  assert.ok(classSkillsFor(ch, t).has("Use the Force"));
  assert.equal(calcSkillSlots(ch, t, 2), calcSkillSlots(ch, t, 1));
  assert.ok(!(ch.trainedSkills || []).includes("Use the Force"));
});

test("droids: no Constitution, no Force", () => {
  const ch = make({ species: "4th-Degree Droid Model", level: 2, abilityScores: { str: 14 }, levelPlan: { 1: { classId: "Soldier" }, 2: { classId: "Jedi" } } });
  const t = calculateTimeline(ch);
  assert.equal(t[0].snapshotScores.con, null);
  assert.equal(t[0].totalHP, 30);
  assert.match(t[1].invalidReason, /Droids cannot/);
  assert.equal(deriveStats(ch, t[0]).fortitude, 10 + 1 + 2 + 2); // Str mod for droids
});

test("size and armor", () => {
  const ewok = make({ species: "Ewok", level: 1, abilityScores: { dex: 14 }, levelPlan: { 1: { classId: "Scout" } } });
  const d = deriveStats(ewok, calculateTimeline(ewok)[0]);
  assert.equal(d.reflex, 10 + 1 + 3 + 2 + 1); // Dex 16 after species
  assert.equal(d.skills.find((s) => s.name === "Stealth").total, 3 + 5);
  const trooper = make({ species: "Human", level: 1, abilityScores: { dex: 16 }, armor: [{ id: "Battle Armor", equipped: true }], levelPlan: { 1: { classId: "Soldier" } } });
  const td = deriveStats(trooper, calculateTimeline(trooper)[0]);
  assert.equal(td.reflex, 10 + 8 + 2 + 1); // armor +8 replaces level, Dex capped at +2
  assert.equal(td.speed, 4);
});

// ── Export ────────────────────────────────────────────────────────────────────────────────────
test("Foundry export lists system items in level order", () => {
  const e = buildFoundryExport(jedi(3, { 1: { talent: "Deflect", generalFeat: "Weapon Focus (Lightsabers)", humanBonusFeat: "Force Training" }, 3: { talent: "Block" } }));
  assert.equal(e.format, "saga-builder/foundry-swse");
  assert.deepEqual(e.items.filter((i) => i.type === "class").map((i) => [i.name, i.phase]), [["Jedi", 1], ["Jedi", 2], ["Jedi", 2]]);
  assert.deepEqual(e.items[0], { name: "Human", type: "species", answers: ["Human (Default)"], phase: 0 });
  assert.ok(e.items.some((i) => i.type === "feat" && i.name === "Weapon Proficiency" && i.payloads?.payload === "Lightsabers"));
  assert.ok(e.items.some((i) => i.type === "feat" && i.name === "Force Sensitivity" && !i.payloads));
  assert.ok(e.items.some((i) => i.type === "talent" && i.name === "Block"));
  assert.deepEqual(e.hpRolls, [{ class: "Jedi", classLevel: 2, value: 6 }, { class: "Jedi", classLevel: 3, value: 6 }]);
  assert.equal(e.actor.system.abilities.str.base, 12); // species bonuses come from the system's trait items
  assert.equal(e.actor.system.skills.Endurance.ability, "con");
  assert.equal(e.actor.system.skills["Use the Force"].trained, true);
  for (const k of Object.keys(e.actor.system.skills)) assert.ok(SKILL_NAMES.includes(k), k);
});

test("import macro is valid script", () => {
  const AsyncFunction = (async () => {}).constructor;
  assert.doesNotThrow(() => new AsyncFunction(FOUNDRY_IMPORT_MACRO));
});

test("export matches the Foundry system checkout", { skip: !process.env.SWSE_SYSTEM }, () => {
  const root = process.env.SWSE_SYSTEM;
  const template = JSON.parse(fs.readFileSync(path.join(root, "template.json"), "utf8"));
  const skillsSrc = fs.readFileSync(path.join(root, "module/actor/data/templates/skills.mjs"), "utf8");
  const abilitiesSrc = fs.readFileSync(path.join(root, "module/actor/data/templates/abilities.mjs"), "utf8");
  const e = buildFoundryExport(jedi(8, { 8: { classId: "Jedi Knight" } }));
  for (const i of e.items) assert.ok(template.Item.types.includes(i.type), `item type ${i.type}`);
  assert.ok(template.Actor.types.includes(e.actor.type));
  for (const k of Object.keys(e.actor.system.skills)) assert.ok(skillsSrc.includes(`${/\W/.test(k) ? `"${k}"` : k}: this.#_skillProperties`), `skill key ${k}`);
  for (const f of ["base", "customBonus"]) assert.ok(abilitiesSrc.includes(`${f}: new fields.`), `ability field ${f}`);
  const systemSrc = fs.readFileSync(path.join(root, "module/actor/actor.mjs"), "utf8");
  assert.ok(/async addItems\(criteria = \{\}\)/.test(systemSrc), "SWSEActor.addItems exists");
  assert.ok(fs.readFileSync(path.join(root, "module/actor/actor-sheet.mjs"), "utf8").includes("updateItemEffectAttribute(value, itemId, level, attributeKey"), "sheet HP setter exists");
  assert.ok(fs.readFileSync(path.join(root, "module/swse.mjs"), "utf8").includes("SWSEActor,"), "game.swse.SWSEActor exists");
  // What the import macro relies on since the first Wes-PC test run.
  assert.ok(template.Item.types.includes("droid system"), "droid system item type");
  const packs = JSON.parse(fs.readFileSync(path.join(root, "system.json"), "utf8")).packs.map((p) => `sagaedition.${p.name}`);
  for (const p of ["sagaedition.equipment", "sagaedition.droid-systems", "sagaedition.traits"]) assert.ok(packs.includes(p), `pack ${p}`);
  assert.ok(/async equipItem\(item, equipType, options\)/.test(systemSrc), "SWSEActor.equipItem exists");
  assert.ok(/get baseAttackBonus\(\)/.test(systemSrc), "actor.baseAttackBonus getter");
  assert.ok(/if \(item\.pack\)/.test(fs.readFileSync(path.join(root, "module/compendium/compendium-util.mjs"), "utf8")), "addItems honours item.pack");
  assert.ok(/entity\.addItemAttributes\(item\.changes\)/.test(systemSrc), "addItems applies item.changes");
  const charSrc = fs.readFileSync(path.join(root, "module/actor/data/characterdata.mjs"), "utf8");
  assert.ok(charSrc.includes("talent.system.activeCategory"), "activeCategory decides a talent's slot");
  // Since the feat-slot fix (system PR #2) a feat's slot is decided in available-items.mjs;
  // before it, in characterdata.mjs.
  const slotSrc = fs.existsSync(path.join(root, "module/actor/available-items.mjs"))
    ? fs.readFileSync(path.join(root, "module/actor/available-items.mjs"), "utf8") : charSrc;
  assert.ok(/feat\.system\.activeCategory/.test(slotSrc), "activeCategory decides a feat's slot");
  assert.ok(charSrc.includes('"Ability Score Level Bonus"'), "ability increase pool");
  const traitsSrc = fs.readFileSync(path.join(root, "module/actor/data/templates/traits.mjs"), "utf8");
  assert.ok(/forcePoints: new fields\.NumberField/.test(traitsSrc), "forcePoints field");
  // The system also declares an unused "darkSide" field, so check the one the sheet shows.
  const darkSideSheet = fs.readFileSync(path.join(process.env.SWSE_SYSTEM, "templates/actor/parts/actor-darkside.hbs"), "utf8");
  assert.ok(darkSideSheet.includes('name="system.darkside.value"'), "the sheet shows system.darkside.value");
});

// ── Old saves ─────────────────────────────────────────────────────────────────────────────────
test("characters saved by the old builder are upgraded", () => {
  const { ch, notes } = migrateCharacter({
    name: "Old", species: "bothan", level: 3, abilityScores: { str: 10, dex: 16, con: 12, int: 14, wis: 10, cha: 12 },
    trainedSkills: ["Stealth"], weapons: [{ id: "blaster_pistol", name: "Blaster Pistol", equipped: true }],
    levelPlan: { 1: { classId: "scoundrel", bonusFeat: "wf_pistols", talent: "made_up" }, 2: { classId: "jedi_battlemaster" }, 3: { classId: "soldier" } },
    destiny: "destruction",
  });
  assert.equal(ch.species, "Bothan");
  assert.equal(ch.levelPlan[1].classId, "Scoundrel");
  assert.equal(ch.levelPlan[1].generalFeat, "Weapon Focus (Pistols)");
  assert.equal(ch.levelPlan[2].classId, undefined);
  assert.equal(ch.levelPlan[3].classId, "Soldier");
  assert.equal(ch.weapons[0].id, "Blaster Pistol");
  assert.equal(ch.destiny, "Destruction");
  assert.ok(notes.some((n) => /jedi_battlemaster/.test(n)));
  assert.ok(notes.some((n) => /made_up/.test(n)));
});

test("Foundry import test characters are legal and their files are current", async () => {
  const { FIXTURES } = await import("../scripts/make-import-fixtures.mjs");
  const dir = new URL("./fixtures/foundry-import/", import.meta.url);
  assert.equal(Object.keys(FIXTURES).length, 5);
  for (const [file, ch] of Object.entries(FIXTURES)) {
    const bad = calculateTimeline(ch).filter((s) => !s.isChoiceValid).map((s) => s.invalidReason);
    assert.deepEqual(bad, [], file);
    const saved = JSON.parse(fs.readFileSync(new URL(`${file}.json`, dir), "utf8"));
    assert.deepEqual(saved, JSON.parse(JSON.stringify(buildFoundryExport(ch))), `${file}.json is stale: run node scripts/make-import-fixtures.mjs`);
  }
  // Compare without line-ending differences (a Windows checkout may use CRLF).
  assert.equal(fs.readFileSync(new URL("import-macro.js", dir), "utf8").replace(/\r\n/g, "\n"), FOUNDRY_IMPORT_MACRO + "\n");
  for (const [file, ch] of Object.entries(FIXTURES)) {
    const t = calculateTimeline(ch);
    const known = classSkillsFor(ch, t);
    assert.equal(ch.trainedSkills.length, calcSkillSlots(ch, t, ch.level), `${file}: every trained skill slot is used`);
    for (const sk of ch.trainedSkills) assert.ok(SKILL_NAMES.includes(sk) && known.has(sk), `${file}: ${sk} is a class skill`);
  }
  // Every pick the levels offer is used, so the Foundry sheet shows nothing left to pick.
  for (const [file, ch] of Object.entries(FIXTURES)) {
    const t = calculateTimeline(ch);
    for (const snap of t) {
      const p = ch.levelPlan[snap.level];
      const at = `${file} level ${snap.level}`;
      if (snap.slots.talentProviders.length) assert.ok(p.talent, `${at}: talent`);
      if (snap.slots.classFeat) assert.ok(p.bonusFeat, `${at}: ${snap.slots.classFeat} bonus feat`);
      if (snap.slots.general) assert.ok(p.generalFeat, `${at}: general feat`);
      if (snap.slots.species) assert.ok(p.humanBonusFeat, `${at}: species bonus feat`);
      if (snap.slots.asi) assert.ok(p.asi1 && p.asi2, `${at}: ability increases`);
      if (snap.slots.technique) assert.ok(p.forceTechnique, `${at}: Force technique`);
      if (snap.slots.secret) assert.ok(p.forceSecret, `${at}: Force secret`);
    }
    assert.equal((ch.forcePowers || []).length, last(t).forcePowerSlots, `${file}: Force powers`);
  }
});

test("export: picks carry the slot they used, increases and gear go in the system's way", () => {
  const ch = make({ species: "Human", level: 4, abilityScores: { str: 12, dex: 14, con: 12, int: 13, wis: 10, cha: 12 },
    trainedSkills: ["Deception", "Stealth", "Perception", "Mechanics", "Pilot", "Initiative", "Insight"],
    weapons: [{ id: "Blaster Pistol", qty: 1 }], armor: [{ id: "Blast Helmet and Vest" }], gear: [{ id: "Medpac", qty: 2 }],
    forcePointsUsed: 1, darkSideScore: 2,
    levelPlan: { 1: { classId: "Scoundrel", talent: "Knack", generalFeat: "Precise Shot", humanBonusFeat: "Skill Focus (Stealth)" },
      2: { classId: "Soldier", startingFeat: "Armor Proficiency (Light)", talent: "Armored Defense" },
      3: { classId: "Soldier", bonusFeat: "Weapon Focus (Pistols)", generalFeat: "Toughness" },
      4: { classId: "Soldier", asi1: "int", asi2: "dex", talent: "Indomitable" } } });
  const e = buildFoundryExport(ch);
  const feat = (n, p) => e.items.find((i) => i.type === "feat" && i.name === n && (!p || i.payloads?.payload === p));
  assert.equal(feat("Point-Blank Shot").category, "Scoundrel Starting Feats");
  assert.equal(feat("Weapon Proficiency", "Pistols").category, "Scoundrel Starting Feats");
  assert.equal(feat("Armor Proficiency (Light)").category, "Soldier Starting Feats");
  assert.equal(feat("Weapon Focus", "Pistols").category, "Soldier Bonus Feats");
  assert.equal(feat("Precise Shot").category, "General Feats");
  assert.equal(feat("Skill Focus", "Stealth").category, "General Feats");
  assert.equal(feat("Toughness").category, "General Feats");
  const talent = (n) => e.items.find((i) => i.type === "talent" && i.name === n);
  assert.equal(talent("Knack").category, "Scoundrel Talent Trees");
  assert.equal(talent("Armored Defense").category, "Soldier Talent Trees");
  assert.equal(talent("Indomitable").category, "Soldier Talent Trees");
  // Ability increases are not folded into the base scores.
  assert.equal(e.actor.system.abilities.int.base, 13);
  assert.deepEqual(e.abilityIncreases, [{ level: 4, abilities: ["intelligence", "dexterity"] }]);
  assert.equal(e.items.find((i) => i.type === "weapon").equip, "equipped");
  assert.equal(e.items.find((i) => i.type === "armor").equip, "equipped");
  assert.deepEqual(e.items.find((i) => i.type === "equipment"), { name: "Medpac", type: "equipment", pack: "sagaedition.equipment", quantity: 2, phase: 2 });
  assert.equal(e.actor.system.darkside.value, 2);
  assert.deepEqual(e.current, { hp: null, forcePoints: 6 }); // 5 + floor(4/2) - 1 used
  assert.ok(!e.actor.system.skills.Insight);
  assert.ok(e.warnings.some((w) => w.includes("Insight")));
  assert.equal(e.expected.trainedSkills, 6);
});

test("droids get a locomotion system, and speed follows it", () => {
  const ch = make({ species: "4th-Degree Droid Model", level: 1, levelPlan: { 1: { classId: "Soldier" } } });
  const t = calculateTimeline(ch);
  assert.equal(deriveStats(ch, t[0]).speed, 6);
  assert.deepEqual(buildFoundryExport(ch).items.find((i) => i.type === "droid system"),
    { name: "Walking", type: "droid system", pack: "sagaedition.droid-systems", equip: "installed", phase: 2 });
  const wheeled = { ...ch, droidLocomotion: "Wheeled" };
  assert.equal(deriveStats(wheeled, calculateTimeline(wheeled)[0]).speed, 8);
  assert.equal(buildFoundryExport(wheeled).items.find((i) => i.type === "droid system").name, "Wheeled");
  assert.ok(!buildFoundryExport(jedi(1)).items.some((i) => i.type === "droid system"));
});

test("saved characters lose trained skills that aren't Saga Edition skills", () => {
  const { ch, notes } = migrateCharacter({ ...DEFAULT_CH, schema: 2, trainedSkills: ["Perception", "Insight"] });
  assert.deepEqual(ch.trainedSkills, ["Perception"]);
  assert.ok(notes.some((n) => n.includes("Insight")));
});

// Runs the import macro against a stand-in for Foundry, to check what it reports.
async function runMacroWithFakeFoundry(exportData, { dropSkills = [] } = {}) {
  const notes = [];
  const items = [];
  const actor = {
    name: exportData.actor.name, system: { skills: {}, health: { max: 30 }, level: { value: exportData.expected?.level } },
    items: { find: (fn) => items.find(fn), some: (fn) => items.some(fn) },
    prepareData() {}, async addItems({ items: list }) { for (const i of list) items.push({ id: `i${items.length}`, ...i, finalName: i.payloads ? `${i.name} (${i.payloads.payload})` : i.name }); },
    async equipItem() {}, async updateEmbeddedDocuments() {}, async update() {},
    sheet: { async updateItemEffectAttribute() {}, render() {} }, baseAttackBonus: exportData.expected?.bab, speed: "Walking Speed 6",
  };
  const g = {
    foundry: { applications: { api: { DialogV2: { prompt: async () => JSON.stringify(exportData) } } }, utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)) } },
    game: { system: { id: "sagaedition" }, swse: { SWSEActor: { async create([src]) {
      // Like Foundry: keep only skills the data model knows, and strip the rest from the source too.
      for (const k of Object.keys(src.system.skills)) { if (dropSkills.includes(k)) delete src.system.skills[k]; else actor.system.skills[k] = { trained: !!src.system.skills[k].trained }; }
      return [actor];
    } } } },
    ui: { notifications: { info: (m) => notes.push(m), warn: (m) => notes.push(m), error: (m) => notes.push(m) } },
    console: { log() {}, warn() {} },
    setTimeout: (fn) => fn(),
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction(...Object.keys(g), FOUNDRY_IMPORT_MACRO)(...Object.values(g));
  return notes;
}

test("import macro names a trained skill Foundry doesn't know", async () => {
  const e = buildFoundryExport(jedi(1));
  e.actor.system.skills["Insight"] = { trained: true }; // e.g. an export edited by hand
  const notes = await runMacroWithFakeFoundry(e, { dropSkills: ["Insight"] });
  assert.ok(notes.some((n) => n.includes("Insight is not a skill in this world")), notes.join(" | "));
  const clean = await runMacroWithFakeFoundry(buildFoundryExport(jedi(1)));
  assert.ok(clean.some((n) => n.startsWith("Imported") && !n.includes("problem")), clean.join(" | "));
});

test("export: the Dark Side Score goes in the field the sheet shows", () => {
  const { system } = buildFoundryExport({ ...DEFAULT_CH, darkSideScore: 3 }).actor;
  assert.deepEqual(system.darkside, { value: 3 });
  assert.equal("darkSide" in system, false);
});

const statsOf = (ch) => { const t = calculateTimeline(ch); return deriveStats(ch, t[t.length - 1]); };
const skillOf = (stats, name) => stats.skills.find((s) => s.name === name).total;

test("species bonuses that only count against something are not in the defenses", () => {
  for (const name of ["Hutt", "Toydarian", "Whiphid", "Chagrian", "Geonosian"]) {
    const { fort, will } = SPECIES_BY_NAME.get(name).defense;
    assert.deepEqual([name, fort, will], [name, 0, 0]);
  }
});

test("a species' conditional Skill Focus needs the skill trained", () => {
  const ewok = { ...jedi(1), species: "Ewok" };
  const feats = (trainedSkills) => calculateTimeline({ ...ewok, trainedSkills })[0].feats.includes("Skill Focus (Survival)");
  assert.equal(feats(["Survival"]), true);
  assert.equal(feats(["Stealth"]), false);
});

test("a team feat is +3 on its skill while trained", () => {
  const ch = { ...jedi(1), trainedSkills: ["Acrobatics"] };
  const t = calculateTimeline(ch)[0];
  const at = (c, feats) => skillOf(deriveStats(c, { ...t, feats: [...t.feats, ...feats] }), "Acrobatics");
  assert.equal(at(ch, ["Nimble Team"]) - at(ch, []), 3);
  assert.equal(at({ ...ch, trainedSkills: [] }, ["Nimble Team"]) - at({ ...ch, trainedSkills: [] }, []), 0);
});

test("loads: heavy from (half Strength) squared, then straining, then too much", () => {
  const ch = { ...jedi(1), abilityScores: { ...jedi(1).abilityScores, str: 10, dex: 14 }, armor: [], weapons: [], gear: [] };
  const heavy = WEAPONS_BY_NAME.get("Amban Phase-Pulse Blaster"); // 6 kg each
  const carrying = (qty) => statsOf({ ...ch, weapons: qty ? [{ id: heavy.name, qty }] : [] });
  const none = carrying(0), light = carrying(4), full = carrying(5), strain = carrying(9), over = carrying(17);
  assert.deepEqual([none, light, full, strain, over].map((s) => s.speed), [6, 6, 4, 1, 0]);
  assert.equal(skillOf(full, "Climb") - skillOf(light, "Climb"), -10);
  assert.equal(skillOf(full, "Perception"), skillOf(light, "Perception"));
  assert.equal(full.reflex, none.reflex);
  assert.equal(strain.reflex, none.reflex - 2);
});

// ── House rules ─────────────────────────────────────────────────────────────────────────────────
const houseScout = (houseRules, over = {}) => make({ name: "House Scout", species: "Human", level: 1, houseRules, trainedSkills: ["Climb", "Swim", "Perception"], levelPlan: { 1: { classId: "Scout" } }, ...over });
const sheet = (ch) => deriveStats(ch, last(calculateTimeline(ch)));
const houseSkill = (ch, name) => sheet(ch).skills.find((s) => s.name === name);

test("house rules: without any, the 25 skills of the book", () => {
  assert.deepEqual(sheet(houseScout({})).skills.map((s) => s.name), SKILL_NAMES);
});

test("house rules: a merged skill replaces its parts, keeps their training and goes back again", () => {
  const ch = houseScout({ mergeAthletics: true });
  const names = sheet(ch).skills.map((s) => s.name);
  assert.ok(names.includes("Athletics") && !["Climb", "Jump", "Swim"].some((n) => names.includes(n)));
  assert.deepEqual(trainedIn(ch), ["Athletics", "Perception"]);
  assert.ok(classSkillsFor(ch).has("Athletics"));
  assert.deepEqual(toggleTrained(ch, "Athletics"), ["Perception"]);
  assert.deepEqual(trainedIn({ ...ch, houseRules: {} }), ["Climb", "Swim", "Perception"]);
  assert.deepEqual(skillsFor(houseScout({ mergeAthletics: true, mergeAgility: true })).find((s) => s.name === "Athletics").parts, ["Climb", "Swim"]);
});

test("house rules: training and Skill Focus in a merged skill meet the book's requirements", () => {
  const ch = houseScout({ mergeAthletics: true }, { trainedSkills: ["Athletics"], levelPlan: { 1: { classId: "Scout", generalFeat: "Skill Focus (Athletics)" } } });
  const t = last(calculateTimeline(ch));
  assert.ok(t.isChoiceValid, t.invalidReason);
  const state = { level: 1, bab: 0, scores: t.snapshotScores, classCounts: t.classCounts, feats: t.feats, talents: [], techniques: [], secrets: [] };
  const needs = FEATS.find((f) => JSON.stringify(f.prereq || "").includes('"TRAINED SKILL"') && /"requirement":"(Climb|Jump|Swim)"/.test(JSON.stringify(f.prereq)));
  assert.ok(!featEligibility(needs.id, ch, state).unmet.some((u) => /climb|jump|swim/i.test(u)), needs.id);
  assert.deepEqual(featEligibility("Skill Focus (Climb)", ch, state).unmet, ["Already taken"]);
  assert.equal(houseSkill(ch, "Athletics").total, 10);
});

test("house rules: Skill Focus by level, and late", () => {
  const at = (rules) => houseSkill(houseScout(rules, { level: 1, trainedSkills: ["Perception"], levelPlan: { 1: { classId: "Scout", generalFeat: "Skill Focus (Perception)" } } }), "Perception").total;
  assert.deepEqual([at({}), at({ skillFocus: "charLevelUp" }), at({ skillFocus: "charLevelDown" }), at({ skillFocusDelay: true })], [10, 6, 5, 5]);
});

test("house rules: extra Knowledge skills and ability points", () => {
  const ch = houseScout({ bonusKnowledge: 1 }, { trainedSkills: ["Perception", "Knowledge (Tactics)", "Knowledge (Technology)"] });
  assert.equal(slotsUsed(ch), 2);
  assert.deepEqual([pointBuyTotal(ch, false), pointBuyTotal(ch, true), pointBuyTotal({ ...ch, pointBuy: 28 }, false), pointBuyTotal({ houseRules: { pointBuy: 32 } }, false)], [25, 21, 28, 32]);
});

test("house rules: saves keep them, and the export names the merged skill", () => {
  const ch = migrateCharacter(JSON.parse(JSON.stringify(houseScout({ mergeDiplomacy: true }, { trainedSkills: ["Diplomacy", "Persuasion"] })))).ch;
  assert.deepEqual(ch.trainedSkills, ["Diplomacy", "Persuasion"]);
  const e = buildFoundryExport(ch);
  assert.ok(e.actor.system.skills.Diplomacy.trained && !e.actor.system.skills.Persuasion);
  assert.equal(e.expected.trainedSkills, 1);
});

// ── Requirements that count talents or leave a choice open ──────────────────────────────────────
const nodesOf = (n) => (!n ? [] : [n, ...(n.children || []).flatMap(nodesOf)]);
const everything = () => ({
  level: 20, bab: 20, abilities: { str: 30, dex: 30, con: 30, int: 30, wis: 30, cha: 30 }, trained: new Set(SKILL_NAMES),
  feats: new Set(FEATS.map((f) => f.id)), talents: new Set(TALENTS.map((t) => t.name)), talentGroups: TALENTS.map((t) => [t.tree, ...t.providers]),
  species: "Human", speciesTraits: new Set(), classFeatures: new Set(CLASSES.flatMap((c) => c.levels.flatMap((l) => l.grants))), size: "Medium", classes: new Map(CLASSES.map((c) => [c.name, 1])), forcePowers: new Set(FORCE_POWERS.map((p) => p.name)),
  forceTechniques: 20, forceSecrets: 20, darkSide: 30,
});

test("prerequisites: a character with everything meets every feat and talent requirement in the data", () => {
  const ctx = everything(), stuck = [];
  for (const x of [...CLASSES, ...FEATS, ...TALENTS]) for (const n of nodesOf(x.prereq)) {
    if (!["FEAT", "TALENT"].includes(n.type) || checkPrereq(n, ctx, x.payload || "").ok) continue;
    stuck.push(`${x.id && x.base ? x.id : x.name}: ${n.requirement}`);
  }
  // Exotic and natural weapons aren't choices in the builder; each of these is one of several alternatives.
  assert.deepEqual([...new Set(stuck)].sort(), ["Melee Duelist: Weapon Focus (Exotic Melee Weapons)", "Melee Duelist: Weapon Focus (Melee Natural Weapons)"]);
});

test("prerequisites: only species rules keep a talent or class from a character with everything", () => {
  const ctx = everything();
  assert.deepEqual(TALENTS.filter((t) => !checkPrereq(t.prereq, ctx).ok).map((t) => t.name), []);
  assert.deepEqual(CLASSES.filter((c) => !checkPrereq(c.prereq, ctx).ok).map((c) => c.name), ["Shaper"]); // Yuuzhan Vong only
});

test("prestige classes: a Bounty Hunter's Familiar Foe opens the talents that need it", () => {
  const state = (n) => ({ level: 7 + n, bab: 7, scores: everything().abilities, classCounts: { Scout: 7, "Bounty Hunter": n }, feats: [], talents: [], techniques: [], secrets: [] });
  const ok = (n) => talentEligibility(TALENTS_BY_NAME.get("Familiar Enemies"), DEFAULT_CH, state(n)).ok;
  assert.deepEqual([ok(1), ok(2)], [false, true]);
});

test("prestige classes: Force Adept needs three Force talents, from any Force tree", () => {
  const talents = ["Telekinetic Savant", "Telekinetic Prodigy", "Equilibrium"];
  const jedi7 = (n) => make({
    name: "Adept", species: "Human", level: 7, abilityScores: { wis: 14, cha: 14 }, trainedSkills: ["Use the Force"],
    levelPlan: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((l) => [l, { classId: "Jedi", ...(l % 2 && talents[(l - 1) / 2] && (l - 1) / 2 < n ? { talent: talents[(l - 1) / 2] } : {}) }])),
  });
  const check = (n) => { const ch = jedi7(n), t = last(calculateTimeline(ch)); return classEligibility(CLASSES_BY_NAME.get("Force Adept"), ch, { level: 7, bab: t.bab, scores: t.snapshotScores, classCounts: t.classCounts, feats: t.feats, talents: t.talents, techniques: [], secrets: [] }); };
  assert.deepEqual(check(2).unmet, ["At least three Force Talents"]);
  assert.ok(check(3).ok, check(3).unmet.join());
});

test("prestige classes: the count runs over all listed trees, and other trees don't help", () => {
  const ctx = (...trees) => ({ ...everything(), talentGroups: trees.map((t) => [t]) });
  const ok = (cls, ...trees) => checkPrereq(CLASSES_BY_NAME.get(cls).prereq, ctx(...trees)).ok;
  assert.ok(ok("Pathfinder", "Awareness", "Survivor") && ok("Pathfinder", "Camouflage", "Camouflage"));
  assert.ok(!ok("Pathfinder", "Awareness") && !ok("Pathfinder", "Awareness", "Spy"));
  assert.ok(ok("Crime Lord", "Lineage") && !ok("Crime Lord", "Awareness"));
});

test("talents: Weapon Specialization needs Weapon Focus with any group", () => {
  const t = TALENTS_BY_NAME.get("Weapon Specialization");
  const ctx = (feats) => ({ ...everything(), feats: new Set(feats) });
  assert.ok(checkPrereq(t.prereq, ctx(["Weapon Focus (Rifles)"])).ok);
  assert.ok(!checkPrereq(t.prereq, ctx(["Point-Blank Shot"])).ok);
  // Single Weapon Flourish names its groups: pistols are not among them.
  const s = TALENTS_BY_NAME.get("Single Weapon Flourish I");
  assert.ok(checkPrereq(s.prereq, ctx(["Weapon Finesse", "Double Attack (Advanced Melee Weapons)"])).ok);
  assert.ok(!checkPrereq(s.prereq, ctx(["Weapon Finesse", "Double Attack (Pistols)"])).ok);
});
