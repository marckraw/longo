import type { AppApi } from '@shared/ipc.ts';

declare global {
  interface Window {
    api: AppApi;
  }
}
