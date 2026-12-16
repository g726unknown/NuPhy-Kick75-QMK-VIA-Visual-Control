import type { KeyboardApi } from '../shared/types';
import { MockKeyboardApi } from './mock-api';

let mock: MockKeyboardApi | undefined;

export function getKeyboardApi(): KeyboardApi {
  if (window.keyboard && !isDemoMode()) return window.keyboard;
  mock ??= new MockKeyboardApi();
  return mock;
}

export function isDemoMode(): boolean {
  return new URLSearchParams(window.location.search).get('demo') === '1' || !window.keyboard;
}
