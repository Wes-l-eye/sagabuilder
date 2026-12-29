# Foundry v14 import test

Five Saga Builder exports for checking the import into the SWSE system (branch `v14-finish`) in
Foundry v14. Regenerate them with `npm run fixtures`; `npm test` fails if they go stale.

| File | Character | Builder expects (level / HP / BAB) | What it checks |
|---|---|---|---|
| 1-jedi-1.json | Human Jedi 1 | 1 / 31 / 1 | species, starting feats, Force Training, a talent, powers, a lightsaber |
| 2-jedi-knight-8.json | Human Jedi 7, Jedi Knight 1 | 8 / 80 / 8 | prestige class, four talents, ability increases at 4 and 8, rolled HP per level |
| 3-bothan-noble-negative-con.json | Bothan Noble 3, Con 4 | 3 / 17 / 2 | negative Con: 18 - 3 at 1st level, then 1 HP a level (minimum) |
| 4-droid-soldier-2.json | 4th-Degree Droid Soldier 2 | 2 / 36 / 2 | no Constitution, class bonus feat with a choice (Weapon Focus (Rifles)) |
| 5-scoundrel-soldier-multiclass.json | Human Scoundrel 1, Soldier 3 | 4 / 44 / 3 | multiclass starting feat, Toughness, armor, Int increase at 4 adds no trained skill |

## Steps

1. In a test world (not a campaign world), create a Script macro and paste `import-macro.js`.
2. For each file, run the macro, paste the file's whole JSON and import.
3. Open the new actor and note level, HP max, BAB, Fortitude, Reflex, Will, damage threshold,
   trained skills, feats and talents. The macro also logs "Saga Builder import: expected … Foundry …"
   in the console (F12).
4. Note any item the macro reports as not found, and any warning the sheet shows.

## Known system-side differences (not builder bugs)

- The system ignores a negative Con modifier for HP (`Math.max(con.mod, 0)` in health.mjs), so
  test 3 will show more HP in Foundry than the builder's 17.
- The upload path doesn't record which feats came from a class's starting feats, so the sheet may
  warn about extra feats.
- Ability increases are folded into the base scores, so the sheet may show unspent increases.
