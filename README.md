# LogIngestor

A Node.js HTTP API for ingesting structured application logs into Elasticsearch and querying them through full-text search and field filters.

## Features

- HTTP log ingestion on port `3000` by default.
- Elasticsearch bulk indexing.
- Request validation and bounded batch sizes.
- Search by message and exact-match field filters.
- Bounded pagination through `from` and `size`.
- Health endpoint for application and Elasticsearch readiness.
- Docker Compose development environment.
- Graceful shutdown and automated validation tests.

## Architecture

```text
Log producers
    |
    v
Express API (:3000)
    |-- POST /ingest
    |-- GET  /query
    |-- GET  /health
    |
    v
Elasticsearch (:9200)
    |
    v
logs index
```

The current implementation writes directly to Elasticsearch using its bulk API. A durable queue and independently scaled ingestion workers are planned future improvements; they are not part of the current release.

## Requirements

- Docker Desktop with Docker Compose, or
- Node.js 22 or later and an Elasticsearch 8.x node.

## Run with Docker Compose

From the repository root:

```bash
docker compose up --build
```

The API is available at `http://localhost:3000`; Elasticsearch is available locally at `http://localhost:9200`.

Check readiness:

```bash
curl http://localhost:3000/health
```

Stop the services:

```bash
docker compose down
```

To remove the local Elasticsearch data volume as well (this permanently deletes the local indexed data):

```bash
docker compose down -v
```

**Local development note:** Compose disables Elasticsearch security for a convenient local-only setup and binds Elasticsearch to loopback. Do not expose this configuration to an untrusted network or use it as a production security configuration. Production deployments must enable Elasticsearch security, configure TLS and credentials, and store secrets outside source control.

## Run the API locally

Start Elasticsearch separately, then:

```bash
npm install
```

Copy `.env.example` to `.env` and configure `ELASTICSEARCH_NODE` if Elasticsearch is not running on localhost.

```bash
npm start
```

Run tests:

```bash
npm test
```

## API

### POST /ingest

The existing request contract is retained:

```json
{
  "logs": [
    {
      "level": "error",
      "message": "Failed to connect to DB",
      "resourceId": "server-1234",
      "timestamp": "2023-09-15T08:00:00Z",
      "traceId": "abc-xyz-123",
      "spanId": "span-456",
      "commit": "5e5342f",
      "metadata": {
        "parentResourceId": "server-0987"
      }
    }
  ]
}
```

Example:

```bash
curl -X POST http://localhost:3000/ingest \
  -H "Content-Type: application/json" \
  -d '{"logs":[{"level":"error","message":"Failed to connect to DB","resourceId":"server-1234","timestamp":"2023-09-15T08:00:00Z"}]}'
```

Successful requests return `Logs ingested successfully.`. Invalid payloads return a 4xx response. The default maximum is 1,000 logs per request and can be changed with `MAX_LOGS_PER_REQUEST`.

### GET /query

The original query parameters remain supported:

- `searchText`: full-text match against `message`.
- `filterField` and `filterValue`: one exact-match filter.

Supported filter fields: `level`, `message`, `resourceId`, `timestamp`, `traceId`, `spanId`, `commit`, and `metadata.parentResourceId`.

Pagination is optional:

- `from`: zero-based result offset (default `0`).
- `size`: page size (default `50`, maximum `100`).

Example:

```bash
curl "http://localhost:3000/query?searchText=Failed%20to%20connect&filterField=level&filterValue=error&from=0&size=25"
```

The endpoint returns an array of matching log documents, preserving the existing response shape.

### GET /health

Returns HTTP 200 when Elasticsearch is reachable, or HTTP 503 when it is unavailable.

## Configuration

See `.env.example` for supported environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP API port |
| `ELASTICSEARCH_NODE` | `http://localhost:9200` | Elasticsearch URL |
| `ELASTICSEARCH_REQUEST_TIMEOUT_MS` | `30000` | Elasticsearch request timeout |
| `LOGS_INDEX` | `logs` | Elasticsearch index |
| `JSON_BODY_LIMIT` | `1mb` | Maximum JSON request size |
| `MAX_LOGS_PER_REQUEST` | `1000` | Maximum logs in one ingestion request |

## Development status

This repository is being modernized incrementally. Current work focuses on a reliable API foundation, Elasticsearch client migration, local container orchestration, and automated checks.

Planned work includes stronger authentication and authorization, TLS and secret management, durable asynchronous ingestion, dead-letter handling, richer multi-filter and date-range search, integration/load testing, observability, and production deployment guidance.

## Security

- Never commit `.env` files, passwords, API keys, or Elasticsearch credentials.
- The Compose configuration is for local development only.
- Before production use, deploy behind a trusted network boundary, enable TLS and Elasticsearch authentication, add API authentication and rate limiting, and define retention and backup policies.
