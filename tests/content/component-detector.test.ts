import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  detectComponent,
} from '../../src/content/component-detector';

type AnyObject = Record<string, unknown>;

const asAnyObject = (value: unknown): AnyObject =>
  value as AnyObject;

describe('Component Detection Engine', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();

    delete asAnyObject(window).__vue_devtools_global_hook__;
    delete asAnyObject(window).ng;
  });

  describe('detectComponent - React', () => {
    it('detects React class component name', () => {
      const classComponentProto = { isReactComponent: {} };

      function MyClassComponent() {}
      MyClassComponent.prototype = classComponentProto;

      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: MyClassComponent,
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info).not.toBeNull();
      expect(info?.name).toBe('MyClassComponent');
      expect(info?.framework).toBe('react');
      expect(info?.depth).toBe(0);
    });

    it('detects React function component name', () => {
      function MyFunctionComponent() {}

      const element = document.createElement('button');

      asAnyObject(element).__reactFiber$random = {
        type: MyFunctionComponent,
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info).not.toBeNull();
      expect(info?.name).toBe('MyFunctionComponent');
      expect(info?.framework).toBe('react');
    });

    it('detects React component displayName if name is missing or minified', () => {
      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: { displayName: 'CustomName' },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('CustomName');
    });

    it('detects React Memo wrapped component', () => {
      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: {
          type: { displayName: 'MemoizedComponent' },
        },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('MemoizedComponent');
    });

    it('detects React forwardRef wrapped component', () => {
      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: {
          render: { displayName: 'ForwardRefComponent' },
        },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('ForwardRefComponent');
    });

    it('traverses return fiber chain to find component name', () => {
      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: 'div',
        return: {
          type: function Dashboard() {},
        },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('Dashboard');
    });

    it('extracts React debug source file path if available', () => {
      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: function App() {},
        _debugSource: {
          fileName: '/Users/dev/project/src/components/App.tsx',
        },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.file).toBe('components/App.tsx');
    });

    it('limits ancestor DOM traversal to 25 levels', () => {
      let current = container;

      for (let i = 0; i < 30; i++) {
        const next = document.createElement('div');
        current.appendChild(next);
        current = next;
      }

      asAnyObject(container).__reactFiber$random = {
        type: function Page() {},
      };

      expect(detectComponent(current)).toBeNull();

      let elementAt24: Element | null = current;

      for (let i = 0; i < 6; i++) {
        elementAt24 = elementAt24?.parentElement ?? null;
      }

      expect(elementAt24).not.toBeNull();

      const info = detectComponent(elementAt24!);

      expect(info?.name).toBe('Page');
      expect(info?.depth).toBe(24);
    });

    it('returns cached result on second call for same element', () => {
      function CachedComponent() {}

      const element = document.createElement('div');

      asAnyObject(element).__reactFiber$random = {
        type: CachedComponent,
      };

      container.appendChild(element);

      const first = detectComponent(element);
      const second = detectComponent(element);

      expect(first).toBe(second);
    });
  });

  describe('detectComponent - Vue', () => {
    it('detects Vue 3 component name from __vueParentComponent type name', () => {
      const element = document.createElement('div');

      asAnyObject(element).__vueParentComponent = {
        type: { name: 'Vue3Button' },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('Vue3Button');
      expect(info?.framework).toBe('vue');
    });

    it('detects Vue 3 component name from __vueParentComponent type __name', () => {
      const element = document.createElement('div');

      asAnyObject(element).__vueParentComponent = {
        type: { __name: 'Vue3SetupComponent' },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('Vue3SetupComponent');
    });

    it('detects Vue 2 component name from __vue__ $options name', () => {
      const element = document.createElement('div');

      asAnyObject(element).__vue__ = {
        $options: { name: 'Vue2Component' },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('Vue2Component');
      expect(info?.framework).toBe('vue');
    });

    it('detects Vue 2 component name from $vnode tag', () => {
      const element = document.createElement('div');

      asAnyObject(element).__vue__ = {
        $options: {},
        $vnode: {
          tag: 'vue-component-42-Vue2VNodeTag',
        },
      };

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('Vue2VNodeTag');
      expect(info?.framework).toBe('vue');
    });
  });

  describe('detectComponent - Angular', () => {
    it('detects Angular component name from selector if __ngContext__ is present', () => {
      const element = document.createElement('app-user-profile');

      asAnyObject(element).__ngContext__ = {};

      container.appendChild(element);

      const info = detectComponent(element);

      expect(info?.name).toBe('AppUserProfile');
      expect(info?.framework).toBe('angular');
    });
  });

  describe('detectComponent - Fallback & Graceful Degradation', () => {
    it('returns null for elements without framework associations', () => {
      const element = document.createElement('div');

      container.appendChild(element);

      expect(detectComponent(element)).toBeNull();
    });

    it('recovers gracefully from property access errors', () => {
      const element = document.createElement('div');

      Object.defineProperty(element, '__reactFiber$random', {
        get() {
          throw new Error('Access denied');
        },
      });

      container.appendChild(element);

      expect(detectComponent(element)).toBeNull();
    });
  });
});