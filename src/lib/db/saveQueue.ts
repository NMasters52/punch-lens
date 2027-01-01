import type { SaveState } from '../../types/walk';

export type SaveQueueOptions<E> = {
  normalizeError: (err: unknown) => E;
  createDiscardedError: () => E;
  createBlockedIdleError: () => E;
};

export type EnqueueOptions = {
  retryOnFailure?: boolean;
  abandonPending?: boolean;
  structural?: boolean;
  coalesceKey?: string;
};

type QueueWaiter<T> = {
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
};

type QueueJob<T> = {
  run: () => Promise<T>;
  waiters: QueueWaiter<T>[];
  retryOnFailure: boolean;
  structural: boolean;
  coalesceKey?: string;
};

function resolveWaiters<T>(job: QueueJob<T>, value: T): void {
  for (const waiter of job.waiters) waiter.resolve(value);
}

function rejectWaiters<T>(job: QueueJob<T>, err: unknown): void {
  for (const waiter of job.waiters) waiter.reject(err);
}

export class SaveQueue<E extends Error & { precondition?: boolean }> {
  private saveState: SaveState = 'saved';
  private lastError: E | undefined;
  private listeners = new Set<(state: SaveState, error?: E) => void>();
  private pending: QueueJob<unknown>[] = [];
  private running = false;
  private blockedJob: QueueJob<unknown> | null = null;

  constructor(private readonly options: SaveQueueOptions<E>) {}

  private emit(state: SaveState, error?: E): void {
    this.saveState = state;
    this.lastError = error;
    for (const listener of this.listeners) {
      listener(state, error);
    }
  }

  private blockQueue(job: QueueJob<unknown>, error: E): void {
    this.blockedJob = job;
    rejectWaiters(job, error);
    this.pending = this.pending.filter((pending) => {
      if (!pending.retryOnFailure) rejectWaiters(pending, error);
      return pending.retryOnFailure;
    });
    this.emit('save-failed', error);
  }

  enqueue<T>(run: () => Promise<T>, options: EnqueueOptions = {}): Promise<T> {
    const {
      retryOnFailure = true,
      abandonPending = false,
      structural = true,
      coalesceKey,
    } = options;

    return new Promise<T>((resolve, reject) => {
      if (this.blockedJob) {
        if (abandonPending) {
          // Drop the autosaves parked behind the blocked queue — they target
          // the edit walk being discarded — and clear the failure latch so
          // this job can run and the queue drains normally afterwards. The
          // blocked job itself was already rejected when the queue stalled.
          const abandoned = this.pending;
          this.pending = [];
          this.blockedJob = null;
          const discardedErr = this.options.createDiscardedError();
          for (const parked of abandoned) {
            rejectWaiters(parked, discardedErr);
          }
        } else if (!retryOnFailure) {
          reject(this.lastError);
          return;
        }
      }

      if (coalesceKey !== undefined && !structural) {
        // Coalesce superseded non-structural edits while still pending, never
        // crossing a structural mutation or touching blockedJob.
        for (let i = this.pending.length - 1; i >= 0; i--) {
          const existing = this.pending[i]!;
          if (existing.structural) break;
          if (existing.coalesceKey === coalesceKey) {
            existing.run = run;
            (existing as QueueJob<T>).waiters.push({ resolve, reject });
            return;
          }
        }
      }

      const job: QueueJob<T> = {
        run,
        waiters: [{ resolve, reject }],
        retryOnFailure,
        structural,
        coalesceKey,
      };
      this.pending.push(job as QueueJob<unknown>);
      // While a failure blocks the queue, the failure stays latched: emitting
      // 'unsaved' here would hide the banner, unblock additions, and stall.
      if (!this.blockedJob) {
        this.emit('unsaved');
      }
      void this.pump();
    });
  }

  waitForIdle(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const check = () => {
        // A blocked queue means pending saves failed: settle promptly
        // instead of spinning busy until a manual retry.
        if (this.blockedJob) {
          reject(this.lastError ?? this.options.createBlockedIdleError());
          return;
        }
        if (this.pending.length > 0 || this.running) {
          setTimeout(check, 0);
          return;
        }
        resolve();
      };
      check();
    });
  }

  subscribe(listener: (state: SaveState, error?: E) => void): () => void {
    this.listeners.add(listener);
    listener(this.saveState, this.lastError);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async retryPending(): Promise<void> {
    if (!this.blockedJob) {
      if (this.pending.length === 0 && !this.running) {
        this.emit('saved');
      }
      return;
    }
    const job = this.blockedJob;
    this.blockedJob = null;
    this.pending.unshift(job);
    this.emit('unsaved');
    await this.pump();
  }

  private async pump(): Promise<void> {
    if (this.running || this.blockedJob) return;
    this.running = true;
    try {
      while (this.pending.length > 0 && !this.blockedJob) {
        const job = this.pending.shift()!;
        try {
          const result = await job.run();
          resolveWaiters(job, result);
        } catch (err) {
          const normalizedErr = this.options.normalizeError(err);
          if (!job.retryOnFailure || normalizedErr.precondition) {
            // Only retry autosaves. Switching walks requires a fresh user action.
            rejectWaiters(job, normalizedErr);
            continue;
          }
          this.blockQueue(job, normalizedErr);
          break;
        }
      }
      if (!this.blockedJob && this.pending.length === 0) {
        this.emit('saved');
      }
    } finally {
      this.running = false;
      if (!this.blockedJob && this.pending.length > 0) {
        void this.pump();
      }
    }
  }
}
