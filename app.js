const crypto = require('node:crypto');
const express = require('express');
const { storeLogs, queryLogs, ping } = require('./QueryInterface');
const { ValidationError, validateLogs, parseQueryParams } = require('./validation');

function createApiKeyMiddleware(apiKey) {
  return (req, res, next) => {
    if (!apiKey) {
      return res.status(503).json({ error: 'API authentication is not configured.' });
    }

    const authorization = req.get('authorization') || '';
    const match = /^Bearer (.+)$/i.exec(authorization);
    if (!match) {
      return res.status(401).json({ error: 'A valid API key is required.' });
    }

    const suppliedDigest = crypto.createHash('sha256').update(match[1]).digest();
    const expectedDigest = crypto.createHash('sha256').update(apiKey).digest();
    if (!crypto.timingSafeEqual(suppliedDigest, expectedDigest)) {
      return res.status(401).json({ error: 'A valid API key is required.' });
    }

    return next();
  };
}

function createApp(dependencies = {}) {
  const saveLogs = dependencies.storeLogs || storeLogs;
  const searchLogs = dependencies.queryLogs || queryLogs;
  const checkSearchEngine = dependencies.ping || ping;
  const apiKey = dependencies.apiKey !== undefined ? dependencies.apiKey : process.env.API_KEY;
  const authenticate = createApiKeyMiddleware(apiKey);
  const app = express();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.json({
    limit: process.env.JSON_BODY_LIMIT || '1mb',
    strict: true,
  }));

  app.get('/health', async (req, res) => {
    try {
      await checkSearchEngine();
      res.status(200).json({ status: 'ok', dependencies: { elasticsearch: 'available' } });
    } catch (error) {
      res.status(503).json({ status: 'unavailable', dependencies: { elasticsearch: 'unavailable' } });
    }
  });

  // Existing contract retained: POST /ingest with { logs: [...] }.
  app.post('/ingest', authenticate, async (req, res) => {
    try {
      const maxBatchSize = Number.parseInt(process.env.MAX_LOGS_PER_REQUEST || '1000', 10);
      const logs = validateLogs(req.body && req.body.logs, maxBatchSize);
      await saveLogs(logs);
      res.status(200).send('Logs ingested successfully.');
    } catch (error) {
      if (error instanceof ValidationError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Log ingestion failed:', error);
      return res.status(500).json({ error: 'Unable to ingest logs.' });
    }
  });

  // Existing contract retained: GET /query returns an array of log documents.
  // Optional from/size parameters add bounded pagination without breaking old clients.
  app.get('/query', authenticate, async (req, res) => {
    try {
      const params = parseQueryParams(req.query);
      const results = await searchLogs(
        params.searchText,
        params.filterField,
        params.filterValue,
        params.from,
        params.size
      );
      res.status(200).json(results);
    } catch (error) {
      if (error instanceof ValidationError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Log query failed:', error);
      return res.status(503).json({ error: 'Log search is temporarily unavailable.' });
    }
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'Route not found.' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error && error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      return res.status(400).json({ error: 'Request body must contain valid JSON.' });
    }
    console.error('Unhandled request error:', error);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

module.exports = { createApp };
