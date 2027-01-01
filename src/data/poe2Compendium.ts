import type { CompendiumClass, CompendiumGem, CompendiumMechanic } from '../types/poe2';

export const POE2_PATCH_INFO = {
  version: '0.2.1 · Dawn of the Hunt',
  updatedAt: '2026-12-31',
  leagueName: 'Dawn of the Hunt',
  sourceNote: 'Curated PoE 2 mechanics, gem scaling, and official API schema',
};

export const COMPENDIUM_GEMS: CompendiumGem[] = [
  // Active Skill Gems
  {
    id: 'gem-spark',
    name: 'Spark',
    type: 'Active Skill',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    tier: 1,
    tags: ['Spell', 'Projectile', 'Lightning', 'Duration'],
    summary: 'Launches erratic lightning projectiles that ricochet off terrain and pierce enemies on shock or pierce support.',
    synergies: ['Archmage', 'Orb of Storms', 'Mana Tempest', 'Acceleration', 'Pierce'],
  },
  {
    id: 'gem-orb-of-storms',
    name: 'Orb of Storms',
    type: 'Active Skill',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    tier: 3,
    tags: ['Spell', 'Lightning', 'Orb', 'Chaining'],
    summary: 'Places a stationary tempest orb that fires chaining bolts each time you cast a lightning skill inside its radius.',
    synergies: ['Spark', 'Arc', 'Overabundance', 'Persistence', 'Chain'],
  },
  {
    id: 'gem-mana-tempest',
    name: 'Mana Tempest',
    type: 'Active Skill',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    tier: 9,
    tags: ['Spell', 'AoE', 'Lightning', 'Mana'],
    summary: 'Creates a storm ring that drains mana over time while empowering spells cast inside with huge added lightning damage and split chains.',
    synergies: ['Spark', 'Archmage', 'Inspiration', 'Magnified Effect'],
  },
  {
    id: 'gem-conductivity',
    name: 'Conductivity',
    type: 'Active Skill',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    tier: 7,
    tags: ['Spell', 'Curse', 'Lightning', 'AoE'],
    summary: 'Curses enemies in an area, lowering their Lightning Resistance after a short activation delay.',
    synergies: ['Heightened Curse', 'Focused Curse', 'Hex Bloom', 'Weapon Set II Curse Scaling'],
  },
  {
    id: 'gem-hammer-of-the-gods',
    name: 'Hammer of the Gods',
    type: 'Active Skill',
    attribute: 'Strength',
    weaponReq: 'Mace',
    tier: 13,
    tags: ['Attack', 'Slam', 'AoE', 'Physical', 'Cooldown'],
    summary: 'Calls down a massive celestial hammer after a brief windup for colossal single-target physical hit and ignite/bleed base damage.',
    synergies: ['Heavy Swing', 'Fist of War', 'Hourglass', 'Exploit Weakness', 'Seismic Cry'],
  },
  {
    id: 'gem-sunder',
    name: 'Sunder',
    type: 'Active Skill',
    attribute: 'Strength',
    weaponReq: 'Two-Hand Mace',
    tier: 9,
    tags: ['Attack', 'Slam', 'AoE', 'Physical', 'Payoff'],
    summary: 'Shatters the earth in a shockwave; consumes Fully Broken Armour to deal guaranteed critical strikes and trigger secondary shockwaves.',
    synergies: ['Armour Breaker', 'Upheaval', 'Brutality', 'Supercritical'],
  },
  {
    id: 'gem-armour-breaker',
    name: 'Armour Breaker',
    type: 'Active Skill',
    attribute: 'Strength',
    weaponReq: 'Mace',
    tier: 1,
    tags: ['Attack', 'Strike', 'Melee', 'Physical'],
    summary: 'Fast consecutive mace strikes that rapidly strip enemy Armour down to zero, priming Fully Broken Armour payoffs.',
    synergies: ['Splinter', 'Martial Tempo', 'Demolisher', 'Sunder'],
  },
  {
    id: 'gem-seismic-cry',
    name: 'Seismic Cry',
    type: 'Active Skill',
    attribute: 'Strength',
    weaponReq: 'Any',
    tier: 7,
    tags: ['Warcry', 'AoE', 'Physical'],
    summary: 'Exerts your next Slam attack to trigger an additional Aftershock; cooldown resets if it hits a Heavy Stunned target.',
    synergies: ['Hammer of the Gods', 'Sunder', 'Premeditation', 'Raging Cry'],
  },
  {
    id: 'gem-lightning-arrow',
    name: 'Lightning Arrow',
    type: 'Active Skill',
    attribute: 'Dexterity',
    weaponReq: 'Bow',
    tier: 1,
    tags: ['Attack', 'Projectile', 'Lightning', 'Bow'],
    summary: 'Fires a charged arrow that zaps nearby targets with chaining lightning beams and triggers planted Lightning Rods.',
    synergies: ['Lightning Rod', 'Scattershot', 'Primal Armament', 'Martial Tempo'],
  },
  {
    id: 'gem-lightning-rod',
    name: 'Lightning Rod',
    type: 'Active Skill',
    attribute: 'Dexterity',
    weaponReq: 'Bow',
    tier: 1,
    tags: ['Attack', 'Projectile', 'Lightning', 'AoE', 'Bow'],
    summary: 'Plants conductive arrows into the ground that detonate in an AoE burst each time a chaining lightning beam hits them.',
    synergies: ['Lightning Arrow', 'Orb of Storms', 'Scattershot', 'Conduction'],
  },
  {
    id: 'gem-tempest-flurry',
    name: 'Tempest Flurry',
    type: 'Active Skill',
    attribute: 'Hybrid',
    weaponReq: 'Quarterstaff',
    tier: 3,
    tags: ['Attack', 'Strike', 'Lightning', 'Melee'],
    summary: 'Multi-hit quarterstaff combo strike that accelerates attack tempo and unleashes a wide shockwave on the final strike.',
    synergies: ['Tempest Bell', 'Charged Staff', 'Martial Tempo', 'Lightning Infusion'],
  },
  {
    id: 'gem-tempest-bell',
    name: 'Tempest Bell',
    type: 'Active Skill',
    attribute: 'Hybrid',
    weaponReq: 'Quarterstaff',
    tier: 5,
    tags: ['Attack', 'Slam', 'AoE', 'Combo'],
    summary: 'Drops a resonant bell after building 4 combo hits; striking the bell sends out elemental shockwaves matching applied ailments.',
    synergies: ['Tempest Flurry', 'Ice Strike', 'Overabundance', 'Rageforged'],
  },
  {
    id: 'gem-galvanic-shards',
    name: 'Galvanic Shards',
    type: 'Active Skill',
    attribute: 'Hybrid',
    weaponReq: 'Crossbow',
    tier: 5,
    tags: ['Attack', 'Projectile', 'Lightning', 'Ammo'],
    summary: 'Loads lightning-infused shotgun bolts that fire in a cone and release chaining arcs on hit; scales with reload speed and magazine size.',
    synergies: ['Shockburst Rounds', 'Double Barrel', 'Fresh Clip', 'Lightning Penetration'],
  },
  {
    id: 'gem-spear-lightning',
    name: 'Lightning Spear',
    type: 'Active Skill',
    attribute: 'Dexterity',
    weaponReq: 'Spear',
    tier: 5,
    tags: ['Attack', 'Projectile', 'Lightning', 'Frenzy Payoff'],
    summary: 'Hurls an electrified spear that splits into seeking bolts on hit; consumes a Frenzy Charge to fire forked high-damage arcs across packs.',
    synergies: ['Combat Frenzy', 'Volt', 'Primal Armament', 'Fork'],
  },
  // Spirit Gems
  {
    id: 'gem-archmage',
    name: 'Archmage',
    type: 'Spirit',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    spiritCost: 100,
    tier: 14,
    tags: ['Persistent Buff', 'Lightning', 'Mana'],
    summary: 'While active, non-channelled spells gain substantial extra Lightning damage per 100 Maximum Mana at the cost of increased mana expenditure.',
    synergies: ['Spark', 'Eldritch Battery', 'Mind Over Matter', 'Lightning Mastery'],
  },
  {
    id: 'gem-grim-feast',
    name: 'Grim Feast',
    type: 'Spirit',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    spiritCost: 30,
    tier: 8,
    tags: ['Persistent Buff', 'Energy Shield', 'Recovery'],
    summary: 'Slain enemies drop Grim Remnants that restore Energy Shield and allow overflowing Energy Shield up to double your maximum.',
    synergies: ['Clarity', 'Mysticism', 'Energy Shield Stacking'],
  },
  {
    id: 'gem-cast-on-shock',
    name: 'Cast on Shock',
    type: 'Spirit',
    attribute: 'Intelligence',
    weaponReq: 'Any',
    spiritCost: 60,
    tier: 14,
    tags: ['Meta', 'Trigger', 'Lightning'],
    summary: 'Gains Energy whenever you Shock enemies (scaled by enemy power) and automatically triggers socketed spells at full Energy.',
    synergies: ['Lightning Conduit', 'Ball Lightning', 'Impetus', 'Energy Retention'],
  },
  {
    id: 'gem-scavenged-plating',
    name: 'Scavenged Plating',
    type: 'Spirit',
    attribute: 'Strength',
    weaponReq: 'Any',
    spiritCost: 30,
    tier: 8,
    tags: ['Persistent Buff', 'Armour', 'Armour Break'],
    summary: 'Grants stacking More Armour and Thorns whenever you Break enemy Armour, ideal for Warrior mace setups.',
    synergies: ['Armour Breaker', 'Cannibalism', 'Vitality', 'Titan Hulking Form'],
  },
  {
    id: 'gem-herald-of-ash',
    name: 'Herald of Ash',
    type: 'Spirit',
    attribute: 'Strength',
    weaponReq: 'Any',
    spiritCost: 30,
    tier: 4,
    tags: ['Persistent Buff', 'Fire', 'AoE', 'Overkill'],
    summary: 'Overkill damage from melee or slam kills ignites nearby monsters in a fiery explosion, dramatically accelerating clear speed.',
    synergies: ['Hammer of the Gods', 'Sunder', 'Magnified Effect', 'Vitality'],
  },
  {
    id: 'gem-herald-of-thunder',
    name: 'Herald of Thunder',
    type: 'Spirit',
    attribute: 'Dexterity',
    weaponReq: 'Any',
    spiritCost: 30,
    tier: 4,
    tags: ['Persistent Buff', 'Lightning', 'Attack'],
    summary: 'Killing a Shocked enemy calls down lightning bolts on nearby targets, chaining clear speed across screens.',
    synergies: ['Lightning Arrow', 'Tempest Flurry', 'Innervate', 'Lightning Infusion'],
  },
  {
    id: 'gem-wind-dancer',
    name: 'Wind Dancer',
    type: 'Spirit',
    attribute: 'Dexterity',
    weaponReq: 'Any',
    spiritCost: 30,
    tier: 4,
    tags: ['Persistent Buff', 'Evasion', 'Defensive'],
    summary: 'Builds Gale Force stages that grant More Evasion Rating; when hit in melee, unleashes a knockback gale that blinds attackers.',
    synergies: ['Ghost Dance', 'Blind', 'Maim', 'Deadeye Tailwind'],
  },
  {
    id: 'gem-combat-frenzy',
    name: 'Combat Frenzy',
    type: 'Spirit',
    attribute: 'Dexterity',
    weaponReq: 'Any',
    spiritCost: 30,
    tier: 8,
    tags: ['Persistent Buff', 'Charge Generation'],
    summary: 'Grants a Frenzy Charge on Freeze, Electrocute, or Pin with a short cooldown; pairs with Resonance for Power Charge builds.',
    synergies: ['Lightning Spear', 'Profusion', 'Electrocute', 'Pin'],
  },
  // Support Gems
  {
    id: 'sup-considered-casting',
    name: 'Considered Casting',
    type: 'Support',
    attribute: 'Intelligence',
    weaponReq: 'Spells',
    manaMultiplier: 115,
    tier: 2,
    tags: ['Spell', 'More Damage'],
    summary: 'Grants 40% More Spell Damage in exchange for 15% Less Cast Speed — strongest raw multiplier for self-cast spells.',
    synergies: ['Spark', 'Arc', 'Comet'],
  },
  {
    id: 'sup-controlled-destruction',
    name: 'Controlled Destruction',
    type: 'Support',
    attribute: 'Intelligence',
    weaponReq: 'Spells',
    manaMultiplier: 120,
    tier: 2,
    tags: ['Spell', 'Non-Crit'],
    summary: 'Grants 30% More Spell Damage but prevents the supported skill from dealing Critical Hits. Optimal for non-crit Archmage.',
    synergies: ['Spark', 'Archmage', 'Non-Crit Stormweaver'],
  },
  {
    id: 'sup-acceleration',
    name: 'Acceleration',
    type: 'Support',
    attribute: 'Dexterity',
    weaponReq: 'Projectiles',
    manaMultiplier: 100,
    tier: 1,
    tags: ['Projectile', 'Speed'],
    summary: '40% More Projectile Speed — massively increases Spark coverage and hits per cast in enclosed maps.',
    synergies: ['Spark', 'Lightning Arrow', 'Lightning Spear'],
  },
  {
    id: 'sup-heavy-swing',
    name: 'Heavy Swing',
    type: 'Support',
    attribute: 'Strength',
    weaponReq: 'Melee',
    manaMultiplier: 110,
    tier: 2,
    tags: ['Melee', 'Physical'],
    summary: '35% More Melee Physical Damage with 10% Less Attack Speed; core staple for Slam & Hammer of the Gods builds.',
    synergies: ['Hammer of the Gods', 'Sunder', 'Earthshatter'],
  },
  {
    id: 'sup-hourglass',
    name: 'Hourglass',
    type: 'Support',
    attribute: 'Intelligence',
    weaponReq: 'Cooldown Skills',
    manaMultiplier: 120,
    tier: 3,
    tags: ['Cooldown', 'Burst'],
    summary: 'Grants 40% More Damage to supported skill while adding +10 seconds to its cooldown — huge burst on Hammer of the Gods.',
    synergies: ['Hammer of the Gods', 'Comet', 'Bossing Set II'],
  },
  {
    id: 'sup-martial-tempo',
    name: 'Martial Tempo',
    type: 'Support',
    attribute: 'Dexterity',
    weaponReq: 'Attacks',
    manaMultiplier: 110,
    tier: 1,
    tags: ['Attack', 'Speed'],
    summary: '25% More Attack Speed with zero damage penalty — universal feel-good support for fast clearing and animation cancel.',
    synergies: ['Lightning Arrow', 'Armour Breaker', 'Tempest Flurry'],
  },
  {
    id: 'sup-primal-armament',
    name: 'Primal Armament',
    type: 'Support',
    attribute: 'Dexterity',
    weaponReq: 'Weapon Attacks',
    manaMultiplier: 120,
    tier: 2,
    tags: ['Attack', 'Elemental'],
    summary: '25% More Weapon Elemental Damage on supported attacks.',
    synergies: ['Lightning Arrow', 'Lightning Spear', 'Galvanic Shards'],
  },
  {
    id: 'sup-inspiration',
    name: 'Inspiration',
    type: 'Support',
    attribute: 'Intelligence',
    weaponReq: 'Any Skill',
    manaMultiplier: 60,
    tier: 2,
    tags: ['Mana Efficiency'],
    summary: 'Reduces Cost of supported skills by 40% — essential for high-level gem setups and Archmage Mana Tempest sustainability.',
    synergies: ['Mana Tempest', 'Spark', 'High-Level +Gem Skills'],
  },
];

export const COMPENDIUM_MECHANICS: CompendiumMechanic[] = [
  {
    id: 'mech-spirit',
    title: 'Spirit Reservation Budget',
    category: 'Core Systems',
    patchTag: 'PoE 2 Core',
    summary: 'Persistent buffs, heralds, minions, and meta-triggers reserve Spirit rather than Mana. Base campaign progression grants 100 Spirit; Sceptres, Body Armour, and Amulets roll flat +Spirit.',
    formulaOrRule: 'Available Spirit = Base (100) + Gear Spirit - Sum(Active Persistent Skill Costs + Support Spirit Multipliers)',
    builderTakeaway: 'Never leave 30+ Spirit unspent — even a 30-Spirit defensive layer (Grim Feast, Wind Dancer, or Scavenged Plating) drastically raises map survival.',
  },
  {
    id: 'mech-gemcutting',
    title: 'Gemcutting & Direct Skill Sockets',
    category: 'Core Systems',
    patchTag: 'PoE 2 Core',
    summary: 'Support Gems socket directly into each Active Skill Gem (up to 5 support sockets via Jeweller’s Orbs) instead of armour links. Standard Support Gems are unique across your entire build (except via Gemling Legionnaire).',
    formulaOrRule: 'Each Support Gem can only be equipped once across all active skills; plan priority allocation for Martial Tempo, Inspiration, and Primal Armament.',
    builderTakeaway: 'When upgrading a 4-link to a 5-link (Greater/Perfect Jeweller’s Orb), prioritize your primary single-target skill first before utility skills.',
  },
  {
    id: 'mech-weapon-sets',
    title: 'Dual Weapon Set Passive Specialization',
    category: 'Core Systems',
    patchTag: 'PoE 2 Core',
    summary: 'Up to 24 Passive Skill Points can be assigned exclusively to Weapon Set I or Weapon Set II. Skills automatically swap weapon sets on cast/attack with zero manual toggle.',
    formulaOrRule: 'Weapon Set I = Clear Speed / Projectile / AoE branches · Weapon Set II = Bossing / Curse Effect / Exposure / Cooldown branches',
    builderTakeaway: 'Put Conductivity or Seismic Cry on Weapon Set II with dedicated Curse Magnitude or Warcry/Shock Effect passive branches for free boss DPS.',
  },
  {
    id: 'mech-armour-break',
    title: 'Armour Formula & Fully Broken Armour',
    category: 'Combat & Ailments',
    patchTag: '0.2.x Updated',
    summary: 'Armour mitigates smaller Physical hits much better than massive boss slams. On enemies, stripping Armour to zero applies Fully Broken Armour (+20% increased Physical damage taken and unlocks payoff skills like Sunder).',
    formulaOrRule: 'Physical Reduction = Armour / (Armour + 10 × Raw Hit Damage) · Cap 90%',
    builderTakeaway: 'Against Pinnacle slams, flat Physical Damage Taken as Elemental, Block, or high Life/ES pool protects far better than raw Armour alone.',
  },
  {
    id: 'mech-ailments',
    title: 'Heavy Stun, Freeze & Electrocute Buildup',
    category: 'Combat & Ailments',
    patchTag: '0.2.x Updated',
    summary: 'Crowd control uses cumulative threshold bars on bosses rather than instant perma-lock. After a Heavy Stun or Freeze ends, bosses gain temporary buildup resistance.',
    formulaOrRule: 'Ailment Threshold scales with Maximum Life (or Energy Shield via specific passives). Shock increases damage taken by 20% base (scaled by Shock Magnitude).',
    builderTakeaway: 'CI / low-Life ES builds MUST allocate Stun/Ailment Threshold from Energy Shield (e.g., Icebreaker / Practical Application) or take a Stun Charm.',
  },
  {
    id: 'mech-dodge-roll',
    title: 'Dodge Roll i-Frames & Animation Cancel',
    category: 'Combat & Ailments',
    patchTag: 'PoE 2 Core',
    summary: 'Dodge Roll has zero cooldown, grants invulnerability frames against strikes and projectiles (not AoE slams unless Acrobatics/Evasion applies), and cancels long skill windups instantly.',
    formulaOrRule: 'Movement Speed directly accelerates Dodge Roll travel distance and recovery tempo.',
    builderTakeaway: '30%+ Movement Speed on Boots is both an offensive clear stat and your strongest defensive layer in Pinnacle encounters.',
  },
  {
    id: 'mech-resistances',
    title: 'Endgame Resistance Penalties & Chaos Scaling',
    category: 'Defenses',
    patchTag: '0.2.x Endgame',
    summary: 'Campaign & Cruel acts apply cumulative -60% Elemental Resistance penalty. Endgame Waystones (T11–T16) feature frequent Chaos and Elemental Penetration mods.',
    formulaOrRule: 'Target 75% Fire / Cold / Lightning (90%+ uncapped for Elemental Weakness Waystones) and 50–75% Chaos Resistance for T15+ comfort.',
    builderTakeaway: 'Use Rune sockets (Iron / Glacial / Storm / Desert Runes or Soul Cores) as flexible resistance plugs while upgrading rare jewelry.',
  },
  {
    id: 'mech-sekhemas',
    title: 'Trial of the Sekhemas & Honour Mechanics',
    category: 'Endgame & Crafting',
    patchTag: '0.2.x Updated',
    summary: 'Maximum Honour equals combined Maximum Life + Maximum Energy Shield. Honour Resistance caps at 75% via Relics and dramatically lowers Honour lost from traps and hits.',
    formulaOrRule: 'Honour Damage Taken = Raw Hit After Defenses × (1 - Honour Resistance)',
    builderTakeaway: 'If your Playstyle Focus is Trial of the Sekhemas, prioritize Evasion/ES overflow (Grim Feast) and movement speed over pure Armour facetanking.',
  },
];

export const COMPENDIUM_CLASSES: CompendiumClass[] = [
  {
    name: 'Sorceress',
    primaryAttributes: 'Intelligence',
    playstyleIdentity: 'Elemental spellcasting, Archmage mana scaling, Exposure & Arcane Surge.',
    ascendancies: [
      { name: 'Stormweaver', signature: 'Double Shock, Arcane Surge scaling, Elemental Storms on crit' },
      { name: 'Chronomancer', signature: 'Time Freeze, Temporal Rift reset, Cooldown reset chance' },
      { name: 'Disciple of Varashta', signature: 'Astral channeling & arcane resonance conduits' },
    ],
  },
  {
    name: 'Warrior',
    primaryAttributes: 'Strength',
    playstyleIdentity: 'Heavy Slams, Armour Breaking, Warcry exerts, Block & Heavy Stun payoffs.',
    ascendancies: [
      { name: 'Titan', signature: 'Hulking Form (+50% small passive effect), Crushing Impacts, Aftershocks' },
      { name: 'Warbringer', signature: 'Jade Heritage, Armour Break below zero, Ancestral Spirit Totems' },
      { name: 'Smith of Kitava', signature: 'Forged Body Armour custom smithing & Fire resistance overcap scaling' },
    ],
  },
  {
    name: 'Ranger',
    primaryAttributes: 'Dexterity',
    playstyleIdentity: 'High-tempo Bow projectiles, Tailwind velocity, Poison/Flask utility & Evasion.',
    ascendancies: [
      { name: 'Deadeye', signature: 'Gathering Winds (Tailwind), +1 Projectile, Point Blank / Far Shot' },
      { name: 'Pathfinder', signature: 'Double Poison stacks, Concoction skills, Movement penalty immunity' },
    ],
  },
  {
    name: 'Monk',
    primaryAttributes: 'Dexterity / Intelligence',
    playstyleIdentity: 'Quarterstaff melee-elemental combos, Power Charges, Spirit from body armour.',
    ascendancies: [
      { name: 'Invoker', signature: 'Lead me through Grace (Spirit from EV/ES), Unbound Avatar, Crit ignores res' },
      { name: 'Acolyte of Chayula', signature: 'Darkness resource replacing Spirit, Chaos leech & Flames of Chayula' },
      { name: 'Martial Artist', signature: 'Unarmed & rapid combo posture scaling' },
    ],
  },
  {
    name: 'Witch',
    primaryAttributes: 'Intelligence',
    playstyleIdentity: 'Minion armies, Demon Form, Life-cost Blood magic & Chaos/Curse control.',
    ascendancies: [
      { name: 'Infernalist', signature: 'Demon Form, Hellhound damage split, Pyromantic Pact' },
      { name: 'Blood Mage', signature: 'Life Remnants overflow, Spell Crit Damage from Life, Sanguimancy' },
      { name: 'Lich', signature: 'Unholy Might aura, Jewel socket scaling, Eternal Life protection' },
    ],
  },
  {
    name: 'Mercenary',
    primaryAttributes: 'Strength / Dexterity',
    playstyleIdentity: 'Crossbow ammo swapping, Grenades, Culling/Decimating Strike & Gem scaling.',
    ascendancies: [
      { name: 'Witchhunter', signature: 'Sorcery Ward barrier, Zealous Inquisition explosions, Concentration break' },
      { name: 'Gemling Legionnaire', signature: '+1 Max Skill level, duplicate Support Gems, doubled Attribute bonuses' },
      { name: 'Tactician', signature: 'Pin immobilization, Banner/Totem coordination, reduced Spirit reservation' },
    ],
  },
  {
    name: 'Huntress',
    primaryAttributes: 'Dexterity',
    playstyleIdentity: 'Hybrid melee-ranged Spears, Buckler Parry, Frenzy Charge payoffs & Bleed.',
    ascendancies: [
      { name: 'Amazon', signature: 'Accuracy-to-Crit scaling, Open Weakness boss burst, Elemental Infusion' },
      { name: 'Ritualist', signature: 'Third Ring slot, +25% Ring/Amulet bonus, Ritual Sacrifice stolen mods' },
      { name: 'Spirit Walker', signature: 'Spectral companion channeling & nature conduits' },
    ],
  },
  {
    name: 'Druid',
    primaryAttributes: 'Strength / Intelligence',
    playstyleIdentity: 'Shapeshifting (Bear/Wolf), nature storms, hybrid slam-and-spell combos.',
    ascendancies: [
      { name: 'Shaman', signature: 'Elemental storm totems & primal spirit channeling' },
      { name: 'Oracle', signature: 'Foresight buffs, fate triggers & spell-attack convergence' },
    ],
  },
  {
    name: 'Shadow',
    primaryAttributes: 'Dexterity / Intelligence',
    playstyleIdentity: 'Daggers, Traps, Stealth ambush windows & lethal Critical Strikes.',
    ascendancies: [
      { name: 'Assassin', signature: 'Guaranteed ambush crits, lethal poison & elusive scaling' },
      { name: 'Infiltrator', signature: 'Shadow shroud stealth & trap detonation chains' },
    ],
  },
  {
    name: 'Duelist',
    primaryAttributes: 'Strength / Dexterity',
    playstyleIdentity: 'Swords, Axes, stance dancing, Parry counters & sustained melee momentum.',
    ascendancies: [
      { name: 'Knight', signature: 'Shield mastery, retaliatory ripostes & fortified defenses' },
      { name: 'Master at Arms', signature: 'Weapon-swap combo mastery & versatile martial scaling' },
    ],
  },
];

export const SAMPLE_CLIPBOARD_ITEMS: { label: string; slotHint: string; rawText: string }[] = [
  {
    label: 'Endgame Archmage Wand (+5 Lightning)',
    slotHint: 'MainHand (Stormweaver)',
    rawText: `Item Class: Wands
Rarity: Rare
Stormcall Spire
Siphoning Wand
--------
Item Level: 82
--------
Grants Skill: Level 19 Power Siphon (implicit)
--------
+5 to Level of all Lightning Spell Skills
118% increased Spell Damage
+158 to maximum Mana
26% increased Cast Speed
+31 to Intelligence
Gain 14% of Damage as Extra Lightning Damage`,
  },
  {
    label: 'High-Spirit Energy Shield Amulet',
    slotHint: 'Amulet (All Builds)',
    rawText: `Item Class: Amulets
Rarity: Rare
Aether Torc
Solar Amulet
--------
Item Level: 81
--------
+15 to Spirit (implicit)
--------
+44 to Spirit
+134 to maximum Mana
+92 to maximum Life
+38% to Chaos Resistance
+32% to Cold Resistance
+3 to Level of all Spell Skills`,
  },
  {
    label: 'Colossal Two-Hand Cultist Greathammer',
    slotHint: 'MainHand (Titan Warrior)',
    rawText: `Item Class: Two Hand Maces
Rarity: Rare
Cataclysm Maul
Cultist Greathammer
--------
Quality: +20% (augmented)
Physical Damage: 468-742 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.15
--------
Sockets: S S
--------
Item Level: 82
--------
Strikes deal Splash damage (implicit)
--------
172% increased Physical Damage
Adds 42 to 76 Physical Damage
+6 to Level of all Melee Skills
+38 to Strength
14% increased Attack Speed
+29% to Fire Resistance`,
  },
  {
    label: '35% MS Triple-Res Evasion Boots',
    slotHint: 'Boots (Deadeye / Evasion)',
    rawText: `Item Class: Boots
Rarity: Rare
Gale Striders
Lizardscale Boots
--------
Quality: +20% (augmented)
Evasion Rating: 312 (augmented)
--------
Sockets: S
--------
Item Level: 81
--------
35% increased Movement Speed
+118 to maximum Life
+41% to Fire Resistance
+36% to Lightning Resistance
+28% to Chaos Resistance
+24 to Dexterity`,
  },
];
