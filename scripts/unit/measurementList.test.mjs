import assert from 'node:assert/strict';
import { test } from 'node:test';

import { InMemoryMeasurementService } from '../../src/platform/core/services/in-memory-measurement-service.ts';
import { MeasurementList } from '../../src/platform/core/services/measurement-list.ts';

function measurement(annotationUID, label = '') {
  return {
    annotationUID,
    toolName: 'Length',
    label,
    type: 'length',
    data: {},
    metadata: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function setup(initial = []) {
  const service = new InMemoryMeasurementService();
  for (const item of initial) service.upsert(item);
  const list = new MeasurementList(service);
  const events = [];
  service.subscribe((event) => events.push(event.type));
  let notifications = 0;
  list.subscribe(() => {
    notifications += 1;
  });
  return {
    service,
    list,
    events,
    notifications: () => notifications,
    uids: () => list.getSnapshot().map((item) => item.annotationUID),
  };
}

test('the snapshot is the service contents and keeps its identity until a change', () => {
  const a = measurement('a');
  const { list, service } = setup([a]);

  const first = list.getSnapshot();
  assert.deepEqual(first, [a]);
  assert.equal(list.getSnapshot(), first);

  service.upsert(measurement('b'));
  assert.notEqual(list.getSnapshot(), first);
  assert.deepEqual(
    list.getSnapshot().map((item) => item.annotationUID),
    ['a', 'b']
  );
});

test('an update writes only what changed, as service events, and notifies once', () => {
  const a = measurement('a');
  const b = measurement('b');
  const { list, service, events, notifications, uids } = setup([a, b]);

  const editedB = measurement('b', 'edited');
  const c = measurement('c');
  list.update([editedB, c]);

  assert.deepEqual(events, ['removed', 'updated', 'added']);
  assert.equal(notifications(), 1);
  assert.deepEqual(uids(), ['b', 'c']);
  assert.equal(service.get('b'), editedB);
});

test('a function update gets the current list; returning it writes nothing', () => {
  const a = measurement('a');
  const { list, events, notifications } = setup([a]);

  let received;
  list.update((current) => {
    received = current;
    return current;
  });

  assert.equal(received, list.getSnapshot());
  assert.deepEqual(events, []);
  assert.equal(notifications(), 0);
});

test('an update that keeps every measurement writes nothing', () => {
  const a = measurement('a');
  const b = measurement('b');
  const { list, events, notifications } = setup([a, b]);

  list.update([a, b]);

  assert.deepEqual(events, []);
  assert.equal(notifications(), 0);
});

test('an update in another order leaves the service in that order', () => {
  const a = measurement('a');
  const b = measurement('b');
  const c = measurement('c');
  const { list, service, notifications, uids } = setup([a, b, c]);

  list.update([c, a, b]);

  assert.deepEqual(uids(), ['c', 'a', 'b']);
  assert.deepEqual(
    service.getAll().map((item) => item.annotationUID),
    ['c', 'a', 'b']
  );
  assert.equal(notifications(), 1);
});

test('an empty update clears the list', () => {
  const { list, service, notifications } = setup([
    measurement('a'),
    measurement('b'),
  ]);

  list.update([]);

  assert.deepEqual(list.getSnapshot(), []);
  assert.deepEqual(service.getAll(), []);
  assert.equal(notifications(), 1);
});

test('a write made straight to the service notifies the list', () => {
  const { service, notifications, uids } = setup([measurement('a')]);

  service.remove('a');

  assert.equal(notifications(), 1);
  assert.deepEqual(uids(), []);
});

test('a disposed list ignores updates, so a disposed service is never written', () => {
  const a = measurement('a');
  const { list, service, notifications } = setup([a]);

  list.dispose();
  service.dispose();
  assert.doesNotThrow(() => list.update([measurement('b')]));
  assert.doesNotThrow(() => list.update((current) => [...current, measurement('c')]));

  assert.deepEqual(service.getAll(), []);
  assert.equal(notifications(), 0);
  let lateNotifications = 0;
  list.subscribe(() => {
    lateNotifications += 1;
  });
  assert.equal(lateNotifications, 0);
});
