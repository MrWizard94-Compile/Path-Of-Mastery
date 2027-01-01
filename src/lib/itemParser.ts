import type {
  BuildMetrics,
  ItemRarity,
  ItemSlot,
  ItemStats,
  Poe2Build,
  PoeItem,
  UpgradeDelta,
  UpgradeEvaluation,
} from '../types/poe2.ts';
import { emptyStats } from './stats.ts';

const ITEM_CLASS_TO_SLOT: Record<string, ItemSlot> = {
  wands: 'MainHand',
  sceptres: 'MainHand',
  staves: 'MainHand',
  quarterstaves: 'MainHand',
  bows: 'MainHand',
  crossbows: 'MainHand',
  spears: 'MainHand',
  'two hand maces': 'MainHand',
  'one hand maces': 'MainHand',
  'one hand swords': 'MainHand',
  'two hand swords': 'MainHand',
  'one hand axes': 'MainHand',
  'two hand axes': 'MainHand',
  daggers: 'MainHand',
  flails: 'MainHand',
  foci: 'OffHand',
  focus: 'OffHand',
  shields: 'OffHand',
  bucklers: 'OffHand',
  quivers: 'OffHand',
  helmets: 'Helmet',
  'body armours': 'BodyArmour',
  gloves: 'Gloves',
  boots: 'Boots',
  amulets: 'Amulet',
  rings: 'Ring1',
  belts: 'Belt',
};

function inferSlot(itemClassLine: string, baseType: string): ItemSlot {
  const normalizedClass = itemClassLine.replace(/^Item Class:\s*/i, '').trim().toLowerCase();
  if (ITEM_CLASS_TO_SLOT[normalizedClass]) {
    return ITEM_CLASS_TO_SLOT[normalizedClass];
  }
  const lower = `${normalizedClass} ${baseType}`.toLowerCase();
  if (lower.includes('wand') || lower.includes('staff') || lower.includes('bow') || lower.includes('mace') || lower.includes('hammer') || lower.includes('spear') || lower.includes('crossbow') || lower.includes('sceptre')) return 'MainHand';
  if (lower.includes('focus') || lower.includes('quiver') || lower.includes('shield') || lower.includes('buckler')) return 'OffHand';
  if (lower.includes('helm') || lower.includes('tiara') || lower.includes('hood') || lower.includes('crown') || lower.includes('circlet')) return 'Helmet';
  if (lower.includes('robe') || lower.includes('cuirass') || lower.includes('vest') || lower.includes('armour') || lower.includes('coat') || lower.includes('plate')) return 'BodyArmour';
  if (lower.includes('glove') || lower.includes('gauntlet') || lower.includes('mitt') || lower.includes('bracer')) return 'Gloves';
  if (lower.includes('boot') || lower.includes('greave') || lower.includes('slipper')) return 'Boots';
  if (lower.includes('amulet') || lower.includes('talisman')) return 'Amulet';
  if (lower.includes('ring')) return 'Ring1';
  if (lower.includes('belt') || lower.includes('sash')) return 'Belt';
  return 'MainHand';
}

function parseNumber(match: RegExpMatchArray | null, group = 1): number {
  if (!match || !match[group]) return 0;
  const val = Number.parseFloat(match[group]);
  return Number.isFinite(val) ? val : 0;
}

export function extractStatsFromModLines(lines: string[], extra: Partial<ItemStats> = {}): ItemStats {
  const stats = emptyStats(extra);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Flat stats
    if (/maximum Life/i.test(line)) stats.life += parseNumber(line.match(/\+(\d+)\s+to\s+maximum Life/i));
    if (/maximum Energy Shield/i.test(line)) stats.energyShield += parseNumber(line.match(/\+(\d+)\s+to\s+maximum Energy Shield/i));
    if (/^Energy Shield:\s*(\d+)/i.test(line)) stats.energyShield = Math.max(stats.energyShield, parseNumber(line.match(/^Energy Shield:\s*(\d+)/i)));
    if (/maximum Mana/i.test(line)) stats.mana += parseNumber(line.match(/\+(\d+)\s+to\s+maximum Mana/i));
    if (/^Armour:\s*(\d+)/i.test(line)) stats.armour = Math.max(stats.armour, parseNumber(line.match(/^Armour:\s*(\d+)/i)));
    if (/\+(\d+)\s+to\s+Armour/i.test(line)) stats.armour += parseNumber(line.match(/\+(\d+)\s+to\s+Armour/i));
    if (/^Evasion Rating:\s*(\d+)/i.test(line)) stats.evasion = Math.max(stats.evasion, parseNumber(line.match(/^Evasion Rating:\s*(\d+)/i)));
    if (/\+(\d+)\s+to\s+Evasion Rating/i.test(line)) stats.evasion += parseNumber(line.match(/\+(\d+)\s+to\s+Evasion Rating/i));
    if (/^Spirit:\s*(\d+)/i.test(line)) stats.spirit = Math.max(stats.spirit, parseNumber(line.match(/^Spirit:\s*(\d+)/i)));
    if (/to\s+Spirit/i.test(line)) stats.spirit += parseNumber(line.match(/\+(\d+)\s+to\s+Spirit/i));

    // Resistances (single, dual, and all-elemental)
    if (/to\s+all Elemental Resistances/i.test(line)) {
      const allRes = parseNumber(line.match(/\+(\d+)%\s+to\s+all Elemental Resistances/i));
      stats.fireRes += allRes;
      stats.coldRes += allRes;
      stats.lightningRes += allRes;
    } else if (/\+(\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances?/i.test(line)) {
      const m = line.match(/\+(\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances?/i);
      if (m) {
        const val = Number(m[1]);
        for (const elem of [m[2].toLowerCase(), m[3].toLowerCase()]) {
          if (elem === 'fire') stats.fireRes += val;
          else if (elem === 'cold') stats.coldRes += val;
          else if (elem === 'lightning') stats.lightningRes += val;
          else if (elem === 'chaos') stats.chaosRes += val;
        }
      }
    } else {
      if (/Fire Resistance/i.test(line)) stats.fireRes += parseNumber(line.match(/\+(\d+)%\s+to\s+Fire Resistance/i));
      if (/Cold Resistance/i.test(line)) stats.coldRes += parseNumber(line.match(/\+(\d+)%\s+to\s+Cold Resistance/i));
      if (/Lightning Resistance/i.test(line)) stats.lightningRes += parseNumber(line.match(/\+(\d+)%\s+to\s+Lightning Resistance/i));
      if (/Chaos Resistance/i.test(line)) stats.chaosRes += parseNumber(line.match(/\+(\d+)%\s+to\s+Chaos Resistance/i));
    }

    // Attributes (single, dual, and all-attributes)
    if (/to\s+all Attributes/i.test(line)) {
      const allAttr = parseNumber(line.match(/\+(\d+)\s+to\s+all Attributes/i));
      stats.strength += allAttr;
      stats.dexterity += allAttr;
      stats.intelligence += allAttr;
    } else if (/\+(\d+)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)/i.test(line)) {
      const m = line.match(/\+(\d+)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)/i);
      if (m) {
        const val = Number(m[1]);
        for (const attr of [m[2].toLowerCase(), m[3].toLowerCase()]) {
          if (attr === 'strength') stats.strength += val;
          else if (attr === 'dexterity') stats.dexterity += val;
          else if (attr === 'intelligence') stats.intelligence += val;
        }
      }
    } else {
      if (/to\s+Strength/i.test(line)) stats.strength += parseNumber(line.match(/\+(\d+)\s+to\s+Strength/i));
      if (/to\s+Dexterity/i.test(line)) stats.dexterity += parseNumber(line.match(/\+(\d+)\s+to\s+Dexterity/i));
      if (/to\s+Intelligence/i.test(line)) stats.intelligence += parseNumber(line.match(/\+(\d+)\s+to\s+Intelligence/i));
    }

    // Offense
    if (/increased Spell Damage/i.test(line)) stats.spellDamagePct += parseNumber(line.match(/(\d+)%\s+increased Spell Damage/i));
    if (/increased (Lightning|Fire|Cold|Elemental) Damage/i.test(line) || /Damage with Bow Skills/i.test(line)) {
      stats.elementalDamagePct += parseNumber(line.match(/(\d+)%\s+increased/i));
    }
    if (/to Level of all .*Skills/i.test(line)) {
      stats.gemLevels += parseNumber(line.match(/\+(\d+)\s+to Level of all/i));
    }
    if (/increased (Cast|Attack) Speed/i.test(line)) {
      stats.castOrAttackSpeedPct += parseNumber(line.match(/(\d+)%\s+increased (?:Cast|Attack) Speed/i));
    }
    if (/increased Movement Speed/i.test(line)) {
      stats.movementSpeedPct += parseNumber(line.match(/(\d+)%\s+increased Movement Speed/i));
    }
    if (/Critical Hit Chance/i.test(line) && /\+([\d.]+)%/i.test(line)) {
      stats.critChancePct += parseNumber(line.match(/\+([\d.]+)%/i));
    }
    if (/Rarity of Items found/i.test(line)) {
      stats.rarityFindPct += parseNumber(line.match(/(\d+)%\s+increased Rarity/i));
    }
    if (/Adds (\d+) to (\d+) (Lightning|Fire|Cold) Damage/i.test(line)) {
      const m = line.match(/Adds (\d+) to (\d+) (?:Lightning|Fire|Cold) Damage/i);
      if (m) {
        stats.elementalDps += (Number(m[1]) + Number(m[2])) / 2;
      }
    }
    if (/Adds (\d+) to (\d+) Physical Damage to Attacks/i.test(line)) {
      const m = line.match(/Adds (\d+) to (\d+) Physical Damage/i);
      if (m) {
        stats.physicalDps += (Number(m[1]) + Number(m[2])) / 2;
      }
    }
  }

  return stats;
}

/**
 * Parses a raw Path of Exile 2 item copied via Ctrl+C in-game into a structured PoeItem.
 * Supports weapons, armours, jewellery, runes, implicits, and explicit affixes.
 */
export function parsePoe2ClipboardItem(rawText: string, slotOverride?: ItemSlot): PoeItem {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned || cleaned.length < 8) {
    throw new Error('Paste a valid Path of Exile 2 item (Ctrl+C in game) to analyze.');
  }

  const sections = cleaned
    .split(/^-{4,}$/m)
    .map((sec) =>
      sec
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    )
    .filter((sec) => sec.length > 0);

  if (sections.length === 0) {
    throw new Error('Could not recognize Path of Exile 2 item sections.');
  }

  const headerLines = sections[0];
  let itemClassLine = '';
  let rarity: ItemRarity = 'Rare';
  const nameCandidates: string[] = [];

  for (const line of headerLines) {
    if (/^Item Class:/i.test(line)) {
      itemClassLine = line;
    } else if (/^Rarity:/i.test(line)) {
      const rawRarity = line.replace(/^Rarity:\s*/i, '').trim();
      if (rawRarity === 'Normal' || rawRarity === 'Magic' || rawRarity === 'Rare' || rawRarity === 'Unique') {
        rarity = rawRarity;
      }
    } else {
      nameCandidates.push(line);
    }
  }

  const name = nameCandidates[0] || 'Unidentified Item';
  const baseType = nameCandidates[1] || nameCandidates[0] || 'Unknown Base';
  const slot = slotOverride || inferSlot(itemClassLine, baseType);

  let itemLevel = 0;
  let quality: number | undefined;
  let aps = 0;
  let physRangeAvg = 0;
  let eleRangeAvg = 0;
  const implicits: string[] = [];
  const explicits: string[] = [];
  const runes: string[] = [];
  const defencePropLines: string[] = [];

  for (let i = 1; i < sections.length; i++) {
    const sec = sections[i];
    for (const line of sec) {
      if (/^Item Level:\s*(\d+)/i.test(line)) {
        itemLevel = parseNumber(line.match(/^Item Level:\s*(\d+)/i));
        continue;
      }
      if (/^Quality:\s*\+?(\d+)%/i.test(line)) {
        quality = parseNumber(line.match(/^Quality:\s*\+?(\d+)%/i));
        continue;
      }
      if (/^Attacks per Second:\s*([\d.]+)/i.test(line)) {
        aps = parseNumber(line.match(/^Attacks per Second:\s*([\d.]+)/i));
        continue;
      }
      if (/^Physical Damage:\s*(\d+)-(\d+)/i.test(line)) {
        const m = line.match(/^Physical Damage:\s*(\d+)-(\d+)/i);
        if (m) physRangeAvg = (Number(m[1]) + Number(m[2])) / 2;
        continue;
      }
      if (/^Elemental Damage:\s*(.+)/i.test(line)) {
        const ranges = Array.from(line.matchAll(/(\d+)-(\d+)/g));
        eleRangeAvg = ranges.reduce((acc, m) => acc + (Number(m[1]) + Number(m[2])) / 2, 0);
        continue;
      }
      if (/^(Armour:|Evasion Rating:|Energy Shield:|Spirit:)/i.test(line)) {
        defencePropLines.push(line);
        continue;
      }
      if (/\(rune\)/i.test(line)) {
        runes.push(line.replace(/\s*\(rune\)/i, '').trim());
        continue;
      }
      if (/\(implicit\)/i.test(line)) {
        implicits.push(line.replace(/\s*\(implicit\)/i, '').trim());
        continue;
      }
      if (/^(Sockets:|Requirements:|Level:|Str:|Dex:|Int:|Critical Hit Chance:|Block chance:)/i.test(line)) {
        continue;
      }
      if (i >= 2) {
        explicits.push(line);
      }
    }
  }

  // Fallback if pasted snippet had only 2 sections (header + mods)
  if (explicits.length === 0 && sections.length === 2) {
    for (const line of sections[1]) {
      if (!/^(Item Level:|Quality:|Sockets:|Requirements:|Armour:|Evasion|Energy Shield:|Spirit:|Physical Damage:|Attacks per Second:)/i.test(line) && !/\(implicit\)/i.test(line)) {
        explicits.push(line);
      }
    }
  }

  const computedPhysDps = physRangeAvg > 0 && aps > 0 ? Math.round(physRangeAvg * aps) : 0;
  const computedEleDps = eleRangeAvg > 0 && aps > 0 ? Math.round(eleRangeAvg * aps) : 0;

  const stats = extractStatsFromModLines([...defencePropLines, ...runes, ...implicits, ...explicits], {
    physicalDps: computedPhysDps,
    elementalDps: computedEleDps,
  });

  if (computedPhysDps > 0) stats.physicalDps = computedPhysDps;
  if (computedEleDps > 0) stats.elementalDps = computedEleDps;

  return {
    id: `parsed-${Date.now()}`,
    slot,
    name,
    baseType,
    rarity,
    itemLevel,
    quality,
    runes: runes.length > 0 ? runes : undefined,
    implicits,
    explicits,
    stats,
  };
}

/**
 * Compares parsed flats and weapon-panel damage. It does not project skill DPS or effective HP.
 */
export function evaluateItemUpgrade(
  build: Poe2Build,
  metrics: BuildMetrics,
  candidate: PoeItem,
  targetSlot?: ItemSlot,
): UpgradeEvaluation {
  const slot = targetSlot || candidate.slot;
  const current = build.items.find((it) => it.slot === slot) || null;
  const cur: ItemStats = current ? current.stats : emptyStats();
  const cand = candidate.stats;

  const dLife = cand.life - cur.life;
  const dEs = cand.energyShield - cur.energyShield;
  const dMana = cand.mana - cur.mana;
  const dArmour = cand.armour - cur.armour;
  const dEvasion = cand.evasion - cur.evasion;
  const dSpirit = cand.spirit - cur.spirit;
  const dFire = cand.fireRes - cur.fireRes;
  const dCold = cand.coldRes - cur.coldRes;
  const dLightning = cand.lightningRes - cur.lightningRes;
  const dChaos = cand.chaosRes - cur.chaosRes;
  const dGemLevels = cand.gemLevels - cur.gemLevels;
  const dSpell = cand.spellDamagePct - cur.spellDamagePct;
  const dSpeed = cand.castOrAttackSpeedPct - cur.castOrAttackSpeedPct;
  const dStr = cand.strength - cur.strength;
  const dDex = cand.dexterity - cur.dexterity;
  const dInt = cand.intelligence - cur.intelligence;
  const candPanel = cand.physicalDps + cand.elementalDps;
  const curPanel = cur.physicalDps + cur.elementalDps;
  const weaponPanelDpsDelta =
    candPanel > 0 || curPanel > 0 ? Math.round((candPanel - curPanel) * 10) / 10 : null;

  const highlights: string[] = [];
  const warnings: string[] = [];
  const signs: number[] = [];
  const consider = (delta: number) => {
    if (delta > 0) signs.push(1);
    else if (delta < 0) signs.push(-1);
  };
  consider(dLife);
  consider(dEs);
  consider(dMana);
  consider(dArmour);
  consider(dEvasion);
  consider(dSpirit);
  consider(dFire);
  consider(dCold);
  consider(dLightning);
  consider(dChaos);
  consider(dGemLevels);
  consider(dSpell);
  consider(dSpeed);
  consider(dStr);
  consider(dDex);
  consider(dInt);
  if (weaponPanelDpsDelta != null) consider(weaponPanelDpsDelta);

  let verdict: UpgradeEvaluation['verdict'] = 'Sidegrade';
  if (signs.length > 0 && signs.every((sign) => sign > 0)) verdict = 'Upgrade';
  else if (signs.length > 0 && signs.every((sign) => sign < 0)) verdict = 'Downgrade';

  if (dGemLevels > 0) {
    highlights.push(`+${dGemLevels} to skill gem levels on this item. Skill DPS is not calculated from that.`);
  }
  if (weaponPanelDpsDelta != null && weaponPanelDpsDelta !== 0) {
    highlights.push(
      `Weapon panel damage changes by ${weaponPanelDpsDelta}. That is the item's displayed attack damage, not skill DPS.`,
    );
  }
  if (dSpirit >= 10) highlights.push(`+${dSpirit} Spirit on this item.`);
  if (metrics.spiritAvailable + dSpirit < 0 && metrics.spiritTotal > 0 && build.baseSpirit > 0) {
    warnings.push(`Equipping this drops known Spirit below reservations by ${Math.abs(metrics.spiritAvailable + dSpirit)}.`);
  }
  if (dLife > 0) highlights.push(`+${dLife} flat life.`);
  if (dLife < 0) warnings.push(`${dLife} flat life.`);
  if (dChaos >= 15) highlights.push(`+${dChaos}% chaos resistance on this item.`);
  if (metrics.resistances.fire + dFire < metrics.resistances.fire && dFire < 0) {
    warnings.push(`Fire resistance bonus changes by ${dFire}% (to ${metrics.resistances.fire + dFire}%).`);
  }
  if (metrics.resistances.cold + dCold < metrics.resistances.cold && dCold < 0) {
    warnings.push(`Cold resistance bonus changes by ${dCold}% (to ${metrics.resistances.cold + dCold}%).`);
  }
  if (metrics.resistances.lightning + dLightning < metrics.resistances.lightning && dLightning < 0) {
    warnings.push(`Lightning resistance bonus changes by ${dLightning}% (to ${metrics.resistances.lightning + dLightning}%).`);
  }
  if (highlights.length === 0) {
    highlights.push('Parsed stats are close. Skill DPS is not part of this comparison.');
  }

  let runeRecommendation = 'Rune values are not in the pinned data, so no specific rune is recommended.';
  if (metrics.resistances.fire + dFire < 75) runeRecommendation = 'Fire resistance bonus is under 75% before difficulty penalty. A fire resistance rune may help; its exact value is not calculated here.';
  else if (metrics.resistances.cold + dCold < 75) runeRecommendation = 'Cold resistance bonus is under 75% before difficulty penalty. A cold resistance rune may help; its exact value is not calculated here.';
  else if (metrics.resistances.lightning + dLightning < 75) runeRecommendation = 'Lightning resistance bonus is under 75% before difficulty penalty. A lightning resistance rune may help; its exact value is not calculated here.';

  const delta: UpgradeDelta = {
    life: dLife,
    energyShield: dEs,
    mana: dMana,
    armour: dArmour,
    evasion: dEvasion,
    spirit: dSpirit,
    fireRes: dFire,
    coldRes: dCold,
    lightningRes: dLightning,
    chaosRes: dChaos,
    weaponPanelDpsDelta,
    ehpDelta: null,
    playstyleScoreDelta: 0,
  };

  return {
    verdict,
    confidence: 'Medium',
    candidate: { ...candidate, slot },
    current,
    delta,
    highlights,
    warnings,
    runeRecommendation,
  };
}
