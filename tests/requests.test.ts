import { afterEach, expect, it, vi } from 'vitest';
import { enqueuePlaylistMutation, fetchWithRetry } from '../src/requests';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('backs off exponentially for transient responses before returning the successful response', async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 502 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ count: 2 }));
  vi.stubGlobal('fetch', fetch);
  const result = fetchWithRetry('https://example.invalid/', { method: 'POST' }, 2);
  await vi.advanceTimersByTimeAsync(399);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(800);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenLastCalledWith('https://example.invalid/', { method: 'POST' });
  await expect((await result).json()).resolves.toEqual({ count: 2 });
});

it.each([[503, 1, 2], [400, 2, 1], [403, 2, 1]])(
  'returns status %i after at most %i retries', async (status, retries, calls) => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal('fetch', fetch);
    const result = fetchWithRetry('https://example.invalid/', {}, retries);
    await vi.runAllTimersAsync();
    expect((await result).status).toBe(status);
    expect(fetch).toHaveBeenCalledTimes(calls);
  }
);

it('serializes writes per playlist, releases other playlists and recovers after errors', async () => {
  let fail!: (error: Error) => void;
  const blocked = new Promise<void>((_, reject) => { fail = reject; });
  const calls: string[] = [];
  const first = enqueuePlaylistMutation('one', () => {
    calls.push('first');
    return blocked;
  });
  const next = enqueuePlaylistMutation('one', async () => calls.push('second'));
  await enqueuePlaylistMutation('two', async () => calls.push('independent'));
  expect(calls).toEqual(['first', 'independent']);
  fail(new Error('write failed'));
  await expect(first).rejects.toThrow('write failed');
  await expect(next).resolves.toBe(3);
  expect(calls).toEqual(['first', 'independent', 'second']);
});

it.each([['120', 120000], [new Date(90000).toUTCString(), 90000], ['', 60000]] as const)(
  'stops on 429 and holds subsequent work for Retry-After %s', async (header, delay) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.resetModules();
    const { fetchWithRetry: request } = await import('../src/requests');
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': header } }))
      .mockResolvedValueOnce(new Response());
    vi.stubGlobal('fetch', fetch);
    expect((await request('https://example.invalid/', {}, 5)).status).toBe(429);
    await vi.advanceTimersByTimeAsync(delay - 1);
    await expect(request('https://example.invalid/', {})).rejects.toThrow(/rate limit/);
    expect(fetch).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect((await request('https://example.invalid/', {})).status).toBe(200);
  }
);
