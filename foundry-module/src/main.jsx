// Saga Builder inside Foundry VTT.
//
// A window plans one character. The plan is saved as text in a flag, on the actor it was opened from or,
// for a new character, on the user. The builder never changes an existing sheet: "Create" makes a new
// actor through the SWSE system's own compendiums and keeps the plan with it.
import React from "react";
import { createRoot } from "react-dom/client";
import MasterSagaPlanner from "../../src/sw-saga-creator.jsx";
import { buildFoundryExport } from "../../src/rules/foundry-export.js";
import { DEFAULT_CH } from "../../src/rules/legacy.js";
import importCharacter from "virtual:foundry-importer";
import { planFromActor } from "./seed.js";

const MODULE_ID = "swse-saga-builder";
const FLAG = "plan";
const OLD_FLAG = "characterState"; // version 1 of this module

/** The house rules of this world, from the SWSE system's settings. Older versions of the system don't have all of them. */
function houseRulesOfWorld() {
  const get = (key) => (game.settings.settings.has(`sagaedition.${key}`) ? game.settings.get("sagaedition", key) : undefined);
  const rules = Object.fromEntries(["mergeAthletics", "mergeAgility", "mergeDiplomacy", "knowledgeForce", "skillFocusDelay"].map((key) => [key, !!get(key)]));
  const focus = get("skillFocusCalculation");
  if (focus && focus !== "default") rules.skillFocus = focus;
  rules.bonusKnowledge = Number(get("lilLiteralistHomebrewBonusTrainedSkill")) || 0;
  const points = Number(get("homebrewAdjustPointBuy")) || 25;
  const droids = Number(get("homebrewAdjustPointBuyDroid")) || 21;
  if (points !== 25) rules.pointBuy = points;
  if (droids !== 21) rules.pointBuyDroid = droids;
  return rules;
}

const windows = new Map();
let SagaBuilderApp;

function loadPlan(doc, actor) {
  const saved = doc.getFlag(MODULE_ID, FLAG);
  if (saved) {
    try { return { ch: JSON.parse(saved), notes: [] }; } catch { /* unreadable: start again below */ }
  }
  const old = actor?.getFlag(MODULE_ID, OLD_FLAG);
  if (old?.levelPlan) return { ch: old, notes: [] }; // the builder updates old saves itself
  return actor ? planFromActor(actor) : { ch: structuredClone(DEFAULT_CH), notes: [] };
}

function memoryStorage(ch) {
  const data = new Map([
    ["swse_activeCharId", "foundry"],
    ["swse_charList", JSON.stringify([{ id: "foundry", name: ch.name || "Unnamed" }])],
    ["swse_char_foundry", JSON.stringify(ch)],
  ]);
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

Hooks.once("init", () => {
  SagaBuilderApp = class extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
      classes: [MODULE_ID],
      window: { icon: "fa-solid fa-meteor", resizable: true },
      position: { width: 860, height: 800 },
    };

    constructor({ actor = null, ...options } = {}) {
      super({ id: `${MODULE_ID}-${actor?.uuid.replaceAll(".", "-") ?? "new"}`, ...options });
      this.actor = actor;
    }

    get title() {
      return `Saga Builder: ${this.actor?.name ?? "New character"}`;
    }

    #root = null;
    #lastSaved = null;
    #pending = null;
    #save = foundry.utils.debounce(() => this.#flush(), 1000);

    async #flush() {
      const text = this.#pending;
      this.#pending = null;
      if (text === null || text === this.#lastSaved) return;
      this.#lastSaved = text;
      try {
        await (this.actor ?? game.user).setFlag(MODULE_ID, FLAG, text);
      } catch (err) {
        this.#lastSaved = null;
        console.error(`${MODULE_ID} |`, err);
        ui.notifications.error("Saga Builder could not save this plan.");
      }
    }

    async _renderHTML() {
      if (this.#root) return null;
      const holder = document.createElement("div");
      holder.dataset.keyboardFocus = "true"; // typing here must not trigger Foundry's shortcuts
      holder.style.cssText = "display:block;height:100%;overflow:auto;background:#030712;user-select:text";
      // A shadow root keeps Foundry's styles out of the builder and the builder's out of Foundry.
      const shadow = holder.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = ":host{color:#f8fafc;font:16px sans-serif;line-height:normal;text-align:left} *{box-sizing:border-box} button,input,select,textarea{font-family:inherit}";
      const mount = document.createElement("div");
      mount.style.minHeight = "100%";
      shadow.append(style, mount);

      const { ch, notes } = loadPlan(this.actor ?? game.user, this.actor);
      ch.houseRules = houseRulesOfWorld();
      const host = {
        storage: memoryStorage(ch),
        notes,
        houseRules: ch.houseRules,
        onChange: (next) => {
          const text = JSON.stringify(next);
          this.#lastSaved ??= text; // the first call only reports what was loaded
          this.#pending = text;
          this.#save();
        },
        create: {
          label: "⚔️ Create this character",
          hint: `Makes a new character sheet from the SWSE compendiums, with this plan's species, levels, feats, talents, powers and gear.${this.actor ? ` ${this.actor.name}'s current sheet is not changed.` : ""}`,
          run: (next) => this.#create(next),
        },
      };
      this.#root = createRoot(mount);
      this.#root.render(<MasterSagaPlanner host={host} />);
      return holder;
    }

    _replaceHTML(result, content) {
      if (!result) return;
      content.style.padding = "0";
      content.replaceChildren(result);
    }

    async #create(ch) {
      if (!game.user.can("ACTOR_CREATE")) {
        throw new Error("You don't have permission to create actors. Ask your GM to open this plan and create the character, or to allow players to create actors.");
      }
      const result = await importCharacter(buildFoundryExport(ch));
      if (!result?.actor) throw new Error("The character could not be created. The console (F12) may say why.");
      const { actor, problems } = result;
      await actor.setFlag(MODULE_ID, FLAG, JSON.stringify(ch));
      if (!this.actor) {
        // The plan now lives with the new actor, so the next new character starts empty.
        this.#pending = null;
        this.#lastSaved = JSON.stringify(ch);
        await game.user.unsetFlag(MODULE_ID, FLAG);
      }
      return problems.length ? `${actor.name} was created, but check: ${problems.join("; ")}` : `${actor.name} was created.`;
    }

    _onClose(options) {
      super._onClose(options);
      this.#flush();
      this.#root?.unmount();
      this.#root = null;
      windows.delete(this.id);
    }

    static open(actor = null) {
      const app = new SagaBuilderApp({ actor });
      const existing = windows.get(app.id);
      if (existing) {
        existing.bringToFront();
        return existing;
      }
      windows.set(app.id, app);
      app.render({ force: true });
      return app;
    }
  };

  game.modules.get(MODULE_ID).api = { open: (actor) => SagaBuilderApp.open(actor) };
});

Hooks.on("getHeaderControlsActorSheetV2", (sheet, controls) => {
  const actor = sheet.document;
  if (actor?.type !== "character" || !actor.isOwner) return;
  controls.unshift({
    label: "Saga Builder",
    action: "openSagaBuilder",
    icon: "fa-solid fa-meteor",
    onClick: () => SagaBuilderApp.open(actor),
  });
});

Hooks.on("renderActorDirectory", (_app, html) => {
  const header = html.querySelector(".directory-header");
  if (!header || header.querySelector(`.${MODULE_ID}-open`)) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = `${MODULE_ID}-open`;
  button.innerHTML = '<i class="fa-solid fa-meteor"></i> <span>Saga Builder</span>';
  button.addEventListener("click", () => SagaBuilderApp.open());
  header.append(button);
});
