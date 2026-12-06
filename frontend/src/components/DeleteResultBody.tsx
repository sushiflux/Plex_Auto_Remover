import { useLang } from '../hooks/usePrefs';
import { renderNotice } from '../lib/notices';
import type { DeleteItemResult, DeleteResult } from '../types';

function ItemList({ items }: { items: DeleteItemResult[] }) {
  const { t, lang } = useLang();
  return (
    <ul className="space-y-1.5 [overflow-wrap:anywhere]">
      {items.map((i) => (
        <li key={`${i.candidateId}-${i.code}`}>
          <span className="font-semibold">{i.title}</span>
          <span>: {renderNotice(i, lang, t)}</span>
          <span className="mono"> {i.code}</span>
        </li>
      ))}
    </ul>
  );
}

/** Unfolded content of the delete-result notice: what was skipped or failed, each with its reason. */
export function DeleteResultBody({ result, summary }: { result: DeleteResult; summary: string }) {
  const { t } = useLang();
  return (
    <div className="space-y-3">
      <p>{summary}</p>
      {result.skipped.length > 0 && (
        <div>
          <h3 className="font-semibold mb-1">{t.candidates.resultSkippedTitle}</h3>
          <p className="muted text-xs mb-1.5">{t.candidates.resultSkippedNote}</p>
          <ItemList items={result.skipped} />
        </div>
      )}
      {result.errors.length > 0 && (
        <div>
          <h3 className="font-semibold mb-1">{t.candidates.resultFailedTitle}</h3>
          <ItemList items={result.errors} />
        </div>
      )}
    </div>
  );
}
