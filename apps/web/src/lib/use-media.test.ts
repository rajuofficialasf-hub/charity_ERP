import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { useMedia } from './use-media';

afterEach(() => vi.unstubAllGlobals());

/** A browser with one screen width that can change, telling the listeners of each query. */
function screenOf(start: number) {
  let width = start;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      get matches() {
        return width >= min;
      },
      media: query,
      addEventListener: (_: string, heard: () => void) => listeners.add(heard),
      removeEventListener: (_: string, heard: () => void) => listeners.delete(heard),
    } as unknown as MediaQueryList;
  });
  return {
    listeners,
    resize(to: number) {
      width = to;
      for (const heard of [...listeners]) heard();
    },
  };
}

test('answers for the screen as it is, and again when the screen changes', () => {
  const screen = screenOf(1280);
  const { result, unmount } = renderHook(() => useMedia('(min-width: 1200px)'));
  expect(result.current).toBe(true);
  act(() => screen.resize(1024));
  expect(result.current).toBe(false);
  act(() => screen.resize(1440));
  expect(result.current).toBe(true);
  // nothing keeps listening once the page is gone
  unmount();
  expect(screen.listeners.size).toBe(0);
});

test('answers for another query as soon as the page asks another', () => {
  screenOf(1024);
  const { result, rerender } = renderHook(({ media }) => useMedia(media), {
    initialProps: { media: '(min-width: 1200px)' },
  });
  expect(result.current).toBe(false);
  rerender({ media: '(min-width: 900px)' });
  expect(result.current).toBe(true);
});

test('answers no where the browser has no media queries', () => {
  vi.stubGlobal('matchMedia', undefined);
  const { result } = renderHook(() => useMedia('(min-width: 1200px)'));
  expect(result.current).toBe(false);
});
