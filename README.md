# sagabuilder

Star Wars Saga Edition character builder (React + Vite), live at saga-builder.pages.dev.

## Where the rules come from

All rules data (species, classes and their level tables, feats, talents, Force powers,
techniques, secrets, weapons, armor, equipment, destinies) is generated from the compendium
packs of the Foundry VTT Star Wars Saga Edition system
([Wes-l-eye/Foundry-VTT-StarWars-SagaEdition](https://github.com/Wes-l-eye/Foundry-VTT-StarWars-SagaEdition),
branch `v14-finish`). Those packs are transcribed from the Saga Edition books via the SWSE wiki,
so the builder and Foundry use the same names, prerequisites and numbers. Homebrew and the
Clone Wars fan sourcebooks are left out.

The math the packs don't carry (defenses, damage threshold, skills, size, condition track,
Force Points, Force Training, trained skills, multiclassing) lives in `src/rules/engine.js`
and follows the Core Rulebook.

To regenerate the data after the system's packs change:

```
npm i --no-save @foundryvtt/foundryvtt-cli
npm run rules:extract -- <system repo>/packs /tmp/swse-json
npm run rules:generate -- /tmp/swse-json "Wes-l-eye/Foundry-VTT-StarWars-SagaEdition@<branch> (<sha>)"
npm test
```

## Table options

- Point buy: 25 points (Core Rulebook) or 28 (the book's higher-powered option).
- Hit points after 1st level: average (half die + 1, the default), maximum, or half die.

## House rulings this build follows

- A negative Con modifier lowers the hit points gained at 1st level and at every level-up, but each
  level gives at least 1 hit point. (The v14 SWSE system currently ignores negative Con, so a
  character with negative Con will show more HP in Foundry than here.)
- Multiclassing gives no new trained skills. Your class skill list grows to include the new base
  class's class skills, and Skill Training picks from that combined list.
- Raising Intelligence at levels 4, 8, 12, 16 or 20 adds no trained skills.
- Choosing Force Sensitivity as a multiclass starting feat makes Use the Force a class skill, but it
  stays untrained until you take Skill Training.

## Exporting to Foundry VTT (v14)

The Sync tab's **Foundry export** lists the character's species, class levels, feats, talents,
powers and gear by compendium name. The **import macro** (also on the Sync tab) passes that list
to the SWSE system's own `addItems` pipeline, which is how the system builds its NPC compendiums,
so species traits, class level tables and starting feats come from the system itself.

1. In Foundry, create a Script macro and paste the macro text.
2. Copy the export in Saga Builder, run the macro, paste, and press Import.

Characters are not imported with Foundry's "Import Data".

## Old saves

Characters saved by the previous version (schema 1) are upgraded when loaded. Anything the old
version had that is not in the Saga Edition books (some classes, talents, Force secrets,
destinies and equipment) is removed, and the app lists what changed.

## Tests

`npm test` checks the data against the Core Rulebook values, the progression rules and the export.
Set `SWSE_SYSTEM=<path to the system checkout>` to also check the export against the system's code.
