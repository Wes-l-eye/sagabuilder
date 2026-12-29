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
const missing = data.items.filter((i) => i.type !== "class" && !actor.items.some((it) => it.type === i.type && (it.name === i.name || it.finalName === i.name || it.name === i.name.replace(/ (.*)$/, ""))));
if (missing.length) console.warn("Saga Builder import: not found in the compendiums", missing);
const exp = data.expected;
const got = { level: actor.system.level?.value, hp: actor.system.health?.max, bab: actor.system.baseAttackBonus };
console.log("Saga Builder import: expected", exp, "Foundry", got);
ui.notifications.info(`Imported ${actor.name}${missing.length ? ` (${missing.length} items not found, see console)` : ""}.`);
actor.sheet.render(true);

