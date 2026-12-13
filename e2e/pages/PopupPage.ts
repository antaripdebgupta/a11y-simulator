import type { Locator, Page } from '@playwright/test';
import type { ColourBlindMode } from '../../src/shared/messages';
import type { MinSeverity } from '../../src/shared/constants';
import { getExtensionUrl } from '../helpers/service-worker';

export type PopupFeatureName =
  | 'Tab Order'
  | 'Contrast Overlay'
  | 'Screen Reader'
  | 'Keyboard Only'
  | 'Focus Indicators'
  | 'Reading Order'
  | 'WCAG Scanner';

export type ExportFormatOption = 'Export JSON' | 'Export Compact JSON' | 'Export CSV';

export interface PopupSeverityCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
}

/**
 * Page Object for the extension Popup (dist-chrome/popup/index.html).
 * Exposes intent methods and plain-data getters; contains no assertions.
 */
export class PopupPage {
  constructor(
    public readonly page: Page,
    private readonly extensionId: string
  ) {}

  async open(): Promise<void> {
    await this.page.goto(getExtensionUrl(this.extensionId, 'popup'));
    await this.page.getByRole('heading', { name: 'A11y Simulator' }).waitFor({ state: 'visible' });
  }

  getHeaderHeading(): Locator {
    return this.page.getByRole('heading', { name: 'A11y Simulator' });
  }

  getOnboardingDialog(): Locator {
    return this.page.getByRole('dialog');
  }

  async skipOnboarding(): Promise<void> {
    await this.page.getByRole('button', { name: 'Skip onboarding' }).click();
  }

  async completeOnboardingViaSteps(): Promise<void> {
    await this.page.getByRole('button', { name: 'Next →' }).click();
    await this.page.getByRole('heading', { name: 'Complete the manual checklist' }).waitFor({
      state: 'visible',
    });
    await this.page.getByRole('button', { name: 'Next →' }).click();
    await this.page.getByRole('heading', { name: 'Export and share reports' }).waitFor({
      state: 'visible',
    });
    await this.page.getByRole('button', { name: 'Get started' }).click();
  }

  async dismissOnboardingWithEscape(): Promise<void> {
    await this.page.keyboard.press('Escape');
  }

  getFeatureSwitch(feature: PopupFeatureName): Locator {
    return this.page.getByRole('switch', { name: `Toggle ${feature}` });
  }

  async toggleFeature(feature: PopupFeatureName): Promise<void> {
    await this.getFeatureSwitch(feature).click();
  }

  async isFeatureChecked(feature: PopupFeatureName): Promise<boolean> {
    const val = await this.getFeatureSwitch(feature).getAttribute('aria-checked');
    return val === 'true';
  }

  async selectColourBlindMode(mode: ColourBlindMode): Promise<void> {
    await this.page
      .getByRole('combobox', { name: 'Select colour blindness simulation mode' })
      .selectOption(mode);
  }

  async getSeverityCounts(): Promise<PopupSeverityCounts> {
    const region = this.page.getByRole('region', { name: 'Accessibility severity breakdown' });
    const cells = region.locator('.severity-cell');
    const count = await cells.count();
    const out: PopupSeverityCounts = { critical: 0, serious: 0, moderate: 0, minor: 0 };

    for (let i = 0; i < count; i++) {
      const cell = cells.nth(i);
      const label = (await cell.locator('.severity-label').textContent())?.trim().toLowerCase();
      const num = Number((await cell.locator('.severity-count').textContent())?.trim() ?? '0');
      if (
        label === 'critical' ||
        label === 'serious' ||
        label === 'moderate' ||
        label === 'minor'
      ) {
        out[label] = num;
      }
    }
    return out;
  }

  getViolationBar(): Locator {
    return this.page.locator('.violation-bar');
  }

  async openSettings(): Promise<void> {
    await this.page.getByRole('button', { name: 'Settings' }).click();
    await this.page
      .getByRole('heading', { name: 'Extension Settings' })
      .waitFor({ state: 'visible' });
  }

  async closeSettings(): Promise<void> {
    await this.page.getByRole('button', { name: 'Back to main view' }).click();
  }

  async setMinSeverity(severity: MinSeverity): Promise<void> {
    await this.page
      .getByRole('combobox', { name: 'Minimum severity to report' })
      .selectOption(severity);
  }

  async toggleAutoScan(): Promise<void> {
    await this.page.getByRole('switch', { name: 'Toggle auto-scan on page load' }).click();
  }

  async toggleIntervalScan(): Promise<void> {
    await this.page.getByRole('switch', { name: 'Toggle scan on interval' }).click();
  }

  async setIntervalSeconds(rawValue: string): Promise<string> {
    const input = this.page.getByRole('textbox', { name: 'Scan interval in seconds' });
    await input.fill(rawValue);
    await input.blur();
    return await input.inputValue();
  }

  async resetAllSettings(): Promise<void> {
    await this.page.getByRole('button', { name: 'Reset All Settings' }).click();
  }

  async openExportMenu(): Promise<void> {
    await this.page.getByRole('button', { name: 'Export report' }).click();
    await this.page.getByRole('menu', { name: 'Export options' }).waitFor({ state: 'visible' });
  }

  async clickExportFormat(format: ExportFormatOption): Promise<void> {
    await this.openExportMenu();
    await this.page.getByRole('menuitem', { name: format }).click();
  }

  getReadingOrderRow(): Locator {
    return this.page.locator('.feature-row', { hasText: 'Reading Order' });
  }
}
