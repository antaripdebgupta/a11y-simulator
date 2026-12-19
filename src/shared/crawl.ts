import type { SeverityCounts } from './score';
import type { CrawlErrorPagePayload, StartCrawlPayload } from './messages';

export interface CrawlViolationNode {
  selector: string;
  html: string;
  failureSummary: string;
}

export interface CrawlViolationSummary {
  ruleId: string;
  impact: string;
  description: string;
  nodeCount: number;
  wcag: string;
  level: string;
  nodes?: CrawlViolationNode[];
}

export interface CrawlPageResult {
  url: string;
  title: string;
  score: number;
  grade: string;
  violationCount: number;
  severityCounts: SeverityCounts;
  violations: CrawlViolationSummary[];
  loadTimeMs: number;
  error: string | null;
}

// Site-wide aggregate summary
export interface CrawlSummary {
  crawlId: string;
  startUrl: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  pagesScanned: number;
  pagesErrored: number;
  avgScore: number;
  minScore: number;
  maxScore: number;
  minScoreUrl: string;
  totalViolations: number;
  totalNodes: number;
  mostCommonRule: string;
  siteGrade: string;
  severityCounts: SeverityCounts;
}

// Crawl lifecycle

export type CrawlStatus = 'idle' | 'running' | 'paused' | 'complete' | 'stopped';

export interface CrawlState {
  crawlId: string;
  status: CrawlStatus;
  config: StartCrawlPayload;
  pages: CrawlPageResult[];
  queue: string[];
  visited: string[];
  errors: CrawlErrorPagePayload[];
  startedAt: string;
  crawlTabId?: number;
}
