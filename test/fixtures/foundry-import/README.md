# Foundry v14 import test

Five Saga Builder exports for checking the import into the SWSE system (branch `v14-finish`) in
Foundry v14. Regenerate them with `npm run fixtures`; `npm test` fails if they go stale.

| File | Character | Builder expects (level / HP / BAB) | What it checks |
|---|---|---|---|
| 1-jedi-1.json | Human Jedi 1 | 1 / 31 / 1 | species, starting feats, Force Training, a talent, powers, a lightsaber |
| 2-jedi-knight-8.json | Human Jedi 7, Jedi Knight 1 | 8 / 80 / 8 | prestige class, five talents, three Jedi bonus feats, two Force powers, ability increases at 4 and 8, rolled HP per level |
| 3-bothan-noble-negative-con.json | Bothan Noble 3, Con 4 | 3 / 17 / 2 | negative Con: 18 - 3 at 1st level, then 1 HP a level (minimum); 8 trained skills |
| 4-droid-soldier-2.json | 4th-Degree Droid Soldier 2 | 2 / 36 / 2 | no Constitution, walking locomotion (speed 6), class bonus feat with a choice (Weapon Focus (Rifles)) |
| 5-scoundrel-soldier-multiclass.json | Human Scoundrel 1, Soldier 3 | 4 / 44 / 3 | multiclass starting feat, Toughness, armor, Int increase at 4 adds no trained skill |

## Steps

1. In a test world (not a campaign world), create a Script macro and paste `import-macro.js`.
2. For each file, run the macro, paste the file's whole JSON and import.
3. Open the new actor and note level, HP (current and max), Force Points, BAB, speed, Fortitude,
   Reflex, Will, damage threshold, trained skills, feats, talents, and whether weapons, armor and a
   droid's locomotion are equipped. The macro logs "Saga Builder import: expected … Foundry …" in the
   console (F12), with "differs:" naming any value that doesn't match.
4. Note any problem the macro reports, and any "remaining" picks or other warning the sheet shows.

## Known system-side differences (not builder bugs)

- The system ignores a negative Con modifier for HP (`Math.max(con.mod, 0)` in health.mjs), so
  test 3 will show more HP in Foundry than the builder's 17.
- The system gives extra trained skills when Intelligence goes up later, so test 5 (Int 13 to 14
  at level 4) may show "Remaining Trained Skills: 1". This build follows the ruling that it doesn't.
- Adding a droid logs three "attempted to add" warnings for "Optional Rules": the system's
  "Droid Traits" item names traits that its compendium doesn't have.
