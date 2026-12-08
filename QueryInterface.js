const { Client } = require('elasticsearch');

const esClient = new Client({
  node: process.env.ELASTICSEARCH_NODE || 'http://localhost:9200',
  requestTimeout: Number.parseInt(process.env.ELASTICSEARCH_REQUEST_TIMEOUT_MS || '30000', 10),
  maxRetries: 2,
});
const indexName = process.env.LOGS_INDEX || 'logs';

class BulkIndexingError extends Error {
  constructor(failedItems) {
    super(`Elasticsearch rejected ${failedItems.length} log document(s) during bulk indexing.`);
    this.name = 'BulkIndexingError';
    this.failedItems = failedItems.slice(0, 5);
  }
}

async function storeLogs(logs) {
  const body = [];
  for (const log of logs) {
    body.push({ index: { _index: indexName } });
    body.push(log);
  }

  const response = await esClient.bulk({ body, refresh: false });
  const result = response && response.body ? response.body : response;

  if (result && result.errors) {
    const failedItems = (result.items || [])
      .filter((item) => {
        const operation = item.index || item.create || item.update || item.delete;
        return operation && operation.error;
      })
      .map((item) => item.index || item.create || item.update || item.delete);
    throw new BulkIndexingError(failedItems);
  }

  return { ingested: logs.length };
}

async function queryLogs(searchText, filterField, filterValue, from = 0, size = 50) {
  const must = [];
  const filter = [];

  if (searchText) {
    must.push({ match: { message: searchText } });
  }
  if (filterField !== undefined && filterValue !== undefined) {
    filter.push({ term: { [filterField]: filterValue } });
  }

  const query = must.length === 0 && filter.length === 0
    ? { match_all: {} }
    : { bool: { must, filter } };

  const response = await esClient.search({
    index: indexName,
    from,
    size,
    body: {
      query,
      sort: [{ timestamp: { order: 'desc', unmapped_type: 'date' } }],
    },
  });
  const result = response && response.body ? response.body : response;
  return result.hits.hits.map((hit) => hit._source);
}

async function ping() {
  return esClient.ping({ requestTimeout: 1000 });
}

async function close() {
  return esClient.close();
}

module.exports = { storeLogs, queryLogs, ping, close, BulkIndexingError };
