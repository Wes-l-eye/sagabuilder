# SWSE Saga Builder for Foundry VTT

Plan a Star Wars Saga Edition character level by level inside Foundry, then create it as a finished actor.
It is the same builder as the website, [saga-builder.pages.dev](https://saga-builder.pages.dev).

## Install

In Foundry, choose **Add-on Modules**, then **Install Module**, and paste this into the Manifest URL box:

```
https://raw.githubusercontent.com/Wes-l-eye/sagabuilder/foundry-release/module.json
```

You need Foundry v14 and the
[Star Wars Saga Edition system](https://github.com/Wes-l-eye/Foundry-VTT-StarWars-SagaEdition) 14.10.0 or later.

## Use

- **New character:** press **Saga Builder** at the top of the Actors tab.
- **Existing character:** open its sheet and choose **Saga Builder** from the menu in the title bar.
- **House rules:** the builder follows the ones in your world's system settings, such as merged skills (SWSE 14.10.2 or later), Skill Focus and ability points.
- When the plan is ready, open **Save & Create** and press **Create this character**.

Your plan is saved as you go. The builder always makes a new actor and never changes an existing sheet. Players need
Foundry's "Create New Actors" permission to create the character; without it, the GM can open the plan from the
player's sheet and create it.

To bring over a character from the website, copy its JSON there (**Sync**, then **Export**) and paste it under
**Save & Create**, **Import**.

## Build

`npm ci`, then `npm run build:foundry` in the repository's main folder. The module is written to `dist-foundry/`.
The source is on the `foundry-module` branch; the built files are on `foundry-release`, with one tag per version.

Unofficial fan work, not made or endorsed by Lucasfilm Ltd. or Disney. Star Wars is their trademark. The module's code
is under the [MIT license](LICENSE), which does not cover the game's rules content.
