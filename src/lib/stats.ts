import type { ItemStats } from '../types/poe2.ts';

function finiteStat(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function emptyStats(partial: Partial<ItemStats> = {}): ItemStats {
  return {
    life: finiteStat(partial.life),
    energyShield: finiteStat(partial.energyShield),
    mana: finiteStat(partial.mana),
    armour: finiteStat(partial.armour),
    evasion: finiteStat(partial.evasion),
    spirit: finiteStat(partial.spirit),
    fireRes: finiteStat(partial.fireRes),
    coldRes: finiteStat(partial.coldRes),
    lightningRes: finiteStat(partial.lightningRes),
    chaosRes: finiteStat(partial.chaosRes),
    strength: finiteStat(partial.strength),
    dexterity: finiteStat(partial.dexterity),
    intelligence: finiteStat(partial.intelligence),
    spellDamagePct: finiteStat(partial.spellDamagePct),
    elementalDamagePct: finiteStat(partial.elementalDamagePct),
    physicalDps: finiteStat(partial.physicalDps),
    elementalDps: finiteStat(partial.elementalDps),
    critChancePct: finiteStat(partial.critChancePct),
    castOrAttackSpeedPct: finiteStat(partial.castOrAttackSpeedPct),
    movementSpeedPct: finiteStat(partial.movementSpeedPct),
    gemLevels: finiteStat(partial.gemLevels),
    rarityFindPct: finiteStat(partial.rarityFindPct),
  };
}

export const EMBLEM_URLS = {
  banner: '/src/assets/images/poe2_forge_banner_1798781104782.jpg',
  stormweaver: '/src/assets/images/ascendancy_stormweaver_1798781104493.jpg',
  titan: '/src/assets/images/ascendancy_titan_1798781105686.jpg',
  deadeye: '/src/assets/images/ascendancy_deadeye_1798781105920.jpg',
};
