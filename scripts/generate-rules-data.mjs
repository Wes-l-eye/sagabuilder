// Builds src/data/rules.json from the Foundry SWSE system's compendium packs.
//
// The packs (kypvalanx/Foundry-VTT-StarWars-SagaEdition, transcribed from the SWSE books via
// swse.fandom.com) are the source of truth for the builder's rules data. Using them means the
// builder's species, classes, feats, talents and Force powers carry the same names, prerequisites
// and numbers as the items the Foundry system will import.
//
//   node scripts/extract-packs.mjs <system>/packs /tmp/swse-json
//   node scripts/generate-rules-data.mjs /tmp/swse-json "<system repo>@<branch or sha>"
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [, , packDir, systemRef = "unknown"] = process.argv;
if (!packDir) {
  console.error("usage: node scripts/generate-rules-data.mjs <extracted-pack-dir> [system-ref]");
  process.exit(1);
}

const load = (pack) => {
  const dir = path.join(packDir, pack);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
    .sort((a, b) => a.name.localeCompare(b.name));
};
const asArray = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const changesOf = (doc) => asArray(doc.system?.changes);
const changeValues = (doc, key) => changesOf(doc).filter((c) => c.key === key).map((c) => c.value);
const firstChange = (doc, key) => changeValues(doc, key)[0];
const categories = (doc) => asArray(doc.system?.categories).map((c) => c.value);

// HTML description -> short plain text (the builder shows a summary; the full text comes with the Foundry item).
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
function plainText(html = "", max = 420) {
  let t = decode(html.replace(/<(table)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s+/g, " ").trim();
  t = t.replace(/^Reference Book:\s*.*?(?=(See also|[A-Z][a-z]+ [a-z]))/, "").replace(/^See also:[^.]*?(?=[A-Z][a-z]+ [a-z])/, "").trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, "") + "…";
  return t;
}
function sourceBook(doc) {
  if (doc.system?.source) return decode(doc.system.source).trim().replace(/^Star Wars Saga Edition /, "");
  const m = /Reference Book:(?:\s|&nbsp;|<[^>]+>)*([^<]+)/.exec(doc.system?.description || "");
  return m ? decode(m[1]).trim().replace(/^Star Wars Saga Edition /, "") : "";
}
// Official books only: drop items the wiki tags as homebrew, and the Clone Wars fan sourcebooks.
const isHomebrew = (doc) => categories(doc).some((c) => /Homebrew|Untested/i.test(c))
  || /Fan Sourcebook|Homebrew/i.test(sourceBook(doc));

// ── Prerequisites: keep the system's tree, trimmed to what the builder evaluates ─────────────────
function prereq(p) {
  if (!p) return null;
  const out = { type: p.type, text: p.text };
  if (p.requirement !== undefined) out.requirement = p.requirement;
  if (Number(p.count) > 1) out.count = Number(p.count); // "at least three of"
  if (p.children?.length) out.children = p.children.map(prereq).filter(Boolean);
  return out;
}

// ── Species ────────────────────────────────────────────────────────────────────────────────────
const ABILITY = { Strength: "str", Dexterity: "dex", Constitution: "con", Intelligence: "int", Wisdom: "wis", Charisma: "cha" };
const SIZES = ["Fine", "Diminutive", "Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan", "Colossal"];
const traitsByName = new Map(load("traits").map((t) => [t.name, t]));

function traitNumbers(names) {
  const out = { fort: 0, ref: 0, will: 0, naturalArmor: 0, dt: 0, trainedSkills: 0, providesGeneralFeat: 0 };
  for (const n of names) {
    const t = traitsByName.get(n);
    if (!t) continue;
    for (const c of changesOf(t)) {
      if (c.modifier) continue; // only counts against something, such as extreme cold or the Force
      const v = Number(c.value);
      if (c.key === "fortitudeDefenseBonus" && v) out.fort += v;
      if (c.key === "reflexDefenseBonus" && v) out.ref += v;
      if (c.key === "willDefenseBonus" && v) out.will += v;
      if (c.key === "naturalArmorReflexDefenseBonus" && v) out.naturalArmor += v;
      if (c.key === "damageThresholdBonus" && v) out.dt += v;
      if (c.key === "trainedSkills" && v) out.trainedSkills += v;
      if (c.key === "provides" && c.value === "General Feats") out.providesGeneralFeat += 1;
    }
  }
  // "Natural Armor (+1)" carries its value in the name.
  for (const n of names) {
    const m = /^Natural Armor \(\+(\d+)\)$/.exec(n);
    if (m && !out.naturalArmor) out.naturalArmor = Number(m[1]);
  }
  return out;
}

const species = [];
for (const d of load("species")) {
  if (isHomebrew(d)) continue;
  const provided = asArray(d.system.providedItems).filter((i) => i.prerequisite?.type !== "AGE");
  const mods = {};
  let size, speed;
  const otherSpeeds = [], traits = [], grantedFeats = [], conditionalFeats = [];
  for (const it of provided) {
    const am = /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) \(([+-]\d+)\)$/.exec(it.name);
    if (am) { mods[ABILITY[am[1]]] = (mods[ABILITY[am[1]]] || 0) + Number(am[2]); continue; }
    if (SIZES.includes(it.name)) { size = it.name; continue; }
    const sm = /^(Base|Walking|Swim|Fly|Climb|Hover|Wheeled|Tracked|Burrow) Speed \((\d+)\)$/.exec(it.name);
    if (sm) { if ((sm[1] === "Base" || sm[1] === "Walking") && speed === undefined) speed = Number(sm[2]); else otherSpeeds.push(it.name); continue; }
    if (it.type === "feat") { grantedFeats.push(it.name); continue; }
    const cm = /^Conditional Bonus Feat \((.*)\)$/.exec(it.name);
    if (cm) { conditionalFeats.push(cm[1]); continue; }
    if (/^Bonus Feat \(.*\)$/.test(it.name)) continue; // the feat itself is listed separately
    if (it.type === "trait") traits.push(it.name);
  }
  // Droid models list one score per size option; the builder only offers the Medium chassis.
  const isDroid = traits.includes("Droid Traits");
  if (isDroid) {
    // The last 14 ability entries are the size-chassis options; the ones before them are the degree modifiers.
    const abilityItems = provided.filter((i) => /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) \(/.test(i.name));
    const degreeMods = abilityItems.slice(0, Math.max(0, abilityItems.length - 14));
    for (const k of Object.keys(mods)) delete mods[k];
    for (const it of degreeMods) {
      const am = /^(\w+) \(([+-]\d+)\)$/.exec(it.name);
      mods[ABILITY[am[1]]] = (mods[ABILITY[am[1]]] || 0) + Number(am[2]);
    }
    size = size || "Medium"; speed = 6;
  }
  // Human-style choice: "Human (Default)" gives Bonus Trained Skill + Bonus Feat.
  const defaultChoice = asArray(d.system.choices).flatMap((c) => asArray(c.options)).find((o) => o.isDefault);
  const choiceTraits = asArray(defaultChoice?.providedItems).map((i) => i.name);
  traits.push(...choiceTraits);
  const nums = traitNumbers(traits);
  const traitText = {};
  for (const n of traits) {
    const t = traitsByName.get(n);
    if (t) traitText[n] = plainText(t.system.description, 300);
  }
  species.push({
    id: d._id, name: d.name, mods, size: size || "Medium", speed: speed ?? 6, otherSpeeds,
    // The compendium lists a conditional feat twice: as the condition and as the feat.
    traits, traitText, grantedFeats: grantedFeats.filter((f) => !conditionalFeats.includes(f)), conditionalFeats,
    bonusFeat: nums.providesGeneralFeat > 0, bonusTrainedSkills: nums.trainedSkills,
    defense: { fort: nums.fort, ref: nums.ref, will: nums.will, naturalArmor: nums.naturalArmor },
    dtBonus: nums.dt, droid: isDroid, homebrew: isHomebrew(d),
    source: sourceBook(d), text: plainText(d.system.description, 500),
  });
}

// "A 1st-level Jedi starts play with 3d4 x 100 credits."
function startingCredits(d) {
  const t = decode((d.system.description || "").replace(/<[^>]+>/g, " "));
  const m = /starts? play with (\d+)d(\d+)\s*[x×]\s*([\d,]+) credits/i.exec(t);
  if (!m) return null;
  const [n, die, mult] = [Number(m[1]), Number(m[2]), Number(m[3].replace(/,/g, ""))];
  return { formula: `${n}d${die} × ${mult}`, average: Math.round(n * (die + 1) / 2 * mult) };
}

// ── Classes ────────────────────────────────────────────────────────────────────────────────────
const classes = [];
for (const d of load("classes")) {
  if (firstChange(d, "isHeroic") !== true && firstChange(d, "isHeroic") !== "true") continue;
  const levels = [...(d.effects || [])].filter((e) => e.flags?.sagaedition?.isLevel)
    .sort((a, b) => a.flags.sagaedition.level - b.flags.sagaedition.level)
    .map((e) => {
      const ch = asArray(e.system?.changes ?? e.changes);
      return {
        bab: Number(ch.find((c) => c.key === "baseAttackBonus")?.value || 0),
        provides: ch.filter((c) => c.key === "provides").map((c) => String(c.value)),
        grants: ch.filter((c) => c.key === "providedTrait" || c.key === "classFeat").map((c) => String(c.value)),
      };
    });
  const hp = String(firstChange(d, "levelUpHitPoints") || "1d0");
  const prestige = firstChange(d, "isPrestige") === true || firstChange(d, "isPrestige") === "True" || firstChange(d, "isPrestige") === "true";
  classes.push({
    id: d._id, name: d.name, prestige,
    hitDie: Number(hp.replace(/^1d/, "")) || 0,
    firstLevelHP: Number(firstChange(d, "firstLevelHitPoints")) || 0,
    forcePoints: Number(firstChange(d, "classForcePoints")) || 0,
    defenses: {
      fort: Number(firstChange(d, "classFortitudeDefenseBonus")) || 0,
      ref: Number(firstChange(d, "classReflexDefenseBonus")) || 0,
      will: Number(firstChange(d, "classWillDefenseBonus")) || 0,
    },
    trainedSkills: Number(firstChange(d, "trainedSkillsFirstLevel")) || 0,
    classSkills: changeValues(d, "classSkill").map(String),
    startingFeats: changeValues(d, "classFeat").map(String),
    levels, prereq: prereq(d.system.prerequisite),
    startingCredits: startingCredits(d),
    text: plainText(d.system.description, 500),
  });
}

// ── Talents (only trees some builder class can reach) ──────────────────────────────────────────
const providerStrings = new Set(classes.flatMap((c) => c.levels.flatMap((l) => l.provides)));
const talents = [];
for (const d of load("talents")) {
  const providers = asArray(d.system.possibleProviders).filter((p) => providerStrings.has(p));
  if (!providers.length || isHomebrew(d)) continue;
  talents.push({
    id: d._id, name: d.name, tree: (d.system.talentTree || "").replace(/ Talent Tree$/, ""),
    providers, prereq: prereq(d.system.prerequisite), source: sourceBook(d), homebrew: isHomebrew(d),
    multiple: changeValues(d, "takeMultipleTimes").some((v) => String(v) === "true"),
    text: plainText(d.system.description, 300),
  });
}

// ── Feats ──────────────────────────────────────────────────────────────────────────────────────
const CHOICE_KIND = {
  AVAILABLE_WEAPON_PROFICIENCIES: "weaponGroup", AVAILABLE_WEAPON_FOCUS: "proficientWeapon",
  AVAILABLE_SKILL_FOCUS: "trainedSkill", AVAILABLE_SKILL_MASTERY: "trainedSkill",
  AVAILABLE_DOUBLE_ATTACK: "focusedWeapon", AVAILABLE_TRIPLE_ATTACK: "doubleAttackWeapon",
  AVAILABLE_EXOTIC_WEAPON_PROFICIENCY: "exoticWeapon",
};
const feats = [];
for (const d of load("feats")) {
  if (isHomebrew(d)) continue;
  const choice = asArray(d.system.choices)[0];
  const opt = asArray(choice?.options)[0]?.name;
  feats.push({
    id: d._id, name: d.name, prereq: prereq(d.system.prerequisite),
    bonusFeatFor: asArray(d.system.possibleProviders).filter((p) => / Bonus Feats$/.test(p)).map((p) => p.replace(/ Bonus Feats$/, "")),
    choice: opt ? (CHOICE_KIND[opt] || "other") : null,
    multiple: changeValues(d, "takeMultipleTimes").some((v) => String(v) === "true"),
    source: sourceBook(d), homebrew: isHomebrew(d), text: plainText(d.system.description),
  });
}

// ── Force powers, techniques, secrets ────────────────────────────────────────────────────────────
const simple = (pack) => load(pack).filter((d) => !isHomebrew(d)).map((d) => ({
  id: d._id, name: d.name, prereq: prereq(d.system.prerequisite), source: sourceBook(d), homebrew: isHomebrew(d),
  descriptors: categories(d).filter((c) => /^\[.*\]$|^(Dark Side|Light Side|Mind-Affecting|Telekinetic|Telepathic)$/.test(c)),
  text: plainText(firstChange(d, "shortDescription") ? `<p>${firstChange(d, "shortDescription")}</p>` : d.system.description),
}));

// ── Equipment the builder sells (names + the numbers the sheet uses) ──────────────────────────
const num = (v) => (v === undefined || v === null || v === "" ? null : Number(String(v).replace(/[+,]/g, "")));
const official = (pack) => load(pack).filter((d) => !isHomebrew(d));
const armor = official("armor").map((d) => ({
  id: d._id, name: d.name, type: String(d.system.subtype || firstChange(d, "armorType") || ""),
  reflex: num(firstChange(d, "armorReflexDefenseBonus")) || 0,
  fort: num(firstChange(d, "equipmentFortitudeDefenseBonus")) || 0,
  maxDex: num(firstChange(d, "maximumDexterityBonus")),
  cost: num(d.system.cost), weight: d.system.weight || firstChange(d, "weight") || "", source: sourceBook(d),
}));
const RANGED = ["Pistols", "Rifles", "Heavy Weapons", "Simple Weapons (Ranged)", "Ranged Weapons", "Exotic Weapons (Ranged)", "Grenades", "Mines", "Explosives"];
const weapons = official("weapon").map((d) => {
  const group = String(d.system.subtype || "");
  return {
    id: d._id, name: d.name, group,
    ranged: RANGED.some((g) => group.startsWith(g)) || /Ranged/i.test(group),
    damage: String(firstChange(d, "damage") || ""), damageType: changeValues(d, "damageType").join("/"),
    stun: firstChange(d, "stunDamage") ? String(firstChange(d, "stunDamage")) : null,
    autofire: changeValues(d, "autofire").length > 0 || /autofire/i.test(changeValues(d, "rateOfFire").join(" ")),
    cost: num(d.system.cost), weight: d.system.weight || firstChange(d, "weight") || "", size: firstChange(d, "size") || "",
    availability: firstChange(d, "availability") || "", source: sourceBook(d),
  };
});
const equipment = official("equipment").map((d) => ({
  id: d._id, name: d.name, group: String(d.system.subtype || ""), cost: num(d.system.cost),
  weight: d.system.weight || firstChange(d, "weight") || "", source: sourceBook(d), text: plainText(d.system.description, 200),
}));

const out = {
  meta: {
    generatedFrom: "Foundry VTT SWSE system compendium packs",
    systemRef, generatedAt: new Date().toISOString().slice(0, 10),
    counts: {},
  },
  species, classes, talents, feats,
  forcePowers: simple("force-powers"), forceTechniques: simple("force-techniques"), forceSecrets: simple("force-secrets"),
  armor, weapons, equipment,
  destinies: load("destinies").map((d) => {
    const v = String(firstChange(d, "destinyBonus") || "");
    const part = (re) => (re.exec(v)?.[1] || "").trim();
    return {
      id: d._id, name: d.name,
      text: plainText((d.system.description || "").split(/Destiny Bonus/)[0], 400),
      bonus: part(/^(.*?)Destiny Penalty:/s), penalty: part(/Destiny Penalty:(.*?)Destiny Fulfilled:/s), fulfilled: part(/Destiny Fulfilled:(.*)$/s),
    };
  }),
};
for (const k of Object.keys(out)) if (Array.isArray(out[k])) out.meta.counts[k] = out[k].length;

const dest = path.join(here, "..", "src", "data", "rules.json");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(out));
console.log("wrote", dest, out.meta.counts, `${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
