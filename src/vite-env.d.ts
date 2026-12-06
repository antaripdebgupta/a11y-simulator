/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string;
  readonly MODE: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __BUILD_TARGET__: 'chrome' | 'firefox';

// Firefox browser namespace — used in platform.ts only
declare namespace browser {
  namespace sidebarAction {
    function open(): Promise<void>;
    function close(): Promise<void>;
    function toggle(): Promise<void>;
    function isOpen(details: { windowId?: number }): Promise<boolean>;
  }
}
declare const __AXE_VERSION__: string;
