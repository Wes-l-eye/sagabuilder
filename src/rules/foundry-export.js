// Export a builder character for the Foundry VTT SWSE system (v14).
//
// The export is not a finished Foundry document. It is an actor plus a list of items by
// compendium name, which the import macro below hands to the SWSE system's own `addItems`
// pipeline (the same path the system uses to generate its NPC compendiums). The system then
// pulls each item from its compendium and applies species traits, class level tables, starting
// feats and choices itself, so the result matches what the sheet would build by hand.
import { ABILITIES, CLASSES_BY_NAME, featById, TALENTS_BY_NAME, FORCE_POWERS_BY_NAME, RULES_META } from "./data.js";
import { asiBonuses, calculateTimeline, speciesOf, HP_METHODS } from "./engine.js";

export const EXPORT_FORMAT = "saga-builder/foundry-swse";
export const EXPORT_VERSION = 2;

// The system's default skill data stores the wrong key ability for these two skills
// (Endurance is Con-based and Gather Information Cha-based in the Core Rulebook), so set them.
const SKILL_ABILITY_FIXES = { Endurance: "con", "Gather Information": "cha" };

export function buildFoundryExport(ch) {
  const timeline = calculateTimeline(ch);
  const snap = timeline[timeline.length - 1];
  const sp = speciesOf(ch);
  const asi = asiBonuses(ch, ch.level);
  const warnings = timeline.filter((s) => !s.isChoiceValid).map((s) => `Level ${s.level}: ${s.invalidReason}`);

  // Ability scores: point-buy base plus level increases. The species trait items the system adds
  // carry the species modifiers, so they are not added here.
  const abilities = {};
  for (const ab of ABILITIES) {
    abilities[ab] = { base: (ch.abilityScores?.[ab] ?? 10) + asi[ab], customBonus: 0 };
  }
  if (sp.droid) abilities.con = { base: null, customBonus: 0 };

  const skills = {};
  for (const [name, ability] of Object.entries(SKILL_ABILITY_FIXES)) skills[name] = { ability };
  for (const s of ch.trainedSkills || []) skills[s] = { ...(skills[s] || {}), trained: true };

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
  for (const id of snap?.feats || []) {
    const f = featById(id);
    if (!f) continue;
    phase2.push(f.payload ? { name: f.base, type: "feat", payloads: { payload: f.payload } } : { name: f.id, type: "feat" });
  }
  for (const t of snap?.talents || []) if (TALENTS_BY_NAME.has(t)) phase2.push({ name: t, type: "talent" });
  for (const p of ch.forcePowers || []) if (FORCE_POWERS_BY_NAME.has(p)) phase2.push({ name: p, type: "forcePower" });
  for (const t of snap?.forceTechniques || []) phase2.push({ name: t, type: "forceTechnique" });
  for (const s of snap?.forceSecrets || []) phase2.push({ name: s, type: "forceSecret" });
  for (const w of ch.weapons || []) phase2.push({ name: w.id, type: "weapon", ...(w.qty > 1 ? { quantity: w.qty } : {}) });
  for (const a of ch.armor || []) phase2.push({ name: a.id, type: "armor" });
  for (const g of ch.gear || []) phase2.push({ name: g.id, type: "equipment", ...(g.qty > 1 ? { quantity: g.qty } : {}) });
  if (ch.destiny) phase2.push({ name: ch.destiny, type: "destiny" });

  const actor = {
    name: ch.name || "Unnamed Hero",
    type: "character",
    img: "icons/svg/mystery-man.svg",
    system: {
      abilities,
      skills,
      credits: Math.max(0, Math.round(ch.credits || 0)),
      darkside: { value: Math.max(0, ch.darkSideScore || 0) },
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
    expected: snap ? { level: snap.level, hp: snap.totalHP, bab: snap.bab } : null,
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
if (game.system.id !== "swse") return ui.notifications.error("This world does not use the Star Wars Saga Edition system.");

const SWSEActor = game.swse.SWSEActor;
const [actor] = await SWSEActor.create([data.actor]);
if (!actor) return ui.notifications.error("The actor could not be created.");
actor.prepareData();
actor.skipPrepare = true;
actor.suppressDialog = true;
const base = { skipPrerequisite: true, isUpload: true, suppressWarnings: true, generalAnswers: [data.size] };
const phase = (n) => data.items.filter((i) => i.phase === n).map(({ phase, ...item }) => item);
try {
  await actor.addItems({ ...base, items: phase(0) });                     // species
  await actor.addItems({ ...base, isFirstLevel: true, items: phase(1) });  // 1st level class
  await actor.addItems({ ...base, items: phase(2) });                     // later levels, feats, talents, gear
} finally {
  actor.suppressDialog = false;
  actor.skipPrepare = false;
}
// Record each class level's hit points, as the class tab's "HP" box does.
for (const roll of data.hpRolls || []) {
  const cls = actor.items.find((i) => i.type === "class" && i.name === roll.class);
  if (cls?.level?.(roll.classLevel)) actor.sheet.updateItemEffectAttribute(String(roll.value), cls.id, roll.classLevel, "rolledHp");
}
await new Promise((resolve) => setTimeout(resolve, 500));
await actor.prepareData();
const missing = data.items.filter((i) => i.type !== "class" && !actor.items.some((it) => it.type === i.type && (it.name === i.name || it.finalName === i.name || it.name === i.name.replace(/ \(.*\)$/, ""))));
if (missing.length) console.warn("Saga Builder import: not found in the compendiums", missing);
const exp = data.expected;
const got = { level: actor.system.level?.value, hp: actor.system.health?.max, bab: actor.system.baseAttackBonus };
console.log("Saga Builder import: expected", exp, "Foundry", got);
ui.notifications.info(\`Imported \${actor.name}\${missing.length ? \` (\${missing.length} items not found, see console)\` : ""}.\`);
actor.sheet.render(true);
`;
