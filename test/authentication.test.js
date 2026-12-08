const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../app');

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
