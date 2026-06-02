export type Framework = 'react' | 'vue' | 'angular' | 'unknown';

export interface ComponentInfo {
  name: string;
  framework: Framework;
  depth: number;
  file?: string | undefined;
}

const REACT_FIBER_KEYS = [
  '__reactFiber$',
  '__reactInternalInstance$',
  '_reactFiber',
  '__reactFiber',
] as const;

const MAX_ANCESTOR_DEPTH = 25;

function getReactFiber(el: Element): unknown {
  try {
    const keys = Object.keys(el);
    for (const fiberKey of REACT_FIBER_KEYS) {
      const key = keys.find((k) => k.startsWith(fiberKey));
      if (key) return (el as unknown as Record<string, unknown>)[key];
    }
  } catch {
    // Inaccessible element (cross-origin iframe, etc.)
  }
  return null;
}

function getReactComponentName(fiber: unknown): string | null {
  let node = fiber as Record<string, unknown> | null;

  while (node) {
    try {
      const type = node['type'] as
        | Record<string, unknown>
        | ((...args: unknown[]) => unknown)
        | null;

      if (!type) {
        node = node['return'] as Record<string, unknown> | null;
        continue;
      }

      if (typeof type === 'function') {
        const fn = type as {
          name?: string;
          displayName?: string;
          prototype?: Record<string, unknown>;
        };
        if (fn.prototype?.['isReactComponent'] && fn.name && /^[A-Z]/.test(fn.name)) {
          return fn.name;
        }
        if (fn.name && fn.name !== 'div' && fn.name.length > 1 && /^[A-Z]/.test(fn.name)) {
          return fn.name;
        }
        if (fn.displayName && /^[A-Z]/.test(fn.displayName)) {
          return fn.displayName;
        }
      }
      if (typeof type === 'object' && type !== null) {
        const obj = type as Record<string, unknown>;

        if (typeof obj['displayName'] === 'string' && /^[A-Z]/.test(obj['displayName'])) {
          return obj['displayName'];
        }

        const innerType = obj['type'] as Record<string, unknown> | null;
        if (innerType && typeof innerType['displayName'] === 'string') {
          return innerType['displayName'];
        }

        const render = obj['render'] as Record<string, unknown> | null;
        if (render && typeof render['displayName'] === 'string') {
          return render['displayName'];
        }
      }
    } catch {
      // Skip inaccessible properties
    }

    node = node ? (node['return'] as Record<string, unknown> | null) : null;
  }

  return null;
}

function detectReact(el: Element): ComponentInfo | null {
  let current: Element | null = el;
  let depth = 0;

  while (current && depth < MAX_ANCESTOR_DEPTH) {
    const fiber = getReactFiber(current);
    if (fiber) {
      const name = getReactComponentName(fiber);
      if (name) {
        let fiberNode = fiber as Record<string, unknown> | null;
        let file: string | undefined;

        while (fiberNode) {
          try {
            const debugSource = fiberNode['_debugSource'] as Record<string, unknown> | null;
            if (debugSource && typeof debugSource['fileName'] === 'string') {
              file = debugSource['fileName'].split('/').slice(-2).join('/');
              break;
            }
          } catch {
            // Skip inaccessible _debugSource
          }
          fiberNode = fiberNode['return'] as Record<string, unknown> | null;
        }

        return { name, framework: 'react', depth, ...(file ? { file } : {}) };
      }
    }

    current = current.parentElement;
    depth++;
  }

  return null;
}

// Vue detection
function detectVue(el: Element): ComponentInfo | null {
  let current: Element | null = el;
  let depth = 0;

  while (current && depth < MAX_ANCESTOR_DEPTH) {
    try {
      const vue3 = (current as unknown as Record<string, unknown>)['__vueParentComponent'] as
        | Record<string, unknown>
        | undefined;

      if (vue3) {
        const vueType = vue3['type'] as Record<string, unknown> | undefined;
        const appContext = vue3['appContext'] as Record<string, unknown> | undefined;

        const name =
          (vueType?.['name'] as string | undefined) ??
          (vueType?.['__name'] as string | undefined) ??
          (vueType?.['displayName'] as string | undefined) ??
          ((
            (appContext?.['app'] as Record<string, unknown> | undefined)?.['_component'] as
              | Record<string, unknown>
              | undefined
          )?.['name'] as string | undefined);

        if (name && /^[A-Z]/.test(name)) {
          return { name, framework: 'vue', depth };
        }
      }

      const vue2 = (current as unknown as Record<string, unknown>)['__vue__'] as
        | Record<string, unknown>
        | undefined;

      if (vue2) {
        const options = vue2['$options'] as Record<string, unknown> | undefined;
        const vnode = vue2['$vnode'] as Record<string, unknown> | undefined;

        const name =
          (options?.['name'] as string | undefined) ??
          (options?.['_componentTag'] as string | undefined) ??
          (typeof vnode?.['tag'] === 'string'
            ? vnode['tag'].replace(/^vue-component-\d+-/, '')
            : undefined);

        if (name && /^[A-Z]/.test(name)) {
          return { name, framework: 'vue', depth };
        }
      }
    } catch {
      // Skip inaccessible elements
    }

    current = current.parentElement;
    depth++;
  }

  return null;
}

// Angular detection (best-effort)
function detectAngular(el: Element): ComponentInfo | null {
  let current: Element | null = el;
  let depth = 0;

  while (current && depth < MAX_ANCESTOR_DEPTH) {
    try {
      const ctx = (current as unknown as Record<string, unknown>)['__ngContext__'];
      if (ctx) {
        const tag = current.tagName.toLowerCase();
        if (tag.includes('-') || tag.startsWith('app-')) {
          const name = tag
            .split('-')
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join('');
          return { name, framework: 'angular', depth };
        }
      }
    } catch {
      // Skip inaccessible elements
    }

    current = current.parentElement;
    depth++;
  }

  return null;
}

// Cache — avoids re-walking the DOM for the same element
const componentCache = new WeakMap<Element, ComponentInfo | null>();

export function detectComponent(el: Element): ComponentInfo | null {
  if (componentCache.has(el)) return componentCache.get(el) ?? null;
  try {
    const result = detectReact(el) ?? detectVue(el) ?? detectAngular(el);
    componentCache.set(el, result);
    return result;
  } catch {
    componentCache.set(el, null);
    return null;
  }
}

// export function detectFramework(): Framework {
//   try {
//     if (
//       document.querySelector('[data-reactroot]') ||
//       Object.keys(document.body ?? {}).some((k) => k.startsWith('__reactFiber'))
//     ) {
//       return 'react';
//     }
//     if ((window as unknown as Record<string, unknown>)['__vue_devtools_global_hook__'])
//       return 'vue';
//     if ((window as unknown as Record<string, unknown>)['ng']) return 'angular';
//   } catch {
//     // Best-effort
//   }
//   return 'unknown';
// }
