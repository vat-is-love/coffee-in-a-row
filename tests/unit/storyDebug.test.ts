import { afterEach, expect, test, vi } from 'vitest';
import { storyDebugEnabled } from '../../src/ui/storyDebug';

vi.mock('../../src/ui/preferences', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('story debug requires a local development server and an explicit flag', () => {
  vi.stubEnv('DEV', true);
  vi.stubGlobal('location', new URL('http://localhost:3000'));
  expect(storyDebugEnabled()).toBe(false);
  vi.stubGlobal('location', new URL('https://example.com/?debug=1'));
  expect(storyDebugEnabled()).toBe(false);
  vi.stubGlobal('location', new URL('http://localhost:3000/?debug=1'));
  expect(storyDebugEnabled()).toBe(true);
  vi.stubEnv('DEV', false);
  expect(storyDebugEnabled()).toBe(false);
});
