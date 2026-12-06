import { memo } from 'react';
import { ActivityList, CandidateWarnings, Poster } from './CandidateParts';
import { Button } from './Button';
import { useLang } from '../hooks/usePrefs';
import { fill, formatBytes } from '../lib/format';
import type { MediaCandidate } from '../types';

interface CandidateItemProps {
  item: MediaCandidate;
  checked: boolean;
  /** False for viewers: no selection, they may only keep titles. */
  selectable?: boolean;
  onToggle: (id: number) => void;
  onKeep: (item: MediaCandidate) => void;
}

/** One candidate as a poster tile with per-user activity and warnings below the poster. */
export const CandidateCard = memo(function CandidateCard({ item, checked, selectable = true, onToggle, onKeep }: CandidateItemProps) {
  const { t } = useLang();
  return (
    <div className={`card !p-0 flex flex-col ${checked ? '!border-[var(--c-accent)]' : ''}`}>
      <div className="relative aspect-[2/3] bg-[var(--c-surface-alt)] cursor-pointer" onClick={() => selectable && onToggle(item.id)}>
        <Poster item={item} className="w-full h-full object-cover" iconClass="w-10 h-10" />
        {selectable && (
        <label className="absolute top-2 left-2 w-9 h-9 rounded-[var(--r-control)] bg-black/65 flex items-center justify-center cursor-pointer" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggle(item.id)}
            aria-label={fill(t.candidates.selectItem, { title: item.title })}
            className="w-[18px] h-[18px] accent-[var(--c-accent-fill)] cursor-pointer"
          />
        </label>
        )}
        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-xs font-semibold">{formatBytes(item.fileSizeBytes)}</span>
      </div>
      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
        <div className="space-y-1.5">
          <div className="font-semibold leading-snug">
            {item.title} {item.year ? `(${item.year})` : ''}
          </div>
          <div className="text-xs muted">{item.libraryTitle}</div>
          <div className="text-xs muted">{fill(t.candidates.daysUntouched, { days: item.daysSinceTouched })}</div>
          <ActivityList item={item} compact />
          <CandidateWarnings warnings={item.warnings} />
        </div>
        <div>
          <Button variant="text" size="sm" className="!px-0" onClick={() => onKeep(item)}>
            {t.candidates.keep}
          </Button>
        </div>
      </div>
    </div>
  );
});
