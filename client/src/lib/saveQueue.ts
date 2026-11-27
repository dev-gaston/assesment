import { ApiError } from '../api/client';
import type { ConflictDetails } from '../api/types';

export interface Patch {
  title?: string;
  content?: string;
}

export type SaveStatus =
  | { kind: 'saved'; at: Date | null }
  | { kind: 'pending' }
  | { kind: 'saving' }
  | { kind: 'retrying'; message: string; attempt: number }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; details: ConflictDetails };

export interface SaveQueueOptions {
  initialVersion: number;
  /** Persists `patch` against `baseVersion`; resolves with the new version. */
  save: (patch: Patch, baseVersion: number) => Promise<{ version: number }>;
  onStatus: (status: SaveStatus) => void;
  debounceMs?: number;
  maxBackoffMs?: number;
}

/**
 * Autosave engine, independent of React so it can be tested on its own.
 *
 * Guarantees:
 *  - At most one request in flight; edits made meanwhile are merged and sent next.
 *  - Field-level merge: a pending title change is not lost when content changes.
 *  - Every write carries the last known server version (optimistic concurrency).
 *    A 409 pauses the queue, keeps local edits, and waits for the user to choose.
 *  - Transient failures (network, 5xx) retry with capped exponential backoff.
 *    Other client errors stop and surface a message without discarding edits.
 */
export class SaveQueue {
  private version: number;
  private pending: Patch | null = null;
  private inFlight = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private paused = false;
  private disposed = false;
  private readonly debounceMs: number;
  private readonly maxBackoffMs: number;
  private idleWaiters: Array<() => void> = [];

  constructor(private readonly opts: SaveQueueOptions) {
    this.version = opts.initialVersion;
    this.debounceMs = opts.debounceMs ?? 800;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
  }

  get currentVersion(): number {
    return this.version;
  }

  get hasUnsavedChanges(): boolean {
    return this.pending !== null || this.inFlight;
  }

  /** Queue a change; it is sent after `debounceMs` of quiet. */
  schedule(patch: Patch): void {
    if (this.disposed) return;
    this.pending = { ...this.pending, ...patch };
    if (this.paused) return; // keep collecting edits while a conflict is open
    this.emit({ kind: 'pending' });
    this.arm(this.debounceMs);
  }

  /** Send now, e.g. on blur or before navigating away. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.run();
    return this.whenIdle();
  }

  /** Called when the server has a newer version that we adopted with no local edits. */
  syncVersion(version: number): void {
    if (!this.hasUnsavedChanges && version > this.version) this.version = version;
  }

  /**
   * Resolve a 409.
   *  - 'overwrite': re-send local edits on top of the server's latest version.
   *  - 'discard': drop local edits; the caller loads the server copy.
   */
  resolveConflict(strategy: 'overwrite' | 'discard', serverVersion: number): void {
    this.version = serverVersion;
    this.paused = false;
    if (strategy === 'discard') {
      this.pending = null;
      this.emit({ kind: 'saved', at: new Date() });
      this.notifyIdle();
      return;
    }
    void this.run();
  }

  /** Retry after a non-retryable error, once the user asks to. */
  retry(): void {
    this.paused = false;
    this.attempt = 0;
    void this.run();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.notifyIdle();
  }

  // ------------------------------------------------------------- internals

  private arm(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, ms);
  }

  private async run(): Promise<void> {
    if (this.inFlight || this.paused || this.disposed || !this.pending) {
      if (!this.inFlight && !this.pending) this.notifyIdle();
      return;
    }
    const patch = this.pending;
    this.pending = null;
    this.inFlight = true;
    this.emit({ kind: 'saving' });

    try {
      const { version } = await this.opts.save(patch, this.version);
      this.version = version;
      this.attempt = 0;
      this.inFlight = false;
      if (this.pending) {
        // More edits arrived while saving: send them straight away.
        void this.run();
      } else {
        this.emit({ kind: 'saved', at: new Date() });
        this.notifyIdle();
      }
    } catch (err) {
      this.inFlight = false;
      // Put the failed patch back underneath anything typed since.
      // (TS narrowed `pending` to null above; edits may have arrived during the await.)
      this.pending = { ...patch, ...(this.pending as Patch | null) };
      this.handleFailure(err);
    }
  }

  private handleFailure(err: unknown): void {
    if (this.disposed) return;
    if (err instanceof ApiError && err.status === 409) {
      this.paused = true;
      this.emit({ kind: 'conflict', details: err.details as ConflictDetails });
      this.notifyIdle();
      return;
    }
    const retryable = !(err instanceof ApiError) || err.retryable;
    const message = err instanceof Error ? err.message : 'Save failed';
    if (retryable) {
      this.attempt += 1;
      const delay = Math.min(1000 * 2 ** (this.attempt - 1), this.maxBackoffMs);
      this.emit({ kind: 'retrying', message, attempt: this.attempt });
      this.arm(delay);
    } else {
      this.paused = true;
      this.emit({ kind: 'error', message });
      this.notifyIdle();
    }
  }

  private emit(status: SaveStatus): void {
    if (!this.disposed) this.opts.onStatus(status);
  }

  private whenIdle(): Promise<void> {
    if (!this.inFlight && (!this.pending || this.paused)) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private notifyIdle(): void {
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    waiters.forEach((w) => w());
  }
}
