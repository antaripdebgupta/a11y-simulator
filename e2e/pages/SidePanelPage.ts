import type { Locator, Page } from '@playwright/test';
import { getExtensionUrl } from '../helpers/service-worker';

export type SidePanelTabName = 'Violations Report' | 'ARIA Tree' | 'Score' | 'Crawl' | 'Checklist';

export type ImpactFilterLabel =
  'All' | 'Critical' | 'Serious' | 'Moderate' | 'Minor' | 'Best Practice' | 'Needs Review';

/**
 * Page Object for the extension Side Panel (dist-chrome/sidepanel/index.html).
 * Exposes intent methods and plain-data getters; contains no assertions.
 */
export class SidePanelPage {
  constructor(
    public readonly page: Page,
    private readonly extensionId: string
  ) {}

  async open(): Promise<void> {
    await this.page.goto(getExtensionUrl(this.extensionId, 'sidepanel'));
    await this.page.getByRole('tablist', { name: 'Side panel sections' }).waitFor({
      state: 'visible',
    });
  }

  getTab(name: SidePanelTabName): Locator {
    return this.page.getByRole('tab', { name: new RegExp(`^${name}`) });
  }

  async selectTab(name: SidePanelTabName): Promise<void> {
    await this.getTab(name).click();
  }

  getHeaderBadge(): Locator {
    return this.page.locator('.sidepanel__badge');
  }

  getBlockedState(): Locator {
    return this.page.getByText('This page cannot be scanned');
  }

  getEmptyViolationsState(): Locator {
    return this.page.getByText('No violations found');
  }

  async filterByImpact(impact: ImpactFilterLabel): Promise<void> {
    await this.page
      .getByRole('group', { name: 'Filter by impact severity' })
      .getByRole('button', { name: impact, exact: true })
      .click();
  }

  async searchViolations(query: string): Promise<void> {
    await this.page
      .getByRole('searchbox', { name: 'Search violations by id or description' })
      .fill(query);
  }

  async setGroupMode(mode: 'By Rule' | 'By Component'): Promise<void> {
    await this.page
      .getByRole('group', { name: 'Group violations by' })
      .getByRole('button', { name: mode, exact: true })
      .click();
  }

  getViolationCards(): Locator {
    return this.page.locator('.violation-card');
  }

  async getVisibleRuleIds(): Promise<string[]> {
    const codes = this.page.locator('.violations-list .violation-card__id');
    const count = await codes.count();
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const txt = (await codes.nth(i).textContent())?.trim();
      if (txt) ids.push(txt);
    }
    return ids;
  }

  async ignoreViolation(ruleId: string): Promise<void> {
    await this.page
      .getByRole('button', { name: `Ignore violation: ${ruleId}` })
      .first()
      .click();
  }

  async toggleShowIgnored(): Promise<void> {
    await this.page.locator('.ignored-banner__toggle').click();
  }

  async unignoreViolation(ruleId: string): Promise<void> {
    await this.page
      .getByRole('button', { name: `Unignore violation: ${ruleId}` })
      .first()
      .click();
  }

  getCopyMarkdownButton(): Locator {
    return this.page.locator('.copy-md-btn');
  }

  async clickCopyMarkdown(): Promise<void> {
    await this.getCopyMarkdownButton().click();
  }

  getChecklistProgressLabel(): Locator {
    return this.page.locator('.checklist-progress-label');
  }

  getChecklistCheckboxes(): Locator {
    return this.page.locator('.checklist-checkbox');
  }

  async toggleChecklistItemAt(index: number): Promise<void> {
    await this.getChecklistCheckboxes().nth(index).click();
  }

  async resetChecklist(): Promise<void> {
    await this.page.getByRole('button', { name: 'Reset checklist for this page' }).click();
  }

  getScoreFormula(): Locator {
    return this.page.locator('.score-tab__formula');
  }

  getHistoryRows(): Locator {
    return this.page.locator('.score-tab__history-row');
  }
}
