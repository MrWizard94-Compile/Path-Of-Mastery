import { AlertTriangle, CheckCircle2, Flame, Shield, Sparkles, Swords } from 'lucide-react';
import type { BuildMetrics, CalculationOptions, Poe2Build } from '../types/poe2';
import { CAMPAIGN_STAGE_PENALTIES } from '../lib/stats';
import { VaalFrame } from './VaalFrame';

interface VitalsHudProps {
  build: Poe2Build;
  metrics: BuildMetrics;
  calcOptions: CalculationOptions;
  fxEnabled: boolean;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function RadialResGauge({
  label,
  effectiveValue,
  uncappedValue,
  maxCap,
  target,
  isImmune = false,
  accent,
  fxEnabled,
}: {
  label: string;
  effectiveValue: number;
  uncappedValue: number;
  maxCap: number;
  target: number;
  isImmune?: boolean;
  accent: string;
  fxEnabled: boolean;
}) {
  const capped = isImmune || effectiveValue >= target;
  const overcapped = !isImmune && uncappedValue > maxCap;
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  // Map 0%..100% into visual arc based on effective capped value (e.g., 75% meets the 75% cap tick)
  const displayFillValue = isImmune ? 100 : Math.max(0, effectiveValue);
  const fillFraction = clamp01(displayFillValue / 100);
  const dashOffset = circumference * (1 - fillFraction);

  // Dynamic cap tick position on top-origin clockwise circle (default 75%, up to 90% with +max res)
  const tickPercent = Math.max(0, Math.min(100, maxCap));
  const capAngleRad = ((tickPercent / 100) * 360 - 90) * (Math.PI / 180);
  const tickX1 = 27 + Math.cos(capAngleRad) * (radius - 3.5);
  const tickY1 = 27 + Math.sin(capAngleRad) * (radius - 3.5);
  const tickX2 = 27 + Math.cos(capAngleRad) * (radius + 3.5);
  const tickY2 = 27 + Math.sin(capAngleRad) * (radius + 3.5);

  const strokeColor = capped ? '#34D399' : effectiveValue < 0 ? '#F43F5E' : accent;
  const primaryText = isImmune ? '100%' : `${effectiveValue}%`;
  const uncappedLabel = isImmune ? 'Immune' : `(${uncappedValue}%)`;

  return (
    <div
      data-testid={`res-gauge-${label.toLowerCase()}`}
      className="flex flex-col items-center"
      aria-label={
        isImmune
          ? `${label} resistance Immune (Chaos Inoculation)`
          : `${label} effective resistance ${effectiveValue} percent, uncapped ${uncappedValue} percent, cap ${maxCap} percent`
      }
    >
      <div className="relative h-14 w-14">
        <svg viewBox="0 0 54 54" className="h-full w-full" aria-hidden="true">
          <circle
            cx="27"
            cy="27"
            r={radius}
            fill="rgba(9,10,15,0.85)"
            stroke="#242B3C"
            strokeWidth="3.5"
          />
          {overcapped && fxEnabled && (
            <circle
              cx="27"
              cy="27"
              r={radius + 2.5}
              fill="none"
              stroke={accent}
              strokeOpacity="0.35"
              strokeWidth="1.5"
              className="fx-soft-pulse"
            />
          )}
          <circle
            cx="27"
            cy="27"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 27 27)"
          />
          {/* Crisp dynamic Max Res cap tick (75% default, up to 90% with +max res) */}
          <line
            x1={tickX1}
            y1={tickY1}
            x2={tickX2}
            y2={tickY2}
            stroke="#F0C165"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center font-mono tabular-nums">
          <span
            data-testid={`res-effective-${label.toLowerCase()}`}
            className={`text-[11px] font-bold leading-none ${
              capped ? 'text-[#34D399]' : label === 'Chaos' ? 'text-[#F0C165]' : 'text-[#FB7185]'
            }`}
          >
            {primaryText}
          </span>
          <span
            aria-hidden="true"
            className={`mt-0.5 text-[9px] font-bold leading-none ${
              capped ? 'text-[#34D399]' : 'text-[#F43F5E]'
            }`}
          >
            {capped ? '✓' : '!'}
          </span>
        </div>
      </div>
      <span className="mt-1 text-[11px] font-medium text-[#C2C7D4]">{label}</span>
      <span
        data-testid={`res-uncapped-${label.toLowerCase()}`}
        className="font-mono text-[10px] leading-tight text-[#8F96A8] tabular-nums"
      >
        {uncappedLabel}
      </span>
    </div>
  );
}

export function VitalsHud({ build, metrics, calcOptions, fxEnabled }: VitalsHudProps) {
  const isStrict = metrics.calculationMode === 'strict';
  const stageMeta = CAMPAIGN_STAGE_PENALTIES[calcOptions.campaignStage];

  // Life + ES Orb calculations
  const totalLifeEs = Math.max(1, metrics.life + metrics.energyShield);
  const esShare = clamp01(metrics.energyShield / totalLifeEs);
  const orbRadius = 32;
  const orbCirc = 2 * Math.PI * orbRadius;
  const esDashOffset = orbCirc * (1 - Math.max(metrics.energyShield > 0 ? 0.14 : 0, esShare));
  const hasCI = metrics.keystoneEffects.chaosInoculation;
  const hasMoM = metrics.keystoneEffects.mindOverMatter;
  const hasBM = metrics.keystoneEffects.bloodMagic;
  const hasEB = metrics.keystoneEffects.eldritchBattery;

  // Mana Conduit calculations
  const manaRatio = hasBM ? 0 : clamp01(metrics.mana / Math.max(600, metrics.mana));
  const manaRadius = 29;
  const manaCirc = 2 * Math.PI * manaRadius;
  const manaDashOffset = manaCirc * (1 - (hasBM ? 0 : Math.max(0.22, manaRatio)));

  // Spirit Conduit & Aura pips
  const spiritSkills = build.skills.filter((s) => s.spiritCost > 0);
  const spiritRatio = clamp01(metrics.spiritReserved / Math.max(1, metrics.spiritTotal));

  return (
    <section
      aria-label="Signature PoE 2 Vitals HUD"
      data-testid="vitals-hud"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* Module 1: Arcane Life & Energy Shield Orb + Hit Pools */}
      <VaalFrame
        as="div"
        tone={hasCI ? 'violet' : 'crimson'}
        contentClassName="flex h-full items-center gap-3.5 p-4"
      >
        <div className="relative h-[76px] w-[76px] shrink-0">
          <svg viewBox="0 0 76 76" className="h-full w-full" aria-hidden="true">
            <defs>
              <radialGradient id="vaal-life-core" cx="42%" cy="34%" r="65%">
                <stop offset="0%" stopColor={hasCI ? '#C084FC' : '#FB7185'} />
                <stop offset="55%" stopColor={hasCI ? '#6B21A8' : '#BE123C'} />
                <stop offset="100%" stopColor={hasCI ? '#2E1065' : '#4C0519'} />
              </radialGradient>
            </defs>
            {/* Recessed metal bezel */}
            <circle cx="38" cy="38" r="35" fill="#090A0F" stroke="#4D556A" strokeWidth="1.2" />
            {/* Crimson Life Orb Core */}
            <circle cx="38" cy="38" r="26" fill="url(#vaal-life-core)" />
            {/* Glass specular curve */}
            <path
              d="M23 28 A 18 18 0 0 1 48 19"
              fill="none"
              stroke="rgba(255,255,255,0.34)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Glowing Azure Energy Shield outer conduit arc */}
            <circle
              cx="38"
              cy="38"
              r={orbRadius}
              fill="none"
              stroke="#1E2638"
              strokeWidth="3.5"
            />
            {metrics.energyShield > 0 && (
              <circle
                cx="38"
                cy="38"
                r={orbRadius}
                fill="none"
                stroke="#22D3EE"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={orbCirc}
                strokeDashoffset={esDashOffset}
                transform="rotate(-90 38 38)"
                className={fxEnabled ? 'fx-soft-pulse' : ''}
              />
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center font-mono tabular-nums">
            <span className="text-xs font-bold text-white drop-shadow">
              {metrics.life.toLocaleString()}
            </span>
            <span className="text-[9px] font-semibold text-[#A5F3FC]">
              {metrics.energyShield > 0 ? `ES ${metrics.energyShield.toLocaleString()}` : 'LIFE'}
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#A5ACBE]">
            <span className="truncate">{isStrict ? 'Hit Pools' : 'Projected EHP'}</span>
            <Shield className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" aria-hidden="true" />
          </div>

          {isStrict ? (
            <>
              <div
                data-testid="metric-raw-pools"
                className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono tabular-nums"
              >
                <span className="text-lg font-bold text-[#F5EFE2]">
                  {metrics.pools.physical.toLocaleString()}
                  <span className="ml-1 text-[10px] font-normal text-[#9AA0B0]">Phys/Ele</span>
                </span>
                <span className="text-sm font-semibold text-[#F0C165]">
                  {metrics.pools.chaos === 'Immune'
                    ? 'Immune'
                    : metrics.pools.chaos.toLocaleString()}
                  <span className="ml-1 text-[10px] font-normal text-[#9AA0B0]">Chaos</span>
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[10px] text-[#9AA0B0] tabular-nums">
                {metrics.keystoneEffects.hitAbsorptionOrder}
              </p>
            </>
          ) : (
            <>
              <p
                data-testid="metric-projected-ehp"
                className="mt-1 font-mono text-xl font-bold text-[#F5EFE2] tabular-nums"
              >
                {metrics.projected
                  ? metrics.projected.effectiveHp.toLocaleString()
                  : metrics.pools.physical.toLocaleString()}
              </p>
              <p className="mt-1 font-mono text-[10px] text-[#9AA0B0] tabular-nums">
                Armour {metrics.projected?.armourMitigationPct ?? 0}% vs{' '}
                {(metrics.projected?.referenceHitDamage ?? calcOptions.referenceHitDamage).toLocaleString()} · Chaos{' '}
                {metrics.pools.chaos === 'Immune' ? 'Immune' : metrics.pools.chaos.toLocaleString()}
              </p>
            </>
          )}
        </div>
      </VaalFrame>

      {/* Module 2: Sapphire Mana Ring (+ MoM Tether) & Primary DPS */}
      <VaalFrame
        as="div"
        tone={hasMoM ? 'cyan' : 'default'}
        contentClassName="flex h-full items-center gap-3.5 p-4"
      >
        <div className="relative h-[76px] w-[76px] shrink-0">
          <svg viewBox="0 0 76 76" className="h-full w-full" aria-hidden="true">
            <defs>
              <radialGradient id="vaal-mana-core" cx="42%" cy="34%" r="65%">
                <stop offset="0%" stopColor={hasBM ? '#64748B' : '#38BDF8'} />
                <stop offset="58%" stopColor={hasBM ? '#334155' : '#1D4ED8'} />
                <stop offset="100%" stopColor="#0C1733" />
              </radialGradient>
            </defs>
            <circle cx="38" cy="38" r="35" fill="#090A0F" stroke="#4D556A" strokeWidth="1.2" />
            <circle cx="38" cy="38" r="23" fill="url(#vaal-mana-core)" />
            <path
              d="M25 29 A 15 15 0 0 1 46 21"
              fill="none"
              stroke="rgba(255,255,255,0.32)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="38" cy="38" r={manaRadius} fill="none" stroke="#1E2638" strokeWidth="3" />
            {!hasBM && (
              <circle
                cx="38"
                cy="38"
                r={manaRadius}
                fill="none"
                stroke="#38BDF8"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={manaCirc}
                strokeDashoffset={manaDashOffset}
                transform="rotate(-90 38 38)"
              />
            )}
            {/* Glowing Mind Over Matter Conduit Tether */}
            {hasMoM && (
              <circle
                cx="38"
                cy="38"
                r="34"
                fill="none"
                stroke="#A855F7"
                strokeWidth="1.8"
                strokeDasharray="6 4"
                className={fxEnabled ? 'fx-astrolabe-cw' : ''}
              />
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center font-mono tabular-nums">
            <span className="text-xs font-bold text-white drop-shadow">
              {metrics.mana.toLocaleString()}
            </span>
            <span className="text-[9px] font-semibold text-[#BAE6FD]">
              {hasMoM ? 'MoM MP' : hasBM ? 'BLOOD' : 'MANA'}
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#A5ACBE]">
            <span className="truncate">{isStrict ? 'Reported DPS' : 'Projected DPS'}</span>
            <Swords className="h-3.5 w-3.5 shrink-0 text-[#F0C165]" aria-hidden="true" />
          </div>
          <p
            data-testid="metric-primary-dps"
            className="mt-1 font-mono text-xl font-bold text-[#F5EFE2] tabular-nums"
          >
            {isStrict
              ? metrics.reportedPrimaryDps > 0
                ? metrics.reportedPrimaryDps.toLocaleString()
                : '—'
              : metrics.projected && metrics.projected.primaryDps > 0
                ? metrics.projected.primaryDps.toLocaleString()
                : '—'}
          </p>
          <p
            data-testid="metric-primary-skill-subtitle"
            className="mt-1 text-[11px] leading-snug text-[#9AA0B0] break-words"
          >
            {build.skills.find((s) => s.category === 'Active')?.gemName || 'No active skill'}
            {hasEB ? ' · 2× Mana' : hasMoM ? ' · MoM Tether' : ''}
          </p>
        </div>
      </VaalFrame>

      {/* Module 3: Spirit Conduit Meter with Illuminated Aura Pips */}
      <VaalFrame
        as="div"
        tone={metrics.spiritAvailable < 0 ? 'crimson' : 'gold'}
        contentClassName="flex h-full flex-col justify-between p-4"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#A5ACBE]">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#F0C165]" aria-hidden="true" />
            Spirit Conduit
          </span>
          <span
            className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
              metrics.spiritAvailable < 0 ? 'text-[#FB7185]' : 'text-[#34D399]'
            }`}
          >
            {metrics.spiritAvailable < 0 ? (
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {metrics.spiritAvailable >= 0
              ? `${metrics.spiritAvailable} free`
              : `${metrics.spiritAvailable} deficit`}
          </span>
        </div>

        <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
          <span className="text-xl font-bold text-[#F5EFE2]">
            {metrics.spiritReserved}{' '}
            <span className="text-sm font-normal text-[#8E95A8]">/ {metrics.spiritTotal}</span>
          </span>
          <span className="text-[11px] text-[#F0C165]">{Math.round(spiritRatio * 100)}% used</span>
        </div>

        {/* Segmented GPU-composited Spirit conduit bar */}
        <div className="relative mt-2 h-2.5 w-full overflow-hidden rounded-sm border border-[#394156] bg-[#090A0F]">
          <div
            className={`h-full origin-left transition-transform duration-200 ${
              metrics.spiritAvailable < 0
                ? 'bg-gradient-to-r from-[#E11D48] to-[#FB7185]'
                : 'bg-gradient-to-r from-[#C8943A] via-[#F0C165] to-[#22D3EE]'
            }`}
            style={{ transform: `scaleX(${spiritRatio})` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(90deg,transparent,transparent_18%,rgba(9,10,15,0.65)_18%,rgba(9,10,15,0.65)_20%)]"
          />
        </div>

        {/* Individual Aura / Spirit Buff Pips (Untruncated Full Names) */}
        <ul
          data-testid="spirit-aura-list"
          className="mt-2.5 space-y-1 text-[11px] text-[#A5ACBE]"
        >
          {spiritSkills.length === 0 ? (
            <li className="text-[#7E8598]">No active Spirit reservations</li>
          ) : (
            spiritSkills.slice(0, 4).map((sk) => (
              <li
                key={sk.id}
                className="flex items-center justify-between gap-2 font-mono leading-tight tabular-nums"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[#D8DCE6]">
                  <Flame className="h-2.5 w-2.5 shrink-0 text-[#F0C165]" aria-hidden="true" />
                  <span className="break-words">{sk.gemName}</span>
                </span>
                <span className="shrink-0 text-[#F0C165]">{sk.spiritCost}</span>
              </li>
            ))
          )}
        </ul>
      </VaalFrame>

      {/* Module 4: Radial Resistance Arc Gauges with Crisp Cap Ticks + Effective / Uncapped Readouts */}
      <VaalFrame as="div" tone="default" contentClassName="flex h-full flex-col justify-between p-4">
        <div className="flex items-center justify-between text-[11px] font-medium text-[#A5ACBE]">
          <span>Resistance Arcs</span>
          <span className="font-mono text-[10px] text-[#9AA0B0]">
            {stageMeta.elementalResPenalty}% Ele ·{' '}
            {Math.max(
              metrics.maxResistances.fire,
              metrics.maxResistances.cold,
              metrics.maxResistances.lightning,
            )}
            % Cap
          </span>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-1">
          <RadialResGauge
            label="Fire"
            effectiveValue={metrics.effectiveResistances.fire}
            uncappedValue={metrics.resistances.fire}
            maxCap={metrics.maxResistances.fire}
            target={75}
            accent="#FB923C"
            fxEnabled={fxEnabled}
          />
          <RadialResGauge
            label="Cold"
            effectiveValue={metrics.effectiveResistances.cold}
            uncappedValue={metrics.resistances.cold}
            maxCap={metrics.maxResistances.cold}
            target={75}
            accent="#22D3EE"
            fxEnabled={fxEnabled}
          />
          <RadialResGauge
            label="Light"
            effectiveValue={metrics.effectiveResistances.lightning}
            uncappedValue={metrics.resistances.lightning}
            maxCap={metrics.maxResistances.lightning}
            target={75}
            accent="#F0C165"
            fxEnabled={fxEnabled}
          />
          <RadialResGauge
            label="Chaos"
            effectiveValue={metrics.effectiveResistances.chaos}
            uncappedValue={metrics.resistances.chaos}
            maxCap={metrics.maxResistances.chaos}
            target={50}
            isImmune={hasCI}
            accent="#A855F7"
            fxEnabled={fxEnabled}
          />
        </div>

        <p className="mt-2 border-t border-[#23293A] pt-1.5 text-center font-mono text-[10px] text-[#9AA0B0] tabular-nums">
          STR {metrics.attributes.strength} · DEX {metrics.attributes.dexterity} · INT{' '}
          {metrics.attributes.intelligence}
        </p>
      </VaalFrame>
    </section>
  );
}
