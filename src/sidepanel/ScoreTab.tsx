import React from 'react';
import { ScoreBadge } from '../popup/components/ScoreBadge';
import { computeScore } from '../shared/score';
import type { ScanHistoryEntry } from '../shared/storage';
import './ScoreTab.css';

export interface ScoreTabProps {
  counts: {
    critical: number;
    serious: number;
    moderate: number;
    minor: number;
  };
  scanHistory: ScanHistoryEntry[];
  scoreDelta: number | null;
}

export const ScoreTab: React.FC<ScoreTabProps> = ({ counts, scanHistory, scoreDelta }) => {
  return (
    <div className="score-tab">
      <ScoreBadge counts={counts} size="md" />

      <div className="score-tab__breakdown">
        <p className="score-tab__formula">
          100 &minus; ({counts.critical}&times;10 + {counts.serious}&times;5 + {counts.moderate}
          &times;2 + {counts.minor}&times;1) = <strong>{computeScore(counts).score}</strong>
        </p>
        <table className="score-tab__table">
          <thead>
            <tr>
              <th>Severity</th>
              <th>Count</th>
              <th>Weight</th>
              <th>Penalty</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Critical</td>
              <td>{counts.critical}</td>
              <td>&times;10</td>
              <td>{counts.critical * 10}</td>
            </tr>
            <tr>
              <td>Serious</td>
              <td>{counts.serious}</td>
              <td>&times;5</td>
              <td>{counts.serious * 5}</td>
            </tr>
            <tr>
              <td>Moderate</td>
              <td>{counts.moderate}</td>
              <td>&times;2</td>
              <td>{counts.moderate * 2}</td>
            </tr>
            <tr>
              <td>Minor</td>
              <td>{counts.minor}</td>
              <td>&times;1</td>
              <td>{counts.minor * 1}</td>
            </tr>
          </tbody>
        </table>
        <p className="score-tab__note">
          Score is based on automated checks only (~30&ndash;40% of WCAG issues). A score of 100
          does not mean the page is fully accessible.
        </p>
      </div>

      <div className="score-tab__history">
        <h2 className="score-tab__history-title">Scan History — this page</h2>

        {scanHistory.length === 0 ? (
          <p className="score-tab__history-empty">No previous scans for this page.</p>
        ) : (
          <table className="score-tab__history-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Score</th>
                <th>Violations</th>
                <th>URL</th>
              </tr>
            </thead>
            <tbody>
              {scanHistory.map((entry, i) => {
                const isLatest = i === 0;
                const scoreColor =
                  entry.score >= 75
                    ? '#16a34a'
                    : entry.score >= 55
                      ? '#d97706'
                      : entry.score >= 35
                        ? '#ea580c'
                        : '#dc2626';

                const ts = new Date(entry.timestamp);
                const timeStr = ts.toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: false,
                });

                let displayUrl = entry.url;
                try {
                  const u = new URL(entry.url);
                  displayUrl =
                    u.pathname === '/'
                      ? u.hostname
                      : u.pathname.length > 20
                        ? '\u2026' + u.pathname.slice(-18)
                        : u.pathname;
                } catch {
                  /* keep full url */
                }

                return (
                  <tr key={i} className={`score-tab__history-row${isLatest ? ' is-latest' : ''}`}>
                    <td className="score-tab__history-time">{timeStr}</td>
                    <td className="score-tab__history-score" style={{ color: scoreColor }}>
                      {entry.score} {entry.grade}
                    </td>
                    <td className="score-tab__history-violations">
                      {entry.violationCount}
                      {` (${entry.severityCounts.critical}C `}
                      {`${entry.severityCounts.serious}S `}
                      {`${entry.severityCounts.moderate}M `}
                      {`${entry.severityCounts.minor}m)`}
                    </td>
                    <td className="score-tab__history-url" title={entry.url}>
                      {displayUrl}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {scoreDelta !== null && (
          <p className={`score-delta ${scoreDelta > 0 ? 'up' : 'down'}`}>
            {scoreDelta > 0
              ? `\u2191 Score improved by ${scoreDelta} points since last scan`
              : `\u2193 Score dropped by ${Math.abs(scoreDelta)} points since last scan`}
          </p>
        )}

        {scanHistory.length > 0 && (
          <p className="score-tab__history-note">
            Identical scans are merged. Only scans with changed results are shown. History is per
            page URL.
          </p>
        )}
      </div>
    </div>
  );
};
