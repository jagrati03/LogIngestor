const test = require('node:test');
const assert = require('node:assert/strict');
const { createQueryInterface, BulkIndexingError } = require('../QueryInterface');

function createFakeClient(overrides = {}) {
  const calls = { bulk: [], search: [], ping: 0, close: 0 };
  const client = {
    async bulk(params) {
      calls.bulk.push(params);
      return overrides.bulk ? overrides.bulk(params) : { errors: false, items: [] };
    },
    async search(params) {
      calls.search.push(params);
      return overrides.search
        ? overrides.search(params)
        : { hits: { hits: [{ _source: { message: 'sample' } }] } };
    },
    async ping() {
      calls.ping += 1;
      return overrides.ping ? overrides.ping() : true;
    },
    async close() {
      calls.close += 1;
      return overrides.close ? overrides.close() : undefined;
    },
  };
  return { client, calls };
}

test('bulk indexing sends alternating index metadata and log documents', async () => {
  const { client, calls } = createFakeClient();
  const api = createQueryInterface(client, 'test-logs');
  const logs = [{ message: 'one' }, { message: 'two' }];

  assert.deepEqual(await api.storeLogs(logs), { ingested: 2 });
  assert.deepEqual(calls.bulk, [{
    operations: [
      { index: { _index: 'test-logs' } }, logs[0],
      { index: { _index: 'test-logs' } }, logs[1],
    ],
    refresh: false,
  }]);
});

test('bulk indexing reports partial Elasticsearch item failures', async () => {
  const { client } = createFakeClient({
    bulk: async () => ({
      errors: true,
      items: [
        { index: { status: 201 } },
        { index: { status: 400, error: { type: 'mapper_parsing_exception' } } },
      ],
    }),
  });
  const api = createQueryInterface(client);
  await assert.rejects(
    api.storeLogs([{ message: 'ok' }, { message: 'bad' }]),
    (error) => {
      assert.ok(error instanceof BulkIndexingError);
      assert.equal(error.failedItems.length, 1);
      assert.equal(error.failedItems[0].status, 400);
      return true;
    }
  );
});

test('query builds full-text and exact keyword filters with pagination', async () => {
  const { client, calls } = createFakeClient();
  const api = createQueryInterface(client, 'test-logs');
  const results = await api.queryLogs('database failed', 'resourceId', 'worker-1', 20, 10);

  assert.deepEqual(results, [{ message: 'sample' }]);
  assert.deepEqual(calls.search[0], {
    index: 'test-logs',
    from: 20,
    size: 10,
    query: {
      bool: {
        must: [{ match: { message: 'database failed' } }],
        filter: [{ term: { 'resourceId.keyword': 'worker-1' } }],
      },
    },
    sort: [{ timestamp: { order: 'desc', unmapped_type: 'date' } }],
  });
});

test('timestamp exact filters target the date field directly', async () => {
  const { client, calls } = createFakeClient();
  const api = createQueryInterface(client);
  await api.queryLogs(undefined, 'timestamp', '2026-12-08T10:00:00Z');
  assert.deepEqual(calls.search[0].query, {
    bool: {
      must: [],
      filter: [{ term: { timestamp: '2026-12-08T10:00:00Z' } }],
    },
  });
});

test('empty query uses match_all and Elasticsearch errors propagate', async () => {
  const { client, calls } = createFakeClient({
    search: async () => { throw new Error('search unavailable'); },
  });
  const api = createQueryInterface(client);
  await assert.rejects(api.queryLogs(), /search unavailable/);
  assert.deepEqual(calls.search[0].query, { match_all: {} });
});

test('health and close delegate to the Elasticsearch client', async () => {
  const { client, calls } = createFakeClient();
  const api = createQueryInterface(client);
  assert.equal(await api.ping(), true);
  await api.close();
  assert.equal(calls.ping, 1);
  assert.equal(calls.close, 1);
});
