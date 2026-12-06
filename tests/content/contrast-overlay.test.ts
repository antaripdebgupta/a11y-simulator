import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  toggleContrastOverlay,
  isContrastOverlayActive,
  destroyContrastOverlay,
  calculateSuggestedFix,
  parseColorToRgb,
  rgbToHex,
  getActiveContrastOverlay,
  ROOT_ID,
} from '../../src/content/contrast-overlay';
import { MessageType } from '../../src/shared/messages';

describe('Contrast Overlay Engine', () => {
  let fakeElement1: HTMLElement;
  let fakeElement2: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    destroyContrastOverlay();

    // Create test DOM elements
    fakeElement1 = document.createElement('div');
    fakeElement1.id = 'test-contrast-aa';
    fakeElement1.textContent = 'Low contrast AA text';
    fakeElement1.style.color = '#777777';
    fakeElement1.style.backgroundColor = '#ffffff';
    document.body.appendChild(fakeElement1);

    fakeElement2 = document.createElement('div');
    fakeElement2.id = 'test-contrast-aaa';
    fakeElement2.textContent = 'Low contrast AAA text';
    fakeElement2.style.color = '#555555';
    fakeElement2.style.backgroundColor = '#ffffff';
    document.body.appendChild(fakeElement2);

    fakeElement1.getBoundingClientRect = vi.fn(() => ({
      top: 10,
      left: 10,
      right: 110,
      bottom: 40,
      width: 100,
      height: 30,
      x: 10,
      y: 10,
      toJSON: () => ({}),
    }));

    fakeElement2.getBoundingClientRect = vi.fn(() => ({
      top: 60,
      left: 10,
      right: 110,
      bottom: 90,
      width: 100,
      height: 30,
      x: 10,
      y: 60,
      toJSON: () => ({}),
    }));

    // Mock chrome storage and runtime
    const storageStore: Record<string, any> = {
      violations_1: [
        {
          id: 'color-contrast',
          impact: 'serious',
          description: 'Elements must meet minimum color contrast ratio thresholds',
          help: 'Elements must have sufficient color contrast',
          nodes: [
            {
              target: ['#test-contrast-aa'],
              any: [
                {
                  id: 'color-contrast',
                  data: {
                    contrastRatio: '3.5',
                    expectedContrastRatio: '4.5:1',
                    fgColor: '#777777',
                    bgColor: '#ffffff',
                  },
                },
              ],
            },
          ],
        },
        {
          id: 'color-contrast-enhanced',
          impact: 'moderate',
          description: 'Elements must meet enhanced color contrast ratio thresholds',
          help: 'Elements must have enhanced color contrast',
          nodes: [
            {
              target: ['#test-contrast-aaa'],
              any: [
                {
                  id: 'color-contrast-enhanced',
                  data: {
                    contrastRatio: '5.2',
                    expectedContrastRatio: '7:1',
                    fgColor: '#555555',
                    bgColor: '#ffffff',
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    (globalThis as any).chrome = {
      storage: {
        local: {
          get: vi.fn((keys: any) => {
            if (keys === null) return Promise.resolve(storageStore);
            if (typeof keys === 'string') return Promise.resolve({ [keys]: storageStore[keys] });
            return Promise.resolve(storageStore);
          }),
          set: vi.fn((data: any) => {
            Object.assign(storageStore, data);
            return Promise.resolve();
          }),
        },
        sync: {
          get: vi.fn(() => Promise.resolve({})),
          set: vi.fn(() => Promise.resolve()),
        },
      },
      runtime: {
        sendMessage: vi.fn((msg?: { type?: string }) => {
          if (msg?.type === MessageType.REQUEST_LATEST_RESULTS) {
            return Promise.resolve({ violations: Object.values(storageStore)[0] });
          }
          return Promise.resolve({ success: true });
        }),
      },
    };
  });

  afterEach(() => {
    destroyContrastOverlay();
    document.body.innerHTML = '';
  });

  describe('Color math and suggested fix', () => {
    it('parses hex, rgb, and rgba colors accurately', () => {
      expect(parseColorToRgb('#ffffff')).toEqual({ r: 255, g: 255, b: 255 });
      expect(parseColorToRgb('#000')).toEqual({ r: 0, g: 0, b: 0 });
      expect(parseColorToRgb('rgb(100, 150, 200)')).toEqual({ r: 100, g: 150, b: 200 });
      expect(parseColorToRgb('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30 });
    });

    it('converts rgb channels to hex format', () => {
      expect(rgbToHex(255, 255, 255)).toBe('#ffffff');
      expect(rgbToHex(0, 0, 0)).toBe('#000000');
      expect(rgbToHex(220, 38, 38)).toBe('#dc2626');
    });

    it('calculates suggested fix by darkening foreground on white background', () => {
      // #777777 on #ffffff has ratio ~4.48:1, needs 4.5:1
      const fix = calculateSuggestedFix('#777777', '#ffffff', 4.5);
      expect(fix).not.toBeNull();
      expect(fix?.action).toBe('darken');
      expect(fix?.ratio).toBeGreaterThanOrEqual(4.5);
      expect(fix?.text).toContain('darken foreground to');
    });

    it('calculates suggested fix by lightening foreground on dark background', () => {
      // #666666 on #111111 has low ratio, needs 4.5:1
      const fix = calculateSuggestedFix('#666666', '#111111', 4.5);
      expect(fix).not.toBeNull();
      expect(fix?.action).toBe('lighten');
      expect(fix?.ratio).toBeGreaterThanOrEqual(4.5);
      expect(fix?.text).toContain('lighten foreground to');
    });

    it('handles already passing contrast ratios gracefully', () => {
      const fix = calculateSuggestedFix('#000000', '#ffffff', 4.5);
      expect(fix).not.toBeNull();
      expect(fix?.ratio).toBeGreaterThanOrEqual(4.5);
      expect(fix?.text).toContain('already meets');
    });
  });

  describe('Overlay mounting and lifecycle', () => {
    it('mounts root container and overlay boxes on toggle-on', async () => {
      expect(isContrastOverlayActive()).toBe(false);
      await toggleContrastOverlay(true);
      expect(isContrastOverlayActive()).toBe(true);

      const root = document.getElementById(ROOT_ID);
      expect(root).not.toBeNull();

      const boxes = root!.querySelectorAll('.a11y-contrast-box');
      expect(boxes.length).toBe(2);

      const aaBox = root!.querySelector('.a11y-contrast-box--aa');
      const aaaBox = root!.querySelector('.a11y-contrast-box--aaa');
      expect(aaBox).not.toBeNull();
      expect(aaaBox).not.toBeNull();
    });

    it('destroys overlay cleanly on toggle-off', async () => {
      await toggleContrastOverlay(true);
      expect(document.getElementById(ROOT_ID)).not.toBeNull();

      await toggleContrastOverlay(false);
      expect(isContrastOverlayActive()).toBe(false);
      expect(document.getElementById(ROOT_ID)).toBeNull();
    });

    it('pulls violations from storage without re-running axe if present', async () => {
      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay();
      expect(instance?.state.violations.length).toBe(2);
      expect(instance?.state.violations[0]?.selector).toBe('#test-contrast-aa');
      expect(instance?.state.violations[1]?.selector).toBe('#test-contrast-aaa');
    });
  });

  describe('AA and AAA distinction & Toolbar live filters', () => {
    it('displays AA and AAA badges with distinctive colors', async () => {
      await toggleContrastOverlay(true);
      const root = document.getElementById(ROOT_ID)!;

      const aaBadge = root.querySelector('.a11y-contrast-badge--aa');
      const aaaBadge = root.querySelector('.a11y-contrast-badge--aaa');
      expect(aaBadge?.textContent).toContain('AA');
      expect(aaaBadge?.textContent).toContain('AAA');
    });

    it('toggles AA filter in toolbar and hides AA boxes', async () => {
      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      const root = document.getElementById(ROOT_ID)!;

      const aaBox = root.querySelector('.a11y-contrast-box--aa') as HTMLElement;
      expect(aaBox.classList.contains('a11y-contrast-off')).toBe(false);

      // Toggle AA off
      instance.toggleAA();
      expect(instance.state.showAA).toBe(false);
      expect(aaBox.classList.contains('a11y-contrast-off')).toBe(true);

      // Toggle AA back on
      instance.toggleAA();
      expect(instance.state.showAA).toBe(true);
      expect(aaBox.classList.contains('a11y-contrast-off')).toBe(false);
    });

    it('toggles AAA filter in toolbar and hides AAA boxes', async () => {
      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      const root = document.getElementById(ROOT_ID)!;

      const aaaBox = root.querySelector('.a11y-contrast-box--aaa') as HTMLElement;
      expect(aaaBox.classList.contains('a11y-contrast-off')).toBe(false);

      // Toggle AAA off
      instance.toggleAAA();
      expect(instance.state.showAAA).toBe(false);
      expect(aaaBox.classList.contains('a11y-contrast-off')).toBe(true);
    });
  });

  describe('Detail card and CSS code fix snippet', () => {
    it('renders detail card with ratio, swatches, suggested fix, and CSS snippet', async () => {
      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      instance.activateIndex(0, false);

      const root = document.getElementById(ROOT_ID)!;
      const card = root.querySelector('.a11y-contrast-card') as HTMLElement;
      expect(card).not.toBeNull();

      expect(card.innerHTML).toContain('Contrast ratio');
      expect(card.innerHTML).toContain('Foreground');
      expect(card.innerHTML).toContain('Background');
      expect(card.innerHTML).toContain('Suggested fix');
      expect(card.innerHTML).toContain('How to fix');
      expect(card.innerHTML).toContain('Copy CSS');
    });

    it('copies CSS fix snippet to clipboard when copy button is clicked', async () => {
      const writeTextMock = vi.fn(() => Promise.resolve());
      Object.assign(navigator, {
        clipboard: {
          writeText: writeTextMock,
        },
      });

      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      instance.activateIndex(0, false);

      const copyBtn = document.querySelector('.a11y-contrast-copy-btn') as HTMLButtonElement;
      expect(copyBtn).not.toBeNull();

      copyBtn.click();
      expect(writeTextMock).toHaveBeenCalled();
      const copiedText = (writeTextMock.mock.calls as unknown as string[][])[0]?.[0];
      expect(copiedText).toContain('/* #test-contrast-aa */');
      expect(copiedText).toContain('color:');
    });
  });

  describe('State synchronization on destroy', () => {
    it('sends TOGGLE_CONTRAST_OVERLAY enabled: false and updates storage when destroyed', async () => {
      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      instance.destroy();

      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
        type: MessageType.TOGGLE_CONTRAST_OVERLAY,
        payload: { enabled: false },
      });
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        contrastOverlayEnabled: false,
      });
    });

    it('destroys overlay when Escape key is pressed', async () => {
      await toggleContrastOverlay(true);
      expect(isContrastOverlayActive()).toBe(true);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(isContrastOverlayActive()).toBe(false);
    });
  });

  describe('Infinite CSS Animation & Motion Tracking Lifecycle', () => {
    it('maintains overlay box alignment beyond 1000ms for infinite CSS animations', async () => {
      vi.useFakeTimers();

      const animatedContainer = document.createElement('div');
      animatedContainer.id = 'carousel-container';
      animatedContainer.style.width = '300px';
      animatedContainer.style.height = '200px';
      animatedContainer.style.overflow = 'hidden';
      animatedContainer.style.animation = 'slide 1.5s linear infinite';
      animatedContainer.getBoundingClientRect = vi.fn(() => ({
        top: 0,
        left: 0,
        right: 500,
        bottom: 500,
        width: 500,
        height: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }));
      document.body.appendChild(animatedContainer);

      const animatedElement = document.createElement('div');
      animatedElement.id = 'animated-contrast-item';
      animatedElement.textContent = 'Ticker text with contrast issue';
      animatedElement.style.color = '#888888';
      animatedElement.style.backgroundColor = '#ffffff';
      animatedContainer.appendChild(animatedElement);

      let currentX = 10;
      animatedElement.getBoundingClientRect = vi.fn(() => ({
        top: 20,
        left: currentX,
        right: currentX + 100,
        bottom: 50,
        width: 100,
        height: 30,
        x: currentX,
        y: 20,
        toJSON: () => ({}),
      }));

      const storageStore = {
        violations_anim: [
          {
            id: 'color-contrast',
            impact: 'serious',
            description: 'Contrast issue in animated ticker',
            help: 'Fix contrast in ticker',
            nodes: [
              {
                target: ['#animated-contrast-item'],
                any: [
                  {
                    id: 'color-contrast',
                    data: {
                      contrastRatio: '3.0',
                      expectedContrastRatio: '4.5:1',
                      fgColor: '#888888',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };

      (globalThis as any).chrome.storage.local.get = vi.fn(() => Promise.resolve(storageStore));
      (globalThis as any).chrome.runtime.sendMessage = vi.fn((msg?: { type?: string }) => {
        if (msg?.type === MessageType.REQUEST_LATEST_RESULTS) {
          return Promise.resolve({ violations: Object.values(storageStore)[0] });
        }
        return Promise.resolve({ success: true });
      });

      const fakeAnimation = {
        playState: 'running',
      } as Animation;

      (animatedContainer as any).getAnimations = vi.fn(() => [fakeAnimation]);

      await toggleContrastOverlay(true);
      vi.advanceTimersByTime(50);
      const instance = getActiveContrastOverlay()!;
      instance.updateBoxes();

      const root = document.getElementById(ROOT_ID)!;
      const box = root.querySelector('.a11y-contrast-box') as HTMLElement;
      expect(box).not.toBeNull();

      animatedContainer.dispatchEvent(new Event('animationstart', { bubbles: true }));

      // At t=0ms
      expect(box.style.left).toBe('10px');

      // Move element to x=50 at t=500ms
      currentX = 50;
      vi.advanceTimersByTime(500);
      expect(box.style.left).toBe('50px');

      // Move element to x=120 at t=1200ms (beyond 1000ms timeout threshold)
      currentX = 120;
      vi.advanceTimersByTime(700);
      expect(box.style.left).toBe('120px');

      // Trigger animationiteration event at t=1500ms (1.5s loop boundary)
      animatedContainer.dispatchEvent(new Event('animationiteration', { bubbles: true }));

      // Move element to x=200 at t=2200ms (well past 1000ms)
      currentX = 200;
      vi.advanceTimersByTime(1000);
      expect(box.style.left).toBe('200px');

      vi.useRealTimers();
    });

    it('handles infinite animation via animationiteration events when getAnimations is unsupported', async () => {
      vi.useFakeTimers();

      const animatedContainer = document.createElement('div');
      animatedContainer.id = 'carousel-container-2';
      animatedContainer.style.width = '300px';
      animatedContainer.style.height = '200px';
      animatedContainer.style.overflow = 'hidden';
      animatedContainer.style.animation = 'slide 1.5s linear infinite';
      animatedContainer.getBoundingClientRect = vi.fn(() => ({
        top: 0,
        left: 0,
        right: 500,
        bottom: 500,
        width: 500,
        height: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }));
      document.body.appendChild(animatedContainer);

      const animatedElement = document.createElement('div');
      animatedElement.id = 'animated-contrast-item-2';
      animatedElement.textContent = 'Ticker text with contrast issue 2';
      animatedElement.style.color = '#888888';
      animatedElement.style.backgroundColor = '#ffffff';
      animatedContainer.appendChild(animatedElement);

      let currentX = 10;
      animatedElement.getBoundingClientRect = vi.fn(() => ({
        top: 20,
        left: currentX,
        right: currentX + 100,
        bottom: 50,
        width: 100,
        height: 30,
        x: currentX,
        y: 20,
        toJSON: () => ({}),
      }));

      const storageStore = {
        violations_anim2: [
          {
            id: 'color-contrast',
            impact: 'serious',
            description: 'Contrast issue in animated ticker 2',
            help: 'Fix contrast in ticker 2',
            nodes: [
              {
                target: ['#animated-contrast-item-2'],
                any: [
                  {
                    id: 'color-contrast',
                    data: {
                      contrastRatio: '3.0',
                      expectedContrastRatio: '4.5:1',
                      fgColor: '#888888',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };

      (globalThis as any).chrome.storage.local.get = vi.fn(() => Promise.resolve(storageStore));
      (globalThis as any).chrome.runtime.sendMessage = vi.fn((msg?: { type?: string }) => {
        if (msg?.type === MessageType.REQUEST_LATEST_RESULTS) {
          return Promise.resolve({ violations: Object.values(storageStore)[0] });
        }
        return Promise.resolve({ success: true });
      });

      delete (animatedContainer as any).getAnimations;

      await toggleContrastOverlay(true);
      vi.advanceTimersByTime(50);
      const instance = getActiveContrastOverlay()!;
      instance.updateBoxes();

      const root = document.getElementById(ROOT_ID)!;
      const box = root.querySelector('.a11y-contrast-box') as HTMLElement;

      animatedContainer.dispatchEvent(new Event('animationstart', { bubbles: true }));
      expect(box.style.left).toBe('10px');

      currentX = 70;
      vi.advanceTimersByTime(800);
      expect(box.style.left).toBe('70px');

      vi.advanceTimersByTime(700);
      animatedContainer.dispatchEvent(new Event('animationiteration', { bubbles: true }));

      currentX = 180;
      vi.advanceTimersByTime(500);
      expect(box.style.left).toBe('180px');

      vi.useRealTimers();
    });

    it('pins violation box accurately when element has CSS transform without double-counting offset', async () => {
      const transformContainer = document.createElement('div');
      transformContainer.id = 'transform-container';
      transformContainer.style.width = '300px';
      transformContainer.style.height = '200px';
      transformContainer.style.overflow = 'hidden';
      transformContainer.getBoundingClientRect = vi.fn(() => ({
        top: 0,
        left: 0,
        right: 300,
        bottom: 200,
        width: 300,
        height: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }));
      document.body.appendChild(transformContainer);

      const transformedElement = document.createElement('div');
      transformedElement.id = 'transformed-item';
      transformedElement.textContent = 'Transformed element text';
      transformedElement.style.color = '#777777';
      transformedElement.style.backgroundColor = '#ffffff';
      transformedElement.style.transform = 'translateY(-50px)';
      transformContainer.appendChild(transformedElement);

      // Simulated getBoundingClientRect already reflects translateY(-50px)
      transformedElement.getBoundingClientRect = vi.fn(() => ({
        top: 50,
        left: 10,
        right: 110,
        bottom: 80,
        width: 100,
        height: 30,
        x: 10,
        y: 50,
        toJSON: () => ({}),
      }));

      const storageStore = {
        violations_trans: [
          {
            id: 'color-contrast',
            impact: 'serious',
            description: 'Contrast issue in transformed item',
            help: 'Fix contrast',
            nodes: [
              {
                target: ['#transformed-item'],
                any: [
                  {
                    id: 'color-contrast',
                    data: {
                      contrastRatio: '3.5',
                      expectedContrastRatio: '4.5:1',
                      fgColor: '#777777',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };

      (globalThis as any).chrome.storage.local.get = vi.fn(() => Promise.resolve(storageStore));
      (globalThis as any).chrome.runtime.sendMessage = vi.fn((msg?: { type?: string }) => {
        if (msg?.type === MessageType.REQUEST_LATEST_RESULTS) {
          return Promise.resolve({ violations: Object.values(storageStore)[0] });
        }
        return Promise.resolve({ success: true });
      });

      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      instance.updateBoxes();

      const root = document.getElementById(ROOT_ID)!;
      const box = root.querySelector('.a11y-contrast-box') as HTMLElement;

      expect(box).not.toBeNull();
      // Box top should strictly match getBoundingClientRect().top (50px), not double-offset (0px)
      expect(box.style.top).toBe('50px');
      expect(box.style.left).toBe('10px');
    });

    it('clips container highlight to ancestor clipping containers', async () => {
      const parentClippingWrapper = document.createElement('div');
      parentClippingWrapper.id = 'parent-wrapper';
      parentClippingWrapper.style.width = '200px';
      parentClippingWrapper.style.height = '100px';
      parentClippingWrapper.style.overflow = 'hidden';
      parentClippingWrapper.getBoundingClientRect = vi.fn(() => ({
        top: 100,
        left: 0,
        right: 200,
        bottom: 200,
        width: 200,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      }));
      document.body.appendChild(parentClippingWrapper);

      const innerCarousel = document.createElement('div');
      innerCarousel.id = 'inner-carousel';
      innerCarousel.style.width = '400px';
      innerCarousel.style.height = '100px';
      innerCarousel.style.overflow = 'hidden';
      // Carousel is positioned at top: 50px (partially clipped by parent top=100)
      innerCarousel.getBoundingClientRect = vi.fn(() => ({
        top: 50,
        left: 0,
        right: 400,
        bottom: 150,
        width: 400,
        height: 100,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      }));
      parentClippingWrapper.appendChild(innerCarousel);

      const childElement = document.createElement('div');
      childElement.id = 'child-in-carousel';
      childElement.textContent = 'Child element';
      childElement.style.color = '#777777';
      childElement.style.backgroundColor = '#ffffff';
      childElement.getBoundingClientRect = vi.fn(() => ({
        top: 110,
        left: 10,
        right: 110,
        bottom: 140,
        width: 100,
        height: 30,
        x: 10,
        y: 110,
        toJSON: () => ({}),
      }));
      innerCarousel.appendChild(childElement);

      const storageStore = {
        violations_clip: [
          {
            id: 'color-contrast',
            impact: 'serious',
            description: 'Contrast issue',
            help: 'Fix contrast',
            nodes: [
              {
                target: ['#child-in-carousel'],
                any: [
                  {
                    id: 'color-contrast',
                    data: {
                      contrastRatio: '3.5',
                      expectedContrastRatio: '4.5:1',
                      fgColor: '#777777',
                      bgColor: '#ffffff',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };

      (globalThis as any).chrome.storage.local.get = vi.fn(() => Promise.resolve(storageStore));
      (globalThis as any).chrome.runtime.sendMessage = vi.fn((msg?: { type?: string }) => {
        if (msg?.type === MessageType.REQUEST_LATEST_RESULTS) {
          return Promise.resolve({ violations: Object.values(storageStore)[0] });
        }
        return Promise.resolve({ success: true });
      });

      await toggleContrastOverlay(true);
      const instance = getActiveContrastOverlay()!;
      instance.updateBoxes();

      const root = document.getElementById(ROOT_ID)!;
      const containerHighlight = root.querySelector('.a11y-container-highlight') as HTMLElement;

      expect(containerHighlight).not.toBeNull();
      // Highlight top should be clipped to parent wrapper top (100px), height clipped to 50px (150-100)
      expect(containerHighlight.style.top).toBe('100px');
      expect(containerHighlight.style.height).toBe('50px');
    });
  });
});
