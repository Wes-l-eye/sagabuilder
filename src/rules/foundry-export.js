// Export a builder character for the Foundry VTT SWSE system (v14).
//
// The export is not a finished Foundry document. It is an actor plus a list of items by
// compendium name, which the import macro below hands to the SWSE system's own `addItems`
// pipeline (the same path the system uses to generate its NPC compendiums). The system then
// pulls each item from its compendium and applies species traits, class level tables, starting
// feats and choices itself, so the result matches what the sheet would build by hand.
import { ABILITIES, CLASSES_BY_NAME, featById, TALENTS_BY_NAME, FORCE_POWERS_BY_NAME, RULES_META } from "./data.js";
import { calculateTimeline, deriveStats, speciesOf, unknownSkills as strangeSkills, HP_METHODS, ASI_LEVELS } from "./engine.js";
import { trainedIn } from "./house-rules.js";

export const EXPORT_FORMAT = "saga-builder/foundry-swse";
export const EXPORT_VERSION = 3;

// The system's default skill data stores the wrong key ability for these two skills
// (Endurance is Con-based and Gather Information Cha-based in the Core Rulebook), so set them.
const SKILL_ABILITY_FIXES = { Endurance: "con", "Gather Information": "cha" };

const ABILITY_NAMES = { str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma" };

// Which of the system's "available items" pools each picked feat and talent uses, so the sheet
// counts them as spent (the system's bulk-upload path does not record this itself).
// Feats the species grants are left out: the system attributes those to the species.
function pickCategories(ch, timeline) {
  const feats = new Map(); // feat id -> [category, ...] in the order they were picked
  const talents = new Map();
  const add = (map, id, cat) => { if (!map.has(id)) map.set(id, []); map.get(id).push(cat); };
  const seenClasses = new Set();
  for (const snap of timeline) {
    const plan = ch.levelPlan?.[snap.level] || {};
    const cls = snap.activeClass;
    if (!cls) continue;
    if (snap.level === 1) for (const f of cls.startingFeats) add(feats, f, `${cls.name} Starting Feats`);
    else if (!seenClasses.has(cls.name) && plan.startingFeat) add(feats, plan.startingFeat, `${cls.name} Starting Feats`);
    seenClasses.add(cls.name);
    if (plan.generalFeat) add(feats, plan.generalFeat, "General Feats");
    if (plan.humanBonusFeat) add(feats, plan.humanBonusFeat, "General Feats");
    if (plan.bonusFeat) add(feats, plan.bonusFeat, `${cls.name} Bonus Feats`);
    const tree = snap.slots?.talentProviders?.find((p) => p !== "Force Talent Trees");
    if (plan.talent && tree) add(talents, plan.talent, tree);
  }
  return { feats, talents };
}

export function buildFoundryExport(ch) {
  const timeline = calculateTimeline(ch);
  const snap = timeline[timeline.length - 1];
  const sp = speciesOf(ch);
  const stats = snap ? deriveStats(ch, snap) : null;
  const warnings = timeline.filter((s) => !s.isChoiceValid).map((s) => `Level ${s.level}: ${s.invalidReason}`);

  // Ability scores: the point-buy base only. The species trait items the system adds carry the
  // species modifiers, and each level's ability increases go in as the system's own
  // "Heroic Ability Score Level Bonus" item (see abilityIncreases), so the sheet counts them as spent.
  const abilities = {};
  for (const ab of ABILITIES) abilities[ab] = { base: ch.abilityScores?.[ab] ?? 10, customBonus: 0 };
  if (sp.droid) abilities.con = { base: null, customBonus: 0 };

  const skills = {};
  for (const [name, ability] of Object.entries(SKILL_ABILITY_FIXES)) skills[name] = { ability };
  const unknownSkills = strangeSkills(ch);
  for (const s of trainedIn(ch)) skills[s] = { ...(skills[s] || {}), trained: true };
  if (unknownSkills.length) warnings.push(`Not Saga Edition skills, left out: ${unknownSkills.join(", ")}`);

  const abilityIncreases = [];
  for (const l of ASI_LEVELS) {
    if (l > ch.level) break;
    const p = ch.levelPlan?.[l] || {};
    const picks = [p.asi1, p.asi2].filter((a) => ABILITY_NAMES[a]);
    if (picks.length) abilityIncreases.push({ level: l, abilities: picks.map((a) => ABILITY_NAMES[a]) });
  }

  // Items, in the order the system should add them.
  // Hit points the system should record for each class level after 1st (the sheet's "rolled HP").
  const hpMethod = HP_METHODS[ch.hpMethod] || HP_METHODS.average;
  const hpRolls = [];
  const counts = {};
  for (let l = 1; l <= ch.level; l++) {
    const cls = CLASSES_BY_NAME.get(ch.levelPlan?.[l]?.classId);
    if (!cls) continue;
    counts[cls.name] = (counts[cls.name] || 0) + 1;
    if (l > 1) hpRolls.push({ class: cls.name, classLevel: counts[cls.name], value: hpMethod.perLevel(cls.hitDie) });
  }

  const phase0 = [{ name: sp.name, type: "species", ...(sp.name === "Human" ? { answers: ["Human (Default)"] } : {}) }];
  const phase1 = [];
  const phase2 = [];
  for (let l = 1; l <= ch.level; l++) {
    const cid = ch.levelPlan?.[l]?.classId;
    if (!cid || !CLASSES_BY_NAME.has(cid)) continue;
    (l === 1 ? phase1 : phase2).push({ name: cid, type: "class", ...(l === 1 ? { firstLevel: true } : {}) });
  }
  // A feat with a choice goes as its compendium name plus the choice ("Skill Focus" + "Perception"),
  // which is what the system does with "Skill Focus (Perception)" but also works for names its
  // name parser cannot split (e.g. weapons with apostrophes).
  const cats = pickCategories(ch, timeline);
  const take = (map, id) => map.get(id)?.shift();
  for (const id of snap?.feats || []) {
    const f = featById(id);
    if (!f) continue;
    const category = take(cats.feats, id);
    phase2.push({
      ...(f.payload ? { name: f.base, type: "feat", payloads: { payload: f.payload } } : { name: f.id, type: "feat" }),
      ...(category ? { category } : {}),
    });
  }
  for (const t of snap?.talents || []) {
    if (!TALENTS_BY_NAME.has(t)) continue;
    const category = take(cats.talents, t);
    phase2.push({ name: t, type: "talent", ...(category ? { category } : {}) });
  }
  for (const p of ch.forcePowers || []) if (FORCE_POWERS_BY_NAME.has(p)) phase2.push({ name: p, type: "forcePower" });
  for (const t of snap?.forceTechniques || []) phase2.push({ name: t, type: "forceTechnique" });
  for (const s of snap?.forceSecrets || []) phase2.push({ name: s, type: "forceSecret" });
  for (const w of ch.weapons || []) phase2.push({ name: w.id, type: "weapon", equip: "equipped", ...(w.qty > 1 ? { quantity: w.qty } : {}) });
  for (const a of ch.armor || []) phase2.push({ name: a.id, type: "armor", equip: "equipped" });
  // The system finds equipment and droid systems only when told which compendium to search.
  for (const g of ch.gear || []) phase2.push({ name: g.id, type: "equipment", pack: "sagaedition.equipment", ...(g.qty > 1 ? { quantity: g.qty } : {}) });
  // A droid moves only with an installed locomotion system; the species' speed traits key off it.
  if (sp.droid) phase2.push({ name: ch.droidLocomotion || "Walking", type: "droid system", pack: "sagaedition.droid-systems", equip: "installed" });
  if (ch.destiny) phase2.push({ name: ch.destiny, type: "destiny" });

  const actor = {
    name: ch.name || "Unnamed Hero",
    type: "character",
    img: "icons/svg/mystery-man.svg",
    system: {
      abilities,
      skills,
      credits: Math.max(0, Math.round(ch.credits || 0)),
      darkside: { value: Math.max(0, ch.darkSideScore || 0) }, // the sheet reads "darkside"; "darkSide" is an unused field
      details: { biography: `Built in Saga Builder — level ${ch.level} ${sp.name}.` },
    },
    flags: { "saga-builder": { version: EXPORT_VERSION, rules: RULES_META.systemRef } },
  };

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    rules: RULES_META.systemRef,
    size: sp.size,
    actor,
    items: [...phase0.map((i) => ({ ...i, phase: 0 })), ...phase1.map((i) => ({ ...i, phase: 1 })), ...phase2.map((i) => ({ ...i, phase: 2 }))],
    hpRolls,
    abilityIncreases,
    current: {
      hp: ch.currentHP ?? null, // null: start at full hit points
      forcePoints: snap ? Math.max(0, snap.forcePoints - (ch.forcePointsUsed || 0)) : 0,
    },
    expected: snap ? {
      level: snap.level, hp: snap.totalHP, bab: snap.bab, speed: stats.speed,
      fortitude: stats.fortitude, reflex: stats.reflex, will: stats.will, damageThreshold: stats.damageThreshold,
      trainedSkills: Object.keys(skills).filter((k) => skills[k].trained).length,
    } : null,
    warnings,
  };
}

export const exportToFoundryString = (ch) => JSON.stringify(buildFoundryExport(ch), null, 2);

// Foundry macro (type: script). Paste the export text into the dialog it opens.
export const FOUNDRY_IMPORT_MACRO = `// Saga Builder → Foundry VTT importer for the Star Wars Saga Edition system (Foundry v14).
// Create a Script macro with this text, run it, and paste Saga Builder's "Export for Foundry" text.
const DialogV2 = foundry.applications.api.DialogV2;
const text = await DialogV2.prompt({
  window: { title: "Import a Saga Builder character" },
  content: '<p>Paste the text from Saga Builder\\'s Export for Foundry.</p><textarea name="json" rows="14" style="width:100%"></textarea>',
  ok: { label: "Import", callback: (event, button) => button.form.elements.json.value },
  rejectClose: false,
});
if (!text) return;
let data;
try { data = JSON.parse(text); } catch (e) { return ui.notifications.error("That text is not valid JSON."); }
if (data?.format !== "${EXPORT_FORMAT}") return ui.notifications.error("That is not a Saga Builder Foundry export.");
if (game.system.id !== "sagaedition") return ui.notifications.error("This world does not use the Star Wars Saga Edition system.");
const problems = [...(data.warnings || [])];

// Foundry drops skills it doesn't know while creating the actor (and can change the data passed in),
// so keep a copy of the trained skills now and check them afterwards.
const trainedSkillNames = Object.entries(data.actor.system?.skills || {}).filter(([, sk]) => sk?.trained).map(([name]) => name);
const SWSEActor = game.swse.SWSEActor;
const [actor] = await SWSEActor.create([foundry.utils.deepClone(data.actor)]);
if (!actor) return ui.notifications.error("The actor could not be created.");
for (const name of trainedSkillNames) {
  if (!actor.system.skills?.[name]) problems.push(\`\${name} is not a skill in this world, so it is not trained. If it is a house rule, turn it on in the system settings\`);
}
actor.prepareData();
actor.skipPrepare = true;
actor.suppressDialog = true;
const base = { skipPrerequisite: true, isUpload: true, suppressWarnings: true, generalAnswers: [data.size] };
const phase = (n) => data.items.filter((i) => i.phase === n).map(({ phase, category, equip, ...item }) => item);
// Each level's ability increases, as the system's own level bonus item with its two picks filled in.
const increases = (data.abilityIncreases || []).map((inc) => ({
  name: "Heroic Ability Score Level Bonus", type: "trait",
  changes: inc.abilities.map((a) => ({ key: \`\${a}Bonus\`, value: 1, mode: 2 })),
}));
try {
  await actor.addItems({ ...base, items: phase(0) });                     // species
  await actor.addItems({ ...base, isFirstLevel: true, items: phase(1) });  // 1st level class
  await actor.addItems({ ...base, items: phase(2) });                     // later levels, feats, talents, gear
  if (increases.length) await actor.addItems({ ...base, items: increases });
} finally {
  actor.suppressDialog = false;
  actor.skipPrepare = false;
}

// Match an exported item to the item the system created for it.
const used = new Set();
const display = (i) => (i.payloads?.payload ? \`\${i.name} (\${i.payloads.payload})\` : i.name);
const findItem = (i) => {
  const want = display(i);
  const hit = actor.items.find((it) => !used.has(it.id) && it.type === i.type
    && (it.finalName === want || it.name === want || (it.name === i.name && (!i.payloads || String(it.finalName).includes(i.payloads.payload)))));
  if (hit) used.add(hit.id);
  return hit;
};
const missing = [];
const updates = [];
for (const i of data.items.filter((i) => i.type !== "class" && i.type !== "species")) {
  const it = findItem(i);
  if (!it) { missing.push(display(i)); continue; }
  // Which feat or talent slot the pick used, so the sheet counts it as spent.
  if (i.category) updates.push({ _id: it.id, "system.activeCategory": i.category });
  if (i.equip) await actor.equipItem(it, i.equip, { skipPrerequisite: true });
}
if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
for (const m of missing) problems.push(\`Not found in the compendiums: \${m}\`);

// Record each class level's hit points, as the class tab's "HP" box does.
for (const roll of data.hpRolls || []) {
  const cls = actor.items.find((i) => i.type === "class" && i.name === roll.class);
  if (cls?.level?.(roll.classLevel)) await actor.sheet.updateItemEffectAttribute(String(roll.value), cls.id, roll.classLevel, "rolledHp");
}
await new Promise((resolve) => setTimeout(resolve, 500));
await actor.prepareData();

// Start at full hit points (or the builder's current HP) with the builder's Force Points.
const maxHp = actor.system.health?.max ?? 0;
await actor.update({
  "system.health.value": data.current?.hp ?? maxHp,
  "system.forcePoints": data.current?.forcePoints ?? 0,
});

const exp = data.expected || {};
const got = {
  level: actor.system.level?.value, hp: actor.system.health?.max, bab: actor.baseAttackBonus,
  speed: actor.speed, fortitude: actor.system.defense?.fortitude?.total, reflex: actor.system.defense?.reflex?.total,
  will: actor.system.defense?.will?.total, damageThreshold: actor.system.defense?.damageThreshold?.total,
  trainedSkills: Object.values(actor.system.skills || {}).filter((s) => s.trained).length,
};
const num = (v) => (typeof v === "number" ? v : parseInt(String(v).match(/-?\\d+/)?.[0], 10));
const differs = Object.keys(exp).filter((k) => got[k] !== undefined && num(got[k]) !== exp[k]);
console.log("Saga Builder import: expected", exp, "Foundry", got, differs.length ? \`differs: \${differs.join(", ")}\` : "");
if (problems.length) console.warn("Saga Builder import problems:", problems);
ui.notifications[problems.length ? "warn" : "info"](\`Imported \${actor.name}\${problems.length ? \`, with \${problems.length} problem(s): \${problems.join("; ")}\` : "."}\`);
actor.sheet.render(true);
`;
