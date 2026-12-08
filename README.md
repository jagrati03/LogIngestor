# LogIngestor

A Node.js HTTP API for ingesting structured application logs into Elasticsearch and querying them through full-text search and field filters.

## Features

- HTTP log ingestion on port `3000` by default.
- Elasticsearch bulk indexing.
- API-key authentication for ingestion and query endpoints.
- Request validation and bounded batch sizes.
- Search by message and exact-match field filters.
- Bounded pagination through `from` and `size`.
- Health endpoint for application and Elasticsearch readiness.
- Docker Compose development environment.
- Graceful shutdown and automated validation tests.

## Architecture

```text
Local log producers
    |
    v
Express API (127.0.0.1:3000)
    |-- POST /ingest (Bearer API key)
    |-- GET  /query  (Bearer API key)
    |-- GET  /health (local, unauthenticated)
    |
    v
Elasticsearch (127.0.0.1:9200 on host)
    |
    v
logs index
```

The current implementation writes directly to Elasticsearch using its bulk API. A durable queue and independently scaled ingestion workers are planned future improvements.

## Requirements

- Docker Desktop with Docker Compose, or
- Node.js 22 or later and an Elasticsearch 8.x node.

## Run with Docker Compose

From the repository root, create your local environment file if it does not already exist:

```powershell
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
}

$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$apiKey = [Convert]::ToBase64String($bytes)

$envText = Get-Content .env -Raw
if ($envText -match '(?m)^API_KEY=') {
    $envText = [regex]::Replace($envText, '(?m)^API_KEY=.*$', "API_KEY=$apiKey")
} else {
    $envText += "`r`nAPI_KEY=$apiKey`r`n"
}
Set-Content -Path .env -Value $envText -Encoding Ascii -NoNewline
```

This generates a new random key and updates only the `API_KEY` setting. Keep the key private. The real `.env` file is ignored by Git and must never be committed or shared.

Start the services:

```bash
docker compose up --build -d
```

The API is available only on this computer at `http://127.0.0.1:3000`; Elasticsearch is available locally at `http://127.0.0.1:9200`. Both published ports are bound to loopback, not the computer's network interfaces.

Check readiness (no API key required):

```bash
curl http://127.0.0.1:3000/health
```

### Authenticate API requests

Send the key in the HTTP Authorization header:

```bash
curl http://127.0.0.1:3000/query \
  -H "Authorization: Bearer YOUR_API_KEY"
```

For ingestion, use the same header with the existing `POST /ingest` request. The JSON request and response formats are unchanged.

Stop the services:

```bash
docker compose down
```

To remove the local Elasticsearch data volume as well (this permanently deletes the local indexed data):

```bash
docker compose down -v
```

**Security scope:** This Compose setup is intentionally for single-computer local development. Elasticsearch security is disabled inside the Compose network, but its host port is loopback-only. The API is also loopback-only and requires an API key for data operations. Do not expose these containers through a reverse proxy, port forwarding, or a changed host binding without implementing production-grade Elasticsearch security, TLS, network controls and credential management.

## Run the API locally

Start Elasticsearch separately, then install dependencies:

```bash
npm install
```

Set the environment variables from `.env.example` in your shell or runtime. The application does not automatically load `.env` when started directly with Node.js. For local non-Docker runs, set `API_KEY` and `ELASTICSEARCH_NODE` in the process environment before starting:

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

Successful requests return `Logs ingested successfully.`. Invalid payloads return a 4xx response. The default maximum is 1,000 logs per request and can be changed with `MAX_LOGS_PER_REQUEST`.

### GET /query

The original query parameters remain supported:

- `searchText`: full-text match against `message`.
- `filterField` and `filterValue`: one exact-match filter.

Supported filter fields: `level`, `message`, `resourceId`, `timestamp`, `traceId`, `spanId`, `commit`, and `metadata.parentResourceId`.

Pagination is optional:

- `from`: zero-based result offset (default `0`).
- `size`: page size (default `50`, maximum `100`).

Both data endpoints require `Authorization: Bearer <API_KEY>`. Requests without a valid key receive HTTP 401. If no API key is configured, data endpoints fail closed with HTTP 503.

### GET /health

Returns HTTP 200 when Elasticsearch is reachable, or HTTP 503 when it is unavailable. This endpoint is unauthenticated for the local Docker health check.

## Configuration

See `.env.example` for supported environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP API port |
| `API_KEY` | Required for data endpoints | Private API bearer token |
| `ELASTICSEARCH_NODE` | `http://localhost:9200` | Elasticsearch URL |
| `ELASTICSEARCH_REQUEST_TIMEOUT_MS` | `30000` | Elasticsearch request timeout |
| `LOGS_INDEX` | `logs` | Elasticsearch index |
| `JSON_BODY_LIMIT` | `1mb` | Maximum JSON request size |
| `MAX_LOGS_PER_REQUEST` | `1000` | Maximum logs in one ingestion request |

## Development status

This repository is being modernized incrementally. Current work focuses on a reliable API foundation, Elasticsearch client migration, local container orchestration, automated checks and local API authentication.

Planned work includes durable asynchronous ingestion, dead-letter handling, richer multi-filter and date-range search, integration/load testing, observability, and production deployment guidance.

## Security

- Never commit `.env` files, passwords, API keys, or Elasticsearch credentials.
- The Compose configuration binds published service ports to loopback only.
- Ingestion and query endpoints require a bearer API key.
- The health endpoint is unauthenticated for local container monitoring.
- This is a local-development security baseline, not a production deployment configuration.
