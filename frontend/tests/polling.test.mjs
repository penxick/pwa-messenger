import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatListPollInterval, historyPollInterval } from '../src/api/polling.js';
import { QueryClient } from '@tanstack/react-query';

test('chat list polling backs off transient failures and resumes normal interval after success', () => {
  for (const status of [undefined, 408, 429, 500, 503]) {
    const query = { state: { error: null, errorUpdateCount: 10, dataUpdateCount: 3 } };
    assert.equal(chatListPollInterval(query), 6000);
    query.state.error = { status };
    query.state.errorUpdateCount++;
    assert.equal(chatListPollInterval(query), 12000);
    assert.equal(chatListPollInterval(query), 12000, 'repeat evaluation is not another failure');
    query.state.errorUpdateCount++;
    assert.equal(chatListPollInterval(query), 24000);
    query.state.errorUpdateCount++;
    assert.equal(chatListPollInterval(query), 30000);
    query.state.error = null;
    query.state.dataUpdateCount++;
    assert.equal(chatListPollInterval(query), 6000);
    query.state.error = { status };
    query.state.errorUpdateCount++;
    assert.equal(chatListPollInterval(query), 12000, 'a recovered query starts a fresh backoff');
  }
  for (const status of [400, 401, 403, 404, 422]) assert.equal(chatListPollInterval({ state: { error: { status }, errorUpdateCount: 1, dataUpdateCount: 0 } }), false);
});

test('backoff follows real Query successes across separate fetches', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 0 } } });
  const queryKey = ['synthetic-poll'];
  let failing = false;
  const queryFn = async () => { if (failing) throw Object.assign(new Error('Synthetic outage'), { status: 503 }); return []; };
  const fetch = () => client.fetchQuery({ queryKey, queryFn });
  try {
    await fetch();
    const query = client.getQueryCache().find({ queryKey });
    assert.equal(chatListPollInterval(query), 6000);
    failing = true;
    await assert.rejects(fetch());
    assert.equal(chatListPollInterval(query), 12000);
    await assert.rejects(fetch());
    assert.equal(chatListPollInterval(query), 24000);
    failing = false;
    await fetch();
    assert.equal(chatListPollInterval(query), 6000);
    failing = true;
    await assert.rejects(fetch());
    assert.equal(chatListPollInterval(query), 12000);
  } finally { client.clear(); }
});

test('history uses its own interval, resets after recovery and stops denied histories', () => {
  const query = { state: { error: null, errorUpdateCount: 0, dataUpdateCount: 1 } };
  assert.equal(historyPollInterval(query), 5000);
  query.state.error = { status: 503 }; query.state.errorUpdateCount++;
  assert.equal(historyPollInterval(query), 10000);
  query.state.error = null; query.state.dataUpdateCount++;
  assert.equal(historyPollInterval(query), 5000);
  query.state.error = { status: 503 }; query.state.errorUpdateCount++;
  assert.equal(historyPollInterval(query), 10000);
  query.state.data = { accessDenied: true };
  assert.equal(historyPollInterval(query), false);
});
