import React, { useState, useEffect } from 'react';
import {
  ABILITY_NAMES, SPECIES, SPECIES_BY_NAME, CLASSES, CLASSES_BY_NAME, TALENTS_BY_NAME, talentsFor,
  FEATS, featById, FORCE_POWERS, FORCE_POWERS_BY_NAME, FORCE_TECHNIQUES, FORCE_SECRETS, ARMOR, ARMOR_BY_NAME,
  WEAPONS, WEAPONS_BY_NAME, EQUIPMENT, EQUIPMENT_BY_NAME, DESTINIES, proficiencyFor, weaponFocusGroup,
  armorProficiency, RULES_META, WEAPON_GROUPS, DROID_LOCOMOTION, droidSpeed,
} from './rules/data.js';
import {
  calculateTimeline, calcSkillSlots as calcSlotsFor, classSkillsFor, deriveStats, weaponLine,
  featEligibility, talentEligibility, classEligibility, PB_COSTS, HP_METHODS, CONDITION_TRACK, speciesOf,
} from './rules/engine.js';
import { bonusKnowledge, FOCUS_BONUS, focusBonus, offersFeat, pointBuyTotal, skillsFor, slotsUsed, SWITCHES, toggleTrained, trainedIn } from './rules/house-rules.js';
import { describePrereq } from './rules/prereq.js';
import { DEFAULT_CH, migrateCharacter, SCHEMA_VERSION } from './rules/legacy.js';
import { exportToFoundryString, FOUNDRY_IMPORT_MACRO } from './rules/foundry-export.js';

// =============================================================================
//  Rules data comes from the Foundry SWSE system's compendium (src/data/rules.json,
//  built by scripts/generate-rules-data.mjs). The adapters below give the UI the
//  shapes it was written for.
// =============================================================================

const SIZE_LABEL = { Small: "Small (+1 Reflex, +5 Stealth)", Large: "Large (−1 Reflex, −5 Stealth, +5 damage threshold)" };
const speciesBadge = (s) => Object.entries(s.mods || {}).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k.toUpperCase()}`).join(" ") || "No ability modifiers";
const SPECIES_COMPENDIUM = SPECIES.map((s) => ({
  ...s, id: s.name, icon: s.droid ? "🤖" : "👤", desc: s.text, abilityMods: s.mods,
  special: [SIZE_LABEL[s.size], ...s.traits.filter((t) => t !== s.name)].filter(Boolean).join(" · "),
}));

const WEAPONS_COMPENDIUM = WEAPONS.filter((w) => w.damage || w.group).map((w) => ({
  ...w, id: w.name, cat: w.group, prof: proficiencyFor(w), dmgType: w.damageType, range: w.ranged ? "Ranged" : null,
  cost: w.cost || 0, wt: w.weight, special: [w.availability, w.size && `${w.size} weapon`].filter(Boolean), desc: w.source ? `Source: ${w.source}` : "",
}));
const ARMOR_COMPENDIUM = ARMOR.map((a) => ({
  ...a, id: a.name, cat: a.type.replace(/ Armor$/, ""), prof: armorProficiency(a), refBonus: a.reflex, fortBonus: a.fort,
  maxDex: a.maxDex ?? 99, acp: 0, cost: a.cost || 0, wt: a.weight, special: [], desc: a.source ? `Source: ${a.source}` : "",
}));
const GENERAL_GEAR_COMPENDIUM = EQUIPMENT.map((g) => ({ ...g, id: g.name, cat: g.group || "Other", cost: g.cost || 0, wt: g.weight, desc: g.text, effect: g.source ? `Source: ${g.source}` : "" }));
const DESTINIES_COMPENDIUM = DESTINIES.map((d) => ({ ...d, id: d.name, icon: "✦", color: "#fbbf24", desc: d.text, source: "Destiny" }));
const FORCE_SECRETS_COMPENDIUM = FORCE_SECRETS.map((s) => ({ ...s, id: s.name, desc: s.text, cost: s.source }));
const CLASS_STARTING_CREDITS = Object.fromEntries(CLASSES.filter((c) => c.startingCredits).map((c) => [c.name, { formula: c.startingCredits.formula, avg: c.startingCredits.average }]));

const CharacterSerializationEngine = {
  exportToJSONString: (ch) => JSON.stringify({ ...ch, schema: SCHEMA_VERSION, savedBy: "Saga Builder", rules: RULES_META.systemRef, timestamp: new Date().toISOString() }, null, 2),
  validateAndParseImport: (rawText) => {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed?.format === "saga-builder/foundry-swse") return { valid: false, error: "That is a Foundry export. Import it in Foundry with the macro, or paste a Saga Builder save here." };
      if (!parsed.abilityScores || typeof parsed.abilityScores !== "object") return { valid: false, error: "This text has no ability scores, so it is not a Saga Builder save." };
      if (!parsed.levelPlan || typeof parsed.levelPlan !== "object") return { valid: false, error: "This text has no level plan, so it is not a Saga Builder save." };
      const { ch, notes } = migrateCharacter(parsed);
      return { valid: true, data: ch, notes };
    } catch (e) {
      return { valid: false, error: "This text is not valid JSON." };
    }
  },
};

const genId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`;

const loadCharacter = (raw) => {
  try { return raw ? migrateCharacter(JSON.parse(raw)) : { ch: { ...DEFAULT_CH }, notes: [] }; }
  catch { return { ch: { ...DEFAULT_CH }, notes: [] }; }
};

// =============================================================================
//  4. INTEGRATED APPLICATION RUNTIME ENGINE VIEW
// =============================================================================

// `host` is set when the builder runs inside something else (the Foundry module in foundry-module/):
//   storage         stands in for localStorage, holding the one character being planned
//   notes           messages to show above the plan at first
//   onChange(ch)    called after every change
//   houseRules      the house rules of that place; they can't be changed here then
//   create          { label, hint, run(ch) } replaces the copy-and-paste Foundry export
export default function MasterSagaPlanner({ host = null } = {}) {
  const localStorage = host?.storage ?? window.localStorage;
  const fmtMod = (v) => (v >= 0 ? `+${v}` : `${v}`);

  // Persistent roster — active character ID is pinned in localStorage
  const [activeCharId, setActiveCharId] = useState(() => {
    let id = localStorage.getItem("swse_activeCharId");
    if (!id) { id = genId(); localStorage.setItem("swse_activeCharId", id); }
    return id;
  });

  const [initialLoad] = useState(() => loadCharacter(localStorage.getItem(`swse_char_${localStorage.getItem("swse_activeCharId") || ""}`)));
  const [ch, setCh] = useState(initialLoad.ch);
  const [migrationNotes, setMigrationNotes] = useState([...(host?.notes ?? []), ...initialLoad.notes]);

  const [charList, setCharList] = useState(() => {
    const id = localStorage.getItem("swse_activeCharId") || "";
    try {
      const raw = localStorage.getItem("swse_charList");
      if (raw) {
        const list = JSON.parse(raw);
        if (id && !list.find(c => c.id === id)) {
          const updated = [{ id, name: "Character 1" }, ...list];
          localStorage.setItem("swse_charList", JSON.stringify(updated));
          return updated;
        }
        return list;
      }
    } catch {}
    const list = id ? [{ id, name: "Character 1" }] : [];
    if (id) localStorage.setItem("swse_charList", JSON.stringify(list));
    return list;
  });

  const [powerSearchFilter, setPowerSearchFilter] = useState("");
  const [showPowerPicker, setShowPowerPicker] = useState(false);
  const [weaponFilter, setWeaponFilter] = useState("All");
  const [weaponSearch, setWeaponSearch] = useState("");
  const [showWeaponBrowser, setShowWeaponBrowser] = useState(false);
  const [armorFilter, setArmorFilter] = useState("All");
  const [armorSearch, setArmorSearch] = useState("");
  const [showArmorBrowser, setShowArmorBrowser] = useState(false);
  const [gearFilter, setGearFilter] = useState("All");
  const [gearSearch, setGearSearch] = useState("");
  const [showGearBrowser, setShowGearBrowser] = useState(false);
  const [equipSort, setEquipSort] = useState("default"); // "default" | "name" | "price_asc" | "price_desc"
  const [activeTab, setActiveTab] = useState("planner");
  const [hostBusy, setHostBusy] = useState(false);
  const [importString, setImportString] = useState("");
  const [statusMessage, setStatusMessage] = useState({ text: "", isError: false });

  // Auto-save character to localStorage on every change
  useEffect(() => {
    if (!activeCharId) return;
    try {
      localStorage.setItem(`swse_char_${activeCharId}`, JSON.stringify(ch));
      setCharList(prev => {
        const updated = prev.map(c => c.id === activeCharId ? { ...c, name: ch.name || "Unnamed" } : c);
        localStorage.setItem("swse_charList", JSON.stringify(updated));
        return updated;
      });
    } catch {}
    host?.onChange?.(ch);
  }, [ch, activeCharId]);

  const createCharacter = () => {
    const id = genId();
    const entry = { id, name: "New Character" };
    setCharList(prev => {
      const updated = [...prev, entry];
      localStorage.setItem("swse_charList", JSON.stringify(updated));
      return updated;
    });
    const fresh = { ...DEFAULT_CH, houseRules: ch.houseRules || {} }; // most likely for the same table
    localStorage.setItem(`swse_char_${id}`, JSON.stringify(fresh));
    localStorage.setItem("swse_activeCharId", id);
    setActiveCharId(id);
    setCh(fresh);
  };

  const switchCharacter = (id) => {
    try {
      const raw = localStorage.getItem(`swse_char_${id}`);
      localStorage.setItem("swse_activeCharId", id);
      setActiveCharId(id);
      const loaded = loadCharacter(raw);
      setCh(loaded.ch);
      setMigrationNotes(loaded.notes);
    } catch {}
  };

  const deleteCharacter = (id) => {
    setCharList(prev => {
      const updated = prev.filter(c => c.id !== id);
      localStorage.setItem("swse_charList", JSON.stringify(updated));
      if (id === activeCharId) {
        const next = updated[0];
        if (next) {
          const raw = localStorage.getItem(`swse_char_${next.id}`);
          localStorage.setItem("swse_activeCharId", next.id);
          setActiveCharId(next.id);
          const loaded = loadCharacter(raw);
          setCh(loaded.ch);
          setMigrationNotes(loaded.notes);
        } else {
          const newId = genId();
          const newEntry = { id: newId, name: "Character 1" };
          const newList = [newEntry];
          localStorage.setItem("swse_charList", JSON.stringify(newList));
          localStorage.setItem(`swse_char_${newId}`, JSON.stringify(DEFAULT_CH));
          localStorage.setItem("swse_activeCharId", newId);
          setActiveCharId(newId);
          setCh({ ...DEFAULT_CH });
          localStorage.removeItem(`swse_char_${id}`);
          return newList;
        }
      }
      localStorage.removeItem(`swse_char_${id}`);
      return updated;
    });
  };

  // Point buy
  // Point buy: 25 points (Core Rulebook); 28 is the book's higher-powered option. Droids: 21, without Constitution.
  const droidHero = !!speciesOf(ch).droid;
  const PB_TOTAL = pointBuyTotal(ch, droidHero);
  const pbSpent = Object.entries(ch.abilityScores).reduce((s, [ab, v]) => s + (droidHero && ab === "con" ? 0 : PB_COSTS[v] ?? 0), 0);
  const pbRemaining = PB_TOTAL - pbSpent;

  const changeScore = (ab, dir) => {
    const cur = ch.abilityScores[ab];
    const next = cur + dir;
    if (next < 8 || next > 18) return;
    const diff = (PB_COSTS[next] ?? 0) - (PB_COSTS[cur] ?? 0);
    if (dir > 0 && pbSpent + diff > PB_TOTAL) return;
    setCh(p => ({ ...p, abilityScores: { ...p.abilityScores, [ab]: next } }));
  };

  // Inline picker state — only one picker open at a time, shared search map
  const [openPicker, setOpenPicker] = useState(null);
  const [pickerSearch, setPickerSearch] = useState({});
  const [expandedPickerOptions, setExpandedPickerOptions] = useState(new Set());
  const [speciesExpanded, setSpeciesExpanded] = useState(false);

  const showStatus = (text, isError = false) => {
    setStatusMessage({ text, isError });
    setTimeout(() => setStatusMessage({ text: "", isError: false }), 5000);
  };

  // ---------------------------------------------------------------------------
  // INTERMEDIATE TIMELINE CALCULATION LOOP RUNTIME ENGINE
  // ---------------------------------------------------------------------------
  const timelineSnapshots = calculateTimeline(ch);
  const currentLevelMetrics = timelineSnapshots[ch.level - 1] || timelineSnapshots[timelineSnapshots.length - 1];

  const handleLevelPlanChange = (lvl, key, value) => {
    setCh(prev => ({
      ...prev,
      levelPlan: {
        ...prev.levelPlan,
        [lvl]: { ...prev.levelPlan[lvl], [key]: value }
      }
    }));
  };

  const toggleSkill = (skillName) => {
    setCh(prev => ({ ...prev, trainedSkills: toggleTrained(prev, skillName) }));
  };

  // Current species data
  const activeSpecies = SPECIES_COMPENDIUM.find(s => s.id === ch.species) || SPECIES_COMPENDIUM.find(s => s.id === "Human");

  // Force Points (Core Rulebook): the highest class base (5 base classes, 6-7 prestige) + half character level.
  const maxFP = currentLevelMetrics?.forcePoints ?? 0;
  const currentFP = Math.max(0, maxFP - (ch.forcePointsUsed || 0));

  // Current / max HP — null currentHP means full
  const maxHP = currentLevelMetrics?.totalHP ?? 0;
  const resolvedHP = ch.currentHP ?? maxHP;
  const hpPct = maxHP > 0 ? resolvedHP / maxHP : 0;

  // Condition track (Core Rulebook ch. 9): penalty to Defenses, attacks, ability and skill checks.
  const CT_COLORS = ["#4ade80", "#fbbf24", "#fb923c", "#f87171", "#dc2626", "#7f1d1d"];
  const CONDITION_TRACK_UI = CONDITION_TRACK.map((c, i) => ({ ...c, color: CT_COLORS[i], penaltyLabel: c.penalty ? String(c.penalty) : "" }));
  const ctPenalty = CONDITION_TRACK[ch.conditionTrack]?.penalty ?? 0;

  // Effective trained skills = player picks
  const SKILLS = skillsFor(ch);
  const trainedNow = trainedIn(ch);
  const effectiveTrainedSkills = new Set(trainedNow);
  const houseRules = ch.houseRules || {};
  const setHouseRule = (key, value) => setCh(p => ({ ...p, houseRules: { ...p.houseRules, [key]: value } }));

  // Class skills: every base class in the plan (prestige classes add none)
  const availableClassSkills = classSkillsFor(ch, timelineSnapshots);

  // Derived sheet numbers for the current level
  const derived = currentLevelMetrics ? deriveStats(ch, currentLevelMetrics) : null;

  // ─── Inline Picker ───────────────────────────────────────────────────────────
  // Replaces native <select> with a rich card-list showing descriptions, prereqs,
  // and lock reasons so nothing requires foreknowledge.
  //
  // option shape: { id, name, desc?, prereq?, badge?, locked?, lockReason?, color? }
  // ─────────────────────────────────────────────────────────────────────────────
  const InlinePicker = ({ id, value, onChange, options, placeholder = "-- Select --", showNone = true, searchable = false }) => {
    const isOpen = openPicker === id;
    const selected = options.find(o => o.id === value);
    const search = pickerSearch[id] || "";
    const baseList = !search ? options : options.filter(o =>
      o.name.toLowerCase().includes(search.toLowerCase()) ||
      (o.desc || "").toLowerCase().includes(search.toLowerCase())
    );
    const filtered = [...baseList].sort((a, b) => {
      // Currently-selected item always floats to the very top
      if (a.id === value) return -1;
      if (b.id === value) return 1;
      // Use explicit group tier if provided, otherwise fall back to locked flag
      const aGroup = a.group !== undefined ? a.group : (a.locked ? 1 : 0);
      const bGroup = b.group !== undefined ? b.group : (b.locked ? 1 : 0);
      if (aGroup !== bGroup) return aGroup - bGroup;
      // Alphabetical within each group — strip leading emoji/symbols so "👤 Human" sorts as "Human"
      const stripPrefix = n => n.replace(/^[^\p{L}0-9]+/u, '').trim();
      return stripPrefix(a.name).localeCompare(stripPrefix(b.name));
    });
    const openIt = () => {
      setOpenPicker(isOpen ? null : id);
      if (!isOpen) setPickerSearch(p => ({ ...p, [id]: "" }));
    };
    return (
      <div style={{ position: "relative" }}>
        {/* Toggle button */}
        <button onClick={openIt} style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "7px 10px", background: "#0f172a",
          border: `1px solid ${isOpen ? "#475569" : "#334155"}`,
          borderRadius: isOpen ? "6px 6px 0 0" : "6px",
          cursor: "pointer", color: "#fff", textAlign: "left" }}>
          <span style={{ fontSize: "0.8rem", color: selected ? (selected.color || "#e2e8f0") : "#475569", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {selected ? selected.name : placeholder}
          </span>
          <span style={{ color: "#64748b", fontSize: "0.65rem", flexShrink: 0, marginLeft: "6px" }}>{isOpen ? "▲" : "▾"}</span>
        </button>

        {/* Dropdown panel — rendered in-flow (no absolute positioning) so it works on mobile */}
        {isOpen && (
          <div style={{ border: "1px solid #475569", borderTop: "none", borderRadius: "0 0 8px 8px",
            background: "#080d1a", maxHeight: "320px", overflowY: "auto", zIndex: 50 }}>

            {/* Search bar */}
            {searchable && (
              <div style={{ padding: "6px", background: "#080d1a", borderBottom: "1px solid #1e293b", position: "sticky", top: 0 }}>
                <input autoFocus placeholder="Search..." value={search}
                  onChange={e => setPickerSearch(p => ({ ...p, [id]: e.target.value }))}
                  style={{ width: "100%", background: "#020712", color: "#fff", border: "1px solid #334155",
                    padding: "5px 8px", borderRadius: "4px", fontSize: "0.76rem", boxSizing: "border-box" }} />
              </div>
            )}

            {/* None option */}
            {showNone && (
              <div onClick={() => { onChange(null); setOpenPicker(null); }}
                style={{ padding: "8px 12px", cursor: "pointer", borderBottom: "1px solid #1e293b",
                  background: !value ? "rgba(255,255,255,0.04)" : "transparent" }}>
                <span style={{ fontSize: "0.76rem", color: "#475569", fontStyle: "italic" }}>— None —</span>
              </div>
            )}

            {/* Options */}
            {filtered.map(opt => {
              const isSel   = opt.id === value;
              const blocked = opt.locked && !isSel;
              return (
                <div key={opt.id}
                  onClick={() => { if (!blocked) { onChange(isSel ? null : opt.id); setOpenPicker(null); } }}
                  style={{ padding: "9px 12px", borderBottom: "1px solid #1e293b",
                    cursor: blocked ? "not-allowed" : "pointer",
                    background: isSel ? "rgba(251,191,36,0.08)" : blocked ? "rgba(0,0,0,0.15)" : "transparent",
                    opacity: blocked ? 0.55 : 1,
                    transition: "background 0.1s" }}>

                  {/* Name row */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "6px", marginBottom: "2px" }}>
                    <span style={{ fontSize: "0.82rem", fontWeight: "bold",
                      color: isSel ? "#fbbf24" : blocked ? "#94a3b8" : (opt.color || "#e2e8f0") }}>
                      {opt.locked && !isSel ? "🔒 " : isSel ? "✓ " : ""}{opt.name}
                    </span>
                    {opt.badge && <span style={{ fontSize: "0.58rem", color: "#475569", flexShrink: 0, marginTop: "2px",
                      background: "#1e293b", padding: "1px 5px", borderRadius: "3px" }}>{opt.badge}</span>}
                  </div>

                  {/* Prereqs */}
                  {opt.prereq && (
                    <div style={{ fontSize: "0.64rem", color: "#fb923c", marginBottom: "3px" }}>
                      📋 Requires: {opt.prereq}
                    </div>
                  )}

                  {/* Description with read-more for long text */}
                  {opt.desc && (() => {
                    const isOptExpanded = expandedPickerOptions.has(opt.id);
                    const isLong = opt.desc.length > 140;
                    const display = isLong && !isOptExpanded
                      ? opt.desc.slice(0, 140).trimEnd() + "…"
                      : opt.desc;
                    return (
                      <>
                        <div style={{ fontSize: "0.7rem", color: blocked ? "#475569" : "#94a3b8", lineHeight: "1.45", marginTop: "3px" }}>
                          {display}
                        </div>
                        {isLong && (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              setExpandedPickerOptions(prev => {
                                const next = new Set(prev);
                                isOptExpanded ? next.delete(opt.id) : next.add(opt.id);
                                return next;
                              });
                            }}
                            style={{ fontSize: "0.65rem", color: "#60a5fa", background: "none", border: "none",
                              cursor: "pointer", padding: "2px 0 0 0", display: "block" }}>
                            {isOptExpanded ? "▲ Read less" : "▼ Read more"}
                          </button>
                        )}
                      </>
                    );
                  })()}

                  {/* Lock reason */}
                  {opt.locked && opt.lockReason && (
                    <div style={{ fontSize: "0.64rem", color: "#f87171", marginTop: "3px" }}>
                      ⚠ {opt.lockReason}
                    </div>
                  )}
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div style={{ padding: "14px", fontSize: "0.76rem", color: "#334155", textAlign: "center" }}>
                No matches for "{search}"
              </div>
            )}
          </div>
        )}
      </div>
    );
  };


  // ─── Skill slot calculation (rules in src/rules/engine.js) ──────────────────
  const calcSkillSlots = (upToLevel) => calcSlotsFor(ch, timelineSnapshots, upToLevel);
  const totalSkillSlots = calcSkillSlots(ch.level);

  // ─── Accumulated feat/talent labels for character sheet ──────────────────
  const featView = (id) => { const f = featById(id); return f ? { ...f, desc: f.text } : { id, name: id, desc: "" }; };
  const talentView = (name) => { const t = TALENTS_BY_NAME.get(name); return t ? { ...t, desc: t.text } : { name, tree: "", desc: "" }; };
  const sheetFeats = (() => {
    const result = [];
    timelineSnapshots.forEach((snap, i) => {
      const prev = i === 0 ? [] : [...timelineSnapshots[i-1].feats];
      const remaining = [...snap.feats];
      for (const f of prev) { const k = remaining.indexOf(f); if (k >= 0) remaining.splice(k, 1); }
      remaining.forEach(fid => result.push({ level: snap.level, feat: featView(fid) }));
    });
    return result;
  })();

  const sheetTalents = (() => {
    const result = [];
    timelineSnapshots.forEach((snap, i) => {
      const prev = i === 0 ? [] : timelineSnapshots[i-1].talents;
      snap.talents.slice(prev.length).forEach(t => result.push({ level: snap.level, talent: talentView(t) }));
    });
    return result;
  })();

  // ─── Weapon attack/damage calculator ───────────────────────────────────────
  const calcWeaponStats = (weapon) => {
    const snap = timelineSnapshots[timelineSnapshots.length - 1];
    if (!snap || !weapon) return null;
    const w = WEAPONS_BY_NAME.get(weapon.id || weapon.name) || weapon;
    const r = weaponLine(ch, snap, w, { proficiencyFor, weaponFocusGroup });
    return { atk: fmtMod(r.atk), dmg: r.dmg, hasPro: r.proficient, proPen: r.proficient ? 0 : -5, wfBonus: r.focus, wsBonus: 0 };
  };

  // ─── Armor defense calculator: Reflex if this armor were worn ───────────────
  const calcArmorDefenses = (armor) => {
    const snap = timelineSnapshots[timelineSnapshots.length - 1];
    if (!snap || !armor) return null;
    const worn = deriveStats({ ...ch, armor: [{ id: armor.id, equipped: true }] }, snap);
    const bare = deriveStats({ ...ch, armor: [] }, snap);
    const hasArmoredDef = snap.talents.includes("Armored Defense") || snap.talents.includes("Improved Armored Defense");
    return { armoredRef: worn.reflex, unarmoredRef: bare.reflex, effectiveRef: worn.reflex, fortChange: worn.fortitude - bare.fortitude, hasArmoredDef };
  };

  // Equipped armor (first armor item marked equipped in inventory)
  const equippedArmorItem = ch.armor.find(i => i.equipped);
  const equippedArmorData = equippedArmorItem ? ARMOR_COMPENDIUM.find(a => a.id === equippedArmorItem.id) : null;
  const equippedWeapons   = ch.weapons.filter(i => i.equipped).map(i => ({
    item: i, weapon: WEAPONS_COMPENDIUM.find(w => w.id === i.id)
  })).filter(x => x.weapon);

  const TABS = [
    { id: "planner",   label: "📋 Level Plan" },
    { id: "character", label: "📊 Sheet"      },
    { id: "sync",      label: host ? "💾 Save & Create" : "💾 Sync" },
  ];

  const AB_NAMES = { str:"Strength", dex:"Dexterity", con:"Constitution", int:"Intelligence", wis:"Wisdom", cha:"Charisma" };

  const panel = (children, extra = {}) => (
    <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: "10px", padding: "14px", marginBottom: "12px", ...extra }}>
      {children}
    </div>
  );
  const secLabel = (text, color = "#64748b") => (
    <div style={{ fontSize: "0.68rem", fontWeight: "bold", letterSpacing: "1px", color, textTransform: "uppercase", marginBottom: "8px" }}>{text}</div>
  );
  const lvlBadge = (lvl, color = "#64748b") => (
    <span style={{ fontSize:"0.6rem",fontFamily:"monospace",fontWeight:"bold",color,background:"rgba(255,255,255,0.05)",
      border:`1px solid ${color}44`,borderRadius:"3px",padding:"1px 5px",flexShrink:0 }}>
      {lvl === "—" ? "Auto" : `L${lvl}`}
    </span>
  );

  return (
    <div style={{ background: "#030712", color: "#f8fafc", minHeight: host ? "100%" : "100vh", fontFamily: "sans-serif" }}>

      {/* ── HEADER ── */}
      <div style={{ background: "#080d1a", borderBottom: "2px solid #1e293b", padding: "10px 14px 0" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "flex-end", marginBottom: "10px" }}>
          <div style={{ marginRight: "auto" }}>
            <div style={{ fontFamily: "monospace", fontSize: "1.05rem", fontWeight: "bold", color: "#38bdf8", letterSpacing: "2px" }}>⚡ SAGA BUILDER</div>
            <div style={{ fontSize: "0.6rem", color: "#334155", letterSpacing: "1px" }}>STAR WARS SAGA EDITION</div>
          </div>
          <div>
            <div style={{ fontSize: "0.6rem", color: "#64748b", marginBottom: "2px" }}>NAME</div>
            <input value={ch.name} onChange={e => setCh(p => ({ ...p, name: e.target.value }))} placeholder="Character name..."
              style={{ background: "#0f172a", color: "#fff", border: "1px solid #334155", padding: "5px 8px", borderRadius: "6px", fontSize: "0.82rem", width: "130px" }} />
          </div>
          <div>
            <div style={{ fontSize: "0.6rem", color: "#64748b", marginBottom: "2px" }}>LEVEL</div>
            <select value={ch.level} onChange={e => setCh(p => ({ ...p, level: parseInt(e.target.value, 10) }))}
              style={{ background: "#0f172a", color: "#fbbf24", border: "1px solid #92400e", padding: "5px 8px", borderRadius: "6px", fontSize: "0.82rem", fontWeight: "bold" }}>
              {[...Array(20)].map((_, i) => <option key={i+1} value={i+1}>Lv {i+1}</option>)}
            </select>
          </div>
        </div>
        {/* Character roster strip */}
        {!host&&<div style={{ display:"flex",gap:"4px",marginBottom:"8px",overflowX:"auto",paddingBottom:"2px" }}>
          <button onClick={createCharacter}
            style={{ flexShrink:0,padding:"3px 10px",background:"#0c2340",color:"#38bdf8",border:"1px solid #1d4ed8",borderRadius:"5px",cursor:"pointer",fontSize:"0.65rem",fontWeight:"bold",whiteSpace:"nowrap" }}>
            + New
          </button>
          {charList.map(c=>(
            <div key={c.id} style={{ display:"flex",alignItems:"center",gap:"3px",flexShrink:0,
              padding:"3px 6px 3px 8px",borderRadius:"5px",cursor:"pointer",
              background:c.id===activeCharId?"#1e3a5f":"#1e293b",
              border:`1px solid ${c.id===activeCharId?"#1d4ed8":"#334155"}` }}>
              <span onClick={()=>switchCharacter(c.id)}
                style={{ fontSize:"0.65rem",color:c.id===activeCharId?"#93c5fd":"#64748b",fontWeight:c.id===activeCharId?"bold":"normal",whiteSpace:"nowrap" }}>
                {c.name||"Unnamed"}
              </span>
              {charList.length>1&&(
                <button onClick={e=>{e.stopPropagation();if(window.confirm(`Delete "${c.name||"Unnamed"}"?`))deleteCharacter(c.id);}}
                  style={{ background:"none",border:"none",color:"#475569",cursor:"pointer",fontSize:"0.75rem",padding:"0 2px",lineHeight:1 }}>×</button>
              )}
            </div>
          ))}
        </div>}

        <div style={{ display: "flex", gap: "3px" }}>
          {TABS.map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)}
              style={{ flex: 1, padding: "8px 4px", fontSize: "0.7rem", fontWeight: "bold", borderRadius: "6px 6px 0 0",
                border: "none", borderBottom: activeTab === t.id ? "2px solid #38bdf8" : "2px solid transparent",
                cursor: "pointer", background: activeTab === t.id ? "#0f172a" : "transparent",
                color: activeTab === t.id ? "#38bdf8" : "#64748b" }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── TAB CONTENT ── */}
      <div style={{ padding: "14px 12px", maxWidth: "800px", margin: "0 auto" }}>
        {migrationNotes.length>0&&(
          <div style={{ background:"rgba(251,191,36,0.06)",border:"1px solid #92400e",borderRadius:"8px",padding:"10px 12px",marginBottom:"12px" }}>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:"8px" }}>
              <span style={{ fontSize:"0.72rem",color:"#fbbf24",fontWeight:"bold" }}>{host?"Please check":"Updated to the Saga Edition rules"}</span>
              <button onClick={()=>setMigrationNotes([])} style={{ background:"none",border:"none",color:"#92400e",cursor:"pointer",fontSize:"0.9rem" }}>✕</button>
            </div>
            <ul style={{ margin:"6px 0 0 16px",padding:0,fontSize:"0.64rem",color:"#d6d3d1",lineHeight:1.5 }}>
              {migrationNotes.map((n,i)=><li key={i}>{n}</li>)}
            </ul>
          </div>
        )}

        {/* ══════════════════════════════════════════
            LEVEL PLAN TAB (primary)
            ══════════════════════════════════════════ */}
        {activeTab === "planner" && <>

          {/* ── Species ── */}
          {panel(<>
            {secLabel("Species")}
            {InlinePicker({
              id: "planner-species",
              value: ch.species,
              onChange: v => { if (v) setCh(p => ({ ...p, species: v })); },
              placeholder: "-- Select Species --",
              showNone: false, searchable: true,
              options: SPECIES_COMPENDIUM.map(s => ({
                id: s.id, name: `${s.icon} ${s.name}`, desc: s.desc, locked: false,
                badge: speciesBadge(s),
              }))
            })}
            <div style={{ display:"flex",alignItems:"center",gap:"10px",marginTop:"10px" }}>
              <span style={{ fontSize:"1.8rem",lineHeight:1,flexShrink:0 }}>{activeSpecies.icon}</span>
              <div>
                <div style={{ fontWeight:"bold",fontSize:"0.9rem",color:"#e2e8f0" }}>{activeSpecies.name}</div>
                <div style={{ display:"flex",flexWrap:"wrap",gap:"3px",marginTop:"3px" }}>
                  {Object.entries(activeSpecies.abilityMods).map(([k,v])=>(
                    <span key={k} style={{ fontSize:"0.6rem",padding:"1px 6px",borderRadius:"3px",fontWeight:"bold",
                      background:v>0?"rgba(74,222,128,0.12)":v<0?"rgba(239,68,68,0.12)":"rgba(255,255,255,0.05)",
                      color:v>0?"#4ade80":v<0?"#f87171":"#94a3b8" }}>
                      {`${v>0?"+":""}${v} ${k.toUpperCase()}`}
                    </span>
                  ))}
                  {Object.keys(activeSpecies.abilityMods).length===0&&<span style={{ fontSize:"0.6rem",padding:"1px 6px",borderRadius:"3px",background:"rgba(255,255,255,0.05)",color:"#94a3b8" }}>No ability modifiers</span>}
                  {activeSpecies.bonusFeat&&<span style={{ fontSize:"0.6rem",padding:"1px 6px",borderRadius:"3px",background:"rgba(251,191,36,0.1)",color:"#fbbf24",fontWeight:"bold" }}>Bonus Feat</span>}
                </div>
              </div>
            </div>
            <div style={{ fontSize:"0.65rem",color:"#475569",borderTop:"1px solid #1e293b",paddingTop:"6px",marginTop:"8px" }}>
              <div style={{ marginBottom:"4px" }}>
                <span style={{ color:"#93c5fd",fontWeight:"bold" }}>{activeSpecies.size} · Speed {activeSpecies.droid ? droidSpeed(ch.droidLocomotion||"Walking", activeSpecies.size) : activeSpecies.speed} squares</span>
                {activeSpecies.otherSpeeds?.length>0 && !activeSpecies.droid && <span> · {activeSpecies.otherSpeeds.join(", ")}</span>}
                {activeSpecies.source && <span style={{ color:"#334155" }}> · {activeSpecies.source}</span>}
              </div>
              {activeSpecies.traits.filter(t=>t!==activeSpecies.name).map(t=>(
                <div key={t} style={{ marginBottom:"3px",lineHeight:1.4 }}>
                  <span style={{ color:"#93c5fd",fontWeight:"bold" }}>{t}: </span>{activeSpecies.traitText?.[t] || ""}
                </div>
              ))}
              {[...activeSpecies.grantedFeats.map(f=>`Bonus feat: ${f}`), ...activeSpecies.conditionalFeats.map(f=>`Bonus feat if you qualify: ${f}`)].map(t=>(
                <div key={t} style={{ color:"#fbbf24",marginBottom:"2px" }}>{t}</div>
              ))}
              {activeSpecies.droid && <div style={{ marginTop:"4px" }}>
                <label style={{ color:"#93c5fd",fontWeight:"bold" }}>Locomotion:{" "}
                  <select value={ch.droidLocomotion||"Walking"} onChange={e=>setCh(p=>({...p,droidLocomotion:e.target.value}))}
                    style={{ background:"#0f172a",color:"#93c5fd",border:"1px solid #334155",borderRadius:"5px",fontSize:"0.65rem",padding:"2px 4px" }}>
                    {Object.keys(DROID_LOCOMOTION).map(k=><option key={k} value={k}>{k} ({droidSpeed(k, activeSpecies.size)} squares)</option>)}
                  </select>
                </label>
                <div style={{ color:"#f87171",marginTop:"3px" }}>Droids have no Constitution score and cannot use the Force. Other droid systems and appendages are set up on the Foundry sheet.</div>
              </div>}
            </div>
          </>)}

          {/* ── Destiny ── */}
          {panel(<>
            {secLabel("Destiny (Optional)")}
            {InlinePicker({
              id: "planner-destiny",
              value: ch.destiny || "__none__",
              onChange: v => {
                const d = DESTINIES_COMPENDIUM.find(x=>x.id===v);
                setCh(p=>({...p, destiny: d ? d.id : null}));
              },
              showNone: true, searchable: false,
              placeholder: "-- No Destiny --",
              options: DESTINIES_COMPENDIUM.map(d=>({
                id: d.id,
                name: `${d.icon} ${d.name}`,
                desc: d.desc,
                badge: d.source,
                color: d.color,
              }))
            })}
            {ch.destiny&&(()=>{
              const d = DESTINIES_COMPENDIUM.find(x=>x.id===ch.destiny);
              if (!d) return null;
              return (
                <div style={{ marginTop:"8px",display:"flex",flexDirection:"column",gap:"4px",
                  padding:"8px",borderRadius:"6px",background:`${d.color}0d`,border:`1px solid ${d.color}33` }}>
                  {[
                    { label:"Bonus:", text:d.bonus, color:"#4ade80" },
                    { label:"Penalty:", text:d.penalty, color:"#f87171" },
                    { label:"Fulfilled:", text:d.fulfilled, color:"#fbbf24" },
                  ].filter(row=>row.text).map(row=>(
                    <div key={row.label} style={{ display:"flex",gap:"5px",fontSize:"0.62rem",lineHeight:1.4 }}>
                      <span style={{ color:row.color,fontWeight:"bold",minWidth:"54px",flexShrink:0 }}>{row.label}</span>
                      <span style={{ color:"#94a3b8" }}>{row.text}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </>)}

          {/* ── House rules ── */}
          {(!host?.houseRules || Object.values(houseRules).some(Boolean)) && panel(<details>
            <summary style={{ cursor:"pointer",fontSize:"0.72rem",color:"#94a3b8" }}>
              House rules{(() => {
                const on = [...SWITCHES.filter(([k])=>houseRules[k]).map(([,name])=>name),
                  houseRules.skillFocus&&houseRules.skillFocus!=="default"?`Skill Focus: ${FOCUS_BONUS[houseRules.skillFocus]?.label.toLowerCase()}`:null,
                  bonusKnowledge(ch)?`${bonusKnowledge(ch)} extra Knowledge`:null,
                  houseRules.pointBuy?`${houseRules.pointBuy} ability points`:null,
                  houseRules.pointBuyDroid?`${houseRules.pointBuyDroid} for droids`:null].filter(Boolean);
                return on.length ? `: ${on.join(", ")}` : ": none";
              })()}
            </summary>
            <div style={{ fontSize:"0.62rem",color:"#64748b",margin:"8px 0" }}>
              {host?.houseRules ? "These come from this world's system settings. Your GM can change them there." : "Only if your table plays with them. Everything else follows the books."}
            </div>
            <div style={{ display:"flex",flexDirection:"column",gap:"6px",fontSize:"0.74rem",color:"#cbd5e1" }}>
              {SWITCHES.map(([key,name,text])=>(
                <label key={key} style={{ display:"flex",gap:"8px",alignItems:"baseline" }}>
                  <input type="checkbox" checked={!!houseRules[key]} disabled={!!host?.houseRules} onChange={e=>setHouseRule(key,e.target.checked)} />
                  <span><b>{name}:</b> <span style={{ color:"#94a3b8" }}>{text}</span></span>
                </label>
              ))}
              <label>Skill Focus gives{" "}
                <select value={houseRules.skillFocus||"default"} disabled={!!host?.houseRules} onChange={e=>setHouseRule("skillFocus",e.target.value==="default"?"":e.target.value)}
                  style={{ background:"#0f172a",color:"#93c5fd",border:"1px solid #334155",borderRadius:"5px",fontSize:"0.7rem",padding:"2px 4px" }}>
                  {Object.entries(FOCUS_BONUS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
                </select>
              </label>
              {[["bonusKnowledge","Extra trained Knowledge skills","0"],["pointBuy","Ability points","25"],["pointBuyDroid","Ability points for droids","21"]].map(([key,name,usual])=>(
                <label key={key} style={{ display:"flex",gap:"8px",alignItems:"center" }}>{name}
                  <input type="number" min="0" max="99" value={houseRules[key]||""} placeholder={usual} disabled={!!host?.houseRules}
                    onChange={e=>setHouseRule(key,Math.max(0,parseInt(e.target.value,10)||0))}
                    style={{ width:"56px",background:"#0f172a",color:"#93c5fd",border:"1px solid #334155",borderRadius:"5px",fontSize:"0.72rem",padding:"2px 4px" }} />
                </label>
              ))}
            </div>
          </details>)}

          {/* ── Ability Scores — Point Buy ── */}
          {panel(<>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"4px" }}>
              {secLabel("Ability Scores — Point Buy")}
              {!houseRules[droidHero?"pointBuyDroid":"pointBuy"]&&<select value={ch.pointBuy===28?28:25} onChange={e=>setCh(p=>({...p,pointBuy:parseInt(e.target.value,10)}))}
                style={{ marginTop:"-8px",background:"#0f172a",color:"#93c5fd",border:"1px solid #334155",borderRadius:"5px",fontSize:"0.65rem",padding:"2px 4px" }}>
                <option value={25}>{droidHero?21:25} points (Core Rulebook)</option>
                <option value={28}>{droidHero?24:28} points (higher-powered option)</option>
              </select>}
              <div style={{ fontSize:"0.72rem",fontWeight:"bold",padding:"3px 10px",borderRadius:"20px",marginTop:"-8px",
                background:pbRemaining<0?"rgba(239,68,68,0.15)":pbRemaining===0?"rgba(74,222,128,0.15)":"rgba(96,165,250,0.1)",
                color:pbRemaining<0?"#f87171":pbRemaining===0?"#4ade80":"#93c5fd",
                border:`1px solid ${pbRemaining<0?"#ef4444":pbRemaining===0?"#166534":"#1d4ed8"}` }}>
                {pbRemaining} / {PB_TOTAL} pts left
              </div>
            </div>
            <div style={{ height:"4px",background:"#1e293b",borderRadius:"2px",marginBottom:"12px",overflow:"hidden" }}>
              <div style={{ height:"100%",borderRadius:"2px",transition:"width .2s",
                width:`${Math.min(100,(pbSpent/PB_TOTAL)*100)}%`,
                background:pbRemaining<0?"#ef4444":pbRemaining===0?"#4ade80":"#3b82f6" }} />
            </div>
            {Object.entries(ch.abilityScores).map(([ab, base]) => {
              const sMod = activeSpecies.abilityMods[ab]||0;
              const droidCon = activeSpecies.droid && ab==="con";
              const final = droidCon ? "—" : (currentLevelMetrics?.snapshotScores[ab] ?? (base+sMod));
              const mod   = droidCon ? 0 : Math.floor((final-10)/2);
              const cost  = PB_COSTS[base] ?? 0;
              const canUp = !droidCon && base<18 && pbSpent+((PB_COSTS[base+1]??999)-cost)<=PB_TOTAL;
              const canDn = !droidCon && base>8;
              return (
                <div key={ab} style={{ display:"flex",alignItems:"center",gap:"8px",marginBottom:"5px",
                  background:"#020712",padding:"6px 10px",borderRadius:"8px",border:"1px solid #1e293b" }}>
                  <div style={{ width:"68px",fontSize:"0.72rem",color:"#94a3b8",fontWeight:"bold",flexShrink:0 }}>{AB_NAMES[ab]}</div>
                  <button onClick={()=>changeScore(ab,-1)} disabled={!canDn}
                    style={{ width:"30px",height:"30px",borderRadius:"6px",border:"1px solid #334155",flexShrink:0,
                      background:canDn?"#1e293b":"#0a0f1a",color:canDn?"#e2e8f0":"#334155",fontSize:"1.1rem",cursor:canDn?"pointer":"not-allowed" }}>−</button>
                  <div style={{ textAlign:"center",minWidth:"40px" }}>
                    <div style={{ fontFamily:"monospace",fontSize:"1.1rem",fontWeight:"bold",color:"#fbbf24",lineHeight:1 }}>{final}</div>
                    {sMod!==0&&<div style={{ fontSize:"0.58rem",color:sMod>0?"#4ade80":"#f87171" }}>base {base}{sMod>0?"+":""}{sMod}</div>}
                  </div>
                  <button onClick={()=>changeScore(ab,1)} disabled={!canUp}
                    style={{ width:"30px",height:"30px",borderRadius:"6px",border:"1px solid #334155",flexShrink:0,
                      background:canUp?"#1e293b":"#0a0f1a",color:canUp?"#e2e8f0":"#334155",fontSize:"1.1rem",cursor:canUp?"pointer":"not-allowed" }}>+</button>
                  <div style={{ marginLeft:"auto",display:"flex",alignItems:"center",gap:"8px",flexShrink:0 }}>
                    <div style={{ fontSize:"0.58rem",color:"#334155" }}>{droidCon?0:cost}pt</div>
                    <div style={{ fontFamily:"monospace",fontSize:"0.88rem",fontWeight:"bold",minWidth:"28px",textAlign:"right",
                      color:mod>0?"#4ade80":mod<0?"#f87171":"#94a3b8" }}>{fmtMod(mod)}</div>
                  </div>
                </div>
              );
            })}
            <div style={{ fontSize:"0.58rem",color:"#334155",marginTop:"6px" }}>
              Cost: 8=0 · 9=1 · 10=2 · 11=3 · 12=4 · 13=5 · 14=6 · 15=8 · 16=10 · 17=13 · 18=16
            </div>
          </>)}

          {/* ── Trained Skills ── */}
          {panel(<>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
              {secLabel("Trained Skills")}
              <span style={{ fontSize:"0.7rem",fontWeight:"bold",padding:"2px 8px",borderRadius:"10px",
                background:slotsUsed(ch)>totalSkillSlots?"rgba(239,68,68,0.15)":"rgba(74,222,128,0.1)",
                color:slotsUsed(ch)>totalSkillSlots?"#f87171":"#4ade80",
                border:`1px solid ${slotsUsed(ch)>totalSkillSlots?"#ef4444":"#166534"}` }}>
                {trainedNow.length} / {totalSkillSlots}{bonusKnowledge(ch)?` + ${bonusKnowledge(ch)} Knowledge`:""}
              </span>
            </div>
            <div style={{ fontSize:"0.62rem",color:"#334155",marginBottom:"8px" }}>
              Trained = +5, Skill Focus = +{focusBonus(ch, ch.level)}. Total = ½ level + ability mod + trained + focus + team feat + size (Stealth) + armor, heavy load and condition penalties. Tap a class skill to toggle.
            </div>
            <div style={{ display:"flex",flexDirection:"column",gap:"2px",maxHeight:"260px",overflowY:"auto" }}>
              {SKILLS.map(skill => {
                const trained    = trainedNow.includes(skill.name);
                const traitAuto  = !trained && effectiveTrainedSkills.has(skill.name);
                const effTrained = trained || traitAuto;
                const total      = derived?.skills.find(x=>x.name===skill.name)?.total ?? 0;
                const isCS       = availableClassSkills.has(skill.name);
                const atCap      = !trained && slotsUsed(ch, [...trainedNow, skill.name])>totalSkillSlots;
                return (
                  <div key={skill.name} onClick={()=>!traitAuto&&isCS&&(!atCap||trained)?toggleSkill(skill.name):null}
                    style={{ display:"flex",alignItems:"center",justifyContent:"space-between",padding:"4px 8px",borderRadius:"5px",
                      cursor:traitAuto?"default":isCS?"pointer":"default",
                      opacity:(isCS||traitAuto)?1:0.28,
                      background:trained?"rgba(251,191,36,0.08)":traitAuto?"rgba(96,165,250,0.08)":"transparent",
                      border:trained?"1px solid rgba(251,191,36,0.2)":traitAuto?"1px solid rgba(96,165,250,0.2)":"1px solid transparent" }}>
                    <div style={{ display:"flex",alignItems:"center",gap:"6px" }}>
                      <span style={{ width:"6px",height:"6px",borderRadius:"50%",flexShrink:0,
                        background:trained?"#fbbf24":traitAuto?"#93c5fd":isCS?"#334155":"#1e293b" }} />
                      <span style={{ fontSize:"0.76rem",color:trained?"#fbbf24":traitAuto?"#93c5fd":isCS?"#cbd5e1":"#475569" }}>
                        {skill.name}{traitAuto?" ✦":""}
                      </span>
                    </div>
                    <div style={{ display:"flex",gap:"8px",alignItems:"center" }}>
                      <span style={{ fontSize:"0.6rem",color:"#334155",textTransform:"uppercase" }}>{skill.ability}</span>
                      <span style={{ fontFamily:"monospace",fontSize:"0.78rem",fontWeight:"bold",minWidth:"26px",textAlign:"right",
                        color:total>=10?"#4ade80":total>=5?"#fbbf24":"#94a3b8" }}>{fmtMod(total)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>)}

          {/* ── Level Rows ── */}
          {panel(<>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:"8px",flexWrap:"wrap" }}>
              {secLabel("Heroic Evolution Timeline")}
              <label style={{ fontSize:"0.62rem",color:"#64748b",marginTop:"-8px" }}>
                HP after 1st level:{" "}
                <select value={ch.hpMethod||"average"} onChange={e=>setCh(p=>({...p,hpMethod:e.target.value}))}
                  style={{ background:"#0f172a",color:"#93c5fd",border:"1px solid #334155",borderRadius:"5px",fontSize:"0.65rem",padding:"2px 4px" }}>
                  {Object.entries(HP_METHODS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
                </select>
              </label>
            </div>
            <div style={{ fontSize:"0.62rem",color:"#334155",marginBottom:"10px" }}>
              Pick a class for each level. Each class level grants what its class table lists in the Saga Edition books: base classes give a talent at odd class levels and a class bonus feat at even ones; prestige classes follow their own tables. General feats come at character levels 1, 3, 6, 9, 12, 15 and 18, ability increases at 4, 8, 12, 16 and 20.
            </div>
            <div style={{ display:"flex",flexDirection:"column",gap:"8px" }}>
              {[...Array(ch.level)].map((_,i) => {
                const lvl  = i+1;
                const snap = timelineSnapshots[i];
                if (!snap) return null;
                const plan     = ch.levelPlan[lvl] || {};
                const prevSnap = timelineSnapshots[i-1];
                // The character at the end of this level; each picker removes its own pick before checking.
                const without = (list, item) => { const k = item ? list.lastIndexOf(item) : -1; return k < 0 ? list : [...list.slice(0, k), ...list.slice(k + 1)]; };
                const before = {
                  level: lvl, bab: snap.bab, scores: snap.snapshotScores, classCounts: snap.classCounts,
                  feats: snap.feats, talents: snap.talents, techniques: snap.forceTechniques, secrets: snap.forceSecrets,
                };
                const prevState = prevSnap ? {
                  level: lvl-1, bab: prevSnap.bab, scores: prevSnap.snapshotScores, classCounts: prevSnap.classCounts,
                  feats: prevSnap.feats, talents: prevSnap.talents, techniques: prevSnap.forceTechniques, secrets: prevSnap.forceSecrets,
                } : null;

                // Skill prompt: does this level unlock new skill slots?
                const slotsNow  = calcSkillSlots(lvl);
                const slotsPrev = calcSkillSlots(Math.max(0, lvl-1));
                const newSlots  = slotsNow - slotsPrev;
                const slots = snap.slots;

                const featOption = (f, own) => {
                  const chk = featEligibility(f.id, ch, { ...before, feats: own });
                  return { id:f.id, name:f.name, desc:f.text||null, badge:f.source||null,
                    prereq: describePrereq(f.prereq, f.payload), locked:!chk.ok, lockReason: chk.unmet.join("; ") || null,
                    group: chk.ok ? 0 : 1 };
                };
                const featPicker = (key, label, list) => {
                  const own = without(before.feats, plan[key]);
                  return InlinePicker({
                    id:`${key}-${lvl}`, value:plan[key]||null,
                    onChange:v=>handleLevelPlanChange(lvl,key,v),
                    placeholder:`-- No ${label.toLowerCase()} --`, showNone:true, searchable:true,
                    options: list.filter(f => offersFeat(ch, f)).filter(f => !own.includes(f.id) || (f.multiple && !f.payload)).map(f => featOption(f, own)),
                  });
                };
                const talentPicker = () => {
                  const pool = slots.talentProviders.flatMap(p => talentsFor(p));
                  const unique = [...new Map(pool.map(t => [t.name, t])).values()];
                  return InlinePicker({
                    id:`talent-${lvl}`, value:plan.talent||null,
                    onChange:v=>handleLevelPlanChange(lvl,"talent",v),
                    placeholder:"-- No talent this level --", showNone:true, searchable:true,
                    options: unique.map(t => {
                      const chk = talentEligibility(t, ch, { ...before, talents: without(before.talents, plan.talent) });
                      return { id:t.name, name:t.name, desc:t.text, badge:t.tree,
                        prereq: describePrereq(t.prereq), locked: !chk.ok && t.name!==plan.talent, lockReason: chk.unmet.join("; ") || null,
                        group: chk.ok ? 0 : 1 };
                    }),
                  });
                };
                const label = (text, sub) => (
                  <div style={{ fontSize:"0.62rem",color:"#64748b",marginBottom:"3px",fontWeight:"bold",letterSpacing:"0.5px" }}>
                    {text} {sub && <span style={{ color:"#334155",fontWeight:"normal" }}>({sub})</span>}
                  </div>
                );

                return (
                  <div key={lvl} style={{ background:snap.isChoiceValid?"#020712":"rgba(220,38,38,0.06)",
                    border:`1px solid ${snap.isChoiceValid?"#1e293b":"#ef4444"}`,borderRadius:"8px",padding:"10px" }}>

                    <div style={{ display:"flex",flexWrap:"wrap",gap:"6px",alignItems:"center",marginBottom:"8px" }}>
                      <span style={{ background:"#1e293b",color:"#94a3b8",padding:"2px 8px",fontSize:"0.68rem",fontWeight:"bold",borderRadius:"4px",flexShrink:0 }}>
                        Lvl {lvl}
                      </span>
                      <span style={{ fontSize:"0.62rem",color:"#475569" }}>
                        BAB {fmtMod(snap.bab)} · HP {snap.totalHP}{snap.activeClass?` · ${snap.activeClass.name} ${snap.classLevel}`:""}
                      </span>
                    </div>

                    <div style={{ display:"flex",flexDirection:"column",gap:"6px" }}>

                      {/* Class */}
                      <div>
                        {label("CLASS")}
                        {InlinePicker({
                          id:`class-${lvl}`,value:plan.classId||null,
                          onChange:v=>handleLevelPlanChange(lvl,"classId",v),
                          placeholder:"-- Select a class --",showNone:false,searchable:true,
                          options:CLASSES.map(c=>{
                            const chk = lvl===1 ? (c.prestige ? { ok:false, unmet:["Prestige classes start at 2nd level or later"] } : classEligibility(c, ch, null)) : classEligibility(c, ch, prevState);
                            const bab=c.babType==="full"?"Full":c.babType==="threequarters"?"¾":"½";
                            const group=c.type==="Core"?0:chk.ok?1:2;
                            return{id:c.id,name:`${c.icon} ${c.name}`,badge:c.type,color:c.color,prereq:c.descPrereq||null,
                              desc:`d${c.hitDie} hit die · ${bab} BAB · Def +${c.defenses.ref}R/+${c.defenses.fort}F/+${c.defenses.will}W${c.prestige?"":` · ${c.trainedSkills} trained skills`} · ${c.forcePoints} + ½ level Force Points${c.forceSensitive?" · Force-sensitive":""}`,
                              locked:!chk.ok,lockReason:chk.unmet?.join("; ")||null,group};
                          })
                        })}
                      </div>

                      {/* Starting feats */}
                      {snap.activeClass && snap.classLevel===1 && lvl===1 && (
                        <div style={{ background:"rgba(74,222,128,0.04)",border:"1px solid #14532d",borderRadius:"6px",padding:"8px 10px" }}>
                          <div style={{ fontSize:"0.64rem",color:"#4ade80",fontWeight:"bold",marginBottom:"6px" }}>
                            🎁 Starting feats — {snap.activeClass.name}
                          </div>
                          <div style={{ fontSize:"0.7rem",color:"#cbd5e1" }}>{snap.activeClass.startingFeats.join(", ") || "None"}</div>
                          {snap.activeClass.forceSensitive&&<div style={{ fontSize:"0.63rem",color:"#a78bfa",marginTop:"5px" }}>⚡ Force Sensitivity lets you use the Force and take Force Training for powers.</div>}
                        </div>
                      )}
                      {snap.activeClass && slots.multiclassOptions && (
                        <div>
                          {label("MULTICLASS STARTING FEAT", `one ${snap.activeClass.name} starting feat`)}
                          {InlinePicker({
                            id:`startfeat-${lvl}`, value:plan.startingFeat||null,
                            onChange:v=>handleLevelPlanChange(lvl,"startingFeat",v),
                            placeholder:"-- Choose one starting feat --", showNone:true, searchable:false,
                            options: snap.activeClass.startingFeats.map(f=>({ id:f, name:f, desc:featById(f)?.text||null,
                              locked: !slots.multiclassOptions.includes(f) && f!==plan.startingFeat, lockReason:"You already have this feat" })),
                          })}
                        </div>
                      )}

                      {/* Skill slot gain notification */}
                      {newSlots > 0 && (
                        <div style={{ background:"rgba(96,165,250,0.05)",border:"1px solid #1d4ed8",borderRadius:"6px",padding:"6px 10px" }}>
                          <div style={{ fontSize:"0.64rem",color:"#60a5fa",fontWeight:"bold" }}>
                            📚 +{newSlots} Trained Skill{newSlots>1?"s":""}{lvl===1?" from your first class":" from Skill Training"}
                          </div>
                          <div style={{ fontSize:"0.62rem",color:"#334155",marginTop:"2px" }}>
                            Choose from the Trained Skills panel above. Total now: {slotsNow}
                          </div>
                        </div>
                      )}

                      {/* Talent */}
                      {slots.talentProviders.length>0 && (
                        <div>
                          {label("TALENT", slots.talentProviders.map(p=>p.replace(/ Talent Trees$/," trees")).join(" or "))}
                          {talentPicker()}
                        </div>
                      )}

                      {/* Class bonus feat */}
                      {slots.classFeat && (
                        <div>
                          {label("CLASS BONUS FEAT", `${slots.classFeat} bonus feat list`)}
                          {featPicker("bonusFeat", "class bonus feat", FEATS.filter(f=>f.bonusFeatFor.includes(slots.classFeat)))}
                        </div>
                      )}

                      {/* General feat */}
                      {slots.general && (
                        <div>
                          {label(`FEAT — General`, `character level ${lvl}`)}
                          {featPicker("generalFeat", "general feat", FEATS)}
                        </div>
                      )}

                      {/* Species bonus feat */}
                      {slots.species && (
                        <div>
                          {label(`FEAT — ${activeSpecies.name} bonus feat`)}
                          {featPicker("humanBonusFeat", "species bonus feat", FEATS)}
                        </div>
                      )}

                      {/* Force technique / secret */}
                      {slots.technique && (
                        <div>
                          {label("FORCE TECHNIQUE")}
                          {InlinePicker({
                            id:`technique-${lvl}`, value:plan.forceTechnique||null,
                            onChange:v=>handleLevelPlanChange(lvl,"forceTechnique",v),
                            placeholder:"-- Choose a Force technique --", showNone:true, searchable:true,
                            options: FORCE_TECHNIQUES.filter(t=>!without(before.techniques, plan.forceTechnique).includes(t.name)).map(t=>({ id:t.name, name:t.name, desc:t.text, badge:t.source, prereq: describePrereq(t.prereq), color:"#c4b5fd" })),
                          })}
                        </div>
                      )}
                      {slots.secret && (
                        <div style={{ background:"rgba(139,92,246,0.04)",border:"1px dashed #5b21b6",padding:"8px",borderRadius:"5px" }}>
                          {label("🌌 FORCE SECRET")}
                          {InlinePicker({
                            id:`secret-${lvl}`, value:plan.forceSecret||null,
                            onChange:v=>handleLevelPlanChange(lvl,"forceSecret",v),
                            placeholder:"-- Choose a Force secret --", showNone:true, searchable:true,
                            options: FORCE_SECRETS.filter(t=>!without(before.secrets, plan.forceSecret).includes(t.name)).map(t=>({ id:t.name, name:t.name, desc:t.text, badge:t.source, prereq: describePrereq(t.prereq), color:"#c4b5fd" })),
                          })}
                        </div>
                      )}
                      {slots.other.length>0 && (
                        <div style={{ fontSize:"0.63rem",color:"#94a3b8" }}>Also gained: {slots.other.join(", ")} (set up on the Foundry sheet)</div>
                      )}

                      {/* ASI */}
                      {snap.hasASI&&(
                        <div style={{ background:"rgba(74,222,128,0.04)",border:"1px solid #14532d",borderRadius:"5px",padding:"8px" }}>
                          <div style={{ fontSize:"0.66rem",color:"#4ade80",fontWeight:"bold",marginBottom:"6px" }}>💪 ABILITY SCORE INCREASE — two different abilities (+1 each)</div>
                          <div style={{ display:"flex",gap:"10px",flexWrap:"wrap" }}>
                            {["asi1","asi2"].map(slot=>(
                              <div key={slot} style={{ display:"flex",alignItems:"center",gap:"4px" }}>
                                <span style={{ fontSize:"0.62rem",color:"#475569" }}>+1:</span>
                                <select value={plan[slot]||""} onChange={e=>{const v=e.target.value||null;if(v&&v===plan[slot==="asi1"?"asi2":"asi1"])return;handleLevelPlanChange(lvl,slot,v);}}
                                  style={{ background:"#0f172a",color:"#4ade80",border:"1px solid #14532d",padding:"3px 5px",borderRadius:"4px",fontSize:"0.76rem" }}>
                                  <option value="">-- Ability --</option>
                                  {Object.keys(ch.abilityScores).filter(ab=>!(activeSpecies.droid&&ab==="con")).map(ab=>(
                                    <option key={ab} value={ab} disabled={ab===(slot==="asi1"?plan.asi2:plan.asi1)}>
                                      {ab.toUpperCase()} ({snap.snapshotScores[ab]}→{snap.snapshotScores[ab]+1})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {snap.manualChecks?.length>0&&(
                        <div style={{ color:"#fbbf24",fontSize:"0.64rem",padding:"4px 6px",background:"rgba(251,191,36,0.05)",borderRadius:"4px" }}>
                          Check with your GM: {snap.manualChecks.join("; ")}
                        </div>
                      )}
                      {!snap.isChoiceValid&&(
                        <div style={{ color:"#f87171",fontSize:"0.68rem",padding:"4px 6px",background:"rgba(239,68,68,0.05)",borderRadius:"4px" }}>
                          ⚠️ {snap.invalidReason}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>)}
        </>}

        {/* ══════════════════════════════════════════
            CHARACTER SHEET TAB
            ══════════════════════════════════════════ */}
        {activeTab === "character" && <>

          {/* Header card */}
          {panel(<>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:"10px" }}>
              <div>
                <div style={{ fontFamily:"monospace",fontSize:"1.2rem",fontWeight:"bold",color:"#fbbf24" }}>{ch.name||"Unnamed Hero"}</div>
                <div style={{ fontSize:"0.8rem",color:"#94a3b8",marginTop:"2px" }}>
                  {activeSpecies.icon} {activeSpecies.name} · {timelineSnapshots[timelineSnapshots.length-1]?.activeClass?.name||"No Class"} · Level {ch.level}
                </div>
              </div>
              {currentLevelMetrics&&(()=>{
                const snap=currentLevelMetrics;
                const d = derived;
                const ref = d.reflex, fort = d.fortitude, will = d.will, dt = d.damageThreshold;
                const refLabel = d.armor ? "Ref 🛡" : "Ref";
                const initiative = d.initiative;
                const speed = d.speed;
                return(
                  <div>
                    <div style={{ display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:"5px",marginBottom: equippedWeapons.length?"6px":0 }}>
                      {[["HP",resolvedHP===snap.totalHP?snap.totalHP:`${resolvedHP}/${snap.totalHP}`,hpPct>0.5?"#4ade80":hpPct>0.25?"#fbbf24":"#f87171"],["BAB",fmtMod(snap.bab),"#38bdf8"],
                        [refLabel,ref,"#4ade80"],["Fort",fort,"#fb923c"],["Will",will,"#a78bfa"],
                        ["Init",fmtMod(initiative),"#e879f9"],["DT",dt,"#f59e0b"],
                        ["Spd",`${speed}sq`,"#34d399"],["Grapple",fmtMod(d.grapple),"#fbbf24"],
                        ["Perception",fmtMod(d.perception),"#93c5fd"],["Force Pts",maxFP,"#a78bfa"],["Second Wind",`+${d.secondWind}`,"#4ade80"]
                      ].map(([l,v,c])=>(
                        <div key={l} style={{ background:"#020712",padding:"5px 4px",borderRadius:"5px",textAlign:"center",border:"1px solid #1e293b" }}>
                          <div style={{ fontWeight:"bold",color:c,fontSize:"0.95rem" }}>{v}</div>
                          <div style={{ fontSize:"0.55rem",color:"#475569" }}>{l}</div>
                        </div>
                      ))}
                    </div>
                    {d.load.heavy && (
                      <div style={{ fontSize:"0.65rem",color:"#fbbf24",margin:"6px 0" }}>
                        {d.load.overloaded ? "Too heavy to move" : d.load.strained ? "Straining under the load: speed 1, no Dexterity bonus to Reflex" : "Heavy load"}: carrying {d.load.weight} kg, heavy from {Math.round(d.load.heavyAt*10)/10} kg. −10 on Acrobatics, Climb, Endurance, Initiative, Jump, Stealth and Swim.
                      </div>
                    )}
                    {equippedWeapons.map(({item,weapon})=>{
                      const ws = calcWeaponStats(weapon);
                      return ws ? (
                        <div key={item.id} style={{ display:"flex",gap:"10px",alignItems:"center",padding:"5px 10px",
                          background:"rgba(251,191,36,0.05)",border:"1px solid #92400e",borderRadius:"6px",flexWrap:"wrap" }}>
                          <span style={{ fontSize:"0.7rem",color:"#fbbf24",fontWeight:"bold" }}>⚔️ {weapon.name}</span>
                          <span style={{ fontSize:"0.75rem",color:"#4ade80",fontWeight:"bold" }}>Atk {ws.atk}</span>
                          <span style={{ fontSize:"0.75rem",color:"#fbbf24",fontWeight:"bold" }}>Dmg {ws.dmg}</span>
                          <span style={{ fontSize:"0.65rem",color:"#60a5fa" }}>{weapon.range ? "Ranged" : "Melee"}</span>
                          {weapon.stun && <span style={{ fontSize:"0.62rem",color:"#a78bfa" }}>Stun</span>}
                          {!ws.hasPro && <span style={{ fontSize:"0.62rem",color:"#f87171" }}>−5 no prof</span>}
                        </div>
                      ) : null;
                    })}
                  </div>
                );
              })()}
            </div>
          </>)}

          {/* Destiny summary — only shown if one is selected */}
          {ch.destiny&&(()=>{
            const d=DESTINIES_COMPENDIUM.find(x=>x.id===ch.destiny);
            if(!d) return null;
            return panel(<>
              <div style={{ display:"flex",alignItems:"center",gap:"8px",marginBottom:"6px" }}>
                <span style={{ fontSize:"1.4rem",lineHeight:1 }}>{d.icon}</span>
                <div>
                  <div style={{ fontSize:"0.8rem",fontWeight:"bold",color:d.color }}>{d.name}</div>
                  <div style={{ fontSize:"0.6rem",color:"#64748b",marginTop:"1px" }}>Destiny</div>
                </div>
              </div>
              <div style={{ fontSize:"0.63rem",color:"#94a3b8",lineHeight:1.5 }}>
                {[
                  { label:"Bonus:", text:d.bonus, color:"#4ade80" },
                  { label:"Penalty:", text:d.penalty, color:"#f87171" },
                  { label:"Fulfilled:", text:d.fulfilled, color:"#fbbf24" },
                ].filter(row=>row.text).map(row=>(
                  <div key={row.label} style={{ display:"flex",gap:"5px",marginBottom:"2px" }}>
                    <span style={{ color:row.color,fontWeight:"bold",minWidth:"54px",flexShrink:0 }}>{row.label}</span>
                    <span>{row.text}</span>
                  </div>
                ))}
              </div>
            </>);
          })()}

          {/* Ability scores — read-only final values */}
          {panel(<>
            {secLabel("Ability Scores")}
            <div style={{ display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:"6px" }}>
              {Object.entries(currentLevelMetrics?.snapshotScores||ch.abilityScores).map(([ab,val])=>{
                const mod=val===null?0:Math.floor((val-10)/2);
                if(val===null) val="—";
                return(
                  <div key={ab} style={{ background:"#020712",padding:"8px 6px",borderRadius:"6px",textAlign:"center",border:"1px solid #1e293b" }}>
                    <div style={{ fontSize:"0.58rem",color:"#475569",textTransform:"uppercase",letterSpacing:"1px" }}>{AB_NAMES[ab]}</div>
                    <div style={{ fontFamily:"monospace",fontSize:"1.2rem",fontWeight:"bold",color:"#fbbf24",lineHeight:1,marginTop:"2px" }}>{val}</div>
                    <div style={{ fontFamily:"monospace",fontSize:"0.8rem",fontWeight:"bold",
                      color:mod>0?"#4ade80":mod<0?"#f87171":"#94a3b8",marginTop:"2px" }}>{fmtMod(mod)}</div>
                  </div>
                );
              })}
            </div>
          </>)}

          {/* All feats */}
          {panel(<>
            {secLabel(`Feats (${sheetFeats.length})`)}
            {sheetFeats.length===0?<div style={{ fontSize:"0.75rem",color:"#334155",fontStyle:"italic" }}>No feats yet — select a class in the Level Plan.</div>:
            <div style={{ display:"flex",flexDirection:"column",gap:"5px" }}>
              {sheetFeats.map(({level,feat},idx)=>(
                <div key={idx} style={{ display:"flex",gap:"6px",alignItems:"flex-start",padding:"5px 8px",background:"#020712",borderRadius:"5px",border:"1px solid #1e293b" }}>
                  {lvlBadge(level,"#fbbf24")}
                  <div>
                    <div style={{ fontSize:"0.76rem",fontWeight:"bold",color:"#e2e8f0" }}>{feat.name}</div>
                    {feat.desc&&<div style={{ fontSize:"0.63rem",color:"#475569",marginTop:"1px" }}>{feat.desc}</div>}
                  </div>
                </div>
              ))}
            </div>}
          </>)}

          {/* All talents */}
          {panel(<>
            {secLabel(`Talents (${sheetTalents.length})`)}
            {sheetTalents.length===0?<div style={{ fontSize:"0.75rem",color:"#334155",fontStyle:"italic" }}>No talents yet — select a class and talent in the Level Plan.</div>:
            <div style={{ display:"flex",flexDirection:"column",gap:"5px" }}>
              {sheetTalents.map(({level,talent},idx)=>(
                <div key={idx} style={{ display:"flex",gap:"6px",alignItems:"flex-start",padding:"5px 8px",background:"#020712",borderRadius:"5px",border:"1px solid #1e293b" }}>
                  {lvlBadge(level,"#60a5fa")}
                  <div>
                    <div style={{ fontSize:"0.76rem",fontWeight:"bold",color:"#e2e8f0" }}>{talent.name}</div>
                    <div style={{ fontSize:"0.62rem",color:"#60a5fa",marginTop:"1px" }}>{talent.tree}</div>
                    {talent.desc&&<div style={{ fontSize:"0.63rem",color:"#475569",marginTop:"1px" }}>{talent.desc}</div>}
                  </div>
                </div>
              ))}
            </div>}
          </>)}

          {/* All skills */}
          {panel(<>
            {secLabel(`Skills (${effectiveTrainedSkills.size} trained / ${SKILLS.length} total)`)}
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"2px" }}>
              {[...SKILLS].sort((a,b)=>{
                const aT=effectiveTrainedSkills.has(a.name);
                const bT=effectiveTrainedSkills.has(b.name);
                return bT-aT || a.name.localeCompare(b.name);
              }).map(skill=>{
                const abilMod=currentLevelMetrics?.snapshotMods[skill.ability]??Math.floor((ch.abilityScores[skill.ability]-10)/2);
                const trained=effectiveTrainedSkills.has(skill.name);
                const isTraitSkill=trained&&!trainedNow.includes(skill.name);
                const isClass=availableClassSkills.has(skill.name);
                const total=derived?.skills.find(x=>x.name===skill.name)?.total ?? 0;
                return(
                  <div key={skill.name} style={{ display:"flex",justifyContent:"space-between",alignItems:"center",
                    padding:"3px 6px",borderRadius:"4px",
                    background:trained?(isTraitSkill?"rgba(96,165,250,0.07)":"rgba(251,191,36,0.07)"):"transparent",
                    border:`1px solid ${trained?(isTraitSkill?"rgba(96,165,250,0.25)":"rgba(251,191,36,0.2)"):"#0f172a"}` }}>
                    <span style={{ fontSize:"0.62rem",color:trained?(isTraitSkill?"#93c5fd":"#fbbf24"):isClass?"#94a3b8":"#334155",
                      fontWeight:trained?"bold":"normal",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",
                      maxWidth:"calc(100% - 36px)" }} title={isTraitSkill?`${skill.name} (Trait)`:skill.name}>
                      {skill.name}{isTraitSkill?" ✦":""}
                    </span>
                    <span style={{ fontFamily:"monospace",fontSize:"0.72rem",fontWeight:"bold",
                      color:trained?"#4ade80":abilMod>0?"#94a3b8":"#475569",flexShrink:0,marginLeft:"2px" }}>
                      {fmtMod(total)}
                    </span>
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop:"6px",display:"flex",gap:"10px",fontSize:"0.58rem",color:"#334155" }}>
              <span style={{ color:"#fbbf24" }}>■</span><span>Trained (+5)</span>
              <span style={{ color:"#94a3b8" }}>■</span><span>Class skill (untrained)</span>
            </div>
          </>)}

          {/* Force suite */}
          {panel(<>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
              {secLabel("🌌 Force Power Suite","#a78bfa")}
              <button onClick={()=>setShowPowerPicker(p=>!p)}
                style={{ fontSize:"0.68rem",padding:"3px 10px",background:showPowerPicker?"#5b21b6":"#1e293b",
                  color:showPowerPicker?"#c4b5fd":"#64748b",border:"1px solid #334155",borderRadius:"5px",cursor:"pointer",fontWeight:"bold" }}>
                {showPowerPicker?"▲ Close":"+ Add"}
              </button>
            </div>
            {(()=>{
              const snap=currentLevelMetrics;
              if(!snap||!derived)return null;
              const utf=derived.skills.find(x=>x.name==="Use the Force");
              const maxSlots=snap.forcePowerSlots||0;
              const usedSlots=ch.forcePowers.length;
              return(
                <div style={{ display:"flex",gap:"5px",marginBottom:"8px",flexWrap:"wrap" }}>
                  <div style={{ background:"rgba(124,58,237,0.08)",border:"1px solid #4c1d95",borderRadius:"5px",padding:"4px 10px",display:"flex",gap:"8px",alignItems:"center",flexShrink:0 }}>
                    <span style={{ fontSize:"0.6rem",color:"#7c3aed",fontWeight:"bold",textTransform:"uppercase",letterSpacing:"1px" }}>UtF</span>
                    <span style={{ fontFamily:"monospace",fontSize:"0.88rem",fontWeight:"bold",color:"#c4b5fd" }}>{fmtMod(utf.total)}</span>
                    <span style={{ fontSize:"0.6rem",color:"#475569" }}>Take 10: {10+utf.total}</span>
                    {!utf.trained&&<span style={{ fontSize:"0.58rem",color:"#f87171" }}>⚠️ untrained</span>}
                  </div>
                  <div style={{ background:"rgba(74,222,128,0.06)",border:`1px solid ${usedSlots>maxSlots?"#7f1d1d":"#166534"}`,borderRadius:"5px",padding:"4px 10px",display:"flex",gap:"4px",alignItems:"center",flexShrink:0 }}>
                    <span style={{ fontFamily:"monospace",fontSize:"0.88rem",fontWeight:"bold",color:usedSlots>maxSlots?"#f87171":"#4ade80" }}>{usedSlots}/{maxSlots}</span>
                    <span style={{ fontSize:"0.6rem",color:"#475569" }}>powers (Force Training: 1 + Wis modifier each)</span>
                  </div>
                </div>
              );
            })()}
            <div style={{ display:"flex",flexDirection:"column",gap:"5px",marginBottom:showPowerPicker?"10px":0 }}>
              {ch.forcePowers.map((pId,idx)=>{
                const meta=FORCE_POWERS_BY_NAME.get(pId);if(!meta)return null;
                const isDark=meta.descriptors?.some(t=>/Dark Side/.test(t));
                return(
                  <div key={`${pId}-${idx}`} style={{ background:"#020712",borderRadius:"6px",border:`1px solid ${isDark?"#7f1d1d":"#1e293b"}`,padding:"6px 10px" }}>
                    <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                      <div>
                        <div style={{ fontSize:"0.78rem",fontWeight:"bold",color:isDark?"#fca5a5":"#e2e8f0" }}>{meta.name}</div>
                        <div style={{ fontSize:"0.58rem",color:"#475569",marginTop:"1px" }}>{[...(meta.descriptors||[]), meta.source].filter(Boolean).join(" · ")}</div>
                      </div>
                      <button onClick={()=>setCh(p=>({...p,forcePowers:p.forcePowers.filter((_,k)=>k!==idx)}))}
                        style={{ background:"none",border:"none",color:"#475569",cursor:"pointer",fontSize:"1rem",flexShrink:0 }}>✕</button>
                    </div>
                    {meta.text&&<div style={{ fontSize:"0.62rem",color:"#94a3b8",lineHeight:1.4,marginTop:"3px" }}>{meta.text}</div>}
                  </div>
                );
              })}
              {ch.forcePowers.length===0&&<div style={{ fontSize:"0.75rem",color:"#334155",fontStyle:"italic" }}>No Force powers. Take the Force Training feat, then use + Add.</div>}
            </div>
            {showPowerPicker&&(
              <div style={{ borderTop:"1px solid #1e293b",paddingTop:"8px" }}>
                <input placeholder="Filter powers..." value={powerSearchFilter} onChange={e=>setPowerSearchFilter(e.target.value)}
                  style={{ width:"100%",background:"#020712",color:"#fff",border:"1px solid #334155",padding:"5px 8px",borderRadius:"5px",fontSize:"0.78rem",marginBottom:"6px",boxSizing:"border-box" }}/>
                <div style={{ fontSize:"0.6rem",color:"#475569",marginBottom:"4px" }}>A power can be taken more than once; each copy is one use.</div>
                <div style={{ display:"flex",flexDirection:"column",gap:"3px",maxHeight:"220px",overflowY:"auto" }}>
                  {FORCE_POWERS.filter(p=>powerSearchFilter===""||p.name.toLowerCase().includes(powerSearchFilter.toLowerCase())||p.descriptors?.some(t=>t.toLowerCase().includes(powerSearchFilter.toLowerCase()))).map(p=>{
                    const isDark=p.descriptors?.some(t=>/Dark Side/.test(t));
                    const owned=ch.forcePowers.filter(x=>x===p.name).length;
                    return(
                      <button key={p.id} onClick={()=>setCh(prev=>({...prev,forcePowers:[...prev.forcePowers,p.name]}))}
                        style={{ display:"flex",justifyContent:"space-between",alignItems:"center",textAlign:"left",
                          padding:"5px 8px",background:isDark?"rgba(127,29,29,0.2)":"rgba(91,33,182,0.1)",
                          border:`1px solid ${isDark?"#7f1d1d":"#4c1d95"}`,borderRadius:"4px",cursor:"pointer",width:"100%" }}>
                        <div>
                          <div style={{ fontSize:"0.76rem",fontWeight:"bold",color:isDark?"#fca5a5":"#c4b5fd" }}>{p.name}{owned?` ×${owned}`:""}</div>
                          <div style={{ fontSize:"0.58rem",color:"#475569" }}>{[...(p.descriptors||[]), p.source].filter(Boolean).join(" · ")}</div>
                        </div>
                        <span style={{ color:"#4ade80",fontSize:"1rem" }}>+</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>)}

          {/* ── CREDITS & EQUIPMENT ── */}
          {panel(<>
            {/* Credits */}
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"10px",flexWrap:"wrap",gap:"6px" }}>
              {secLabel("💰 Credits")}
              <div style={{ display:"flex",alignItems:"center",gap:"8px" }}>
                <button onClick={()=>setCh(p=>({...p,credits:Math.max(0,p.credits-1)}))}
                  style={{ width:"26px",height:"26px",borderRadius:"5px",background:"#1e293b",border:"1px solid #334155",color:"#e2e8f0",fontSize:"1rem",cursor:"pointer" }}>−</button>
                <input type="number" value={ch.credits}
                  onChange={e=>setCh(p=>({...p,credits:Math.max(0,parseInt(e.target.value)||0)}))}
                  style={{ width:"90px",background:"#020712",color:"#fbbf24",border:"1px solid #92400e",borderRadius:"5px",
                    padding:"4px 8px",fontSize:"0.9rem",fontWeight:"bold",textAlign:"right",fontFamily:"monospace" }}/>
                <button onClick={()=>setCh(p=>({...p,credits:p.credits+1}))}
                  style={{ width:"26px",height:"26px",borderRadius:"5px",background:"#1e293b",border:"1px solid #334155",color:"#e2e8f0",fontSize:"1rem",cursor:"pointer" }}>+</button>
                <span style={{ fontSize:"0.68rem",color:"#475569" }}>cr</span>
              </div>
            </div>
            {(()=>{
              const firstClassId = ch.levelPlan[1]?.classId;
              const hint = CLASS_STARTING_CREDITS[firstClassId];
              return hint ? (
                <div style={{ fontSize:"0.62rem",color:"#475569",marginBottom:"12px",display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                  <span>Starting credits: {hint.formula} (avg {hint.avg.toLocaleString()} cr)</span>
                  <button onClick={()=>setCh(p=>({...p,credits:hint.avg}))}
                    style={{ fontSize:"0.65rem",padding:"2px 8px",background:"#1e293b",color:"#94a3b8",border:"1px solid #334155",borderRadius:"4px",cursor:"pointer" }}>
                    Use avg
                  </button>
                </div>
              ) : null;
            })()}

            {/* ── WEAPONS inventory ── */}
            <div style={{ marginBottom:"12px" }}>
              {secLabel("⚔️ Weapons","#fbbf24")}
              {ch.weapons.length === 0
                ? <div style={{ fontSize:"0.72rem",color:"#334155",fontStyle:"italic",marginBottom:"6px" }}>No weapons. Use the browser below.</div>
                : <div style={{ display:"flex",flexDirection:"column",gap:"5px",marginBottom:"6px" }}>
                    {ch.weapons.map((item,idx)=>{
                      const weapon = WEAPONS_COMPENDIUM.find(w=>w.id===item.id);
                      const ws = weapon ? calcWeaponStats(weapon) : null;
                      return (
                        <div key={idx} style={{ padding:"8px 10px",background:"#020712",borderRadius:"6px",
                          border:`1px solid ${item.equipped?"#92400e":"#1e293b"}` }}>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"6px",marginBottom:"4px" }}>
                            <span style={{ fontSize:"0.8rem",fontWeight:"bold",color:"#e2e8f0" }}>{item.name}</span>
                            <div style={{ display:"flex",gap:"4px",alignItems:"center",flexShrink:0 }}>
                              {item.given
                                ? <span style={{ fontSize:"0.6rem",color:"#4ade80",background:"rgba(74,222,128,0.1)",border:"1px solid #14532d",borderRadius:"3px",padding:"1px 5px" }}>Given</span>
                                : <span style={{ fontSize:"0.6rem",color:"#fbbf24",background:"rgba(251,191,36,0.08)",border:"1px solid #92400e",borderRadius:"3px",padding:"1px 5px" }}>{(item.cost||0).toLocaleString()} cr</span>
                              }
                              <button onClick={()=>setCh(p=>({...p,weapons:p.weapons.map((it,i)=>i===idx?{...it,equipped:!it.equipped}:it)}))}
                                style={{ fontSize:"0.62rem",padding:"2px 7px",borderRadius:"3px",cursor:"pointer",border:"1px solid",
                                  background:item.equipped?"rgba(251,191,36,0.15)":"rgba(255,255,255,0.04)",
                                  borderColor:item.equipped?"#92400e":"#334155",
                                  color:item.equipped?"#fbbf24":"#64748b" }}>
                                {item.equipped?"✓ Readied":"Ready"}
                              </button>
                              <button onClick={()=>setCh(p=>({...p,
                                weapons:p.weapons.filter((_,i)=>i!==idx),
                                credits:!item.given?p.credits+(item.cost||0):p.credits
                              }))} style={{ background:"none",border:"none",color:"#475569",cursor:"pointer",fontSize:"0.85rem",padding:"0" }}>✕</button>
                            </div>
                          </div>
                          {ws && (
                            <div style={{ display:"flex",gap:"10px",flexWrap:"wrap" }}>
                              <span style={{ fontSize:"0.72rem",color:"#4ade80",fontWeight:"bold" }}>Atk {ws.atk}</span>
                              <span style={{ fontSize:"0.72rem",color:"#fbbf24",fontWeight:"bold" }}>Dmg {ws.dmg}</span>
                              {weapon && <span style={{ fontSize:"0.65rem",color:"#60a5fa" }}>{weapon.range?"Ranged":"Melee"}</span>}
                              {weapon?.stun && <span style={{ fontSize:"0.62rem",color:"#a78bfa" }}>Stun</span>}
                              {!ws.hasPro && <span style={{ fontSize:"0.62rem",color:"#f87171" }}>−5 no prof</span>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
              }
            </div>

            {/* ── ARMOR inventory ── */}
            <div style={{ marginBottom:"12px" }}>
              {secLabel("🛡 Armor","#fb923c")}
              {ch.armor.length === 0
                ? <div style={{ fontSize:"0.72rem",color:"#334155",fontStyle:"italic",marginBottom:"6px" }}>No armor. Use the browser below.</div>
                : <div style={{ display:"flex",flexDirection:"column",gap:"5px",marginBottom:"6px" }}>
                    {ch.armor.map((item,idx)=>{
                      const armorData = ARMOR_COMPENDIUM.find(a=>a.id===item.id);
                      const aStats = armorData ? calcArmorDefenses(armorData) : null;
                      return (
                        <div key={idx} style={{ padding:"8px 10px",background:"#020712",borderRadius:"6px",
                          border:`1px solid ${item.equipped?"#c2410c":"#1e293b"}` }}>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"6px",marginBottom:"4px" }}>
                            <span style={{ fontSize:"0.8rem",fontWeight:"bold",color:"#e2e8f0" }}>{item.name}
                              {item.equipped && <span style={{ fontSize:"0.62rem",color:"#fb923c",marginLeft:"6px" }}>🛡 Worn</span>}
                            </span>
                            <div style={{ display:"flex",gap:"4px",alignItems:"center",flexShrink:0 }}>
                              {item.given
                                ? <span style={{ fontSize:"0.6rem",color:"#4ade80",background:"rgba(74,222,128,0.1)",border:"1px solid #14532d",borderRadius:"3px",padding:"1px 5px" }}>Given</span>
                                : <span style={{ fontSize:"0.6rem",color:"#fbbf24",background:"rgba(251,191,36,0.08)",border:"1px solid #92400e",borderRadius:"3px",padding:"1px 5px" }}>{(item.cost||0).toLocaleString()} cr</span>
                              }
                              <button onClick={()=>setCh(p=>({...p,armor:p.armor.map((it,i)=>({...it,equipped:i===idx?!it.equipped:false}))}))}
                                style={{ fontSize:"0.62rem",padding:"2px 7px",borderRadius:"3px",cursor:"pointer",border:"1px solid",
                                  background:item.equipped?"rgba(251,146,60,0.15)":"rgba(255,255,255,0.04)",
                                  borderColor:item.equipped?"#c2410c":"#334155",
                                  color:item.equipped?"#fb923c":"#64748b" }}>
                                {item.equipped?"Unequip":"Equip"}
                              </button>
                              <button onClick={()=>setCh(p=>({...p,
                                armor:p.armor.filter((_,i)=>i!==idx),
                                credits:!item.given?p.credits+(item.cost||0):p.credits
                              }))} style={{ background:"none",border:"none",color:"#475569",cursor:"pointer",fontSize:"0.85rem",padding:"0" }}>✕</button>
                            </div>
                          </div>
                          {aStats && armorData && (
                            <div style={{ display:"flex",gap:"10px",flexWrap:"wrap" }}>
                              <span style={{ fontSize:"0.72rem",color:"#4ade80",fontWeight:"bold" }}>Ref {aStats.effectiveRef}</span>
                              {armorData.fortBonus>0 && <span style={{ fontSize:"0.72rem",color:"#fb923c",fontWeight:"bold" }}>Fort +{armorData.fortBonus}</span>}
                              <span style={{ fontSize:"0.65rem",color:"#64748b" }}>MaxDEX +{armorData.maxDex}</span>
                              {armorData.acp<0 && <span style={{ fontSize:"0.65rem",color:"#f87171" }}>ACP {armorData.acp}</span>}
                              {!item.equipped && aStats.armoredRef>=aStats.unarmoredRef
                                && <span style={{ fontSize:"0.62rem",color:"#4ade80" }}>↑ Better than unarmored</span>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
              }
            </div>

            {/* ── GEAR inventory ── */}
            <div style={{ marginBottom:"12px" }}>
              {secLabel("🎒 Gear","#94a3b8")}
              {ch.gear.length === 0
                ? <div style={{ fontSize:"0.72rem",color:"#334155",fontStyle:"italic",marginBottom:"6px" }}>No gear. Use the browser below.</div>
                : <div style={{ display:"flex",flexDirection:"column",gap:"5px",marginBottom:"6px" }}>
                    {ch.gear.map((item,idx)=>{
                      const gData = GENERAL_GEAR_COMPENDIUM.find(g=>g.id===item.id);
                      return (
                        <div key={idx} style={{ padding:"7px 10px",background:"#020712",borderRadius:"6px",
                          border:`1px solid ${item.equipped?"#166534":"#1e293b"}` }}>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"6px",marginBottom: gData?.effect?"3px":0 }}>
                            <div>
                              <span style={{ fontSize:"0.78rem",fontWeight:"bold",color:"#e2e8f0" }}>{item.name}</span>
                              {item.equipped && <span style={{ fontSize:"0.6rem",color:"#4ade80",marginLeft:"6px" }}>✓ In use</span>}
                            </div>
                            <div style={{ display:"flex",gap:"4px",alignItems:"center",flexShrink:0 }}>
                              {item.given
                                ? <span style={{ fontSize:"0.6rem",color:"#4ade80",background:"rgba(74,222,128,0.1)",border:"1px solid #14532d",borderRadius:"3px",padding:"1px 5px" }}>Given</span>
                                : <span style={{ fontSize:"0.6rem",color:"#fbbf24",background:"rgba(251,191,36,0.08)",border:"1px solid #92400e",borderRadius:"3px",padding:"1px 5px" }}>{(item.cost||0).toLocaleString()} cr</span>
                              }
                              <button onClick={()=>setCh(p=>({...p,gear:p.gear.map((it,i)=>i===idx?{...it,equipped:!it.equipped}:it)}))}
                                style={{ fontSize:"0.62rem",padding:"2px 7px",borderRadius:"3px",cursor:"pointer",border:"1px solid",
                                  background:item.equipped?"rgba(74,222,128,0.1)":"rgba(255,255,255,0.04)",
                                  borderColor:item.equipped?"#166534":"#334155",
                                  color:item.equipped?"#4ade80":"#64748b" }}>
                                {item.equipped?"In Use":"Use"}
                              </button>
                              <button onClick={()=>setCh(p=>({...p,
                                gear:p.gear.filter((_,i)=>i!==idx),
                                credits:!item.given?p.credits+(item.cost||0):p.credits
                              }))} style={{ background:"none",border:"none",color:"#475569",cursor:"pointer",fontSize:"0.85rem",padding:"0" }}>✕</button>
                            </div>
                          </div>
                          {gData?.effect && <div style={{ fontSize:"0.65rem",color:"#60a5fa" }}>{gData.effect}</div>}
                        </div>
                      );
                    })}
                  </div>
              }
            </div>

            {/* Three separate browser buttons */}
            <div style={{ display:"flex",gap:"6px",marginBottom:"6px" }}>
              <button onClick={()=>{setShowWeaponBrowser(p=>!p);setShowArmorBrowser(false);setShowGearBrowser(false);}}
                style={{ flex:1,padding:"7px",background:showWeaponBrowser?"#1e3a5f":"#0f172a",
                  color:showWeaponBrowser?"#38bdf8":"#64748b",border:"1px solid #334155",borderRadius:"6px",
                  cursor:"pointer",fontSize:"0.72rem",fontWeight:"bold" }}>
                {showWeaponBrowser?"▲ Weapons":"🔫 Weapons"}
              </button>
              <button onClick={()=>{setShowArmorBrowser(p=>!p);setShowWeaponBrowser(false);setShowGearBrowser(false);}}
                style={{ flex:1,padding:"7px",background:showArmorBrowser?"#1e3a5f":"#0f172a",
                  color:showArmorBrowser?"#fb923c":"#64748b",border:"1px solid #334155",borderRadius:"6px",
                  cursor:"pointer",fontSize:"0.72rem",fontWeight:"bold" }}>
                {showArmorBrowser?"▲ Armor":"🛡 Armor"}
              </button>
              <button onClick={()=>{setShowGearBrowser(p=>!p);setShowWeaponBrowser(false);setShowArmorBrowser(false);}}
                style={{ flex:1,padding:"7px",background:showGearBrowser?"#1e3a5f":"#0f172a",
                  color:showGearBrowser?"#4ade80":"#64748b",border:"1px solid #334155",borderRadius:"6px",
                  cursor:"pointer",fontSize:"0.72rem",fontWeight:"bold" }}>
                {showGearBrowser?"▲ Gear":"🎒 Gear"}
              </button>
            </div>

            {/* ── WEAPON BROWSER ── */}
            {showWeaponBrowser && (() => {
              const WEAPON_CATS = ["All", ...new Set(WEAPONS_COMPENDIUM.map(w=>w.cat).filter(Boolean))];
              const hasProficiency = (profId) => timelineSnapshots[timelineSnapshots.length-1]?.feats?.includes(profId) ?? false;
              const sortFn = (arr) => {
                if (equipSort==="name") return [...arr].sort((a,b)=>a.name.localeCompare(b.name));
                if (equipSort==="price_asc") return [...arr].sort((a,b)=>a.cost-b.cost);
                if (equipSort==="price_desc") return [...arr].sort((a,b)=>b.cost-a.cost);
                return arr;
              };
              const filtered = sortFn(WEAPONS_COMPENDIUM.filter(w =>
                (weaponFilter==="All" || w.cat===weaponFilter) &&
                (weaponSearch==="" || w.name.toLowerCase().includes(weaponSearch.toLowerCase()))
              ));
              const addWeapon = (w, given) => {
                if (!given && ch.credits < w.cost) return;
                setCh(p => ({ ...p, credits: given ? p.credits : p.credits - w.cost,
                  weapons: [...p.weapons, { id:w.id, name:w.name, cost:w.cost, given, equipped:false }] }));
              };
              return (
                <div style={{ marginTop:"6px" }}>
                  <input placeholder="Search weapons..." value={weaponSearch} onChange={e=>setWeaponSearch(e.target.value)}
                    style={{ width:"100%",background:"#020712",color:"#fff",border:"1px solid #334155",padding:"5px 8px",
                      borderRadius:"5px",fontSize:"0.78rem",marginBottom:"6px",boxSizing:"border-box" }}/>
                  <div style={{ display:"flex",gap:"3px",marginBottom:"6px" }}>
                    {[["default","Default"],["name","A→Z"],["price_asc","💰↑"],["price_desc","💰↓"]].map(([v,label])=>(
                      <button key={v} onClick={()=>setEquipSort(v)}
                        style={{ padding:"3px 8px",borderRadius:"10px",fontSize:"0.6rem",fontWeight:"bold",cursor:"pointer",border:"1px solid",
                          background:equipSort===v?"rgba(56,189,248,0.15)":"transparent",
                          borderColor:equipSort===v?"#38bdf8":"#334155",
                          color:equipSort===v?"#38bdf8":"#475569" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div style={{ display:"flex",gap:"3px",flexWrap:"wrap",marginBottom:"8px" }}>
                    {WEAPON_CATS.map(cat=>(
                      <button key={cat} onClick={()=>setWeaponFilter(cat)}
                        style={{ padding:"3px 7px",borderRadius:"12px",fontSize:"0.62rem",fontWeight:"bold",cursor:"pointer",border:"1px solid",
                          background:weaponFilter===cat?"rgba(56,189,248,0.15)":"transparent",
                          borderColor:weaponFilter===cat?"#38bdf8":"#334155",
                          color:weaponFilter===cat?"#38bdf8":"#475569" }}>
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div style={{ display:"flex",flexDirection:"column",gap:"6px",maxHeight:"420px",overflowY:"auto" }}>
                    {filtered.map(w => {
                      const hasPro = hasProficiency(w.prof);
                      const canAfford = ch.credits >= w.cost;
                      const wStats = calcWeaponStats(w);
                      return (
                        <div key={w.id} style={{ background:"#020712",border:`1px solid ${hasPro?"#1e3a5f":"#1e293b"}`,borderRadius:"8px",padding:"10px" }}>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"6px",marginBottom:"4px" }}>
                            <div>
                              <span style={{ fontSize:"0.8rem",fontWeight:"bold",color:hasPro?"#e2e8f0":"#94a3b8" }}>{w.name}</span>
                              {!hasPro && <span style={{ fontSize:"0.6rem",color:"#f87171",marginLeft:"5px" }}>🔒 Need {w.prof}</span>}
                            </div>
                            <span style={{ fontSize:"0.62rem",color:"#475569",flexShrink:0,background:"#1e293b",padding:"1px 6px",borderRadius:"3px" }}>{w.cat}</span>
                          </div>
                          <div style={{ display:"flex",gap:"8px",flexWrap:"wrap",marginBottom:"3px" }}>
                            <span style={{ fontSize:"0.7rem",color:"#475569" }}>{w.damage} {w.dmgType}</span>
                            <span style={{ fontSize:"0.7rem",color:"#60a5fa" }}>{w.range ? "Ranged" : "Melee"}</span>
                            {w.stun && <span style={{ fontSize:"0.65rem",color:"#a78bfa" }}>Stun</span>}
                            {w.autofire && <span style={{ fontSize:"0.65rem",color:"#f97316" }}>Autofire</span>}
                            {w.burst && <span style={{ fontSize:"0.65rem",color:"#fb7185" }}>Burst {w.burst} sq</span>}
                          </div>
                          {wStats && (
                            <div style={{ display:"flex",gap:"10px",padding:"4px 8px",background:"rgba(74,222,128,0.04)",
                              border:"1px solid #14532d",borderRadius:"4px",marginBottom:"5px",flexWrap:"wrap" }}>
                              <span style={{ fontSize:"0.72rem",color:"#4ade80",fontWeight:"bold" }}>Your Atk {wStats.atk}</span>
                              <span style={{ fontSize:"0.72rem",color:"#fbbf24",fontWeight:"bold" }}>Dmg {wStats.dmg}</span>
                              {!wStats.hasPro && <span style={{ fontSize:"0.65rem",color:"#f87171" }}>Incl. −5 non-prof</span>}
                              {wStats.wfBonus>0 && <span style={{ fontSize:"0.65rem",color:"#60a5fa" }}>+{wStats.wfBonus} WF</span>}
                              {wStats.wsBonus>0 && <span style={{ fontSize:"0.65rem",color:"#60a5fa" }}>+{wStats.wsBonus} WS</span>}
                            </div>
                          )}
                          {w.special.length>0 && (
                            <div style={{ display:"flex",flexWrap:"wrap",gap:"3px",marginBottom:"5px" }}>
                              {w.special.map(s=><span key={s} style={{ fontSize:"0.6rem",padding:"1px 5px",borderRadius:"3px",background:"rgba(255,255,255,0.05)",color:"#64748b" }}>{s}</span>)}
                            </div>
                          )}
                          {w.desc && <div style={{ fontSize:"0.68rem",color:"#475569",lineHeight:"1.4",marginBottom:"8px" }}>{w.desc}</div>}
                          <div style={{ display:"flex",gap:"6px" }}>
                            <button onClick={()=>addWeapon(w,true)}
                              style={{ flex:1,padding:"5px",background:"rgba(74,222,128,0.08)",color:"#4ade80",border:"1px solid #14532d",borderRadius:"5px",cursor:"pointer",fontSize:"0.72rem",fontWeight:"bold" }}>
                              🎁 Give
                            </button>
                            {w.cost > 0
                              ? <button onClick={()=>addWeapon(w,false)} disabled={!canAfford}
                                  style={{ flex:1,padding:"5px",background:canAfford?"rgba(251,191,36,0.08)":"rgba(255,255,255,0.02)",
                                    color:canAfford?"#fbbf24":"#334155",border:`1px solid ${canAfford?"#92400e":"#1e293b"}`,
                                    borderRadius:"5px",cursor:canAfford?"pointer":"not-allowed",fontSize:"0.72rem",fontWeight:"bold" }}>
                                  💰 Buy ({w.cost.toLocaleString()} cr){!canAfford&&` — need ${(w.cost-ch.credits).toLocaleString()} more`}
                                </button>
                              : <span style={{ flex:1,textAlign:"center",fontSize:"0.65rem",color:"#475569",alignSelf:"center",fontStyle:"italic" }}>Constructed — use Give</span>
                            }
                          </div>
                        </div>
                      );
                    })}
                    {filtered.length===0 && <div style={{ fontSize:"0.75rem",color:"#334155",textAlign:"center",padding:"16px" }}>No weapons match.</div>}
                  </div>
                </div>
              );
            })()}

            {/* ── ARMOR BROWSER ── */}
            {showArmorBrowser && (() => {
              const ARMOR_CATS = ["All","Light","Medium","Heavy"];
              const hasProficiency = (profId) => timelineSnapshots[timelineSnapshots.length-1]?.feats?.includes(profId) ?? false;
              const sortFn = (arr) => {
                if (equipSort==="name") return [...arr].sort((a,b)=>a.name.localeCompare(b.name));
                if (equipSort==="price_asc") return [...arr].sort((a,b)=>a.cost-b.cost);
                if (equipSort==="price_desc") return [...arr].sort((a,b)=>b.cost-a.cost);
                return arr;
              };
              const filtered = sortFn(ARMOR_COMPENDIUM.filter(a =>
                (armorFilter==="All" || a.cat===armorFilter) &&
                (armorSearch==="" || a.name.toLowerCase().includes(armorSearch.toLowerCase()))
              ));
              const addArmor = (a, given) => {
                if (!given && ch.credits < a.cost) return;
                setCh(p => ({ ...p, credits: given ? p.credits : p.credits - a.cost,
                  armor: [...p.armor, { id:a.id, name:a.name, cost:a.cost, given, equipped:false }] }));
              };
              return (
                <div style={{ marginTop:"6px" }}>
                  <input placeholder="Search armor..." value={armorSearch} onChange={e=>setArmorSearch(e.target.value)}
                    style={{ width:"100%",background:"#020712",color:"#fff",border:"1px solid #334155",padding:"5px 8px",
                      borderRadius:"5px",fontSize:"0.78rem",marginBottom:"6px",boxSizing:"border-box" }}/>
                  <div style={{ display:"flex",gap:"3px",marginBottom:"6px" }}>
                    {[["default","Default"],["name","A→Z"],["price_asc","💰↑"],["price_desc","💰↓"]].map(([v,label])=>(
                      <button key={v} onClick={()=>setEquipSort(v)}
                        style={{ padding:"3px 8px",borderRadius:"10px",fontSize:"0.6rem",fontWeight:"bold",cursor:"pointer",border:"1px solid",
                          background:equipSort===v?"rgba(251,146,60,0.15)":"transparent",
                          borderColor:equipSort===v?"#c2410c":"#334155",
                          color:equipSort===v?"#fb923c":"#475569" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div style={{ display:"flex",gap:"3px",marginBottom:"8px" }}>
                    {ARMOR_CATS.map(cat=>(
                      <button key={cat} onClick={()=>setArmorFilter(cat)}
                        style={{ flex:1,padding:"3px 7px",borderRadius:"12px",fontSize:"0.62rem",fontWeight:"bold",cursor:"pointer",border:"1px solid",
                          background:armorFilter===cat?"rgba(251,146,60,0.15)":"transparent",
                          borderColor:armorFilter===cat?"#c2410c":"#334155",
                          color:armorFilter===cat?"#fb923c":"#475569" }}>
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div style={{ display:"flex",flexDirection:"column",gap:"6px",maxHeight:"420px",overflowY:"auto" }}>
                    {filtered.map(a => {
                      const hasPro = hasProficiency(a.prof);
                      const canAfford = ch.credits >= a.cost;
                      const aStats = calcArmorDefenses(a);
                      return (
                        <div key={a.id} style={{ background:"#020712",border:`1px solid ${hasPro?"#1e3a5f":"#1e293b"}`,borderRadius:"8px",padding:"10px" }}>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"6px",marginBottom:"4px" }}>
                            <div>
                              <span style={{ fontSize:"0.8rem",fontWeight:"bold",color:hasPro?"#e2e8f0":"#94a3b8" }}>{a.name}</span>
                              {!hasPro && <span style={{ fontSize:"0.6rem",color:"#f87171",marginLeft:"5px" }}>🔒 Need {a.prof}</span>}
                            </div>
                            <span style={{ fontSize:"0.62rem",color:"#fb923c",flexShrink:0,background:"#1e293b",padding:"1px 6px",borderRadius:"3px" }}>{a.cat}</span>
                          </div>
                          <div style={{ display:"flex",gap:"8px",flexWrap:"wrap",marginBottom:"3px" }}>
                            <span style={{ fontSize:"0.7rem",color:"#4ade80" }}>Ref +{a.refBonus}</span>
                            {a.fortBonus>0 && <span style={{ fontSize:"0.7rem",color:"#fb923c" }}>Fort +{a.fortBonus}</span>}
                            <span style={{ fontSize:"0.7rem",color:"#94a3b8" }}>Max DEX +{a.maxDex}</span>
                            {a.acp<0 && <span style={{ fontSize:"0.7rem",color:"#f87171" }}>ACP {a.acp}</span>}
                            <span style={{ fontSize:"0.65rem",color:"#475569" }}>{a.wt} · {a.cost.toLocaleString()} cr</span>
                          </div>
                          {aStats && (
                            <div style={{ padding:"4px 8px",background:"rgba(74,222,128,0.04)",border:"1px solid #14532d",borderRadius:"4px",marginBottom:"5px" }}>
                              <div style={{ display:"flex",gap:"10px",flexWrap:"wrap",marginBottom:"2px" }}>
                                <span style={{ fontSize:"0.72rem",color:"#4ade80",fontWeight:"bold" }}>Armored Ref {aStats.armoredRef}</span>
                                <span style={{ fontSize:"0.68rem",color:"#475569" }}>vs unarmored {aStats.unarmoredRef}</span>
                                {aStats.armoredRef>=aStats.unarmoredRef
                                  ? <span style={{ fontSize:"0.65rem",color:"#4ade80" }}>✓ Better</span>
                                  : <span style={{ fontSize:"0.65rem",color:"#f87171" }}>⚠ Unarmored is higher</span>}
                              </div>
                              {aStats.dexCapped<(currentLevelMetrics?.snapshotMods?.dex??0) && (
                                <div style={{ fontSize:"0.62rem",color:"#f87171" }}>DEX capped at +{a.maxDex} (you have +{currentLevelMetrics?.snapshotMods?.dex})</div>
                              )}
                              {aStats.hasArmoredDef && <div style={{ fontSize:"0.62rem",color:"#fbbf24" }}>✦ Armored Defense: using {aStats.effectiveRef}</div>}
                              {a.acp<0 && <div style={{ fontSize:"0.62rem",color:"#f87171" }}>ACP {a.acp} to Acrobatics, Climb, Jump, Stealth, Swim</div>}
                            </div>
                          )}
                          {a.special.length>0 && (
                            <div style={{ display:"flex",flexWrap:"wrap",gap:"3px",marginBottom:"5px" }}>
                              {a.special.map(s=><span key={s} style={{ fontSize:"0.6rem",padding:"1px 5px",borderRadius:"3px",background:"rgba(255,255,255,0.05)",color:"#64748b" }}>{s}</span>)}
                            </div>
                          )}
                          {a.desc && <div style={{ fontSize:"0.68rem",color:"#475569",lineHeight:"1.4",marginBottom:"8px" }}>{a.desc}</div>}
                          <div style={{ display:"flex",gap:"6px" }}>
                            <button onClick={()=>addArmor(a,true)}
                              style={{ flex:1,padding:"5px",background:"rgba(74,222,128,0.08)",color:"#4ade80",border:"1px solid #14532d",borderRadius:"5px",cursor:"pointer",fontSize:"0.72rem",fontWeight:"bold" }}>
                              🎁 Give
                            </button>
                            <button onClick={()=>addArmor(a,false)} disabled={!canAfford}
                              style={{ flex:1,padding:"5px",background:canAfford?"rgba(251,191,36,0.08)":"rgba(255,255,255,0.02)",
                                color:canAfford?"#fbbf24":"#334155",border:`1px solid ${canAfford?"#92400e":"#1e293b"}`,
                                borderRadius:"5px",cursor:canAfford?"pointer":"not-allowed",fontSize:"0.72rem",fontWeight:"bold" }}>
                              💰 Buy ({a.cost.toLocaleString()} cr){!canAfford&&` — need ${(a.cost-ch.credits).toLocaleString()} more`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {filtered.length===0 && <div style={{ fontSize:"0.75rem",color:"#334155",textAlign:"center",padding:"16px" }}>No armor matches.</div>}
                  </div>
                </div>
              );
            })()}

            {/* ── GEAR BROWSER ── */}
            {showGearBrowser && (() => {
              const GEAR_CATS = ["All", ...new Set(GENERAL_GEAR_COMPENDIUM.map(g=>g.cat))].slice(0, 16);
              const sortFn = (arr) => {
                if (equipSort==="name") return [...arr].sort((a,b)=>a.name.localeCompare(b.name));
                if (equipSort==="price_asc") return [...arr].sort((a,b)=>a.cost-b.cost);
                if (equipSort==="price_desc") return [...arr].sort((a,b)=>b.cost-a.cost);
                return arr;
              };
              const filtered = sortFn(GENERAL_GEAR_COMPENDIUM.filter(g =>
                (gearFilter==="All" || g.cat===gearFilter) &&
                (gearSearch==="" || g.name.toLowerCase().includes(gearSearch.toLowerCase()) ||
                 (g.desc||"").toLowerCase().includes(gearSearch.toLowerCase()))
              ));
              const addGear = (g, given) => {
                if (!given && ch.credits < g.cost) return;
                setCh(p => ({ ...p, credits: given ? p.credits : p.credits - g.cost,
                  gear: [...p.gear, { id:g.id, name:g.name, cost:g.cost, given, equipped:false }] }));
              };
              return (
                <div style={{ marginTop:"6px" }}>
                  <input placeholder="Search gear..." value={gearSearch} onChange={e=>setGearSearch(e.target.value)}
                    style={{ width:"100%",background:"#020712",color:"#fff",border:"1px solid #334155",padding:"5px 8px",
                      borderRadius:"5px",fontSize:"0.78rem",marginBottom:"6px",boxSizing:"border-box" }}/>
                  <div style={{ display:"flex",gap:"3px",marginBottom:"6px" }}>
                    {[["default","Default"],["name","A→Z"],["price_asc","💰↑"],["price_desc","💰↓"]].map(([v,label])=>(
                      <button key={v} onClick={()=>setEquipSort(v)}
                        style={{ padding:"3px 8px",borderRadius:"10px",fontSize:"0.6rem",fontWeight:"bold",cursor:"pointer",border:"1px solid",
                          background:equipSort===v?"rgba(74,222,128,0.15)":"transparent",
                          borderColor:equipSort===v?"#14532d":"#334155",
                          color:equipSort===v?"#4ade80":"#475569" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div style={{ display:"flex",gap:"3px",flexWrap:"wrap",marginBottom:"8px" }}>
                    {GEAR_CATS.map(cat=>(
                      <button key={cat} onClick={()=>setGearFilter(cat)}
                        style={{ padding:"3px 7px",borderRadius:"12px",fontSize:"0.62rem",fontWeight:"bold",cursor:"pointer",border:"1px solid",
                          background:gearFilter===cat?"rgba(74,222,128,0.15)":"transparent",
                          borderColor:gearFilter===cat?"#14532d":"#334155",
                          color:gearFilter===cat?"#4ade80":"#475569" }}>
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div style={{ display:"flex",flexDirection:"column",gap:"6px",maxHeight:"420px",overflowY:"auto" }}>
                    {filtered.map(g => {
                      const canAfford = ch.credits >= g.cost;
                      return (
                        <div key={g.id} style={{ background:"#020712",border:"1px solid #1e293b",borderRadius:"8px",padding:"10px" }}>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"6px",marginBottom:"4px" }}>
                            <span style={{ fontSize:"0.8rem",fontWeight:"bold",color:"#e2e8f0" }}>{g.name}</span>
                            <span style={{ fontSize:"0.62rem",color:"#4ade80",flexShrink:0,background:"rgba(74,222,128,0.08)",border:"1px solid #14532d",padding:"1px 6px",borderRadius:"3px" }}>{g.cat}</span>
                          </div>
                          <div style={{ padding:"4px 8px",background:"rgba(96,165,250,0.05)",border:"1px solid #1d4ed8",borderRadius:"4px",marginBottom:"5px" }}>
                            <span style={{ fontSize:"0.7rem",color:"#93c5fd" }}>{g.effect}</span>
                          </div>
                          <div style={{ fontSize:"0.68rem",color:"#475569",lineHeight:"1.4",marginBottom:"8px" }}>{g.desc}</div>
                          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                            <span style={{ fontSize:"0.68rem",color:"#475569" }}>{g.wt}</span>
                            <span style={{ fontSize:"0.72rem",color:"#fbbf24",fontWeight:"bold" }}>{g.cost.toLocaleString()} cr</span>
                          </div>
                          <div style={{ display:"flex",gap:"6px" }}>
                            <button onClick={()=>addGear(g,true)}
                              style={{ flex:1,padding:"5px",background:"rgba(74,222,128,0.08)",color:"#4ade80",border:"1px solid #14532d",borderRadius:"5px",cursor:"pointer",fontSize:"0.72rem",fontWeight:"bold" }}>
                              🎁 Give
                            </button>
                            <button onClick={()=>addGear(g,false)} disabled={!canAfford}
                              style={{ flex:1,padding:"5px",background:canAfford?"rgba(251,191,36,0.08)":"rgba(255,255,255,0.02)",
                                color:canAfford?"#fbbf24":"#334155",border:`1px solid ${canAfford?"#92400e":"#1e293b"}`,
                                borderRadius:"5px",cursor:canAfford?"pointer":"not-allowed",fontSize:"0.72rem",fontWeight:"bold" }}>
                              💰 Buy ({g.cost.toLocaleString()} cr){!canAfford&&` — need ${(g.cost-ch.credits).toLocaleString()} more`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {filtered.length===0 && <div style={{ fontSize:"0.75rem",color:"#334155",textAlign:"center",padding:"16px" }}>No gear matches.</div>}
                  </div>
                </div>
              );
            })()}
          </>)}

          {/* ── SESSION TRACKERS ── */}
          {panel(<>
            {secLabel("Session Trackers")}

            {/* Hit Points */}
            <div style={{ marginBottom:"14px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                <span style={{ fontSize:"0.7rem",color:"#f87171",fontWeight:"bold" }}>❤️ Hit Points</span>
                <span style={{ fontSize:"0.65rem",color:"#475569" }}>Max: {maxHP}</span>
              </div>
              <div style={{ display:"flex",alignItems:"center",gap:"8px",marginBottom:"6px" }}>
                <input type="number" min={0} max={maxHP} value={resolvedHP}
                  onChange={e=>setCh(p=>({...p,currentHP:Math.max(0,Math.min(maxHP,parseInt(e.target.value)||0))}))}
                  style={{ width:"64px",background:"#020712",fontFamily:"monospace",fontSize:"1rem",fontWeight:"bold",textAlign:"center",
                    borderRadius:"5px",padding:"4px 6px",
                    color:hpPct>0.5?"#4ade80":hpPct>0.25?"#fbbf24":"#f87171",
                    border:`1px solid ${hpPct>0.5?"#166534":hpPct>0.25?"#92400e":"#7f1d1d"}` }}/>
                <div style={{ flex:1,height:"8px",borderRadius:"4px",background:"#1e293b",overflow:"hidden" }}>
                  <div style={{ height:"100%",borderRadius:"4px",transition:"width 0.15s",
                    background:hpPct>0.5?"#4ade80":hpPct>0.25?"#fbbf24":"#f87171",
                    width:`${Math.max(0,Math.round(hpPct*100))}%` }}/>
                </div>
                <span style={{ fontSize:"0.65rem",color:"#475569",flexShrink:0 }}>/{maxHP}</span>
              </div>
              <div style={{ display:"flex",gap:"3px" }}>
                {[["−5",()=>setCh(p=>({...p,currentHP:Math.max(0,(p.currentHP??maxHP)-5)})),"#3b0000","#f87171","#7f1d1d"],
                  ["−1",()=>setCh(p=>({...p,currentHP:Math.max(0,(p.currentHP??maxHP)-1)})),"#3b0000","#f87171","#7f1d1d"],
                  ["+1",()=>setCh(p=>({...p,currentHP:Math.min(maxHP,(p.currentHP??maxHP)+1)})),"#14532d","#4ade80","#166534"],
                  ["+5",()=>setCh(p=>({...p,currentHP:Math.min(maxHP,(p.currentHP??maxHP)+5)})),"#14532d","#4ade80","#166534"],
                  ["Full",()=>setCh(p=>({...p,currentHP:null})),"#1e293b","#64748b","#334155"]
                ].map(([l,a,bg,fg,bc])=>(
                  <button key={l} onClick={a} style={{ flex:1,padding:"4px",background:bg,color:fg,border:`1px solid ${bc}`,borderRadius:"4px",cursor:"pointer",fontSize:"0.68rem",fontWeight:"bold" }}>{l}</button>
                ))}
              </div>
            </div>

            {/* Force Points */}
            <div style={{ marginBottom:"14px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                <span style={{ fontSize:"0.7rem",color:"#60a5fa",fontWeight:"bold" }}>⚡ Force Points</span>
                <span style={{ fontSize:"0.65rem",color:"#475569" }}>Max: {maxFP} (class base + ½ level)</span>
              </div>
              <div style={{ display:"flex",gap:"3px",flexWrap:"wrap",marginBottom:"6px" }}>
                {[...Array(maxFP)].map((_,i)=>(
                  <button key={i+1} onClick={()=>setCh(p=>({...p,forcePointsUsed:maxFP-(currentFP===i+1?i:i+1)}))}
                    style={{ width:"24px",height:"24px",borderRadius:"4px",border:"none",cursor:"pointer",
                      background:i+1<=currentFP?"#1d4ed8":"#1e293b",color:i+1<=currentFP?"#93c5fd":"#334155",
                      fontSize:"0.6rem",fontWeight:"bold" }}>{i+1}</button>
                ))}
              </div>
              <div style={{ display:"flex",gap:"5px" }}>
                {[["+ Gain",()=>setCh(p=>({...p,forcePointsUsed:Math.max(0,(p.forcePointsUsed||0)-1)})),"#1e3a5f","#93c5fd","#1d4ed8"],
                  ["− Spend",()=>setCh(p=>({...p,forcePointsUsed:Math.min(maxFP,(p.forcePointsUsed||0)+1)})),"#1e293b","#64748b","#334155"],
                  ["Reset",()=>setCh(p=>({...p,forcePointsUsed:0})),"#14532d","#4ade80","#166534"]
                ].map(([l,a,bg,fg,bc])=>(
                  <button key={l} onClick={a} style={{ flex:1,padding:"4px",background:bg,color:fg,border:`1px solid ${bc}`,borderRadius:"4px",cursor:"pointer",fontSize:"0.68rem",fontWeight:"bold" }}>{l}</button>
                ))}
              </div>
            </div>

            {/* Destiny Points */}
            <div style={{ marginBottom:"14px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                <span style={{ fontSize:"0.7rem",color:"#fbbf24",fontWeight:"bold" }}>⭐ Destiny Points</span>
                <span style={{ fontSize:"0.65rem",color:"#475569" }}>Gained from your Destiny</span>
              </div>
              <div style={{ display:"flex",gap:"3px",flexWrap:"wrap",marginBottom:"6px" }}>
                {[...Array(Math.max(5,ch.destinyPoints||0))].map((_,i)=>(
                  <button key={i+1} onClick={()=>setCh(p=>({...p,destinyPoints:(p.destinyPoints||0)===i+1?i:i+1}))}
                    style={{ width:"24px",height:"24px",borderRadius:"4px",border:"none",cursor:"pointer",fontSize:"0.62rem",
                      background:i+1<=(ch.destinyPoints||0)?"#78350f":"#1e293b",
                      color:i+1<=(ch.destinyPoints||0)?"#fbbf24":"#334155",fontWeight:"bold" }}>⭐</button>
                ))}
              </div>
              <div style={{ display:"flex",gap:"5px" }}>
                {[["+ Gain",()=>setCh(p=>({...p,destinyPoints:Math.min(10,(p.destinyPoints||0)+1)})),"#44260e","#fbbf24","#92400e"],
                  ["− Spend",()=>setCh(p=>({...p,destinyPoints:Math.max(0,(p.destinyPoints||0)-1)})),"#1e293b","#64748b","#334155"],
                  ["Reset",()=>setCh(p=>({...p,destinyPoints:0})),"#1e293b","#64748b","#334155"]
                ].map(([l,a,bg,fg,bc])=>(
                  <button key={l} onClick={a} style={{ flex:1,padding:"4px",background:bg,color:fg,border:`1px solid ${bc}`,borderRadius:"4px",cursor:"pointer",fontSize:"0.68rem",fontWeight:"bold" }}>{l}</button>
                ))}
              </div>
            </div>

            {/* Dark Side Points */}
            <div style={{ marginBottom:"14px" }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                <span style={{ fontSize:"0.7rem",color:"#f87171",fontWeight:"bold" }}>⚫ Dark Side Score</span>
                <span style={{ fontSize:"0.65rem",color:"#475569" }}>Consumed by the dark side at your Wisdom score</span>
              </div>
              <div style={{ display:"flex",gap:"3px",flexWrap:"wrap",marginBottom:"6px" }}>
                {[...Array(Math.max(10, currentLevelMetrics?.snapshotScores?.wis ?? 10))].map((_,i)=>(
                  <button key={i+1} onClick={()=>setCh(p=>({...p,darkSideScore:p.darkSideScore===i+1?i:i+1}))}
                    style={{ width:"24px",height:"24px",borderRadius:"4px",border:"none",cursor:"pointer",
                      background:i+1<=ch.darkSideScore?"#7f1d1d":"#1e293b",
                      color:i+1<=ch.darkSideScore?"#fca5a5":"#334155",fontSize:"0.6rem",fontWeight:"bold" }}>{i+1}</button>
                ))}
              </div>
              {ch.darkSideScore>=(currentLevelMetrics?.snapshotScores?.wis??12)&&(
                <div style={{ fontSize:"0.67rem",color:"#f87171",background:"rgba(239,68,68,0.08)",padding:"4px 8px",borderRadius:"4px",border:"1px solid #7f1d1d",marginBottom:"5px" }}>
                  ⚠️ Dark Side Score equals Wisdom: the character has fallen to the dark side
                </div>
              )}
              <div style={{ display:"flex",gap:"5px" }}>
                {[["+ Gain",()=>setCh(p=>({...p,darkSideScore:Math.min(currentLevelMetrics?.snapshotScores?.wis ?? 30,(p.darkSideScore||0)+1)})),"#3b0000","#f87171","#7f1d1d"],
                  ["− Remove",()=>setCh(p=>({...p,darkSideScore:Math.max(0,p.darkSideScore-1)})),"#1e293b","#64748b","#334155"]
                ].map(([l,a,bg,fg,bc])=>(
                  <button key={l} onClick={a} style={{ flex:1,padding:"4px",background:bg,color:fg,border:`1px solid ${bc}`,borderRadius:"4px",cursor:"pointer",fontSize:"0.68rem",fontWeight:"bold" }}>{l}</button>
                ))}
              </div>
            </div>

            {/* Condition Track */}
            <div>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                <span style={{ fontSize:"0.7rem",color:"#94a3b8",fontWeight:"bold" }}>💢 Condition Track</span>
                {ctPenalty!==0&&(
                  <span style={{ fontSize:"0.65rem",color:CONDITION_TRACK_UI[ch.conditionTrack]?.color,fontWeight:"bold",background:"rgba(239,68,68,0.08)",padding:"2px 7px",borderRadius:"4px",border:"1px solid #7f1d1d" }}>
                    {ctPenalty} to Defenses, attacks, ability and skill checks
                  </span>
                )}
              </div>
              <div style={{ display:"flex",flexDirection:"column",gap:"3px",marginBottom:"6px" }}>
                {CONDITION_TRACK_UI.map((ct,idx)=>(
                  <button key={idx} onClick={()=>setCh(p=>({...p,conditionTrack:idx}))}
                    style={{ display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 10px",borderRadius:"5px",cursor:"pointer",
                      border:`1px solid ${ch.conditionTrack===idx?ct.color:"transparent"}`,
                      background:ch.conditionTrack===idx?`${ct.color}18`:"rgba(255,255,255,0.02)" }}>
                    <span style={{ fontSize:"0.78rem",fontWeight:ch.conditionTrack===idx?"bold":"normal",color:ch.conditionTrack===idx?ct.color:"#475569" }}>
                      {ch.conditionTrack===idx?"▶ ":""}{ct.label}
                    </span>
                    {ct.penalty&&(
                      <span style={{ fontSize:"0.65rem",color:ct.color,fontWeight:"bold" }}>
                        {ct.penalty} to Defenses, attacks, checks
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <div style={{ display:"flex",gap:"5px" }}>
                {[["▼ Worsen",()=>setCh(p=>({...p,conditionTrack:Math.min(5,p.conditionTrack+1)})),"#3b0000","#f87171","#7f1d1d"],
                  ["▲ Recover",()=>setCh(p=>({...p,conditionTrack:Math.max(0,p.conditionTrack-1)})),"#14532d","#4ade80","#166534"],
                  ["Reset",()=>setCh(p=>({...p,conditionTrack:0})),"#1e293b","#64748b","#334155"]
                ].map(([l,a,bg,fg,bc])=>(
                  <button key={l} onClick={a} style={{ flex:1,padding:"4px",background:bg,color:fg,border:`1px solid ${bc}`,borderRadius:"4px",cursor:"pointer",fontSize:"0.68rem",fontWeight:"bold" }}>{l}</button>
                ))}
              </div>
            </div>

            {/* Second Wind */}
            {(()=>{
              const maxSW = 1+(currentLevelMetrics?.feats?.filter(f=>f==="Extra Second Wind").length||0);
              const used  = ch.secondWindUsed||0;
              const remaining = Math.max(0, maxSW-used);
              const healAmt   = derived?.secondWind || 0;
              return(
                <div>
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px" }}>
                    <span style={{ fontSize:"0.7rem",color:"#34d399",fontWeight:"bold" }}>💨 Second Wind</span>
                    <span style={{ fontSize:"0.65rem",color:"#475569" }}>{remaining}/{maxSW} uses · heals {healAmt} HP</span>
                  </div>
                  <div style={{ display:"flex",gap:"3px",flexWrap:"wrap",marginBottom:"6px" }}>
                    {[...Array(maxSW)].map((_,i)=>(
                      <div key={i} style={{ width:"24px",height:"24px",borderRadius:"4px",border:"1px solid #334155",display:"flex",alignItems:"center",justifyContent:"center",
                        background:i<remaining?"#14532d":"#1e293b",fontSize:"0.6rem",color:i<remaining?"#4ade80":"#334155",fontWeight:"bold" }}>
                        {i<remaining?"✦":"○"}
                      </div>
                    ))}
                  </div>
                  <div style={{ display:"flex",gap:"5px" }}>
                    {[["Use",()=>setCh(p=>{
                        const heal=derived?.secondWind||0;
                        const cur=p.currentHP??maxHP;
                        return{...p,secondWindUsed:Math.min(maxSW,(p.secondWindUsed||0)+1),currentHP:Math.min(maxHP,cur+heal)};
                      }),remaining>0?"#14532d":"#1e293b",remaining>0?"#4ade80":"#334155",remaining>0?"#166534":"#334155"],
                      ["Reset",()=>setCh(p=>({...p,secondWindUsed:0})),"#1e293b","#64748b","#334155"]
                    ].map(([l,a,bg,fg,bc])=>(
                      <button key={l} onClick={a} disabled={l==="Use"&&remaining===0}
                        style={{ flex:1,padding:"4px",background:bg,color:fg,border:`1px solid ${bc}`,borderRadius:"4px",cursor:remaining>0||l==="Reset"?"pointer":"not-allowed",fontSize:"0.68rem",fontWeight:"bold" }}>{l}</button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </>)}
        </>}

        {/* ══════════════════════════════════════════
            SYNC TAB
            ══════════════════════════════════════════ */}
        {activeTab === "sync" && <>
          {panel(<>
            {secLabel("💾 Data Sync","#38bdf8")}
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"10px" }}>
              <div style={{ background:"#020712",border:"1px solid #1e293b",padding:"12px",borderRadius:"6px" }}>
                <div style={{ fontSize:"0.68rem",color:"#38bdf8",fontWeight:"bold",marginBottom:"6px" }}>EXPORT</div>
                <div style={{ fontSize:"0.62rem",color:"#475569",marginBottom:"8px" }}>Copy character JSON to clipboard.</div>
                <button onClick={()=>{navigator.clipboard.writeText(CharacterSerializationEngine.exportToJSONString(ch));showStatus("Copied!");}}
                  style={{ width:"100%",background:"#0c4a6e",color:"#38bdf8",border:"1px solid #0e7490",padding:"8px",borderRadius:"5px",fontWeight:"bold",cursor:"pointer",fontSize:"0.78rem" }}>
                  📋 Copy JSON
                </button>
              </div>
              <div style={{ background:"#020712",border:"1px solid #1e293b",padding:"12px",borderRadius:"6px" }}>
                <div style={{ fontSize:"0.68rem",color:"#8b5cf6",fontWeight:"bold",marginBottom:"6px" }}>IMPORT</div>
                <textarea value={importString} onChange={e=>setImportString(e.target.value)} placeholder="Paste JSON here..."
                  style={{ width:"100%",height:"60px",background:"#0a0f1a",color:"#fff",border:"1px solid #334155",fontSize:"0.68rem",padding:"5px",resize:"none",borderRadius:"4px",boxSizing:"border-box" }}/>
                <button onClick={()=>{if(!importString.trim())return;const r=CharacterSerializationEngine.validateAndParseImport(importString);if(r.valid){setCh(host?.houseRules ? { ...r.data, houseRules: host.houseRules } : r.data);setMigrationNotes(r.notes||[]);setImportString("");showStatus("Loaded!");}else showStatus(r.error,true);}}
                  style={{ width:"100%",background:"#4c1d95",color:"#c4b5fd",border:"1px solid #5b21b6",padding:"6px",borderRadius:"5px",fontWeight:"bold",cursor:"pointer",fontSize:"0.78rem",marginTop:"4px" }}>
                  📥 Load JSON
                </button>
              </div>
            </div>
            {/* Foundry VTT Export */}
            {host?.create&&(
              <div style={{ marginTop:"10px",background:"#020712",border:"1px solid #7c2d12",padding:"12px",borderRadius:"6px" }}>
                <div style={{ fontSize:"0.68rem",color:"#f97316",fontWeight:"bold",marginBottom:"6px" }}>CREATE IN FOUNDRY</div>
                <div style={{ fontSize:"0.66rem",color:"#a8a29e",marginBottom:"8px",lineHeight:"1.6" }}>{host.create.hint}</div>
                {timelineSnapshots.some(s=>!s.isChoiceValid)&&(
                  <div style={{ fontSize:"0.66rem",color:"#f87171",marginBottom:"8px" }}>⚠️ Some levels have a rules problem (see the Level Plan). You can still create the character, but its sheet will show the same problem.</div>
                )}
                <button disabled={hostBusy} onClick={async()=>{setHostBusy(true);try{showStatus(await host.create.run(ch));}catch(e){showStatus(e.message,true);}finally{setHostBusy(false);}}}
                  style={{ width:"100%",background:"#431407",color:"#f97316",border:"1px solid #7c2d12",padding:"8px",borderRadius:"5px",fontWeight:"bold",cursor:hostBusy?"wait":"pointer",fontSize:"0.78rem" }}>
                  {hostBusy?"Creating…":host.create.label}
                </button>
              </div>
            )}
            {!host&&<div style={{ marginTop:"10px",background:"#020712",border:"1px solid #292524",padding:"12px",borderRadius:"6px" }}>
              <div style={{ display:"flex",alignItems:"center",gap:"8px",marginBottom:"6px",flexWrap:"wrap" }}>
                <span style={{ fontSize:"0.68rem",color:"#f97316",fontWeight:"bold" }}>⚔️ FOUNDRY VTT EXPORT</span>
                <span style={{ fontSize:"0.58rem",color:"#57534e",background:"#1c1917",border:"1px solid #292524",borderRadius:"8px",padding:"1px 6px" }}>Star Wars Saga Edition system, Foundry v14</span>
              </div>
              <div style={{ fontSize:"0.62rem",color:"#78716c",marginBottom:"8px",lineHeight:"1.6" }}>
                The export lists your species, class levels, feats, talents, powers and gear by their compendium names. A small macro hands that list to the SWSE system, which builds the character from its own compendiums, the same way it builds its NPCs.<br/>
                <strong style={{color:"#a8a29e"}}>One-time setup:</strong> in Foundry, create a Script macro and paste the macro text below.<br/>
                <strong style={{color:"#a8a29e"}}>Each character:</strong> copy the export, run the macro, paste, and press Import. Characters are not imported with Foundry's "Import Data".
              </div>
              {(()=>{
                const issues = timelineSnapshots.filter(s=>!s.isChoiceValid);
                return issues.length>0 && (
                  <div style={{ fontSize:"0.62rem",color:"#f87171",marginBottom:"8px" }}>
                    ⚠️ {issues.length} level{issues.length>1?"s have":" has"} a rules problem (see the Level Plan). The export still works, but the Foundry sheet will show the same problem.
                  </div>
                );
              })()}
              <div style={{ display:"flex",gap:"6px",flexWrap:"wrap" }}>
                <button onClick={()=>{navigator.clipboard.writeText(exportToFoundryString(ch));showStatus("Foundry export copied. Run the macro in Foundry and paste it.");}}
                  style={{ flex:1,background:"#431407",color:"#f97316",border:"1px solid #7c2d12",padding:"8px",borderRadius:"5px",fontWeight:"bold",cursor:"pointer",fontSize:"0.78rem" }}>
                  📋 Copy Foundry export
                </button>
                <button onClick={()=>{
                  const blob = new Blob([exportToFoundryString(ch)], { type:"application/json" });
                  const url  = URL.createObjectURL(blob);
                  const a    = document.createElement("a");
                  a.href     = url;
                  a.download = `${(ch.name||"character").replace(/\s+/g,"-")}-foundry.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  showStatus("Foundry export downloaded.");
                }} style={{ flex:1,background:"#1c1917",color:"#fdba74",border:"1px solid #7c2d12",padding:"8px",borderRadius:"5px",fontWeight:"bold",cursor:"pointer",fontSize:"0.78rem" }}>
                  ⬇ Download file
                </button>
              </div>
              <details style={{ marginTop:"8px" }}>
                <summary style={{ fontSize:"0.65rem",color:"#a8a29e",cursor:"pointer" }}>Import macro for Foundry</summary>
                <button onClick={()=>{navigator.clipboard.writeText(FOUNDRY_IMPORT_MACRO);showStatus("Macro copied.");}}
                  style={{ marginTop:"6px",background:"#1c1917",color:"#fdba74",border:"1px solid #44403c",padding:"5px 10px",borderRadius:"5px",cursor:"pointer",fontSize:"0.7rem" }}>
                  📋 Copy macro
                </button>
                <pre style={{ marginTop:"6px",maxHeight:"200px",overflow:"auto",background:"#0c0a09",color:"#a8a29e",fontSize:"0.58rem",padding:"8px",borderRadius:"4px",whiteSpace:"pre-wrap" }}>{FOUNDRY_IMPORT_MACRO}</pre>
              </details>
              <div style={{ fontSize:"0.55rem",color:"#44403c",marginTop:"8px" }}>Rules data: {RULES_META.systemRef}, generated {RULES_META.generatedAt}.</div>
            </div>}
            {statusMessage.text&&(
              <div style={{ marginTop:"10px",padding:"8px",borderRadius:"5px",textAlign:"center",fontSize:"0.72rem",
                background:statusMessage.isError?"rgba(220,38,38,0.1)":"rgba(16,185,129,0.1)",
                border:statusMessage.isError?"1px solid #dc2626":"1px solid #10b981",
                color:statusMessage.isError?"#f87171":"#34d399" }}>{statusMessage.text}</div>
            )}
          </>)}
        </>}

      </div>
    </div>
  );
}