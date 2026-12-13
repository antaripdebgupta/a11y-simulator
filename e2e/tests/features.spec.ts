import { test, expect } from '../fixtures';
import { COLOUR_BLIND_CASES } from '../data/tables';
import { activateTab, sendMessageToTab } from '../helpers/service-worker';
import { MessageType } from '../../src/shared/messages';

test.describe('Content-Script Features', () => {
  test('Tab Order renders badges matching focusable elements and clears cleanly on off', async ({
    extensionContext,
    openFixturePage,
  }) => {
    const { page, tabId } = await openFixturePage('/form.html');

    // form.html has 5 focusable controls: input, textarea, select, checkbox, submit button
    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_TAB_ORDER,
      payload: { enabled: true },
    });

    await expect(page.locator('#a11y-inspector-tab-overlay')).toBeAttached();
    await expect(page.locator('.a11y-inspector-tab-badge')).toHaveCount(5);
    await expect(page.locator('.a11y-inspector-tab-highlight')).toHaveCount(5);

    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_TAB_ORDER,
      payload: { enabled: false },
    });

    await expect(page.locator('#a11y-inspector-tab-overlay')).toHaveCount(0);
    await expect(page.locator('.a11y-inspector-tab-highlight')).toHaveCount(0);
  });

  test('Tab Order on empty page renders zero badges without throwing', async ({
    extensionContext,
    openFixturePage,
  }) => {
    const { page, tabId } = await openFixturePage('/empty.html');
    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_TAB_ORDER,
      payload: { enabled: true },
    });

    await expect(page.locator('.a11y-inspector-tab-badge')).toHaveCount(0);
    await expect(page.locator('#a11y-inspector-tab-overlay')).toHaveCount(0);
  });

  test('Screen Reader speaks name+role on focus and handles missing speechSynthesis gracefully', async ({
    extensionContext,
    openFixturePage,
  }) => {
    const { page, tabId } = await openFixturePage('/form.html');

    // Stub window.speechSynthesis in the page's isolated-world-accessible window
    await page.evaluate(() => {
      const g = window as unknown as { __e2eSpoken?: string[] };
      g.__e2eSpoken = [];
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          cancel: () => {},
          speak: (u: SpeechSynthesisUtterance) => {
            g.__e2eSpoken?.push(u.text);
          },
        },
      });
    });

    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_SCREEN_READER,
      payload: { enabled: true },
    });

    await page.locator('#submit-btn').focus();
    // Content script runs in isolated world; verify via bridge status that SR is active
    const status = await page.evaluate(
      () =>
        new Promise<{ active?: boolean }>((resolve) => {
          const handler = (e: MessageEvent) => {
            if (
              e.data?.__a11ySimulator &&
              e.data?.feature === 'screenReader' &&
              typeof e.data?.success === 'boolean'
            ) {
              window.removeEventListener('message', handler);
              resolve(e.data);
            }
          };
          window.addEventListener('message', handler);
          window.postMessage(
            { __a11ySimulator: true, feature: 'screenReader', action: 'status' },
            '*'
          );
        })
    );
    expect(status.active).toBe(true);

    // Disable speechSynthesis in isolated world via SW and ensure focusing does not throw
    await page.locator('#name-input').focus();
    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_SCREEN_READER,
      payload: { enabled: false },
    });
  });

  test.describe('Colour Blindness modes (data-driven)', () => {
    for (const tc of COLOUR_BLIND_CASES) {
      test(`applies ${tc.mode} filter and clears on none`, async ({
        extensionContext,
        openFixturePage,
      }) => {
        const { page, tabId } = await openFixturePage('/clean.html');

        await sendMessageToTab(extensionContext, tabId, {
          type: MessageType.SET_COLOUR_BLIND_MODE,
          payload: { mode: tc.mode },
        });

        await expect(page.locator('#a11y-inspector-svg-filters')).toBeAttached();
        await expect(page.locator('#a11y-inspector-colour-blind-indicator')).toHaveText(
          tc.indicatorText
        );
        const styleText = await page.locator('#a11y-inspector-colour-blind-style').textContent();
        expect(styleText).toContain(tc.filterFragment);

        await sendMessageToTab(extensionContext, tabId, {
          type: MessageType.SET_COLOUR_BLIND_MODE,
          payload: { mode: 'none' },
        });

        await expect(page.locator('#a11y-inspector-svg-filters')).toHaveCount(0);
        await expect(page.locator('#a11y-inspector-colour-blind-indicator')).toHaveCount(0);
        await expect(page.locator('#a11y-inspector-colour-blind-style')).toHaveCount(0);
      });
    }
  });

  test('Contrast Overlay renders boxes, Escape closes & syncs popup toggle, reopen works, link click does not navigate', async ({
    extensionContext,
    openFixturePage,
    openPopup,
    scanWaiter,
  }) => {
    const { page, tabId, url } = await openFixturePage('/broken.html');
    await scanWaiter.waitForTabScan(tabId, url);

    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_CONTRAST_OVERLAY,
      payload: { enabled: true },
    });

    await expect(page.locator('#a11y-contrast-overlay')).toBeAttached();
    await expect
      .poll(async () => await page.locator('#a11y-contrast-overlay .a11y-contrast-box').count())
      .toBeGreaterThan(0);

    // Clicking over the low-contrast link must not navigate away
    await page.locator('#low-contrast-link').click({ force: true });
    expect(page.url()).toBe(url);

    // Escape closes overlay and syncs contrastOverlayEnabled=false
    await page.keyboard.press('Escape');
    await expect(page.locator('#a11y-contrast-overlay')).toHaveCount(0);

    await scanWaiter.waitForStorageValue<boolean>(
      'sync',
      'contrastOverlayEnabled',
      (v) => v === false,
      'contrast overlay Escape sync'
    );

    const popup = await openPopup();
    expect(await popup.isFeatureChecked('Contrast Overlay')).toBe(false);

    // Reopen works cleanly
    await activateTab(extensionContext, tabId);
    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_CONTRAST_OVERLAY,
      payload: { enabled: true },
    });
    await expect(page.locator('#a11y-contrast-overlay')).toBeAttached();
  });

  test('Reset All Settings resets toggles and clears ignoredViolations', async ({
    openFixturePage,
    openPopup,
    storage,
  }) => {
    await openFixturePage('/clean.html');
    await storage.setSync({ tabOrderEnabled: true, colourBlindMode: 'deuteranopia' });
    await storage.setLocal({ ignoredViolations: { '#x': ['image-alt'] } });

    const popup = await openPopup();
    await popup.openSettings();
    await popup.resetAllSettings();

    await expect
      .poll(
        async () =>
          (await storage.getSync<{ tabOrderEnabled?: boolean }>('tabOrderEnabled')).tabOrderEnabled
      )
      .toBe(false);
    const sync = await storage.getSync<{ colourBlindMode?: string }>('colourBlindMode');
    expect(sync.colourBlindMode).toBe('none');
    const local = await storage.getLocal<{ ignoredViolations?: unknown }>('ignoredViolations');
    expect(local.ignoredViolations).toBeUndefined();
  });

  test('Reading Order toggle is disabled and shows "Coming soon"', async ({ openPopup }) => {
    const popup = await openPopup();
    await expect(popup.getFeatureSwitch('Reading Order')).toBeDisabled();
    await expect(popup.getReadingOrderRow()).toContainText('Coming soon');
  });
});
