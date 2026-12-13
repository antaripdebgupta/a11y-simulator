import type { Locator, Page } from '@playwright/test';

export interface CrawlFormOptions {
  startUrl: string;
  maxPages?: number;
  sameDomainOnly?: boolean;
  includeSubdomains?: boolean;
  respectRobotsTxt?: boolean;
  excludePatterns?: string[];
}

/**
 * Page Object for the CrawlPanel inside the Side Panel's Crawl tab.
 * Exposes intent methods and locators; contains no assertions.
 */
export class CrawlPanel {
  constructor(private readonly page: Page) {}

  getStartUrlInput(): Locator {
    return this.page.getByLabel('Start URL');
  }

  getMaxPagesInput(): Locator {
    return this.page.getByLabel('Max pages (1–50)');
  }

  getSameDomainCheckbox(): Locator {
    return this.page.getByLabel('Same domain only');
  }

  getIncludeSubdomainsCheckbox(): Locator {
    return this.page.getByLabel('Include subdomains');
  }

  getRespectRobotsCheckbox(): Locator {
    return this.page.getByLabel('Respect robots.txt');
  }

  getExcludeTextarea(): Locator {
    return this.page.getByLabel('Exclude URL patterns (one per line)');
  }

  getStartButton(): Locator {
    return this.page.getByRole('button', { name: 'Start crawl' });
  }

  getStopButton(): Locator {
    return this.page.getByRole('button', { name: 'Stop' });
  }

  getExportReportButton(): Locator {
    return this.page.getByRole('button', { name: 'Export accessibility report as HTML' });
  }

  getNewCrawlButton(): Locator {
    return this.page.getByRole('button', { name: 'New crawl' });
  }

  getConfigError(): Locator {
    return this.page.locator('.crawl-panel__error');
  }

  getPageRows(): Locator {
    return this.page.locator('.crawl-page-row');
  }

  async configure(opts: CrawlFormOptions): Promise<void> {
    await this.getStartUrlInput().fill(opts.startUrl);
    if (opts.maxPages !== undefined) {
      await this.getMaxPagesInput().fill(String(opts.maxPages));
    }
    if (opts.sameDomainOnly !== undefined) {
      const cb = this.getSameDomainCheckbox();
      if ((await cb.isChecked()) !== opts.sameDomainOnly) {
        await cb.click();
      }
    }
    if (opts.includeSubdomains !== undefined) {
      const cb = this.getIncludeSubdomainsCheckbox();
      if ((await cb.isChecked()) !== opts.includeSubdomains) {
        await cb.click();
      }
    }
    if (opts.respectRobotsTxt !== undefined) {
      const cb = this.getRespectRobotsCheckbox();
      if ((await cb.isChecked()) !== opts.respectRobotsTxt) {
        await cb.click();
      }
    }
    if (opts.excludePatterns !== undefined) {
      await this.getExcludeTextarea().fill(opts.excludePatterns.join('\n'));
    }
  }

  async startCrawl(opts: CrawlFormOptions): Promise<void> {
    await this.configure(opts);
    await this.getStartButton().click();
  }

  async stopCrawl(): Promise<void> {
    await this.getStopButton().click();
  }

  async clickExportReport(): Promise<void> {
    await this.getExportReportButton().click();
  }
}
