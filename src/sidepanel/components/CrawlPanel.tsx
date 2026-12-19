import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CrawlProgressPayload,
  CrawlCompletePayload,
  CrawlErrorPagePayload,
  StartCrawlPayload,
} from '../../shared/messages';
import type { CrawlPageResult, CrawlSummary, CrawlState } from '../../shared/crawl';
import { MessageType } from '../../shared/messages';
import { exportVpat } from '../../popup/utils/exportVpat';

import { IS_FIREFOX } from '../../shared/platform';

type CrawlPhase = 'config' | 'running' | 'complete' | 'error';

export const CrawlPanel: React.FC = () => {
  const [phase, setPhase] = useState<CrawlPhase>('config');
  const [startUrl, setStartUrl] = useState('');
  const [maxPages, setMaxPages] = useState(10);
  const [sameDomain, setSameDomain] = useState(true);
  const [subdomains, setSubdomains] = useState(false);
  const [robots, setRobots] = useState(true);
  const [excludeInput, setExcludeInput] = useState('');
  const [progress, setProgress] = useState<CrawlProgressPayload | null>(null);
  const [pages, setPages] = useState<CrawlPageResult[]>([]);
  const [errors, setErrors] = useState<CrawlErrorPagePayload[]>([]);
  const [summary, setSummary] = useState<CrawlSummary | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'score' | 'url' | 'violations'>('score');
  const [filterGrade, setFilterGrade] = useState<string>('all');
  const startTimeRef = useRef<number>(0);
  const [elapsed, setElapsed] = useState(0);
  const [expandedPages, setExpandedPages] = useState<Set<string>>(new Set());

  const togglePageExpand = useCallback((url: string) => {
    setExpandedPages((prev) => {
      const next = new Set(prev);
      if (next.has(url)) {
        next.delete(url);
      } else {
        next.add(url);
      }
      return next;
    });
  }, []);

  // Elapsed timer
  useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Keep MV3 service worker alive while CrawlPanel is actively watching a running crawl
  useEffect(() => {
    if (phase !== 'running') return;
    let port: chrome.runtime.Port | null = null;
    try {
      port = chrome.runtime.connect({ name: 'a11y-crawl-keepalive' });
    } catch {
      // Port connection may fail in unit test mocks
    }
    return () => {
      try {
        port?.disconnect();
      } catch {
        // ignore
      }
    };
  }, [phase]);

  // Rehydrate an active in-flight crawl (if SidePanel was closed & reopened) or last completed crawl
  useEffect(() => {
    chrome.storage.local
      .get(['activeCrawl', 'lastCrawlResult'])
      .then((stored) => {
        const running = stored.activeCrawl as CrawlState | null | undefined;
        if (running && running.status === 'running') {
          setStartUrl(running.config?.startUrl ?? '');
          setPages(Array.isArray(running.pages) ? running.pages : []);
          setErrors(Array.isArray(running.errors) ? running.errors : []);
          const parsedStart = Date.parse(running.startedAt);
          startTimeRef.current = Number.isFinite(parsedStart) ? parsedStart : Date.now();
          const lastPage = running.pages?.[running.pages.length - 1];
          setProgress({
            crawlId: running.crawlId,
            pagesDone: running.pages?.length ?? 0,
            pagesTotal: Math.min(
              (running.visited?.length ?? 0) + (running.queue?.length ?? 0),
              running.config?.maxPages ?? 10
            ),
            currentUrl: lastPage?.url ?? running.config?.startUrl ?? '',
            currentScore: lastPage?.score ?? 100,
            currentGrade: lastPage?.grade ?? 'A',
            currentCount: lastPage?.violationCount ?? 0,
            status: 'scanning',
          });
          setPhase('running');
          return;
        }

        if (stored.lastCrawlResult) {
          const { summary: s, pages: p } = stored.lastCrawlResult as {
            summary: CrawlSummary;
            pages: CrawlPageResult[];
          };
          if (s && p) {
            setSummary(s);
            setPages(p);
            setPhase('complete');
            setStartUrl(s.startUrl ?? '');
          }
        }
      })
      .catch(() => {});
  }, []);

  // Listen for crawl messages
  useEffect(() => {
    const handler = (message: any) => {
      if (message.type === MessageType.CRAWL_PROGRESS) {
        const p = message.payload as CrawlProgressPayload;
        setProgress(p);
        if (p.status === 'done') {
          setPages((prev) => {
            // avoid duplicates
            if (prev.some((pg) => pg.url === p.currentUrl)) return prev;
            return [
              ...prev,
              {
                url: p.currentUrl,
                title: '',
                score: p.currentScore,
                grade: p.currentGrade,
                violationCount: p.currentCount,
                severityCounts: { critical: 0, serious: 0, moderate: 0, minor: 0 },
                violations: [],
                loadTimeMs: 0,
                error: null,
              },
            ];
          });
        }
      }
      if (message.type === MessageType.CRAWL_COMPLETE) {
        const payload = message.payload as CrawlCompletePayload;
        setSummary(payload.summary);
        setPages(payload.pages);
        setPhase('complete');
      }
      if (message.type === MessageType.CRAWL_ERROR_PAGE) {
        const payload = message.payload as CrawlErrorPagePayload;
        if (payload.crawlId === 'init') {
          setConfigError(payload.error);
          setPhase('config');
          return;
        }
        setErrors((prev) => [...prev, payload]);
      }
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  // Pre-fill start URL from active tab
  useEffect(() => {
    if (startUrl) return;
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (tab?.url) setStartUrl(tab.url);
      })
      .catch(() => {});
  }, [startUrl]);

  const validate = useCallback((): boolean => {
    try {
      new URL(startUrl);
    } catch {
      setConfigError('Enter a valid URL including https://');
      return false;
    }
    if (maxPages < 1 || maxPages > 50) {
      setConfigError('Max pages must be between 1 and 50');
      return false;
    }
    setConfigError(null);
    return true;
  }, [startUrl, maxPages]);

  const handleStart = useCallback(async () => {
    if (!validate()) return;

    // Wake up service worker before sending crawl message
    // (Firefox SW may have been terminated)
    try {
      await chrome.runtime.sendMessage({ type: 'PING_SW' });
    } catch {
      // SW was dead — it will restart on the message, wait for it
      await new Promise((r) => setTimeout(r, IS_FIREFOX ? 1000 : 100));
    }

    const excludePatterns = excludeInput
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: StartCrawlPayload = {
      startUrl,
      maxPages,
      sameDomainOnly: sameDomain,
      includeSubdomains: subdomains,
      respectRobotsTxt: robots,
      excludePatterns,
    };

    setPages([]);
    setErrors([]);
    setSummary(null);
    setProgress(null);
    setElapsed(0);
    startTimeRef.current = Date.now();
    setPhase('running');

    const maxAttempts = IS_FIREFOX ? 4 : 2;
    let started = false;
    let lastErrMessage = '';

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await chrome.runtime.sendMessage({
          type: MessageType.START_CRAWL,
          payload,
        });
        if (response?.error) {
          setConfigError(response.error as string);
          setPhase('config');
          return;
        }
        started = true;
        break;
      } catch (err) {
        lastErrMessage = err instanceof Error ? err.message : String(err);
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, (attempt + 1) * 600));
        }
      }
    }

    if (!started) {
      setPhase('config');
      setConfigError(`Failed to start crawl — ${lastErrMessage || 'please try again.'}`);
    }
  }, [validate, startUrl, maxPages, sameDomain, subdomains, robots, excludeInput]);

  const handleStop = useCallback(() => {
    chrome.runtime.sendMessage({ type: MessageType.STOP_CRAWL }).catch(() => {});
    setPhase('complete');
  }, []);

  const handleReset = useCallback(() => {
    setPhase('config');
    setPages([]);
    setErrors([]);
    setSummary(null);
    setProgress(null);
  }, []);

  // Sorted + filtered pages
  const displayPages = [...pages]
    .filter((p) => filterGrade === 'all' || p.grade === filterGrade)
    .sort((a, b) =>
      sortBy === 'score'
        ? a.score - b.score
        : sortBy === 'violations'
          ? b.violationCount - a.violationCount
          : a.url.localeCompare(b.url)
    );

  const gradeColor = (g: string) =>
    g === 'A' || g === 'B' ? '#16a34a' : g === 'C' ? '#d97706' : g === 'D' ? '#ea580c' : '#dc2626';

  const formatElapsed = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

  if (phase === 'config')
    return (
      <div className="crawl-panel">
        <p className="crawl-panel__intro">
          Crawl multiple pages and get a site-wide accessibility score. Scans up to 50 pages from a
          seed URL. Crawls run in your current browser session; logout and delete links are skipped
          automatically.
        </p>

        {configError && (
          <p className="crawl-panel__error" role="alert">
            {configError}
          </p>
        )}

        <div className="crawl-config">
          <label className="crawl-config__label" htmlFor="crawl-url">
            Start URL
          </label>
          <input
            id="crawl-url"
            type="url"
            className="crawl-config__input"
            value={startUrl}
            onChange={(e) => setStartUrl(e.target.value)}
            placeholder="https://example.com"
            aria-describedby="crawl-url-hint"
          />
          <p id="crawl-url-hint" className="crawl-config__hint">
            The crawler will start here and follow links on the same domain.
          </p>

          <label className="crawl-config__label" htmlFor="crawl-max">
            Max pages (1–50)
          </label>
          <input
            id="crawl-max"
            type="number"
            className="crawl-config__input crawl-config__input--sm"
            value={maxPages}
            min={1}
            max={50}
            onChange={(e) => setMaxPages(Number(e.target.value))}
          />

          <fieldset className="crawl-config__fieldset">
            <legend className="crawl-config__legend">Options</legend>
            <label className="crawl-config__checkbox">
              <input
                type="checkbox"
                checked={sameDomain}
                onChange={(e) => setSameDomain(e.target.checked)}
              />
              Same domain only
            </label>
            <label className="crawl-config__checkbox">
              <input
                type="checkbox"
                checked={subdomains}
                onChange={(e) => setSubdomains(e.target.checked)}
              />
              Include subdomains
            </label>
            <label className="crawl-config__checkbox">
              <input
                type="checkbox"
                checked={robots}
                onChange={(e) => setRobots(e.target.checked)}
              />
              Respect robots.txt
            </label>
          </fieldset>

          <label className="crawl-config__label" htmlFor="crawl-exclude">
            Exclude URL patterns (one per line)
          </label>
          <textarea
            id="crawl-exclude"
            className="crawl-config__textarea"
            value={excludeInput}
            onChange={(e) => setExcludeInput(e.target.value)}
            placeholder="/logout&#10;/admin&#10;\.pdf$"
            rows={3}
          />
        </div>

        <button className="crawl-panel__start-btn" onClick={handleStart} type="button">
          Start crawl
        </button>
      </div>
    );

  if (phase === 'running')
    return (
      <div className="crawl-panel">
        <div className="crawl-running">
          <div className="crawl-running__header">
            <span className="crawl-running__status">Crawling… {formatElapsed(elapsed)}</span>
            <button className="crawl-running__stop" onClick={handleStop} type="button">
              Stop
            </button>
          </div>

          {progress && (
            <>
              <div
                className="crawl-running__progress-bar-wrap"
                role="progressbar"
                aria-valuenow={progress.pagesDone}
                aria-valuemax={progress.pagesTotal > 0 ? progress.pagesTotal : maxPages}
                aria-label={`Scanned ${progress.pagesDone} pages`}
              >
                <div
                  className="crawl-running__progress-bar"
                  style={{
                    width:
                      progress.pagesTotal > 0
                        ? `${(progress.pagesDone / progress.pagesTotal) * 100}%`
                        : '0%',
                  }}
                />
              </div>
              <p className="crawl-running__current" aria-live="polite">
                {progress.pagesDone} / {progress.pagesTotal > 0 ? progress.pagesTotal : '?'} pages
                &nbsp;—&nbsp;
                {progress.currentUrl.length > 50
                  ? '…' + progress.currentUrl.slice(-48)
                  : progress.currentUrl}
              </p>
            </>
          )}

          {/* Live results as they come in */}
          {pages.length > 0 && (
            <div className="crawl-live-results">
              {pages
                .slice(-5)
                .reverse()
                .map((p, i) => (
                  <div key={i} className="crawl-live-row">
                    <span className="crawl-live-row__grade" style={{ color: gradeColor(p.grade) }}>
                      {p.score} {p.grade}
                    </span>
                    <span className="crawl-live-row__url" title={p.url}>
                      {p.url.length > 45 ? '…' + p.url.slice(-43) : p.url}
                    </span>
                    {p.error && <span className="crawl-live-row__error">✗</span>}
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    );

  return (
    <div className="crawl-panel">
      {summary && (
        <div className="crawl-summary">
          <div className="crawl-summary__header">
            <div className="crawl-summary__score">
              <span
                className="crawl-summary__score-num"
                style={{ color: gradeColor(summary.siteGrade) }}
              >
                {summary.avgScore}
              </span>
              <span
                className="crawl-summary__grade"
                style={{ color: gradeColor(summary.siteGrade) }}
              >
                {summary.siteGrade}
              </span>
              <span className="crawl-summary__label">Site score</span>
            </div>
            <div className="crawl-summary__stats">
              {[
                { label: 'Pages', value: summary.pagesScanned },
                { label: 'Errors', value: summary.pagesErrored, color: '#dc2626' },
                { label: 'Violations', value: summary.totalViolations },
                { label: 'Duration', value: `${Math.round(summary.durationMs / 1000)}s` },
              ].map(({ label, value, color }) => (
                <div className="crawl-summary__stat" key={label}>
                  <span className="crawl-summary__stat-num" style={color ? { color } : undefined}>
                    {value}
                  </span>
                  <span className="crawl-summary__stat-lbl">{label}</span>
                </div>
              ))}
            </div>
          </div>

          {summary.mostCommonRule && (
            <p className="crawl-summary__insight">
              Most common issue: <strong>{summary.mostCommonRule}</strong>
              &nbsp;— appears on{' '}
              {
                pages.filter((p) => p.violations.some((v) => v.ruleId === summary.mostCommonRule))
                  .length
              }{' '}
              pages
            </p>
          )}

          {summary.minScoreUrl && (
            <p className="crawl-summary__worst">
              Worst page:{' '}
              <a href={summary.minScoreUrl} target="_blank" rel="noopener noreferrer">
                {summary.minScoreUrl.length > 50
                  ? '…' + summary.minScoreUrl.slice(-48)
                  : summary.minScoreUrl}
              </a>{' '}
              ({summary.minScore}/100)
            </p>
          )}
        </div>
      )}

      {/* Filter + sort */}
      <div className="crawl-results__toolbar">
        <select
          className="crawl-results__select"
          value={filterGrade}
          onChange={(e) => setFilterGrade(e.target.value)}
          aria-label="Filter by grade"
        >
          <option value="all">All grades</option>
          <option value="A">A only</option>
          <option value="B">B only</option>
          <option value="C">C only</option>
          <option value="D">D only</option>
          <option value="F">F only</option>
        </select>
        <select
          className="crawl-results__select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          aria-label="Sort pages by"
        >
          <option value="score">Sort: worst first</option>
          <option value="violations">Sort: most violations</option>
          <option value="url">Sort: URL</option>
        </select>
      </div>

      {/* Per-page results */}
      <div className="crawl-results__list">
        {displayPages.map((page, i) => (
          <div key={i} className={`crawl-page-row${page.error ? ' has-error' : ''}`}>
            <div className="crawl-page-row__header">
              <span className="crawl-page-row__score" style={{ color: gradeColor(page.grade) }}>
                {page.error ? 'ERR' : `${page.score} ${page.grade}`}
              </span>

              <a
                href={page.url}
                target="_blank"
                rel="noopener noreferrer"
                className="crawl-page-row__url"
                title={page.url}
              >
                {page.title || (page.url.length > 45 ? '…' + page.url.slice(-43) : page.url)}
              </a>
              {!page.error && <span className="crawl-page-row__count">{page.violationCount}v</span>}
            </div>
            {page.error && <p className="crawl-page-row__error">{page.error}</p>}
            {!page.error &&
              page.violations.length > 0 &&
              (() => {
                const isExpanded = expandedPages.has(page.url);
                const MAX_VISIBLE = 3;
                const visible = isExpanded
                  ? page.violations
                  : page.violations.slice(0, MAX_VISIBLE);
                const remaining = page.violations.length - MAX_VISIBLE;

                return (
                  <div className="crawl-page-row__rules">
                    {visible.map((v, j) => (
                      <span
                        key={j}
                        className={`crawl-page-row__rule crawl-page-row__rule--${v.impact}`}
                        title={v.description}
                      >
                        {v.ruleId}
                      </span>
                    ))}
                    {!isExpanded && remaining > 0 && (
                      <button
                        className="crawl-page-row__more-btn"
                        onClick={() => togglePageExpand(page.url)}
                        type="button"
                        aria-label={`Show ${remaining} more violations for this page`}
                      >
                        +{remaining} more
                      </button>
                    )}
                    {isExpanded && page.violations.length > MAX_VISIBLE && (
                      <button
                        className="crawl-page-row__more-btn crawl-page-row__more-btn--collapse"
                        onClick={() => togglePageExpand(page.url)}
                        type="button"
                      >
                        Show less ▲
                      </button>
                    )}
                  </div>
                );
              })()}
          </div>
        ))}
      </div>

      {errors.length > 0 && (
        <details className="crawl-errors">
          <summary className="crawl-errors__summary">
            {errors.length} page{errors.length > 1 ? 's' : ''} failed to scan
          </summary>
          {errors.map((e, i) => (
            <div key={i} className="crawl-errors__row">
              <span className="crawl-errors__code">{e.code}</span>
              <span className="crawl-errors__url" title={e.url}>
                {e.url.length > 40 ? '…' + e.url.slice(-38) : e.url}
              </span>
              <span className="crawl-errors__msg">{e.error}</span>
            </div>
          ))}
        </details>
      )}

      <div className="crawl-actions">
        <button
          className="crawl-actions__export"
          onClick={() => {
            if (summary) exportVpat(summary, pages, IS_FIREFOX ? 'Firefox' : 'Chrome');
          }}
          type="button"
          disabled={!summary || pages.length === 0}
          aria-label="Export accessibility report as HTML"
        >
          Export Report
        </button>
        <button className="crawl-actions__new" onClick={handleReset} type="button">
          New crawl
        </button>
      </div>
    </div>
  );
};
