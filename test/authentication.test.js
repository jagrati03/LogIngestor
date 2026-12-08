const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, readMaxBatchSize } = require('../app');

async function withServer(app, callback) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const address = server.address();
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test('query endpoint rejects requests without a valid API key', async () => {
  const app = createApp({
    apiKey: 'test-secret',
    ping: async () => true,
    queryLogs: async () => [],
  });

  await withServer(app, async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/query`);
    assert.equal(missing.status, 401);

    const invalid = await fetch(`${baseUrl}/query`, {
      headers: { Authorization: 'Bearer incorrect-secret' },
    });
    assert.equal(invalid.status, 401);
  });
});

test('authentication runs before JSON parsing on protected endpoints', async () => {
  const app = createApp({ apiKey: 'test-secret', ping: async () => true });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"logs":',
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'A valid API key is required.' });
  });
});

test('authorized malformed JSON receives a controlled 400 response', async () => {
  const app = createApp({ apiKey: 'test-secret', ping: async () => true });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-secret',
      },
      body: '{"logs":',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Request body must contain valid JSON.' });
  });
});

test('oversized authorized request receives a controlled 413 response', async () => {
  const app = createApp({ apiKey: 'test-secret', ping: async () => true });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-secret',
      },
      body: JSON.stringify({ logs: [{ message: 'x'.repeat(1024 * 1024 + 100) }] }),
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'Request body is too large.' });
  });
});

test('query endpoint accepts a valid API key', async () => {
  const app = createApp({
    apiKey: 'test-secret',
    ping: async () => true,
    queryLogs: async () => [{ message: 'authorized' }],
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/query`, {
      headers: { Authorization: 'Bearer test-secret' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [{ message: 'authorized' }]);
  });
});

test('ingest endpoint requires a valid API key before processing payloads', async () => {
  let stored = false;
  const app = createApp({
    apiKey: 'test-secret',
    ping: async () => true,
    storeLogs: async () => { stored = true; },
  });

  await withServer(app, async (baseUrl) => {
    const unauthorized = await fetch(`${baseUrl}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logs: [{ message: 'test' }] }),
    });
    assert.equal(unauthorized.status, 401);
    assert.equal(stored, false);

    const authorized = await fetch(`${baseUrl}/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-secret',
      },
      body: JSON.stringify({ logs: [{ message: 'test' }] }),
    });
    assert.equal(authorized.status, 200);
    assert.equal(stored, true);
  });
});

test('ingest and query return controlled errors when their storage operations fail', async () => {
  const app = createApp({
    apiKey: 'test-secret',
    ping: async () => true,
    storeLogs: async () => { throw new Error('private storage detail'); },
    queryLogs: async () => { throw new Error('private search detail'); },
  });
  await withServer(app, async (baseUrl) => {
    const headers = {
      Authorization: 'Bearer test-secret',
      'Content-Type': 'application/json',
    };
    const ingest = await fetch(`${baseUrl}/ingest`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ logs: [{ message: 'test' }] }),
    });
    assert.equal(ingest.status, 500);
    assert.deepEqual(await ingest.json(), { error: 'Unable to ingest logs.' });

    const query = await fetch(`${baseUrl}/query`, {
      headers: { Authorization: 'Bearer test-secret' },
    });
    assert.equal(query.status, 503);
    assert.deepEqual(await query.json(), { error: 'Log search is temporarily unavailable.' });
  });
});

test('data endpoints fail closed when API key is not configured', async () => {
  const app = createApp({
    apiKey: '',
    ping: async () => true,
    queryLogs: async () => [],
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/query`, {
      headers: { Authorization: 'Bearer any-value' },
    });
    assert.equal(response.status, 503);
  });
});

test('health endpoint remains available without API authentication', async () => {
  const app = createApp({
    apiKey: 'test-secret',
    ping: async () => true,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: 'ok',
      dependencies: { elasticsearch: 'available' },
    });
  });
});

test('batch-size environment configuration is parsed strictly', () => {
  assert.equal(readMaxBatchSize(undefined), 1000);
  assert.equal(readMaxBatchSize('250'), 250);
  for (const invalid of ['0', '-1', '1.5', 'abc', '1e3', '9007199254740992']) {
    assert.throws(() => readMaxBatchSize(invalid), /positive safe integer/);
  }
  assert.throws(() => createApp({ apiKey: 'test-secret', maxBatchSize: '100' }), /positive safe integer/);
});
