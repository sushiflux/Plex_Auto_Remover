import { memo } from 'react';
import { ActivityList, CandidateWarnings, Poster } from './CandidateParts';
import { Button } from './Button';
import { useLang } from '../hooks/usePrefs';
import { fill, formatBytes, formatDate } from '../lib/format';
import type { MediaCandidate } from '../types';

interface CandidateItemProps {
  item: MediaCandidate;
  checked: boolean;
  /** False for viewers: no selection, they may only keep titles. */
  selectable?: boolean;
  onToggle: (id: number) => void;
  onKeep: (item: MediaCandidate) => void;
}

/** One candidate as a list row: poster, title, per-user activity, warnings, size and "Never delete". */
export const CandidateRow = memo(function CandidateRow({ item, checked, selectable = true, onToggle, onKeep }: CandidateItemProps) {
  const { t, lang } = useLang();
  return (
    <div className="p-4 flex flex-wrap items-start gap-4 relative">
      {checked && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-[var(--c-accent)]" aria-hidden="true" />}
      {selectable && (
      <label className="flex items-center justify-center w-6 h-16 shrink-0 cursor-pointer">
        <input
          type="checkbox"
          checked={checked}
          onChange={() => onToggle(item.id)}
          aria-label={fill(t.candidates.selectItem, { title: item.title })}
          className="w-[18px] h-[18px] accent-[var(--c-accent-fill)] cursor-pointer"
        />
      </label>
      )}
      <Poster item={item} className="w-11 h-16 object-cover rounded-[4px] shrink-0" />
      <div className="flex-1 min-w-[220px] space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold">
            {item.title} {item.year ? `(${item.year})` : ''}
          </span>
          <span className="tag">
            {item.mediaType === 'show' ? t.candidates.show : t.candidates.movie} · {item.libraryTitle}
          </span>
        </div>
        <div className="text-xs muted">
          {item.lastViewedAt ? `${t.candidates.lastWatched}: ${formatDate(item.lastViewedAt, lang, '-')}` : t.candidates.neverWatched} ·{' '}
          {fill(t.candidates.daysUntouched, { days: item.daysSinceTouched })}
        </div>
        <ActivityList item={item} />
        <CandidateWarnings warnings={item.warnings} />
        <div className="text-xs mono muted break-all">{item.mappedLocalPath}</div>
      </div>
      <div className="text-right shrink-0 flex flex-col items-end gap-1">
        <div className="font-semibold">{formatBytes(item.fileSizeBytes)}</div>
        <Button variant="text" size="sm" onClick={() => onKeep(item)}>
          {t.candidates.keep}
        </Button>
      </div>
    </div>
  );
});
