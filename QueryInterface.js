const { Client } = require('@elastic/elasticsearch');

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
  const operations = [];
  for (const log of logs) {
    operations.push({ index: { _index: indexName } });
    operations.push(log);
  }

  const response = await esClient.bulk({ operations, refresh: false });
  if (response.errors) {
    const failedItems = (response.items || [])
      .map((item) => item.index || item.create || item.update || item.delete)
      .filter((item) => item && item.error);
    throw new BulkIndexingError(failedItems);
  }

  return { ingested: logs.length };
}

async function queryLogs(searchText, filterField, filterValue, from = 0, size = 50) {
  const must = [];
  const filter = [];

  if (searchText) must.push({ match: { message: searchText } });
  if (filterField !== undefined && filterValue !== undefined) {
    // String fields are dynamically mapped as text with a keyword subfield.
    // Use that subfield for exact matches; date fields must be queried directly.
    const exactMatchField = filterField === 'timestamp'
      ? filterField
      : `${filterField}.keyword`;
    filter.push({ term: { [exactMatchField]: filterValue } });
  }

  const query = must.length === 0 && filter.length === 0
    ? { match_all: {} }
    : { bool: { must, filter } };

  const response = await esClient.search({
    index: indexName,
    from,
    size,
    query,
    sort: [{ timestamp: { order: 'desc', unmapped_type: 'date' } }],
  });

  return response.hits.hits.map((hit) => hit._source);
}

async function ping() {
  // The request timeout is configured on the client. Passing it as a ping
  // parameter is interpreted as an Elasticsearch request option and returns HTTP 400.
  return esClient.ping();
}

async function close() {
  return esClient.close();
}

module.exports = { storeLogs, queryLogs, ping, close, BulkIndexingError };
