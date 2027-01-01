import { AlertTriangle, CheckCircle2, FileCode2, X } from 'lucide-react';
import type { BuildMetrics } from '../types/poe2';
import { FocusTrapModal } from './FocusTrapModal';

interface ProvenanceModalProps {
  open: boolean;
  metrics: BuildMetrics;
  focusSection?: 'formulas' | 'unmodeled';
  onClose: () => void;
}

export function ProvenanceModal({
  open,
  metrics,
  focusSection = 'formulas',
  onClose,
}: ProvenanceModalProps) {
  const entries = Object.entries(metrics.formulaBreakdown);

  return (
    <FocusTrapModal
      open={open}
      labelledBy="provenance-modal-title"
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="flex items-center justify-between border-b border-[#2D323E] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <FileCode2 className="h-5 w-5 text-[#DFB46B]" aria-hidden="true" />
          <div>
            <h2 id="provenance-modal-title" className="font-display text-lg font-bold text-[#F3EFE6]">
              Formula Provenance &amp; Unmodeled Mods
            </h2>
            <p className="text-xs text-[#969187]">
              Mode:{' '}
              <span className="font-medium text-[#E6E2D8]">
                {metrics.calculationMode === 'strict' ? 'Strict Verified' : 'Projected Estimates'}
              </span>{' '}
              · Campaign Penalty: {metrics.elementalResPenalty}% Elemental
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close formula provenance dialog"
          onClick={onClose}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] text-[#CFCBC1] hover:bg-[#1E222B] hover:text-[#F3EFE6]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="space-y-6 p-5">
        {/* Unmodeled Modifiers Section */}
        <section
          aria-label="Unmodeled modifiers"
          className={`rounded-lg border p-4 ${
            focusSection === 'unmodeled'
              ? 'border-[#DFB46B] bg-[#191712]'
              : 'border-[#2D323E] bg-[#101217]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F3EFE6]">
              {metrics.unmodeledMods.length > 0 ? (
                <AlertTriangle className="h-4 w-4 text-[#DFB46B]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-[#5CC08C]" aria-hidden="true" />
              )}
              Unmodeled Modifiers ({metrics.unmodeledMods.length})
            </h3>
            <span className="font-mono text-xs text-[#969187]">
              {metrics.unmodeledMods.length === 0 ? '100% Recognized' : 'Zero-Guessing Guard Active'}
            </span>
          </div>

          {metrics.unmodeledMods.length === 0 ? (
            <p className="mt-2 text-xs text-[#A8A297]">
              Every active gear and passive modifier line was recognized or explicitly consumed by local item header totals.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-[#BDB7AB]">
                These modifiers are intentionally left unguessed so your displayed totals never fabricate unverified numbers:
              </p>
              <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {metrics.unmodeledMods.map((entry, idx) => (
                  <li
                    key={`${entry.source}-${idx}`}
                    className="flex flex-col gap-0.5 rounded border border-[#2D323E] bg-[#14161B] px-3 py-2 sm:flex-row sm:items-baseline sm:justify-between"
                  >
                    <span className="font-medium text-[#E6E2D8]">{entry.text}</span>
                    <span className="font-mono text-[11px] text-[#969187] shrink-0">{entry.source}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Per-Stat Formula Breakdown */}
        <section aria-label="Per-stat formula breakdowns" className="space-y-3">
          <h3 className="font-display text-sm font-semibold text-[#DFB46B]">
            Per-Stat Calculation Breakdown
          </h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {entries.map(([key, item]) => (
              <div
                key={key}
                className="rounded-md border border-[#2D323E] bg-[#101217] p-3.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F3EFE6]">{item.label}</span>
                  <span className="font-mono text-sm font-semibold text-[#DFB46B] tabular-nums">
                    {typeof item.value === 'number' ? item.value.toLocaleString() : item.value}
                  </span>
                </div>
                <p className="mt-1.5 rounded bg-[#14161B] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[#CFCBC1]">
                  {item.formula}
                </p>
                {item.terms.length > 0 && (
                  <dl className="mt-2 space-y-1 text-[11px]">
                    {item.terms.map((term, idx) => (
                      <div key={idx} className="flex items-baseline justify-between gap-2">
                        <dt className="text-[#969187]">{term.label}</dt>
                        <dd className="font-mono text-[#E6E2D8] tabular-nums">{term.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </FocusTrapModal>
  );
}
