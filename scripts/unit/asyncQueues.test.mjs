import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createCancellingQueue,
  createLatestWinsQueue,
  createSingleFlight,
} from '../../src/lib/utils/asyncQueues.ts';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function gatedQueue(items, options = {}) {
  const gates = Object.fromEntries(items.map((item) => [item, deferred()]));
  const ran = [];
  const queue = createLatestWinsQueue({
    run: async (item) => {
      ran.push(item);
      await gates[item].promise;
    },
    ...options,
  });
  return { queue, gates, ran };
}

test('latest-wins queue runs the first item, then only the last one queued meanwhile', async () => {
  const { queue, gates, ran } = gatedQueue(['a', 'b', 'c']);

  const idle = queue.enqueue('a');
  assert.equal(queue.isRunning(), true);
  assert.equal(queue.enqueue('b'), idle, 'a running queue returns its promise');
  queue.enqueue('c');

  gates.a.resolve();
  gates.c.resolve();
  await idle;

  assert.deepEqual(ran, ['a', 'c']);
  assert.equal(queue.isRunning(), false);
});

test('latest-wins queue drops a matching pending item but not the running one', async () => {
  const { queue, gates, ran } = gatedQueue(['a', 'b']);

  const idle = queue.enqueue('a');
  queue.enqueue('b');
  queue.dropPending((item) => item === 'a');
  queue.dropPending((item) => item === 'b');

  gates.a.resolve();
  await idle;
  assert.deepEqual(ran, ['a']);
});

test('latest-wins queue re-checks shouldSkip right before an item runs', async () => {
  const skipped = new Set(['x']);
  const { queue, gates, ran } = gatedQueue(['a', 'b'], {
    shouldSkip: (item) => skipped.has(item),
  });

  await queue.enqueue('x');
  assert.deepEqual(ran, [], 'a skipped item never starts the queue');

  const idle = queue.enqueue('a');
  queue.enqueue('b');
  skipped.add('b');
  gates.a.resolve();
  await idle;
  assert.deepEqual(ran, ['a']);
});

test('latest-wins queue keeps going after a failed task', async () => {
  const ran = [];
  const queue = createLatestWinsQueue({
    run: async (item) => {
      ran.push(item);
      if (item === 'a') throw new Error('navigation failed');
    },
  });

  const idle = queue.enqueue('a');
  queue.enqueue('b');
  await idle;
  assert.deepEqual(ran, ['a', 'b']);
});

test('single flight shares the in-flight promise per key and releases it when settled', async () => {
  const flight = createSingleFlight();
  const gate = deferred();
  let calls = 0;
  const task = () => {
    calls += 1;
    return gate.promise;
  };

  const first = flight.run('uid-1', task);
  assert.equal(flight.run('uid-1', task), first);
  assert.notEqual(flight.run('uid-2', () => Promise.resolve(false)), first);
  assert.equal(calls, 1);

  gate.resolve(true);
  assert.equal(await first, true);
  await Promise.resolve();

  const second = flight.run('uid-1', () => Promise.resolve(false));
  assert.notEqual(second, first, 'a settled key starts a new task');
  assert.equal(await second, false);
});

test('single flight also releases a rejected task', async () => {
  const flight = createSingleFlight();
  const failed = flight.run('uid', () => Promise.reject(new Error('boom')));
  await assert.rejects(failed, /boom/);
  await Promise.resolve();
  assert.equal(await flight.run('uid', () => Promise.resolve('again')), 'again');
});

test('cancelling queue runs tasks one after another and cancels the earlier ones', async () => {
  const queue = createCancellingQueue();
  const events = [];
  let releaseFirst;
  let firstCancelled;
  const first = queue.run(async (isCancelled) => {
    events.push('first starts');
    await new Promise((resolve) => { releaseFirst = resolve; });
    firstCancelled = isCancelled();
    events.push('first ends');
    return 'first';
  });
  // A task starts one microtask after it is queued on an idle queue.
  await Promise.resolve();
  const skipped = queue.run(() => {
    events.push('skipped runs');
    return 'skipped';
  });
  const last = queue.run((isCancelled) => {
    events.push(`last runs, cancelled: ${isCancelled()}`);
    return 'last';
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(events, ['first starts'], 'later tasks wait for the running one');

  releaseFirst();
  assert.equal(await first, 'first');
  assert.equal(firstCancelled, true, 'queuing a task cancels the running one');
  assert.equal(await skipped, undefined, 'a task cancelled before its turn never runs');
  assert.equal(await last, 'last');
  assert.deepEqual(events, ['first starts', 'first ends', 'last runs, cancelled: false']);
});

test('cancelling queue cancel stops the running task and later tasks still run', async () => {
  const queue = createCancellingQueue();
  let cancelledAfterCancel;
  const running = queue.run(async (isCancelled) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    cancelledAfterCancel = isCancelled();
  });
  await Promise.resolve();
  queue.cancel();
  await running;
  assert.equal(cancelledAfterCancel, true);

  let ran = false;
  const cancelledBeforeItsTurn = queue.run(() => {
    ran = true;
  });
  queue.cancel();
  await cancelledBeforeItsTurn;
  assert.equal(ran, false, 'a task cancelled before it starts never runs');

  const failed = queue.run(() => {
    throw new Error('setStack failed');
  });
  await Promise.resolve();
  const next = queue.run(() => 'next');
  await assert.rejects(failed, /setStack failed/);
  assert.equal(await next, 'next', 'a failed task does not stop the queue');
});
