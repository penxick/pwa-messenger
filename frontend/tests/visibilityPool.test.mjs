import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVisibilityPool } from '../src/api/visibilityPool.js';

function fixture() {
  const observers = [];
  class Observer {
    constructor(callback, options) { this.callback = callback; this.options = options; this.targets = new Set(); this.removed = []; this.closed = false; this.pending = []; observers.push(this); }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); this.removed.push(target); }
    disconnect() { this.closed = true; this.targets.clear(); }
    send(target, isIntersecting) { this.callback([{ target, isIntersecting }]); }
    takeRecords() { return this.pending.splice(0); }
    flush() { this.callback(this.takeRecords()); }
  }
  return { pool: createVisibilityPool(() => Observer), observers, Observer };
}

test('many targets share one observer per root/margin and last release disconnects', () => {
  const { pool, observers } = fixture(), root = {}, otherRoot = {}, targets = Array.from({ length: 100 }, () => ({}));
  const stops = targets.map(target => pool.observe(target, { root, rootMargin: '150px' }, () => {}));
  assert.equal(observers.length, 1); assert.equal(observers[0].targets.size, 100);
  const stopFar = pool.observe(targets[0], { root, rootMargin: '1000px' }, () => {});
  const stopOther = pool.observe(targets[0], { root: otherRoot, rootMargin: '150px' }, () => {});
  assert.equal(observers.length, 3);
  stops[0](); stops[0](); assert.equal(observers[0].targets.size, 99); assert.equal(observers[0].closed, false);
  for (const stop of stops) stop();
  assert.equal(observers[0].closed, true); assert.equal(observers[1].closed, false);
  stopFar(); stopOther(); assert.ok(observers.every(observer => observer.closed));
});

test('shared target subscriptions are independent and callbacks dispatch only their own entries', () => {
  const { pool, observers } = fixture(), target = {}, other = {}, seen = [];
  const callback = entry => seen.push(entry.isIntersecting);
  const first = pool.observe(target, {}, callback), second = pool.observe(target, {}, callback);
  const third = pool.observe(other, {}, () => seen.push('other'));
  observers[0].send(target, true); assert.deepEqual(seen, [true, true]);
  first(); observers[0].send(target, false); assert.deepEqual(seen, [true, true, false]);
  second(); assert.equal(observers[0].removed.length, 1);
  observers[0].send(target, true); assert.deepEqual(seen, [true, true, false]);
  third();
});

test('new subscriber receives latest target state asynchronously and cancelled delivery stays cancelled', async () => {
  const { pool, observers } = fixture(), target = {}, seen = [];
  const first = pool.observe(target, {}, () => {});
  observers[0].send(target, true);
  const second = pool.observe(target, {}, entry => seen.push(entry.isIntersecting));
  assert.deepEqual(seen, []); await Promise.resolve(); assert.deepEqual(seen, [true]);
  const third = pool.observe(target, {}, () => seen.push('cancelled')); third();
  await Promise.resolve(); assert.deepEqual(seen, [true]);
  first(); second();
});

test('late callbacks from disconnected observer do not reach a replacement pool', () => {
  const { pool, observers } = fixture(), target = {}, seen = [];
  const first = pool.observe(target, {}, () => seen.push('old')); first();
  const second = pool.observe(target, {}, () => seen.push('new'));
  observers[0].send(target, true); assert.deepEqual(seen, []);
  observers[1].send(target, true); assert.deepEqual(seen, ['new']); second();
});

test('missing observer API uses cancellable eager fallback', async () => {
  const pool = createVisibilityPool(() => undefined), seen = [];
  const first = pool.observe({}, {}, entry => seen.push(entry.isIntersecting));
  const second = pool.observe({}, {}, () => seen.push('cancelled')); second();
  assert.deepEqual(seen, []); await Promise.resolve(); assert.deepEqual(seen, [true]); first();
});

test('constructor or observe failure cannot leave a poisoned target for retry', () => {
  const { Observer, observers } = fixture();
  let attempts = 0, failObserve = true;
  class Flaky extends Observer {
    constructor(...args) { if (++attempts === 1) throw new Error('Synthetic constructor failure'); super(...args); }
    observe(target) { if (failObserve) { failObserve = false; throw new Error('Synthetic observe failure'); } super.observe(target); }
  }
  const pool = createVisibilityPool(() => Flaky), target = {}, options = { root: {} };
  assert.throws(() => pool.observe(target, options, () => {}), /constructor/);
  assert.throws(() => pool.observe(target, options, () => {}), /observe/);
  assert.equal(observers[0].closed, true);
  const stop = pool.observe(target, options, () => {});
  assert.equal(observers.length, 2); assert.equal(observers[1].targets.size, 1);
  stop(); assert.equal(observers[1].closed, true);
});

test('queued entries for a replaced target are discarded without dropping another target', async () => {
  const { pool, observers } = fixture(), target = {}, other = {}, seen = [];
  const stop = pool.observe(target, {}, () => seen.push('old'));
  const stopOther = pool.observe(other, {}, entry => seen.push(`other:${entry.isIntersecting}`));
  observers[0].pending.push({ target, isIntersecting: true }, { target: other, isIntersecting: false });
  stop();
  const replacement = pool.observe(target, {}, () => seen.push('replacement'));
  observers[0].flush(); await Promise.resolve();
  assert.deepEqual(seen, ['other:false']);
  replacement(); stopOther();
});

test('replacement created during a batch cannot receive later entries from that old batch', () => {
  const { pool, observers } = fixture(), target = {}, other = {}, seen = [];
  let replacement;
  const stopOther = pool.observe(other, {}, () => {});
  const stop = pool.observe(target, {}, () => {
    seen.push('old'); stop(); replacement = pool.observe(target, {}, () => seen.push('replacement'));
  });
  observers[0].callback([{ target, isIntersecting: true }, { target, isIntersecting: false }]);
  assert.deepEqual(seen, ['old']);
  observers[0].send(target, true); assert.deepEqual(seen, ['old', 'replacement']);
  replacement(); stopOther();
});
