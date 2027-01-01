# Path of Mastery

A Path of Exile 2 build workbench. It syncs a character through the official OAuth API, or imports a Path of Mastery JSON file, and shows only numbers that can be checked.

Not affiliated with Grinding Gear Games. Path of Exile is a trademark of Grinding Gear Games.

## Patch pin

Passive tree data is the official `grindinggear/poe2-skilltree-export` commit `1a72b08b75823aae3110523a81f164a99511e7e7` (message `1.0.1`). The compact copy is [game-data/sources/passive-tree-1.0.1.json](game-data/sources/passive-tree-1.0.1.json). Ingest refuses the file if that patch string changes or a notable/keystone has no name.

Gem and mechanic notes in the bundle are curated. They are not a datamine. Live league names are not fetched: `GET /league` needs the `service:leagues` scope, which this app does not request.

## What is calculated

- Maximum life, when level is at least 1: **28** at level 1 before Strength, **+12** on each level-up, **+2** per Strength, plus flat life on gear and allocated passives. `% increased/reduced maximum Life` on allocated passive lines is applied. Chaos Inoculation forces life to **1**.
- Energy Shield, armour, and evasion from flats on gear and allocated passives, plus `% increased` on those passive lines only.
- Spirit from the saved base plus flat Spirit on gear, allocated passives, and support text that literally says `+N Spirit`. Official sync leaves base Spirit at 0 and says quest Spirit is missing.
- Resistance bonuses as a sum of gear and allocated passives. No difficulty penalty is applied.
- Weapon panel damage when the item text already prints physical or elemental damage and attacks per second.
- A skill DPS number only when the import already carried `estimatedDps`. It is labeled as reported, not recalculated.
- An item verdict from the sign of parsed deltas (life, Energy Shield, mana, armour, evasion, Spirit, resistances, gem levels, spell damage, speed, attributes, and weapon-panel damage). Upgrade means every non-zero delta is positive. Sidegrade means they disagree. This is not skill DPS.

## What is refused

- Primary skill DPS. It stays “not calculated” until it can be derived from the skill and the weapon. A node count is not a DPS multiplier.
- Effective HP.
- A mana total. Intelligence adds 2 mana, and that subtotal is shown, but there is no sourced mana-per-level in the 1.0.1 tree file.
- Anoint recipes, rune magnitudes, and invented passive refunds. The tree tab either draws the resolved 1.0.1 tree or says tree data is not loaded.
- Passive hashes that are not in the pinned tree. They are listed as unresolved. They are not replaced with made-up nodes.
- Calling the JSON importer an official BuildPlanner or Path of Building format. Path of Building codes are rejected.

## Run

```bash
npm install
npm test
npm run dev
```

`npm start` runs the TypeScript server with `tsx`. Builds stay in this browser’s `localStorage`. The server does not keep a shared gear file.

Set `POE_CLIENT_ID`, `POE_CLIENT_SECRET`, and `POE_CONTACT_EMAIL`. The client sends `OAuth {clientId}/1.0.0 (contact: {email}) PathOfMastery`. On a public `https` `APP_URL`, AI routes require a Path of Exile session and are limited to 20 requests per 10 minutes per IP. Loopback can use the proxy without that session. Built-in advice never leaves the browser.
