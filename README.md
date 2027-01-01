# Path of Mastery

A Path of Exile 2 build workbench. It syncs a character through the official OAuth API, or imports a Path of Mastery / PoE 2 Build Planner JSON file, and keeps the HUD, security checks, and stat engine on one tree.

Not affiliated with Grinding Gear Games. Path of Exile is a trademark of Grinding Gear Games.

## Patch pin

Passive tree data is the official `grindinggear/poe2-skilltree-export` commit `1a72b08b75823aae3110523a81f164a99511e7e7` (message `1.0.1`).

- Compact snapshot: [game-data/sources/passive-tree-1.0.1.json](game-data/sources/passive-tree-1.0.1.json) and [public/game-data/passive-tree.json](public/game-data/passive-tree.json).
- Canvas bundle: `public/game-data/poe2-passive-tree.json`, written by `npm run ingest:gamedata`. Ingest refuses the export if the patch string is not `1.0.1`.

Unknown passive hashes stay unresolved. They are not replaced with made-up nodes.

Gem and mechanic notes in the bundle are curated. They are not a datamine. Live league names are not fetched: `GET /league` needs the `service:leagues` scope, which this app does not request.

## What is calculated

Strict Verified mode:

- Maximum life, when level is at least 1: **28** at level 1 before Strength, **+12** on each level-up, **+2** per Strength (Giant's Blood uses **+1**), plus flat life on gear and allocated passives. `% increased/reduced` and parsed `% more/less` on those lines are applied. Chaos Inoculation forces life to **1**.
- Energy Shield, armour, evasion, and mana from the same gear and passive lines, including base conversion (Eldritch Battery, Iron Reflexes) before increased scaling.
- Spirit from quest bonus, gear, and allocated passives, minus reservations.
- Resistance totals from the selected campaign stage, quest rewards, gear, and passives. The stage is an explicit setting, not a hidden penalty.
- A primary DPS figure only when the import already carried one. It is not multiplied into a new sheet number in Strict mode.

Projected Estimates mode is a separate, labeled panel. Armour mitigation and blended EHP there are estimates against a reference hit. They are not a character sheet.

Heuristic passive swaps and anoint suggestions are labeled suggestions. They are not calculated refunds.

## What the server keeps

- OAuth cookies are `HttpOnly` and `SameSite=Lax`. `Secure` is set only on HTTPS.
- On a public `https` `APP_URL`, AI routes require a Path of Exile session before a provider key is spent. Loopback can use the proxy without that session when `APP_URL` is not https.
- The AI proxy is rate limited. User-Agent to `api.pathofexile.com` is `OAuth {clientId}/1.0.0 (contact: {email}) PathOfMastery`.
- The process keeps a local roster in `data/path-of-mastery-store.json`. That file is created at runtime and is not a shared gear database. Do not commit it.

## Run

```bash
npm install
npm run ingest:gamedata
npm test
npm run dev
```

`npm start` runs the TypeScript server with `tsx`.
