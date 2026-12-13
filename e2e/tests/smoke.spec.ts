import { test, expect } from '../fixtures';
import { PopupPage } from '../pages/PopupPage';
import { createExtensionStorage } from '../helpers/storage';
import { getServiceWorker } from '../helpers/service-worker';

test.describe('Smoke & Onboarding @smoke', () => {
  test('extension loads service worker and popup renders header @smoke', async ({
    extensionContext,
    openPopup,
  }) => {
    const sw = await getServiceWorker(extensionContext);
    expect(sw.url()).toContain('background/index.js');

    const popup = await openPopup();
    await expect(popup.getHeaderHeading()).toBeVisible();
    await expect(popup.getHeaderHeading()).toHaveText('A11y Simulator');
  });

  test('first install sets onboarding_complete=false and Skip dismisses and persists @smoke', async ({
    launchCleanProfile,
  }) => {
    const profile = await launchCleanProfile('onboard-skip');
    const storage = createExtensionStorage(profile.context);

    await expect
      .poll(
        async () =>
          (await storage.getLocal<{ onboarding_complete?: boolean }>('onboarding_complete'))
            .onboarding_complete
      )
      .toBe(false);

    const popupPage = await profile.context.newPage();
    const popup = new PopupPage(popupPage, profile.extensionId);
    await popup.open();

    await expect(popup.getOnboardingDialog()).toBeVisible();
    await popup.skipOnboarding();
    await expect(popup.getOnboardingDialog()).toBeHidden();

    const stored = await storage.getLocal<{ onboarding_complete?: boolean }>('onboarding_complete');
    expect(stored.onboarding_complete).toBe(true);

    // Reopen popup: onboarding must not reappear
    await popupPage.close();
    const reopenedPage = await profile.context.newPage();
    const reopened = new PopupPage(reopenedPage, profile.extensionId);
    await reopened.open();
    await expect(reopened.getOnboardingDialog()).toHaveCount(0);
  });

  test('Escape dismisses onboarding overlay and persists completion @smoke', async ({
    launchCleanProfile,
  }) => {
    const profile = await launchCleanProfile('onboard-esc');
    const storage = createExtensionStorage(profile.context);

    await expect
      .poll(
        async () =>
          (await storage.getLocal<{ onboarding_complete?: boolean }>('onboarding_complete'))
            .onboarding_complete
      )
      .toBe(false);

    const popupPage = await profile.context.newPage();
    const popup = new PopupPage(popupPage, profile.extensionId);
    await popup.open();

    await expect(popup.getOnboardingDialog()).toBeVisible();
    await popup.dismissOnboardingWithEscape();
    await expect(popup.getOnboardingDialog()).toBeHidden();

    const stored = await storage.getLocal<{ onboarding_complete?: boolean }>('onboarding_complete');
    expect(stored.onboarding_complete).toBe(true);
  });

  test('Get started button completes onboarding flow and persists @smoke', async ({
    launchCleanProfile,
  }) => {
    const profile = await launchCleanProfile('onboard-cta');
    const storage = createExtensionStorage(profile.context);

    await expect
      .poll(
        async () =>
          (await storage.getLocal<{ onboarding_complete?: boolean }>('onboarding_complete'))
            .onboarding_complete
      )
      .toBe(false);

    const popupPage = await profile.context.newPage();
    const popup = new PopupPage(popupPage, profile.extensionId);
    await popup.open();

    await expect(popup.getOnboardingDialog()).toBeVisible();
    await popup.completeOnboardingViaSteps();
    await expect(popup.getOnboardingDialog()).toBeHidden();

    const stored = await storage.getLocal<{ onboarding_complete?: boolean }>('onboarding_complete');
    expect(stored.onboarding_complete).toBe(true);
  });
});
