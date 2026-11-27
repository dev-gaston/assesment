import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { SaveQueue, type Patch, type SaveStatus } from './saveQueue';

/** A controllable fake server: each call returns a promise the test resolves. */
function fakeServer() {
  const calls: Array<{
    patch: Patch;
    base: number;
    resolve: (v: number) => void;
    reject: (e: unknown) => void;
  }> = [];
  const save = vi.fn(
    (patch: Patch, base: number) =>
      new Promise<{ version: number }>((resolve, reject) => {
        calls.push({ patch, base, resolve: (version) => resolve({ version }), reject });
      }),
  );
  return { save, calls };
}

const flushMicrotasks = () => vi.advanceTimersByTimeAsync(0);

describe('SaveQueue', () => {
  let statuses: SaveStatus['kind'][];
  beforeEach(() => {
    vi.useFakeTimers();
    statuses = [];
  });
  afterEach(() => vi.useRealTimers());

  function make(server: ReturnType<typeof fakeServer>, initialVersion = 1) {
    return new SaveQueue({
      initialVersion,
      save: server.save,
      onStatus: (s) => statuses.push(s.kind),
      debounceMs: 500,
    });
  }

  it('debounces rapid edits into a single request with the latest content', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'a' });
    await vi.advanceTimersByTimeAsync(200);
    q.schedule({ content: 'ab' });
    await vi.advanceTimersByTimeAsync(200);
    q.schedule({ content: 'abc' });
    expect(server.save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(server.save).toHaveBeenCalledTimes(1);
    expect(server.calls[0]!.patch).toEqual({ content: 'abc' });
    expect(server.calls[0]!.base).toBe(1);
  });

  it('merges title and content changes instead of dropping one', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ title: 'New title' });
    q.schedule({ content: '<p>x</p>' });
    await vi.advanceTimersByTimeAsync(500);
    expect(server.calls[0]!.patch).toEqual({ title: 'New title', content: '<p>x</p>' });
  });

  it('never runs two saves at once and chains versions correctly', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'one' });
    await vi.advanceTimersByTimeAsync(500);
    expect(server.save).toHaveBeenCalledTimes(1);

    // Typing continues while the first save is in flight.
    q.schedule({ content: 'two' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.save).toHaveBeenCalledTimes(1);

    server.calls[0]!.resolve(2);
    await flushMicrotasks();
    expect(server.save).toHaveBeenCalledTimes(2);
    expect(server.calls[1]).toMatchObject({ patch: { content: 'two' }, base: 2 });

    server.calls[1]!.resolve(3);
    await flushMicrotasks();
    expect(q.currentVersion).toBe(3);
    expect(q.hasUnsavedChanges).toBe(false);
    expect(statuses.at(-1)).toBe('saved');
  });

  it('flush() sends immediately and resolves once persisted', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'now' });
    const done = q.flush();
    await flushMicrotasks();
    expect(server.save).toHaveBeenCalledTimes(1);
    let settled = false;
    void done.then(() => (settled = true));
    await flushMicrotasks();
    expect(settled).toBe(false);
    server.calls[0]!.resolve(2);
    await flushMicrotasks();
    expect(settled).toBe(true);
  });

  it('retries network failures with backoff and keeps the edits', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'draft' });
    await vi.advanceTimersByTimeAsync(500);
    server.calls[0]!.reject(new ApiError(0, 'NETWORK', 'offline'));
    await flushMicrotasks();
    expect(statuses.at(-1)).toBe('retrying');

    // Edits made while offline are merged into the retry.
    q.schedule({ title: 'T' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.save).toHaveBeenCalledTimes(2);
    expect(server.calls[1]!.patch).toEqual({ content: 'draft', title: 'T' });

    server.calls[1]!.reject(new ApiError(503, 'INTERNAL', 'down'));
    await flushMicrotasks();
    // Second retry waits twice as long.
    await vi.advanceTimersByTimeAsync(1999);
    expect(server.save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.save).toHaveBeenCalledTimes(3);
  });

  it('pauses on 409, keeps typing local, and overwrites on request', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'mine' });
    await vi.advanceTimersByTimeAsync(500);
    server.calls[0]!.reject(
      new ApiError(409, 'CONFLICT', 'conflict', { currentVersion: 5, updatedAt: '', updatedBy: null }),
    );
    await flushMicrotasks();
    expect(statuses.at(-1)).toBe('conflict');

    // While the conflict is open, nothing is sent.
    q.schedule({ content: 'mine, more' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.save).toHaveBeenCalledTimes(1);

    q.resolveConflict('overwrite', 5);
    await flushMicrotasks();
    expect(server.calls[1]).toMatchObject({ patch: { content: 'mine, more' }, base: 5 });
  });

  it('discards local edits when the user picks the server version', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'mine' });
    await vi.advanceTimersByTimeAsync(500);
    server.calls[0]!.reject(new ApiError(409, 'CONFLICT', 'conflict', { currentVersion: 4 }));
    await flushMicrotasks();

    q.resolveConflict('discard', 4);
    expect(q.hasUnsavedChanges).toBe(false);
    expect(q.currentVersion).toBe(4);
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.save).toHaveBeenCalledTimes(1);
  });

  it('stops on non-retryable errors (e.g. 403) until retry() is called', async () => {
    const server = fakeServer();
    const q = make(server);
    q.schedule({ content: 'x' });
    await vi.advanceTimersByTimeAsync(500);
    server.calls[0]!.reject(new ApiError(403, 'FORBIDDEN', 'view only'));
    await flushMicrotasks();
    expect(statuses.at(-1)).toBe('error');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.save).toHaveBeenCalledTimes(1);

    q.retry();
    await flushMicrotasks();
    expect(server.save).toHaveBeenCalledTimes(2);
    expect(q.hasUnsavedChanges).toBe(true);
  });

  it('only adopts remote versions when there are no local changes', () => {
    const server = fakeServer();
    const q = make(server, 3);
    q.syncVersion(7);
    expect(q.currentVersion).toBe(7);
    q.schedule({ content: 'local' });
    q.syncVersion(9);
    expect(q.currentVersion).toBe(7);
  });
});
