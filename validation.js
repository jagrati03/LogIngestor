const ALLOWED_FILTER_FIELDS = new Set([
  'level',
  'message',
  'resourceId',
  'timestamp',
  'traceId',
  'spanId',
  'commit',
  'metadata.parentResourceId',
]);

class ValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateMaxBatchSize(maxBatchSize) {
  if (!Number.isSafeInteger(maxBatchSize) || maxBatchSize < 1) {
    throw new TypeError('MAX_LOGS_PER_REQUEST must be a positive safe integer.');
  }
  return maxBatchSize;
}

function validateLogs(logs, maxBatchSize = 1000) {
  validateMaxBatchSize(maxBatchSize);
  if (!Array.isArray(logs)) {
    throw new ValidationError('Request body must contain a logs array.');
  }
  if (logs.length === 0) {
    throw new ValidationError('The logs array must contain at least one log.');
  }
  if (logs.length > maxBatchSize) {
    throw new ValidationError(`A maximum of ${maxBatchSize} logs may be sent per request.`, 413);
  }

  logs.forEach((log, index) => {
    if (!isPlainObject(log)) {
      throw new ValidationError(`Log at index ${index} must be a JSON object.`);
    }
    if (log.message !== undefined && typeof log.message !== 'string') {
      throw new ValidationError(`Log at index ${index}: message must be a string.`);
    }
    if (log.timestamp !== undefined && (
      typeof log.timestamp !== 'string' || Number.isNaN(Date.parse(log.timestamp))
    )) {
      throw new ValidationError(`Log at index ${index}: timestamp must be a valid date string.`);
    }
  });

  return logs;
}

function readOptionalString(query, key) {
  const value = query[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new ValidationError(`Query parameter "${key}" must be a single string.`);
  }
  return value;
}

function readInteger(query, key, fallback, maximum) {
  const raw = readOptionalString(query, key);
  if (raw === undefined) return fallback;
  if (!/^\\d+$/.test(raw)) {
    throw new ValidationError(`Query parameter "${key}" must be a non-negative integer.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > maximum) {
    throw new ValidationError(`Query parameter "${key}" must not exceed ${maximum}.`);
  }
  return value;
}

function parseQueryParams(query) {
  const searchText = readOptionalString(query, 'searchText');
  const filterField = readOptionalString(query, 'filterField');
  const filterValue = readOptionalString(query, 'filterValue');

  if ((filterField === undefined) !== (filterValue === undefined)) {
    throw new ValidationError('filterField and filterValue must be provided together.');
  }
  if (filterField !== undefined && !ALLOWED_FILTER_FIELDS.has(filterField)) {
    throw new ValidationError('Unsupported filterField.');
  }
  if (searchText !== undefined && searchText.length > 500) {
    throw new ValidationError('searchText must be 500 characters or fewer.');
  }

  return {
    searchText: searchText && searchText.trim() ? searchText.trim() : undefined,
    filterField,
    filterValue,
    from: readInteger(query, 'from', 0, 100000),
    size: readInteger(query, 'size', 50, 100),
  };
}

module.exports = {
  ALLOWED_FILTER_FIELDS,
  ValidationError,
  validateLogs,
  validateMaxBatchSize,
  parseQueryParams,
};
