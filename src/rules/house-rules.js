// House rules a table can use, saved with the character as `ch.houseRules`. They are the ones that the SWSE system has
// settings for; inside Foundry they come from there. Without any, everything follows the books.
import { ALL_SKILLS, SKILL_NAMES } from "./data.js";

export const MERGED_SKILLS = {
  Athletics: { rule: "mergeAthletics", parts: ["Climb", "Jump", "Swim"], ability: "str", armorPenalty: true },
  Agility: { rule: "mergeAgility", parts: ["Acrobatics", "Jump"], ability: "dex", armorPenalty: true },
  Diplomacy: { rule: "mergeDiplomacy", parts: ["Gather Information", "Persuasion"], ability: "cha" },
  "Knowledge (Force)": {
    rule: "knowledgeForce", parts: [], ability: "int",
    classes: ["Jedi", "Noble", "Scoundrel", "Scout", "Soldier", "Technician", "Force Prodigy"],
  },
};
export const KNOWN_SKILLS = [...SKILL_NAMES, ...Object.keys(MERGED_SKILLS)];

export const SWITCHES = [
  ["mergeAthletics", "Athletics", "Climb, Jump and Swim are one skill"],
  ["mergeAgility", "Agility", "Acrobatics and Jump are one skill (with Athletics, Jump belongs here)"],
  ["mergeDiplomacy", "Diplomacy", "Persuasion and Gather Information are one skill"],
  ["knowledgeForce", "Knowledge (Force)", "An extra Knowledge skill"],
  ["skillFocusDelay", "Late Skill Focus", "Skill Focus gives its bonus from level 7 on"],
];
export const FOCUS_BONUS = {
  default: { label: "+5 (Core Rulebook)", at: () => 5 },
  charLevelUp: { label: "Half level, rounded up", at: (level) => Math.ceil(level / 2) },
  charLevelDown: { label: "Half level, rounded down", at: (level) => Math.floor(level / 2) },
};

const rulesOf = (ch) => ch.houseRules || {};

/** The merged skills in use, as [name, skill] with the skills each one replaces. */
function mergedOf(ch) {
  const used = Object.entries(MERGED_SKILLS).filter(([, s]) => rulesOf(ch)[s.rule]);
  const agile = used.some(([name]) => name === "Agility");
  return used.map(([name, s]) => [name, { ...s, parts: s.parts.filter((p) => !(name === "Athletics" && agile && p === "Jump")) }]);
}

/** Every skill this character's table uses, in order. */
export function skillsFor(ch) {
  const merged = mergedOf(ch);
  if (!merged.length) return ALL_SKILLS;
  const gone = new Set(merged.flatMap(([, s]) => s.parts));
  return [...ALL_SKILLS.filter((s) => !gone.has(s.name)), ...merged.map(([name, { ability, armorPenalty, parts, classes }]) => ({ name, ability, armorPenalty, parts, classes }))]
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "Athletics" for "Climb" when they are merged, or else the name itself. */
export const skillInUse = (ch, name) => mergedOf(ch).find(([, s]) => s.parts.includes(name))?.[0] ?? name;

/** What the character is trained in, as this table names it. Picks from before a house rule was turned on still count. */
export function trainedIn(ch) {
  const used = new Set(skillsFor(ch).map((s) => s.name));
  return [...new Set((ch.trainedSkills || []).map((s) => skillInUse(ch, s)))].filter((s) => used.has(s));
}

/** A merged skill stands for the skills it replaces wherever the books ask for one of those. */
export function withParts(ch, names) {
  const out = new Set(names);
  for (const [name, { parts }] of mergedOf(ch)) if (out.has(name)) parts.forEach((p) => out.add(p));
  return out;
}

/** Feats the same way: "Skill Focus (Athletics)" counts as "Skill Focus (Climb)". */
export function featsWithParts(ch, feats) {
  const out = new Set(feats);
  for (const [name, { parts }] of mergedOf(ch)) if (out.has(`Skill Focus (${name})`)) parts.forEach((p) => out.add(`Skill Focus (${p})`));
  return out;
}

export const toggleTrained = (ch, name) => (trainedIn(ch).includes(name)
  ? (ch.trainedSkills || []).filter((s) => skillInUse(ch, s) !== name)
  : [...(ch.trainedSkills || []), name]);

/** Trained skills that take up a normal slot: some tables give extra ones that only Knowledge skills can fill. */
export function slotsUsed(ch, names = trainedIn(ch)) {
  const knowledge = names.filter((s) => s.startsWith("Knowledge (")).length;
  return names.length - Math.min(knowledge, bonusKnowledge(ch));
}
export const bonusKnowledge = (ch) => Math.max(0, Math.floor(Number(rulesOf(ch).bonusKnowledge) || 0));

export function focusBonus(ch, level) {
  if (rulesOf(ch).skillFocusDelay && level < 7) return 0;
  return (FOCUS_BONUS[rulesOf(ch).skillFocus] || FOCUS_BONUS.default).at(level);
}

/** Points for ability scores: 25, or 21 for a droid, which has no Constitution (Core Rulebook p. 18 and 186). */
export function pointBuyTotal(ch, droid) {
  const own = Number(rulesOf(ch)[droid ? "pointBuyDroid" : "pointBuy"]) || 0;
  return own || (droid ? 21 : 25) + (ch.pointBuy === 28 ? 3 : 0);
}

/** A feat with a skill as its choice is only offered for the skills in use. */
export const offersFeat = (ch, feat) => feat.choice !== "trainedSkill" || skillsFor(ch).some((s) => s.name === feat.payload);
