/// <reference types="vite/client" />

import type { KeyboardApi } from '../shared/types';

declare global {
  interface Window {
    keyboard?: KeyboardApi;
  }
}

export {};
