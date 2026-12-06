import { useCallback, useMemo } from 'react';
import { ArrowDown, ArrowUp, LayoutGrid, List, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Button } from '../components/Button';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { Tip } from '../components/Tip';
import { CandidateRow } from '../components/CandidateRow';
import { CandidateCard } from '../components/CandidateCard';
import { useApp } from '../hooks/AppContext';
import { useAuth } from '../hooks/AuthContext';
import { useLang } from '../hooks/usePrefs';
import { fill, formatBytes } from '../lib/format';
import { navigate, useSearch } from '../lib/router';
import { readStore, writeStore } from '../lib/storage';

type SortKey = 'size' | 'title' | 'days';
type SortDir = 'asc' | 'desc';
type ViewMode = 'list' | 'grid';

/** View, sort and library filter live in the URL (reload keeps them); the last choice is the default for new visits. */
function readView(p: URLSearchParams): ViewMode {
  const v = p.get('view') ?? readStore('par-candidate-view');
  return v === 'grid' ? 'grid' : 'list';
}
function readSortKey(p: URLSearchParams): SortKey {
  const s = p.get('sort') ?? readStore('par-sort-key');
  return s === 'title' || s === 'days' ? s : 'size';
}
function readSortDir(p: URLSearchParams): SortDir {
  const d = p.get('dir') ?? readStore('par-sort-dir');
  return d === 'asc' ? 'asc' : 'desc';
}

export function Candidates() {
  const { t } = useLang();
  const { candidates, selectedIds, setSelectedIds, keep, deleteSelected, busy, deleting } = useApp();
  // Deleting is admin-only; viewers only look and may keep titles ("Nie löschen").
  const { isAdmin } = useAuth();
  const params = new URLSearchParams(useSearch());
  const libFilter = params.get('lib') ?? 'all';
  const view = readView(params);
  const sortKey = readSortKey(params);
  const sortDir = readSortDir(params);

  const changeView = (next: ViewMode) => {
    writeStore('par-candidate-view', next);
    navigate({ view: next });
  };
  const changeSort = (key: SortKey) => {
    const dir: SortDir = sortKey === key ? (sortDir === 'desc' ? 'asc' : 'desc') : key === 'title' ? 'asc' : 'desc';
    writeStore('par-sort-key', key);
    writeStore('par-sort-dir', dir);
    navigate({ sort: key, dir });
  };

  const visible = useMemo(() => {
    const mul = sortDir === 'asc' ? 1 : -1;
    return candidates
      .filter((c) => libFilter === 'all' || c.libraryTitle === libFilter)
      .slice()
      .sort((a, b) => {
        if (sortKey === 'title') return a.title.localeCompare(b.title) * mul;
        if (sortKey === 'days') return (a.daysSinceTouched - b.daysSinceTouched) * mul;
        return (a.fileSizeBytes - b.fileSizeBytes) * mul;
      });
  }, [candidates, libFilter, sortKey, sortDir]);

  const visibleBytes = visible.reduce((acc, c) => acc + c.fileSizeBytes, 0);
  const selectedBytes = candidates.reduce((acc, c) => (selectedIds.has(c.id) ? acc + c.fileSizeBytes : acc), 0);
  const allSelected = visible.length > 0 && visible.every((c) => selectedIds.has(c.id));

  const toggle = useCallback(
    (id: number) =>
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [setSelectedIds],
  );

  // The arrow slot has a fixed width on every segment, so changing the direction never resizes the bar.
  const arrowFor = (key: SortKey) => (
    <span className="inline-grid w-3.5 h-3.5" aria-hidden="true">
      {sortKey === key && (sortDir === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />)}
    </span>
  );
  const busyText = busy === 'deletion' ? t.dashboard.busyDeletion : busy ? t.dashboard.busyScan : '';

  return (
    <div>
      <PageHeader
        sticky
        title={
          <>
            {t.candidates.title}
            {libFilter !== 'all' && <span className="text-base font-normal muted"> · {libFilter}</span>}
          </>
        }
        subtitle={
          selectedIds.size > 0 ? (
            <span className="font-medium text-[var(--c-accent-text)]">{fill(t.candidates.selectedSummary, { count: selectedIds.size, size: formatBytes(selectedBytes) })}</span>
          ) : (
            fill(t.candidates.visibleSummary, { count: visible.length, size: formatBytes(visibleBytes) })
          )
        }
        actions={
          <>
            <SegmentedTabs
              mode="choice"
              data-hint="sort"
              ariaLabel={t.candidates.sortSize}
              value={sortKey}
              onChange={changeSort}
              items={[
                { id: 'size', label: t.candidates.sortSize, icon: arrowFor('size') },
                { id: 'title', label: t.candidates.sortTitle, icon: arrowFor('title') },
                { id: 'days', label: t.candidates.sortDays, icon: arrowFor('days') },
              ]}
            />
            <SegmentedTabs
              mode="choice"
              iconsOnly
              data-hint="view"
              ariaLabel={t.candidates.viewList}
              value={view}
              onChange={changeView}
              items={[
                { id: 'list', label: t.candidates.viewList, icon: <List className="w-4 h-4" /> },
                { id: 'grid', label: t.candidates.viewGrid, icon: <LayoutGrid className="w-4 h-4" /> },
              ]}
            />
            {isAdmin && (
            <>
            <Button
              variant="outline"
              data-hint="selectall"
              disabled={visible.length === 0}
              onClick={() =>
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  for (const c of visible) {
                    if (allSelected) next.delete(c.id);
                    else next.add(c.id);
                  }
                  return next;
                })
              }
            >
              {allSelected ? t.candidates.deselectAll : t.candidates.selectAll}
            </Button>
            <Tip label={busyText} enabled={busyText !== '' && selectedIds.size > 0} side="bottom" asName={false}>
              <Button
                variant="danger"
                data-hint="delete"
                loading={deleting}
                aria-disabled={selectedIds.size === 0 || (busy !== null && !deleting) ? true : undefined}
                onClick={() => {
                  if (selectedIds.size > 0 && busy === null) void deleteSelected();
                }}
                icon={<Trash2 className="w-4 h-4" />}
              >
                {t.candidates.deleteSelected} ({selectedIds.size})
              </Button>
            </Tip>
            </>
            )}
          </>
        }
      />

      {visible.length === 0 ? (
        <div className="card text-center muted !py-8">{t.candidates.empty}</div>
      ) : view === 'list' ? (
        <div className="card !p-0 divide-y divide-[var(--c-border)]">
          {visible.map((item) => (
            <div key={item.id} className="cv-auto">
              <CandidateRow item={item} checked={selectedIds.has(item.id)} selectable={isAdmin} onToggle={toggle} onKeep={keep} />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
          {visible.map((item) => (
            <CandidateCard key={item.id} item={item} checked={selectedIds.has(item.id)} selectable={isAdmin} onToggle={toggle} onKeep={keep} />
          ))}
        </div>
      )}
    </div>
  );
}
