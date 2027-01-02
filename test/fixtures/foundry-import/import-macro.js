// Saga Builder → Foundry VTT importer for the Star Wars Saga Edition system (Foundry v14).
// Create a Script macro with this text, run it, and paste Saga Builder's "Export for Foundry" text.
const DialogV2 = foundry.applications.api.DialogV2;
const text = await DialogV2.prompt({
  window: { title: "Import a Saga Builder character" },
  content: '<p>Paste the text from Saga Builder\'s Export for Foundry.</p><textarea name="json" rows="14" style="width:100%"></textarea>',
  ok: { label: "Import", callback: (event, button) => button.form.elements.json.value },
  rejectClose: false,
});
if (!text) return;
let data;
try { data = JSON.parse(text); } catch (e) { return ui.notifications.error("That text is not valid JSON."); }
if (data?.format !== "saga-builder/foundry-swse") return ui.notifications.error("That is not a Saga Builder Foundry export.");
if (game.system.id !== "sagaedition") return ui.notifications.error("This world does not use the Star Wars Saga Edition system.");
const problems = [...(data.warnings || [])];

// Foundry drops skills it doesn't know while creating the actor (and can change the data passed in),
// so keep a copy of the trained skills now and check them afterwards.
const trainedSkillNames = Object.entries(data.actor.system?.skills || {}).filter(([, sk]) => sk?.trained).map(([name]) => name);
const SWSEActor = game.swse.SWSEActor;
const [actor] = await SWSEActor.create([foundry.utils.deepClone(data.actor)]);
if (!actor) return ui.notifications.error("The actor could not be created.");
for (const name of trainedSkillNames) {
  if (!actor.system.skills?.[name]) problems.push(`${name} is not a skill in this world, so it is not trained. If it is a house rule, turn it on in the system settings`);
}
actor.prepareData();
actor.skipPrepare = true;
actor.suppressDialog = true;
const base = { skipPrerequisite: true, isUpload: true, suppressWarnings: true, generalAnswers: [data.size] };
const phase = (n) => data.items.filter((i) => i.phase === n).map(({ phase, category, equip, ...item }) => item);
// Each level's ability increases, as the system's own level bonus item with its two picks filled in.
const increases = (data.abilityIncreases || []).map((inc) => ({
  name: "Heroic Ability Score Level Bonus", type: "trait",
  changes: inc.abilities.map((a) => ({ key: `${a}Bonus`, value: 1, mode: 2 })),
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
const display = (i) => (i.payloads?.payload ? `${i.name} (${i.payloads.payload})` : i.name);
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
for (const m of missing) problems.push(`Not found in the compendiums: ${m}`);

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
const num = (v) => (typeof v === "number" ? v : parseInt(String(v).match(/-?\d+/)?.[0], 10));
const differs = Object.keys(exp).filter((k) => got[k] !== undefined && num(got[k]) !== exp[k]);
console.log("Saga Builder import: expected", exp, "Foundry", got, differs.length ? `differs: ${differs.join(", ")}` : "");
if (problems.length) console.warn("Saga Builder import problems:", problems);
ui.notifications[problems.length ? "warn" : "info"](`Imported ${actor.name}${problems.length ? `, with ${problems.length} problem(s): ${problems.join("; ")}` : "."}`);
actor.sheet.render(true);

