import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { CHECKLIST_ITEMS, CATEGORIES, type ChecklistCategory } from '../../shared/checklist-items';
import { getFromStorage, setInStorage } from '../../shared/storage';
import { normaliseChecklistUrl } from '../../shared/storage';

type CheckedMap = Record<string, boolean>; // itemId → true/false

export const ChecklistPanel: React.FC = () => {
  const [pageUrl, setPageUrl] = useState<string>('');
  const [checked, setChecked] = useState<CheckedMap>({});
  const [filter, setFilter] = useState<ChecklistCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }, async ([tab]) => {
      const url = tab?.url ?? '';
      const normUrl = normaliseChecklistUrl(url);
      setPageUrl(normUrl);

      const allState =
        (await getFromStorage<Record<string, Record<string, boolean>>>('checklistState')) ?? {};

      setChecked(allState[normUrl] ?? {});
      setLoading(false);
    });
  }, []);

  const persistChecked = useCallback(
    async (nextChecked: CheckedMap) => {
      const MAX_CHECKLIST_URLS = 100;
      const allState =
        (await getFromStorage<Record<string, Record<string, boolean>>>('checklistState')) ?? {};
      delete allState[pageUrl];
      allState[pageUrl] = nextChecked;
      const keys = Object.keys(allState);
      if (keys.length > MAX_CHECKLIST_URLS) {
        for (const oldKey of keys.slice(0, keys.length - MAX_CHECKLIST_URLS)) {
          delete allState[oldKey];
        }
      }
      await setInStorage('checklistState', allState);
    },
    [pageUrl]
  );

  const handleToggle = useCallback(
    (itemId: string) => {
      setChecked((prev) => {
        const next = { ...prev, [itemId]: !prev[itemId] };
        void persistChecked(next);
        return next;
      });
    },
    [persistChecked]
  );

  const handleReset = useCallback(async () => {
    setChecked({});
    const allState =
      (await getFromStorage<Record<string, Record<string, boolean>>>('checklistState')) ?? {};
    delete allState[pageUrl];
    await setInStorage('checklistState', allState);
  }, [pageUrl]);

  const visibleItems = useMemo(() => {
    const q = search.toLowerCase();
    return CHECKLIST_ITEMS.filter((item) => {
      if (filter !== 'all' && item.category !== filter) return false;
      if (q && !item.label.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q))
        return false;
      return true;
    });
  }, [filter, search]);

  // Progress stats
  const total = CHECKLIST_ITEMS.length;
  const done = Object.values(checked).filter(Boolean).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const allDone = done === total;

  // Group visible items by category
  const grouped = useMemo(() => {
    const map = new Map<ChecklistCategory, typeof visibleItems>();
    for (const item of visibleItems) {
      if (!map.has(item.category)) map.set(item.category, []);
      // Safe: we just ensured the key exists above
      map.get(item.category)!.push(item);
    }
    return map;
  }, [visibleItems]);

  if (loading) {
    return <div className="checklist-loading">Loading checklist…</div>;
  }

  return (
    <div className="checklist-panel">
      <div className="checklist-header">
        <div className="checklist-progress-row">
          <span className="checklist-progress-label">
            {done} / {total} checked
          </span>
          <span className={`checklist-progress-pct ${allDone ? 'done' : ''}`}>{pct}%</span>
        </div>
        <div
          className="checklist-progress-bar-wrap"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Manual checklist progress: ${pct}%`}
        >
          <div className="checklist-progress-bar" style={{ width: `${pct}%` }} />
        </div>
        <p className="checklist-disclaimer">
          Automated scans (axe-core) catch ~30% of WCAG issues. Known gaps: form control contrast
          (1.4.11), table scope attributes (1.3.1), meaningless link text (2.4.4), missing
          autocomplete (1.3.5), and inherited background contrast errors (1.4.3).
        </p>
      </div>

      <div className="checklist-toolbar">
        <input
          className="checklist-search"
          type="search"
          placeholder="Search checks…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search checklist items"
        />
        <button
          className="checklist-reset-btn"
          onClick={() => void handleReset()}
          aria-label="Reset checklist for this page"
          title="Reset all checks for this URL"
          type="button"
        >
          Reset
        </button>
      </div>

      <div className="checklist-filter-bar" role="group" aria-label="Filter by category">
        <button
          className={`checklist-cat-pill ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
          type="button"
        >
          All
        </button>
        {(Object.entries(CATEGORIES) as [ChecklistCategory, { label: string; icon: string }][]).map(
          ([cat, meta]) => {
            const catDone = CHECKLIST_ITEMS.filter(
              (i) => i.category === cat && checked[i.id]
            ).length;
            const catTotal = CHECKLIST_ITEMS.filter((i) => i.category === cat).length;
            return (
              <button
                key={cat}
                className={`checklist-cat-pill ${filter === cat ? 'active' : ''}`}
                onClick={() => setFilter(cat)}
                aria-label={`${meta.label} — ${catDone} of ${catTotal} done`}
                type="button"
              >
                <i className={`ti ${meta.icon}`} aria-hidden="true" />
                {meta.label}
                {catDone > 0 && (
                  <span className="cat-pill-count">
                    {catDone}/{catTotal}
                  </span>
                )}
              </button>
            );
          }
        )}
      </div>

      <div className="checklist-items">
        {grouped.size === 0 && <p className="checklist-empty">No items match your search.</p>}
        {Array.from(grouped.entries()).map(([cat, items]) => (
          <div
            key={cat}
            className="checklist-group"
            role="group"
            aria-label={CATEGORIES[cat].label}
          >
            <div className="checklist-group-header">
              <i className={`ti ${CATEGORIES[cat].icon}`} aria-hidden="true" />
              <span>{CATEGORIES[cat].label}</span>
              <span className="checklist-group-count">
                {items.filter((i) => checked[i.id]).length}/{items.length}
              </span>
            </div>

            <ul className="checklist-group-list" role="list">
              {items.map((item) => {
                const isChecked = Boolean(checked[item.id]);
                return (
                  <li key={item.id} className="checklist-item-li" role="listitem">
                    <label className={`checklist-item ${isChecked ? 'is-checked' : ''}`}>
                      <input
                        type="checkbox"
                        className="checklist-checkbox"
                        checked={isChecked}
                        onChange={() => handleToggle(item.id)}
                        aria-describedby={`desc-${item.id}`}
                      />
                      <div className="checklist-item-body">
                        <span className="checklist-item-label">{item.label}</span>
                        <span id={`desc-${item.id}`} className="checklist-item-desc">
                          {item.description}
                        </span>
                        {item.wcag && (
                          <span className="checklist-wcag-tag">
                            {item.level} · WCAG {item.wcag}
                          </span>
                        )}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
};
