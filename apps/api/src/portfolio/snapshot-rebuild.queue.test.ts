import { describe, expect, it } from 'vitest';

import { SnapshotRebuildQueue, type RebuildBatch } from './snapshot-rebuild.queue.js';

/** A promise the test resolves by hand, to leave a rebuild "in progress". */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('SnapshotRebuildQueue', () => {
  it('while a rebuild is running only records, and when it finishes runs ONCE more with everything recorded', async () => {
    const queue = new SnapshotRebuildQueue();
    const batches: RebuildBatch[] = [];
    const first = deferred();
    const rebuild = async (batch: RebuildBatch): Promise<void> => {
      batches.push(batch);
      if (batches.length === 1) await first.promise;
    };
    const fail = (error: unknown): void => {
      throw error;
    };

    const running = queue.enqueue('u1', { positionId: 'p1' }, rebuild, fail);
    await queue.enqueue('u1', { positionId: 'p2', invalidateFrom: '2026-05-10' }, rebuild, fail);
    await queue.enqueue('u1', { positionId: 'p3', invalidateFrom: '2026-03-01' }, rebuild, fail);
    await queue.enqueue('u1', { positionId: 'p2' }, rebuild, fail);
    first.resolve();
    await running;

    expect(batches).toEqual([
      { positionIds: ['p1'], invalidateFrom: null },
      // The earliest of the recorded dates, and each position only once.
      { positionIds: ['p2', 'p3'], invalidateFrom: '2026-03-01' },
    ]);
  });

  it('a change without a position (a position created) still triggers a repeat pass', async () => {
    const queue = new SnapshotRebuildQueue();
    const batches: RebuildBatch[] = [];
    const first = deferred();
    const rebuild = async (batch: RebuildBatch): Promise<void> => {
      batches.push(batch);
      if (batches.length === 1) await first.promise;
    };
    const fail = (error: unknown): void => {
      throw error;
    };

    const running = queue.enqueue('u1', {}, rebuild, fail);
    await queue.enqueue('u1', {}, rebuild, fail);
    await queue.enqueue('u1', { positionId: 'p1' }, rebuild, fail);
    await queue.enqueue('u1', {}, rebuild, fail);
    first.resolve();
    await running;

    expect(batches).toEqual([
      { positionIds: [], invalidateFrom: null },
      { positionIds: ['p1'], invalidateFrom: null },
    ]);
  });

  it('users do not wait for each other', async () => {
    const queue = new SnapshotRebuildQueue();
    const seen: string[] = [];
    const blocked = deferred();

    const a = queue.enqueue(
      'a',
      { positionId: 'pa' },
      () => blocked.promise,
      () => {},
    );
    await queue.enqueue(
      'b',
      { positionId: 'pb' },
      () => {
        seen.push('b');
        return Promise.resolve();
      },
      () => {},
    );
    expect(seen).toEqual(['b']);
    blocked.resolve();
    await a;
  });

  it('a failure is passed to onError and blocks neither the next batch nor a new rebuild', async () => {
    const queue = new SnapshotRebuildQueue();
    const errors: unknown[] = [];
    const first = deferred();
    let calls = 0;
    const rebuild = async (): Promise<void> => {
      calls += 1;
      if (calls === 1) {
        await first.promise;
        throw new Error('boom');
      }
    };

    const running = queue.enqueue('u1', { positionId: 'p1' }, rebuild, (error) => errors.push(error));
    await queue.enqueue('u1', { positionId: 'p2' }, rebuild, (error) => errors.push(error));
    first.resolve();
    await running;
    await queue.enqueue('u1', { positionId: 'p3' }, rebuild, (error) => errors.push(error));

    expect(errors).toHaveLength(1);
    expect(calls).toBe(3);
  });
});
