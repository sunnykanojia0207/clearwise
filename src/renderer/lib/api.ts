import type { ClearwiseApi } from '../../shared/types';

declare global {
  interface Window {
    clearwise?: ClearwiseApi;
  }
}

if (!window.clearwise) {
  throw new Error('Clearwise must run inside its desktop app (the system bridge is missing).');
}

export const api: ClearwiseApi = window.clearwise;
