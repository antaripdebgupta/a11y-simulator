import type { Result } from 'axe-core';
import { MessageType, type Message, type RequestAxeScanPayload } from '../shared/messages';
import { detectComponent, type ComponentInfo } from './component-detector';

interface AxeScanResponse {
  violations?: Result[];
}

const toResultArray = (value: unknown): Result[] =>
  Array.isArray(value) ? (value as Result[]) : [];

const enrichViolationsWithComponents = (violations: Result[]): Result[] =>
  violations.map((violation) => ({
    ...violation,
    nodes: (violation.nodes || []).map((node) => {
      let componentInfo: ComponentInfo | null = null;
      try {
        const selector = Array.isArray(node.target)
          ? node.target[node.target.length - 1]
          : node.target;
        const el = typeof selector === 'string' ? document.querySelector(selector) : null;
        if (el) {
          componentInfo = detectComponent(el);
        }
      } catch {
        // Selector may be complex or inside an iframe — skip gracefully
      }

      return {
        ...node,
        componentName: componentInfo?.name ?? null,
        componentFramework: componentInfo?.framework ?? null,
        componentFile: componentInfo?.file ?? null,
      };
    }),
  }));

export const requestAxeScanForCurrentTab = async (): Promise<Result[]> => {
  try {
    console.debug('[Content/Axe] Requesting scan from background');
    const message: Message<RequestAxeScanPayload> = {
      type: MessageType.REQUEST_AXE_SCAN,
    };

    const response = (await chrome.runtime.sendMessage(message)) as AxeScanResponse | undefined;
    const violations = toResultArray(response?.violations);
    console.debug(`[Content/Axe] Received ${violations.length} violations`);

    const enriched = enrichViolationsWithComponents(violations);
    console.debug('[Content/Axe] Component enrichment complete');
    return enriched;
  } catch (error) {
    console.error('[Content/Axe] Failed to request scan from background:', error);
    return [];
  }
};
