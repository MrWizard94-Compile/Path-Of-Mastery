import type { ItemStats } from '../types/poe2.ts';

export function emptyStats(partial: Partial<ItemStats> = {}): ItemStats {
  return {
    life: 0,
    energyShield: 0,
    mana: 0,
    armour: 0,
    evasion: 0,
    spirit: 0,
    fireRes: 0,
    coldRes: 0,
    lightningRes: 0,
    chaosRes: 0,
    strength: 0,
    dexterity: 0,
    intelligence: 0,
    spellDamagePct: 0,
    elementalDamagePct: 0,
    physicalDps: 0,
    elementalDps: 0,
    critChancePct: 0,
    castOrAttackSpeedPct: 0,
    movementSpeedPct: 0,
    gemLevels: 0,
    rarityFindPct: 0,
    ...partial,
  };
}

export const EMBLEM_URLS = {
  banner: '/src/assets/images/poe2_forge_banner_1798781104782.jpg',
  stormweaver: '/src/assets/images/ascendancy_stormweaver_1798781104493.jpg',
  titan: '/src/assets/images/ascendancy_titan_1798781105686.jpg',
  deadeye: '/src/assets/images/ascendancy_deadeye_1798781105920.jpg',
};
