import type {
  BuildMetrics,
  CalculationOptions,
  ItemRarity,
  ItemRequirements,
  ItemSlot,
  ItemStats,
  PlaystyleProfile,
  Poe2Build,
  PoeItem,
  UpgradeDelta,
  UpgradeEvaluation,
} from '../types/poe2.ts';
import { emptyStats, normalizeCalculationOptions } from './stats.ts';
import { computeBuildMetrics } from './buildEngine.ts';

const MAX_MOD_LINE_LENGTH = 280;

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

const LOCAL_DEFENCE_SLOTS = new Set<ItemSlot>([
  'Helmet',
  'BodyArmour',
  'Gloves',
  'Boots',
  'OffHand',
  'WeaponSet2Off',
  'MainHand',
  'WeaponSet2Main',
]);

export interface ModExtractionContext {
  isLocalSlot?: boolean;
  hasHeaderArmour?: boolean;
  hasHeaderEvasion?: boolean;
  hasHeaderEs?: boolean;
  hasHeaderSpirit?: boolean;
  isSceptre?: boolean;
}

export interface ModExtractionResult {
  stats: ItemStats;
  consumedLocalMods: string[];
  unmodeledMods: string[];
}

function inferSlot(itemClassLine: string, baseType: string): ItemSlot {
  const normalizedClass = itemClassLine.replace(/^Item Class:\s*/i, '').trim().toLowerCase();
  if (ITEM_CLASS_TO_SLOT[normalizedClass]) {
    return ITEM_CLASS_TO_SLOT[normalizedClass];
  }
  const lower = `${normalizedClass} ${baseType}`.toLowerCase();
  if (
    lower.includes('wand') ||
    lower.includes('staff') ||
    lower.includes('bow') ||
    lower.includes('mace') ||
    lower.includes('hammer') ||
    lower.includes('spear') ||
    lower.includes('crossbow') ||
    lower.includes('sceptre')
  ) {
    return 'MainHand';
  }
  if (lower.includes('focus') || lower.includes('quiver') || lower.includes('shield') || lower.includes('buckler')) {
    return 'OffHand';
  }
  if (lower.includes('helm') || lower.includes('tiara') || lower.includes('hood') || lower.includes('crown') || lower.includes('circlet')) {
    return 'Helmet';
  }
  if (lower.includes('robe') || lower.includes('cuirass') || lower.includes('vest') || lower.includes('armour') || lower.includes('coat') || lower.includes('plate')) {
    return 'BodyArmour';
  }
  if (lower.includes('glove') || lower.includes('gauntlet') || lower.includes('mitt') || lower.includes('bracer')) {
    return 'Gloves';
  }
  if (lower.includes('boot') || lower.includes('greave') || lower.includes('slipper')) {
    return 'Boots';
  }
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

/** Strips PoE 2 clipboard annotations like "(augmented)", "(fractured)", "(crafted)", "(rune)", "(implicit)". */
function cleanModLine(rawLine: string): string {
  return rawLine
    .slice(0, MAX_MOD_LINE_LENGTH)
    .replace(/\s*\((?:augmented|fractured|desecrated|crafted|enchant|rune|implicit)\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isIgnorableMetadataLine(line: string): boolean {
  if (!line) return true;
  if (line.startsWith('{') && line.endsWith('}')) return true; // Alt-tier bracket line
  return /^(?:Corrupted|Mirrored|Runeforged|Unidentified|Split|Allocates\s+.+|Note:.*|Sockets:.*|Quality:.*|Item Level:.*|Requirements:|Level:\s*\d+|Str:\s*\d+|Dex:\s*\d+|Int:\s*\d+|Strength:\s*\d+|Dexterity:\s*\d+|Intelligence:\s*\d+|Critical Hit Chance:.*|Block chance:.*|Reload Time:.*)$/i.test(
    line,
  );
}

/**
 * Extracts verified stats from PoE 2 item or passive mod lines with local-vs-global double-counting prevention
 * and full unmodeled-mod provenance. All regexes are strictly linear (ReDoS-safe, < 25ms).
 */
export function extractStatsWithProvenance(
  lines: string[],
  extra: Partial<ItemStats> = {},
  ctx: ModExtractionContext = {},
): ModExtractionResult {
  const stats = emptyStats(extra);
  const consumedLocalMods: string[] = [];
  const unmodeledMods: string[] = [];

  const isLocalSlot = Boolean(ctx.isLocalSlot);

  for (const rawLine of lines) {
    if (typeof rawLine !== 'string') continue;
    const line = cleanModLine(rawLine);
    if (!line || isIgnorableMetadataLine(line)) continue;

    let matched = false;
    const isExplicitGlobal = /\bglobal\b/i.test(line);

    // Header property totals (authoritative local values on armour/shields/sceptres)
    const headerEs = line.match(/^Energy Shield:\s*(\d+)/i);
    if (headerEs) {
      stats.energyShield = Math.max(stats.energyShield, parseNumber(headerEs));
      matched = true;
      continue;
    }
    const headerArmour = line.match(/^Armour:\s*(\d+)/i);
    if (headerArmour) {
      stats.armour = Math.max(stats.armour, parseNumber(headerArmour));
      matched = true;
      continue;
    }
    const headerEvasion = line.match(/^Evasion Rating:\s*(\d+)/i);
    if (headerEvasion) {
      stats.evasion = Math.max(stats.evasion, parseNumber(headerEvasion));
      matched = true;
      continue;
    }
    const headerSpirit = line.match(/^Spirit:\s*(\d+)/i);
    if (headerSpirit) {
      stats.spirit = Math.max(stats.spirit, parseNumber(headerSpirit));
      matched = true;
      continue;
    }

    // Flat stats (prevent local double-counting when header totals already include local rolls)
    const flatLife = line.match(/([+-]?\d+)\s+to\s+maximum Life/i);
    if (flatLife) {
      stats.life += parseNumber(flatLife);
      matched = true;
    }

    const flatEs = line.match(/([+-]?\d+)\s+to\s+maximum Energy Shield/i);
    if (flatEs) {
      if (isLocalSlot && ctx.hasHeaderEs && !isExplicitGlobal) {
        consumedLocalMods.push(line);
      } else {
        stats.energyShield += parseNumber(flatEs);
      }
      matched = true;
    }

    const flatMana = line.match(/([+-]?\d+)\s+to\s+maximum Mana/i);
    if (flatMana) {
      stats.mana += parseNumber(flatMana);
      matched = true;
    }

    const flatArmour = line.match(/([+-]?\d+)\s+to\s+Armour\b/i);
    if (flatArmour) {
      if (isLocalSlot && ctx.hasHeaderArmour && !isExplicitGlobal) {
        consumedLocalMods.push(line);
      } else {
        stats.armour += parseNumber(flatArmour);
      }
      matched = true;
    }

    const flatEvasion = line.match(/([+-]?\d+)\s+to\s+Evasion Rating\b/i);
    if (flatEvasion) {
      if (isLocalSlot && ctx.hasHeaderEvasion && !isExplicitGlobal) {
        consumedLocalMods.push(line);
      } else {
        stats.evasion += parseNumber(flatEvasion);
      }
      matched = true;
    }

    const flatSpirit = line.match(/([+-]?\d+)\s+to\s+Spirit\b/i);
    if (flatSpirit) {
      if (isLocalSlot && (ctx.hasHeaderSpirit || ctx.isSceptre) && !isExplicitGlobal) {
        consumedLocalMods.push(line);
      } else {
        stats.spirit += parseNumber(flatSpirit);
      }
      matched = true;
    }

    // Percentage increased/reduced Spirit (local on Sceptre headers, unmodeled globally if no header)
    const pctSpirit = line.match(/^(\d+)%\s+increased Spirit$/i);
    if (pctSpirit) {
      if (isLocalSlot && (ctx.hasHeaderSpirit || ctx.isSceptre) && !isExplicitGlobal) {
        consumedLocalMods.push(line);
        matched = true;
      }
    }

    // Percentage increased / reduced / more / less Life, Mana, ES, Armour, Evasion
    const incLife = line.match(/(\d+)%\s+increased\s+maximum Life/i);
    if (incLife) {
      stats.increasedLifePct += parseNumber(incLife);
      matched = true;
    }
    const redLife = line.match(/(\d+)%\s+reduced\s+maximum Life/i);
    if (redLife) {
      stats.reducedLifePct = (stats.reducedLifePct || 0) + parseNumber(redLife);
      matched = true;
    }
    const moreLife = line.match(/(\d+)%\s+more\s+maximum Life/i);
    if (moreLife) {
      (stats.moreLifePct ||= []).push(parseNumber(moreLife));
      matched = true;
    }
    const lessLife = line.match(/(\d+)%\s+less\s+maximum Life/i);
    if (lessLife) {
      (stats.lessLifePct ||= []).push(parseNumber(lessLife));
      matched = true;
    }

    const incMana = line.match(/(\d+)%\s+increased\s+maximum Mana/i);
    if (incMana) {
      stats.increasedManaPct += parseNumber(incMana);
      matched = true;
    }
    const redMana = line.match(/(\d+)%\s+reduced\s+maximum Mana/i);
    if (redMana) {
      stats.reducedManaPct = (stats.reducedManaPct || 0) + parseNumber(redMana);
      matched = true;
    }
    const moreMana = line.match(/(\d+)%\s+more\s+maximum Mana/i);
    if (moreMana) {
      (stats.moreManaPct ||= []).push(parseNumber(moreMana));
      matched = true;
    }
    const lessMana = line.match(/(\d+)%\s+less\s+maximum Mana/i);
    if (lessMana) {
      (stats.lessManaPct ||= []).push(parseNumber(lessMana));
      matched = true;
    }

    const redDef = line.match(/(\d+)%\s+reduced\s+(?:Global\s+)?(Armour|Evasion(?:\s+Rating)?|maximum Energy Shield|Energy Shield)$/i);
    if (redDef) {
      const pctVal = parseNumber(redDef, 1);
      const t = redDef[2].toLowerCase();
      if (t.includes('armour')) stats.reducedArmourPct = (stats.reducedArmourPct || 0) + pctVal;
      else if (t.includes('evasion')) stats.reducedEvasionPct = (stats.reducedEvasionPct || 0) + pctVal;
      else if (t.includes('energy shield')) stats.reducedEnergyShieldPct = (stats.reducedEnergyShieldPct || 0) + pctVal;
      matched = true;
    }
    const moreLessDef = line.match(/(\d+)%\s+(more|less)\s+(?:Global\s+)?(Armour|Evasion(?:\s+Rating)?|maximum Energy Shield|Energy Shield)$/i);
    if (moreLessDef) {
      const pctVal = parseNumber(moreLessDef, 1);
      const isMore = moreLessDef[2].toLowerCase() === 'more';
      const t = moreLessDef[3].toLowerCase();
      if (t.includes('armour')) {
        if (isMore) (stats.moreArmourPct ||= []).push(pctVal);
        else (stats.lessArmourPct ||= []).push(pctVal);
      } else if (t.includes('evasion')) {
        if (isMore) (stats.moreEvasionPct ||= []).push(pctVal);
        else (stats.lessEvasionPct ||= []).push(pctVal);
      } else if (t.includes('energy shield')) {
        if (isMore) (stats.moreEnergyShieldPct ||= []).push(pctVal);
        else (stats.lessEnergyShieldPct ||= []).push(pctVal);
      }
      matched = true;
    }

    // Combined or individual Armour/Evasion/ES % increased
    const incHybridDef = line.match(
      /(\d+)%\s+increased\s+(Global\s+)?(Armour|Evasion(?:\s+Rating)?|maximum Energy Shield|Energy Shield)(?:,\s*(Armour|Evasion(?:\s+Rating)?|maximum Energy Shield|Energy Shield))?(?:\s+and\s+(Armour|Evasion(?:\s+Rating)?|maximum Energy Shield|Energy Shield))?$/i,
    );
    if (incHybridDef) {
      const pctVal = parseNumber(incHybridDef, 1);
      const explicitGlobal = Boolean(incHybridDef[2]) || isExplicitGlobal;
      const targets = [incHybridDef[3], incHybridDef[4], incHybridDef[5]]
        .filter((t): t is string => Boolean(t))
        .map((t) => t.toLowerCase());

      const anyLocalConsumed =
        isLocalSlot &&
        !explicitGlobal &&
        ((targets.some((t) => t.includes('armour')) && ctx.hasHeaderArmour) ||
          (targets.some((t) => t.includes('evasion')) && ctx.hasHeaderEvasion) ||
          (targets.some((t) => t.includes('energy shield')) && ctx.hasHeaderEs));

      if (anyLocalConsumed) {
        consumedLocalMods.push(line);
      } else {
        for (const t of targets) {
          if (t.includes('armour')) stats.increasedArmourPct += pctVal;
          else if (t.includes('evasion')) stats.increasedEvasionPct += pctVal;
          else if (t.includes('energy shield')) stats.increasedEnergyShieldPct += pctVal;
        }
      }
      matched = true;
    }

    // Maximum Resistances (+X% to maximum Fire / Cold / Lightning / Chaos / all Elemental Resistances)
    const maxAllEleRes = line.match(/([+-]?\d+)%\s+to\s+maximum\s+all Elemental Resistances/i) ||
      line.match(/([+-]?\d+)%\s+to\s+all maximum Elemental Resistances/i);
    const maxSingleRes = line.match(/([+-]?\d+)%\s+to\s+maximum\s+(Fire|Cold|Lightning|Chaos)\s+Resistance/i);
    if (maxAllEleRes) {
      const val = parseNumber(maxAllEleRes);
      stats.maxFireRes = (stats.maxFireRes || 0) + val;
      stats.maxColdRes = (stats.maxColdRes || 0) + val;
      stats.maxLightningRes = (stats.maxLightningRes || 0) + val;
      matched = true;
    } else if (maxSingleRes) {
      const val = parseNumber(maxSingleRes);
      const elem = maxSingleRes[2].toLowerCase();
      if (elem === 'fire') stats.maxFireRes = (stats.maxFireRes || 0) + val;
      else if (elem === 'cold') stats.maxColdRes = (stats.maxColdRes || 0) + val;
      else if (elem === 'lightning') stats.maxLightningRes = (stats.maxLightningRes || 0) + val;
      else if (elem === 'chaos') stats.maxChaosRes = (stats.maxChaosRes || 0) + val;
      matched = true;
    }

    // Resistances (single, dual, all-elemental)
    const allResMatch = !maxAllEleRes ? line.match(/([+-]?\d+)%\s+to\s+all Elemental Resistances/i) : null;
    const dualResMatch = !maxSingleRes
      ? line.match(
          /([+-]?\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances?/i,
        )
      : null;
    if (allResMatch) {
      const val = parseNumber(allResMatch);
      stats.fireRes += val;
      stats.coldRes += val;
      stats.lightningRes += val;
      matched = true;
    } else if (dualResMatch) {
      const val = parseNumber(dualResMatch);
      for (const elem of [dualResMatch[2].toLowerCase(), dualResMatch[3].toLowerCase()]) {
        if (elem === 'fire') stats.fireRes += val;
        else if (elem === 'cold') stats.coldRes += val;
        else if (elem === 'lightning') stats.lightningRes += val;
        else if (elem === 'chaos') stats.chaosRes += val;
      }
      matched = true;
    } else if (!maxSingleRes) {
      const fireM = line.match(/([+-]?\d+)%\s+to\s+Fire Resistance/i);
      if (fireM) {
        stats.fireRes += parseNumber(fireM);
        matched = true;
      }
      const coldM = line.match(/([+-]?\d+)%\s+to\s+Cold Resistance/i);
      if (coldM) {
        stats.coldRes += parseNumber(coldM);
        matched = true;
      }
      const lightM = line.match(/([+-]?\d+)%\s+to\s+Lightning Resistance/i);
      if (lightM) {
        stats.lightningRes += parseNumber(lightM);
        matched = true;
      }
      const chaosM = line.match(/([+-]?\d+)%\s+to\s+Chaos Resistance/i);
      if (chaosM) {
        stats.chaosRes += parseNumber(chaosM);
        matched = true;
      }
    }

    // Attributes (single, dual, all-attributes)
    const allAttrMatch = line.match(/([+-]?\d+)\s+to\s+all Attributes/i);
    const dualAttrMatch = line.match(
      /([+-]?\d+)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)/i,
    );
    if (allAttrMatch) {
      const val = parseNumber(allAttrMatch);
      stats.strength += val;
      stats.dexterity += val;
      stats.intelligence += val;
      matched = true;
    } else if (dualAttrMatch) {
      const val = parseNumber(dualAttrMatch);
      for (const attr of [dualAttrMatch[2].toLowerCase(), dualAttrMatch[3].toLowerCase()]) {
        if (attr === 'strength') stats.strength += val;
        else if (attr === 'dexterity') stats.dexterity += val;
        else if (attr === 'intelligence') stats.intelligence += val;
      }
      matched = true;
    } else {
      const strM = line.match(/([+-]?\d+)\s+to\s+Strength\b/i);
      if (strM) {
        stats.strength += parseNumber(strM);
        matched = true;
      }
      const dexM = line.match(/([+-]?\d+)\s+to\s+Dexterity\b/i);
      if (dexM) {
        stats.dexterity += parseNumber(dexM);
        matched = true;
      }
      const intM = line.match(/([+-]?\d+)\s+to\s+Intelligence\b/i);
      if (intM) {
        stats.intelligence += parseNumber(intM);
        matched = true;
      }
    }

    // Offense (no artificial multipliers — Gain-as-Extra tracked in its own bucket)
    const spellDmg = line.match(/(\d+)%\s+increased Spell Damage/i);
    if (spellDmg) {
      stats.spellDamagePct += parseNumber(spellDmg);
      matched = true;
    }
    const eleDmg = line.match(/(\d+)%\s+increased\s+(?:Lightning|Fire|Cold|Elemental) Damage/i);
    const bowDmg = line.match(/(\d+)%\s+increased Damage with Bow Skills/i);
    if (eleDmg) {
      stats.elementalDamagePct += parseNumber(eleDmg);
      matched = true;
    } else if (bowDmg) {
      stats.elementalDamagePct += parseNumber(bowDmg);
      matched = true;
    }
    const gainExtra = line.match(/Gain (\d+)% of Damage as Extra (?:Lightning|Fire|Cold|Chaos|Physical) Damage/i);
    if (gainExtra) {
      stats.gainAsExtraPct += parseNumber(gainExtra);
      matched = true;
    }
    const gemLvl = line.match(/\+(\d+)\s+to Level of all\s*([^,\n]{0,40}?)\s*Skills\b/i);
    if (gemLvl) {
      const lvlVal = parseNumber(gemLvl);
      stats.gemLevels += lvlVal;
      const rawTag = (gemLvl[2] || '').trim().replace(/\s+/g, ' ');
      const normalizedTag = rawTag
        ? rawTag
            .split(' ')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ')
        : 'All';
      stats.skillLevelBonuses = stats.skillLevelBonuses || {};
      stats.skillLevelBonuses[normalizedTag] = (stats.skillLevelBonuses[normalizedTag] || 0) + lvlVal;
      matched = true;
    }
    const speedM = line.match(/(\d+)%\s+increased (?:Cast|Attack) Speed/i);
    if (speedM) {
      stats.castOrAttackSpeedPct += parseNumber(speedM);
      matched = true;
    }
    const moveM = line.match(/(\d+)%\s+increased Movement Speed/i);
    if (moveM) {
      stats.movementSpeedPct += parseNumber(moveM);
      matched = true;
    }
    const critM = line.match(/\+([\d.]+)%\s+to\s+Critical Hit Chance/i);
    if (critM) {
      stats.critChancePct += parseNumber(critM);
      matched = true;
    }
    const rarityM = line.match(/(\d+)%\s+increased Rarity of Items found/i);
    if (rarityM) {
      stats.rarityFindPct += parseNumber(rarityM);
      matched = true;
    }
    const flatEle = line.match(/Adds (\d+) to (\d+) (?:Lightning|Fire|Cold) Damage/i);
    if (flatEle) {
      stats.elementalDps += (Number(flatEle[1]) + Number(flatEle[2])) / 2;
      matched = true;
    }
    const flatPhys = line.match(/Adds (\d+) to (\d+) Physical Damage to Attacks/i);
    if (flatPhys) {
      stats.physicalDps += (Number(flatPhys[1]) + Number(flatPhys[2])) / 2;
      matched = true;
    }

    // Known PoE 2 Keystone mechanical descriptions (modeled in buildEngine.ts — not unmodeled!)
    if (
      !matched &&
      /^(?:Maximum Life becomes 1|Immune to Chaos Damage|All Damage is taken from Mana before Life|50% less Mana Recovery Rate|Convert all Energy Shield to Mana|Doubles Mana Cost of Skills|You have no Mana|Skills Cost Life instead of Mana|You can wield Two-Handed|Triple Attribute Requirements|Strength grants \+1 to Maximum Life|Converts all Evasion Rating to Armour)/i.test(
        line,
      )
    ) {
      matched = true;
    }

    if (!matched) {
      unmodeledMods.push(line);
    }
  }

  return { stats, consumedLocalMods, unmodeledMods };
}

export function extractStatsFromModLines(lines: string[], extra: Partial<ItemStats> = {}): ItemStats {
  return extractStatsWithProvenance(lines, extra).stats;
}

/**
 * Parses a raw Path of Exile 2 item copied via Ctrl+C in-game into a structured PoeItem.
 * Supports CRLF, Corrupted/Runeforged, Sceptres, Alt-tier bracket lines, Requirements,
 * local-vs-global defence consumption, and unmodeled mod provenance.
 */
export function parsePoe2ClipboardItem(rawText: string, slotOverride?: ItemSlot): PoeItem {
  if (typeof rawText !== 'string') {
    throw new Error('Paste a valid Path of Exile 2 item (Ctrl+C in game) to analyze.');
  }
  const bounded = rawText.slice(0, 16_000);
  const cleaned = bounded.replace(/\r\n?/g, '\n').trim();
  if (!cleaned || cleaned.length < 8) {
    throw new Error('Paste a valid Path of Exile 2 item (Ctrl+C in game) to analyze.');
  }

  const sections = cleaned
    .split(/^-{4,}$/m)
    .map((sec) =>
      sec
        .split('\n')
        .map((l) => l.slice(0, MAX_MOD_LINE_LENGTH).trim())
        .filter((l) => Boolean(l) && !(l.startsWith('{') && l.endsWith('}'))),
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
  const isSceptre = /sceptre/i.test(`${itemClassLine} ${baseType}`);

  let itemLevel = 0;
  let quality: number | undefined;
  let aps = 0;
  let physRangeAvg = 0;
  let eleRangeAvg = 0;
  const requirements: ItemRequirements = {};
  const implicits: string[] = [];
  const explicits: string[] = [];
  const runes: string[] = [];
  const defencePropLines: string[] = [];

  let hasHeaderArmour = false;
  let hasHeaderEvasion = false;
  let hasHeaderEs = false;
  let hasHeaderSpirit = false;

  for (let i = 1; i < sections.length; i++) {
    const sec = sections[i];
    let inRequirements = false;
    for (const rawLine of sec) {
      const line = rawLine.trim();
      if (/^Requirements:/i.test(line)) {
        inRequirements = true;
        continue;
      }
      if (inRequirements) {
        const reqLvl = line.match(/^Level:\s*(\d+)/i);
        if (reqLvl) {
          requirements.level = parseNumber(reqLvl);
          continue;
        }
        const reqStr = line.match(/^(?:Str|Strength):\s*(\d+)/i);
        if (reqStr) {
          requirements.strength = parseNumber(reqStr);
          continue;
        }
        const reqDex = line.match(/^(?:Dex|Dexterity):\s*(\d+)/i);
        if (reqDex) {
          requirements.dexterity = parseNumber(reqDex);
          continue;
        }
        const reqInt = line.match(/^(?:Int|Intelligence):\s*(\d+)/i);
        if (reqInt) {
          requirements.intelligence = parseNumber(reqInt);
          continue;
        }
      }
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
      if (/^Armour:\s*\d+/i.test(line)) {
        hasHeaderArmour = true;
        defencePropLines.push(line);
        continue;
      }
      if (/^Evasion Rating:\s*\d+/i.test(line)) {
        hasHeaderEvasion = true;
        defencePropLines.push(line);
        continue;
      }
      if (/^Energy Shield:\s*\d+/i.test(line)) {
        hasHeaderEs = true;
        defencePropLines.push(line);
        continue;
      }
      if (/^Spirit:\s*\d+/i.test(line)) {
        hasHeaderSpirit = true;
        defencePropLines.push(line);
        continue;
      }
      if (/\(rune\)/i.test(line)) {
        runes.push(line.replace(/\s*\(rune\)/i, '').trim());
        continue;
      }
      if (/^Runeforged:\s*(.+)/i.test(line)) {
        runes.push(line.replace(/^Runeforged:\s*/i, '').trim());
        continue;
      }
      if (/\(implicit\)/i.test(line)) {
        implicits.push(line.replace(/\s*\(implicit\)/i, '').trim());
        continue;
      }
      if (/^(?:Corrupted|Mirrored|Runeforged|Unidentified|Split|Sockets:|Critical Hit Chance:|Block chance:|Reload Time:|Note:)/i.test(line)) {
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
      if (
        !/^(?:Item Level:|Quality:|Sockets:|Requirements:|Level:|Str:|Dex:|Int:|Armour:|Evasion|Energy Shield:|Spirit:|Physical Damage:|Elemental Damage:|Attacks per Second:|Corrupted|Runeforged|Mirrored)/i.test(
          line,
        ) &&
        !/\((?:implicit|rune)\)/i.test(line)
      ) {
        explicits.push(line);
      }
    }
  }

  const computedPhysDps = physRangeAvg > 0 && aps > 0 ? Math.round(physRangeAvg * aps) : 0;
  const computedEleDps = eleRangeAvg > 0 && aps > 0 ? Math.round(eleRangeAvg * aps) : 0;

  const extraction = extractStatsWithProvenance(
    [...defencePropLines, ...runes, ...implicits, ...explicits],
    {
      physicalDps: computedPhysDps,
      elementalDps: computedEleDps,
    },
    {
      isLocalSlot: LOCAL_DEFENCE_SLOTS.has(slot),
      hasHeaderArmour,
      hasHeaderEvasion,
      hasHeaderEs,
      hasHeaderSpirit,
      isSceptre,
    },
  );

  if (computedPhysDps > 0) extraction.stats.physicalDps = computedPhysDps;
  if (computedEleDps > 0) extraction.stats.elementalDps = computedEleDps;

  const hasReqs =
    requirements.level !== undefined ||
    requirements.strength !== undefined ||
    requirements.dexterity !== undefined ||
    requirements.intelligence !== undefined;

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
    requirements: hasReqs ? requirements : undefined,
    consumedLocalMods: extraction.consumedLocalMods.length > 0 ? extraction.consumedLocalMods : undefined,
    unmodeledMods: extraction.unmodeledMods.length > 0 ? extraction.unmodeledMods : undefined,
    stats: extraction.stats,
  };
}

/**
 * Evaluates a candidate item against the currently equipped slot on a PoE 2 build.
 * In Strict Verified mode, reports exact build-level stat & raw pool deltas with zero heuristic DPS%/EHP/Score guesses.
 * In Projected Estimates mode, adds clearly labeled DPS %, Projected EHP, and Playstyle Fit projections.
 */
export function evaluateItemUpgrade(
  build: Poe2Build,
  metrics: BuildMetrics,
  candidate: PoeItem,
  targetSlot?: ItemSlot,
  options?: Partial<CalculationOptions>,
): UpgradeEvaluation {
  const opts = normalizeCalculationOptions({
    mode: options?.mode ?? metrics.calculationMode,
    campaignStage: options?.campaignStage ?? metrics.campaignStage,
    questRewards: options?.questRewards,
    referenceHitDamage: options?.referenceHitDamage ?? metrics.projected?.referenceHitDamage,
  });

  const slot = targetSlot || candidate.slot;
  const normalizedCandidate: PoeItem = { ...candidate, slot };
  const current = build.items.find((it) => it.slot === slot) || null;
  const cur: ItemStats = current ? current.stats : emptyStats();
  const cand = normalizedCandidate.stats;

  // Recompute real build-level before/after metrics so keystones & global % increased scaling apply accurately
  const beforeMetrics = computeBuildMetrics(build, opts);
  const existingIdx = build.items.findIndex((it) => it.slot === slot);
  const simulatedItems =
    existingIdx >= 0
      ? build.items.map((it, idx) => (idx === existingIdx ? normalizedCandidate : it))
      : [...build.items, normalizedCandidate];
  const afterMetrics = computeBuildMetrics({ ...build, items: simulatedItems }, opts);

  const dLife = afterMetrics.life - beforeMetrics.life;
  const dEs = afterMetrics.energyShield - beforeMetrics.energyShield;
  const dMana = afterMetrics.mana - beforeMetrics.mana;
  const dArmour = afterMetrics.armour - beforeMetrics.armour;
  const dEvasion = afterMetrics.evasion - beforeMetrics.evasion;
  const dSpirit = afterMetrics.spiritTotal - beforeMetrics.spiritTotal;
  const dFire = afterMetrics.resistances.fire - beforeMetrics.resistances.fire;
  const dCold = afterMetrics.resistances.cold - beforeMetrics.resistances.cold;
  const dLightning = afterMetrics.resistances.lightning - beforeMetrics.resistances.lightning;
  const dChaos = afterMetrics.resistances.chaos - beforeMetrics.resistances.chaos;
  const dGemLevels = cand.gemLevels - cur.gemLevels;
  const dSpeed = cand.castOrAttackSpeedPct - cur.castOrAttackSpeedPct;
  const dMoveSpeed = cand.movementSpeedPct - cur.movementSpeedPct;

  const physPoolDelta = afterMetrics.pools.physical - beforeMetrics.pools.physical;
  const chaosPoolDelta: number | 'Immune' =
    afterMetrics.pools.chaos === 'Immune' || beforeMetrics.pools.chaos === 'Immune'
      ? 'Immune'
      : afterMetrics.pools.chaos - beforeMetrics.pools.chaos;

  const isSpellCaster = ['Sorceress', 'Witch', 'Druid'].includes(build.className);
  const isMeleePhys = ['Warrior', 'Duelist'].includes(build.className);
  const ps: PlaystyleProfile = build.playstyle;

  const highlights: string[] = [];
  const warnings: string[] = [];

  let estimatedDpsPct: number | null = null;
  let ehpDelta: number | null = null;
  let playstyleScoreDelta: number | null = null;
  let verdict: UpgradeEvaluation['verdict'] = 'Strict Comparison';
  let confidence: UpgradeEvaluation['confidence'] = 'Verified';

  if (opts.mode === 'projected') {
    let projDps = 0;
    if (isSpellCaster) {
      projDps += dGemLevels * 11.5;
      projDps += (cand.spellDamagePct - cur.spellDamagePct) * 0.24;
      projDps += (cand.elementalDamagePct - cur.elementalDamagePct) * 0.22;
      projDps += (cand.gainAsExtraPct - cur.gainAsExtraPct) * 0.85;
      projDps += dSpeed * 0.72;
      const hasArchmage = build.skills.some((s) => s.gemName.toLowerCase().includes('archmage'));
      if (hasArchmage) {
        projDps += (dMana / Math.max(1200, beforeMetrics.mana)) * 75;
      }
      projDps += (cand.intelligence - cur.intelligence) * 0.18;
    } else if (isMeleePhys) {
      projDps += dGemLevels * 10.5;
      if (cur.physicalDps > 0 || cand.physicalDps > 0) {
        const basePhys = Math.max(250, cur.physicalDps);
        projDps += ((cand.physicalDps - cur.physicalDps) / basePhys) * 65;
      }
      projDps += (cand.gainAsExtraPct - cur.gainAsExtraPct) * 0.85;
      projDps += dSpeed * 0.65;
      projDps += (cand.strength - cur.strength) * 0.12;
    } else {
      projDps += dGemLevels * 9.5;
      const baseAtkDps = Math.max(200, cur.physicalDps + cur.elementalDps);
      projDps += (((cand.physicalDps + cand.elementalDps) - (cur.physicalDps + cur.elementalDps)) / baseAtkDps) * 58;
      projDps += (cand.elementalDamagePct - cur.elementalDamagePct) * 0.24;
      projDps += (cand.gainAsExtraPct - cur.gainAsExtraPct) * 0.85;
      projDps += dSpeed * 0.85;
      projDps += (cand.critChancePct - cur.critChancePct) * 4.2;
    }

    estimatedDpsPct = Math.round(projDps * 10) / 10;
    ehpDelta = (afterMetrics.projected?.effectiveHp ?? 0) - (beforeMetrics.projected?.effectiveHp ?? 0);

    const offenseMultiplier = 1.4 - (ps.defenseWeight / 100) * 0.65;
    const defenseMultiplier = 0.75 + (ps.defenseWeight / 100) * 0.85;
    const speedBonus =
      ps.contentFocus === 'Waystone T15+ Mapping' || ps.contentFocus === 'Trial of the Sekhemas'
        ? dMoveSpeed * 0.85
        : dMoveSpeed * 0.35;

    let resPenaltyOrBonus = 0;
    const checkResImpact = (currentRes: number, deltaRes: number, cap = 75) => {
      const after = currentRes + deltaRes;
      if (currentRes < cap && deltaRes > 0) return Math.min(cap - currentRes, deltaRes) * 0.35;
      if (after < cap && deltaRes < 0) return -(cap - after) * 0.55;
      return deltaRes * 0.05;
    };

    resPenaltyOrBonus += checkResImpact(beforeMetrics.resistances.fire, dFire);
    resPenaltyOrBonus += checkResImpact(beforeMetrics.resistances.cold, dCold);
    resPenaltyOrBonus += checkResImpact(beforeMetrics.resistances.lightning, dLightning);
    resPenaltyOrBonus += checkResImpact(beforeMetrics.resistances.chaos, dChaos, 60) * 1.1;

    const spiritImpact =
      beforeMetrics.spiritAvailable + dSpirit < 0
        ? -18
        : dSpirit > 0
          ? dSpirit * 0.28
          : dSpirit * 0.15;

    playstyleScoreDelta =
      Math.round(
        (estimatedDpsPct * offenseMultiplier +
          (ehpDelta / 120) * defenseMultiplier +
          speedBonus +
          resPenaltyOrBonus +
          spiritImpact) *
          10,
      ) / 10;

    verdict = 'Sidegrade';
    if (playstyleScoreDelta >= 6) verdict = 'Upgrade';
    else if (playstyleScoreDelta <= -5) verdict = 'Downgrade';
    confidence = Math.abs(playstyleScoreDelta) > 12 ? 'High' : 'Medium';

    if (estimatedDpsPct >= 4) {
      highlights.push(
        `+${estimatedDpsPct}% projected primary DPS (${dGemLevels > 0 ? `+${dGemLevels} gem levels` : 'strong affix scaling'}).`,
      );
    }
    if (estimatedDpsPct <= -4) {
      warnings.push(`${estimatedDpsPct}% projected DPS drop compared to ${current?.name || 'current slot'}.`);
    }
    if (ehpDelta >= 220) {
      highlights.push(`+${ehpDelta.toLocaleString()} Projected EHP (at ${opts.referenceHitDamage.toLocaleString()} ref hit).`);
    }
    if (ehpDelta <= -220) {
      warnings.push(`${ehpDelta.toLocaleString()} Projected EHP drop — risky for ${ps.contentFocus}.`);
    }
  } else {
    // Strict Verified highlights use exact verified deltas only
    if (physPoolDelta > 0) highlights.push(`+${physPoolDelta.toLocaleString()} verified Physical/Elemental raw pool.`);
    if (physPoolDelta < 0) warnings.push(`${physPoolDelta.toLocaleString()} verified Physical/Elemental raw pool.`);
    if (dGemLevels > 0) highlights.push(`+${dGemLevels} verified Skill Gem Levels.`);
    if (dGemLevels < 0) warnings.push(`${dGemLevels} verified Skill Gem Levels.`);
  }

  // Exact verified breakpoint checks (shared across both modes)
  if (dSpirit >= 10) highlights.push(`+${dSpirit} Spirit opens room for an extra Persistent Buff or support aura.`);
  if (afterMetrics.spiritAvailable < 0) {
    warnings.push(`Equipping this leaves Spirit over-reserved by ${Math.abs(afterMetrics.spiritAvailable)} Spirit.`);
  }
  if (dMoveSpeed > 0) highlights.push(`+${dMoveSpeed}% Movement Speed speeds up Dodge Roll recovery and clear pace.`);
  if (dChaos >= 15) highlights.push(`+${dChaos}% Chaos Resistance directly patches endgame Waystone survivability.`);

  if (afterMetrics.resistances.fire < 75 && dFire < 0) {
    warnings.push(`Fire Resistance drops to ${afterMetrics.resistances.fire}% (below 75% cap).`);
  }
  if (afterMetrics.resistances.cold < 75 && dCold < 0) {
    warnings.push(`Cold Resistance drops to ${afterMetrics.resistances.cold}% (below 75% cap).`);
  }
  if (afterMetrics.resistances.lightning < 75 && dLightning < 0) {
    warnings.push(`Lightning Resistance drops to ${afterMetrics.resistances.lightning}% (below 75% cap).`);
  }
  if (afterMetrics.keystoneEffects.unmetWeaponReqs.length > beforeMetrics.keystoneEffects.unmetWeaponReqs.length) {
    warnings.push(afterMetrics.keystoneEffects.unmetWeaponReqs[0]);
  }
  if (normalizedCandidate.unmodeledMods && normalizedCandidate.unmodeledMods.length > 0) {
    warnings.push(
      `${normalizedCandidate.unmodeledMods.length} unmodeled mod line${normalizedCandidate.unmodeledMods.length === 1 ? '' : 's'} excluded from numeric delta — review raw mods below.`,
    );
  }

  if (highlights.length === 0) {
    highlights.push('Verified flat and resistance totals are comparable — inspect raw mod lines and rune sockets.');
  }

  let runeRecommendation = 'Socket Iron Runes (20% local Defence/Phys) if resistances are already capped.';
  if (afterMetrics.resistances.fire < 75) runeRecommendation = 'Socket Desert Rune (+12% Fire Resistance) to stay capped at 75%.';
  else if (afterMetrics.resistances.cold < 75) runeRecommendation = 'Socket Glacial Rune (+12% Cold Resistance) to restore elemental cap.';
  else if (afterMetrics.resistances.lightning < 75) runeRecommendation = 'Socket Storm Rune (+12% Lightning Resistance) to restore elemental cap.';
  else if (!afterMetrics.keystoneEffects.chaosInoculation && afterMetrics.resistances.chaos < 50) {
    runeRecommendation = 'Socket Soul Core of Tacati (+7% Chaos Resistance) to patch T15+ Chaos hits.';
  } else if (isSpellCaster && (slot === 'MainHand' || slot === 'OffHand')) {
    runeRecommendation = 'Socket Soul Core of Zalatl (+2% max Mana) or Soul Core of Azcapa (+10% Rarity) depending on budget.';
  }

  const delta: UpgradeDelta = {
    calculationMode: opts.mode,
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
    physPoolDelta,
    chaosPoolDelta,
    estimatedDpsPct,
    ehpDelta,
    playstyleScoreDelta,
  };

  return {
    calculationMode: opts.mode,
    verdict,
    confidence,
    candidate: normalizedCandidate,
    current,
    delta,
    highlights,
    warnings,
    runeRecommendation,
    unmodeledMods: normalizedCandidate.unmodeledMods || [],
    consumedLocalMods: normalizedCandidate.consumedLocalMods || [],
  };
}
