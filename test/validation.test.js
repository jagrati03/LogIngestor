const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ValidationError,
  validateLogs,
  validateMaxBatchSize,
  parseQueryParams,
} = require('../validation');

test('accepts a valid log batch and preserves the payload', () => {
  const logs = [{ level: 'error', message: 'Database unavailable', timestamp: '2026-12-08T10:00:00Z' }];
  assert.deepEqual(validateLogs(logs), logs);
});

test('rejects missing, empty, and oversized log batches', () => {
  assert.throws(() => validateLogs(undefined), ValidationError);
  assert.throws(() => validateLogs([]), /at least one log/);
  assert.throws(() => validateLogs([{ message: 'one' }, { message: 'two' }], 1), (error) => error.statusCode === 413);
});

test('rejects malformed log documents and timestamps', () => {
  assert.throws(() => validateLogs(['not-an-object']), /must be a JSON object/);
  assert.throws(() => validateLogs([{ message: 42 }]), /message must be a string/);
  assert.throws(() => validateLogs([{ timestamp: 'not-a-date' }]), /valid date string/);
});

test('validates configured ingestion batch limits as positive safe integers', () => {
  assert.equal(validateMaxBatchSize(1000), 1000);
  for (const invalid of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '100']) {
    assert.throws(() => validateMaxBatchSize(invalid), /positive safe integer/);
  }
  assert.throws(() => validateLogs([{ message: 'x' }], 0), /positive safe integer/);
});

test('keeps legacy query parameters and applies safe pagination defaults', () => {
  assert.deepEqual(parseQueryParams({
    searchText: 'Failed to connect',
    filterField: 'level',
    filterValue: 'error',
  }), {
    searchText: 'Failed to connect',
    filterField: 'level',
    filterValue: 'error',
    from: 0,
    size: 50,
  });
});

test('allows only supported filter fields and paired filter parameters', () => {
  assert.throws(() => parseQueryParams({ filterField: 'unknown', filterValue: 'x' }), /Unsupported filterField/);
  assert.throws(() => parseQueryParams({ filterField: 'level' }), /provided together/);
});

test('validates pagination bounds', () => {
  assert.equal(parseQueryParams({ from: '10', size: '25' }).from, 10);
  assert.throws(() => parseQueryParams({ size: '101' }), /must not exceed 100/);
  assert.throws(() => parseQueryParams({ from: '-1' }), /non-negative integer/);
});
