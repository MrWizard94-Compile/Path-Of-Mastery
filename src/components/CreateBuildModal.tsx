import { useState } from 'react';
import { Compass, Plus, X } from 'lucide-react';
import type { CampaignStage, OfficialPassiveTreeBundle, Poe2Build } from '../types/poe2';
import { CAMPAIGN_STAGE_PENALTIES } from '../lib/stats';
import { createScratchPoe2Build, POE2_CLASS_REGISTRY } from '../lib/showcaseBuilds';
import { FocusTrapModal } from './FocusTrapModal';

interface CreateBuildModalProps {
  open: boolean;
  initialCampaignStage: CampaignStage;
  officialTree?: OfficialPassiveTreeBundle | null;
  onClose: () => void;
  onCreateBuild: (build: Poe2Build, campaignStage: CampaignStage) => Promise<void>;
}

export function CreateBuildModal({
  open,
  initialCampaignStage,
  officialTree = null,
  onClose,
  onCreateBuild,
}: CreateBuildModalProps) {
  const [characterName, setCharacterName] = useState('');
  const [className, setClassName] = useState<string>(POE2_CLASS_REGISTRY[0].className);
  const [ascendancy, setAscendancy] = useState<string>(POE2_CLASS_REGISTRY[0].ascendancies[0]);
  const [level, setLevel] = useState<number>(70);
  const [campaignStage, setCampaignStage] = useState<CampaignStage>(initialCampaignStage);
  const [submitting, setSubmitting] = useState(false);

  const selectedClass =
    POE2_CLASS_REGISTRY.find((c) => c.className === className) ?? POE2_CLASS_REGISTRY[0];

  const handleClassChange = (nextClass: string) => {
    setClassName(nextClass);
    const found = POE2_CLASS_REGISTRY.find((c) => c.className === nextClass);
    if (found && found.ascendancies.length > 0) {
      setAscendancy(found.ascendancies[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = createScratchPoe2Build(
        {
          characterName,
          className,
          ascendancy,
          level,
          campaignStage,
        },
        officialTree,
      );
      await onCreateBuild(created, campaignStage);
      setCharacterName('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FocusTrapModal
      open={open}
      onClose={onClose}
      labelledBy="create-build-modal-title"
      maxWidthClass="max-w-lg"
    >
      <div className="flex items-center justify-between border-b border-[#2A3040] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Compass className="h-5 w-5 text-[#F0C165]" aria-hidden="true" />
          <div>
            <h2 id="create-build-modal-title" className="font-display text-lg font-bold tracking-wide text-[#F3EFE6]">
              Create New Build
            </h2>
            <p className="text-xs text-[#9AA0B0]">
              Start a fresh Path of Exile 2 build with the official 5,629-node 1.0.1 passive tree — zero API keys required.
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close create build modal"
          onClick={onClose}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6478] text-[#CFCBC1] hover:border-[#F0C165] hover:text-[#F3EFE6]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-5">
        <div>
          <label htmlFor="create-build-name" className="block text-xs font-medium text-[#C8C3B8]">
            Character Name
          </label>
          <input
            id="create-build-name"
            data-testid="create-build-name-input"
            type="text"
            maxLength={48}
            value={characterName}
            onChange={(e) => setCharacterName(e.target.value)}
            placeholder={`e.g. Vaal_${ascendancy.replace(/\s+/g, '')}`}
            className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#5C6478] bg-[#090A0F] px-3 py-2 text-sm text-[#ECE8DF] placeholder-[#747B8C] focus:border-[#F0C165] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-build-class" className="block text-xs font-medium text-[#C8C3B8]">
              PoE 2 Class (10 Classes)
            </label>
            <select
              id="create-build-class"
              data-testid="create-build-class-select"
              value={className}
              onChange={(e) => handleClassChange(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#5C6478] bg-[#090A0F] px-3 py-2 text-sm text-[#ECE8DF] focus:border-[#F0C165] focus:outline-none"
            >
              {POE2_CLASS_REGISTRY.map((c) => (
                <option key={c.className} value={c.className}>
                  {c.className}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="create-build-ascendancy" className="block text-xs font-medium text-[#C8C3B8]">
              Ascendancy
            </label>
            <select
              id="create-build-ascendancy"
              data-testid="create-build-ascendancy-select"
              value={ascendancy}
              onChange={(e) => setAscendancy(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#5C6478] bg-[#090A0F] px-3 py-2 text-sm text-[#ECE8DF] focus:border-[#F0C165] focus:outline-none"
            >
              {selectedClass.ascendancies.map((asc) => (
                <option key={asc} value={asc}>
                  {asc}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-build-level" className="block text-xs font-medium text-[#C8C3B8]">
              Character Level (1–100)
            </label>
            <input
              id="create-build-level"
              data-testid="create-build-level-input"
              type="number"
              min={1}
              max={100}
              value={level}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) setLevel(Math.max(1, Math.min(100, Math.round(n))));
              }}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#5C6478] bg-[#090A0F] px-3 py-2 font-mono text-sm text-[#ECE8DF] tabular-nums focus:border-[#F0C165] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="create-build-stage" className="block text-xs font-medium text-[#C8C3B8]">
              Campaign Stage
            </label>
            <select
              id="create-build-stage"
              data-testid="create-build-stage-select"
              value={campaignStage}
              onChange={(e) => setCampaignStage(e.target.value as CampaignStage)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#5C6478] bg-[#090A0F] px-3 py-2 text-sm text-[#ECE8DF] focus:border-[#F0C165] focus:outline-none"
            >
              {(Object.keys(CAMPAIGN_STAGE_PENALTIES) as CampaignStage[]).map((stage) => (
                <option key={stage} value={stage}>
                  {CAMPAIGN_STAGE_PENALTIES[stage].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#2A3040] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-md border border-[#5C6478] px-4 py-2 text-xs font-medium text-[#CFCBC1] hover:border-[#F0C165] hover:text-[#F3EFE6]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            data-testid="create-build-submit-btn"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#F0C165] px-4 py-2 text-xs font-semibold text-[#090A0F] transition-colors hover:bg-[#F7D488] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Creating...' : 'Create Build'}
          </button>
        </div>
      </form>
    </FocusTrapModal>
  );
}
