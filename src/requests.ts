const retryable = new Set([500, 502, 503, 504]);

// Requests in this content script share YouTube's cooldown, including queued jobs.
let blockedUntil = 0;

function pauseRequests(value: string | null) {
  const now = Date.now();
  const until = value && /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value ?? '');
  blockedUntil = Math.max(blockedUntil, until > now ? until : now + 60_000);
}

export async function fetchWithRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
  const limit = Number.isInteger(retries) ? Math.min(5, Math.max(0, retries)) : 2;
  for (let attempt = 0; ; attempt++) {
    if (Date.now() < blockedUntil) throw new Error('YouTube rate limit. Wait until ' + new Date(blockedUntil).toLocaleString());
    const response = await fetch(url, init);
    const retryAfter = response.headers.get('Retry-After');
    if (response.status === 429 || (response.status === 503 && retryAfter)) {
      pauseRequests(retryAfter);
      return response;
    }
    if (!retryable.has(response.status) || attempt >= limit) return response;
    const delay = 400 * 2 ** attempt + Math.floor(Math.random() * 150);
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

// Only writes to the same playlist must wait for each other.
const queues = new Map<string, Promise<void>>();

export async function enqueuePlaylistMutation<T>(playlistId: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(playlistId) ?? Promise.resolve();
  const next = previous.then(task);
  // Report failure to this caller without poisoning subsequent writes.
  const settled = next.then(() => undefined, () => undefined);
  queues.set(playlistId, settled);
  try {
    return await next;
  } finally {
    if (queues.get(playlistId) === settled) queues.delete(playlistId);
  }
}
