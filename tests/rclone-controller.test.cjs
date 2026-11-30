const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSession, parseQuota } = require('../desktop/rclone-controller.cjs');

test('accepts an NDUS value or extracts it from a browser cookie string', () => {
  assert.equal(normalizeSession('opaque-session-value'), 'opaque-session-value');
  assert.equal(normalizeSession('ndus=opaque-session-value'), 'opaque-session-value');
  assert.equal(normalizeSession('browserid=id; ndus=opaque-session-value; lang=en'), 'opaque-session-value');
});

test('rejects empty or config-injection session values', () => {
  assert.throws(() => normalizeSession(''));
  assert.throws(() => normalizeSession('token\n[another-remote]'));
  assert.throws(() => normalizeSession('token; arbitrary=config'));
});

test('parses JSON quota and rclone human-readable quota output', () => {
  assert.deepEqual(parseQuota('{"total":1099511627776,"used":2684354560}'), {
    totalBytes: 1099511627776,
    usedBytes: 2684354560,
  });
  assert.deepEqual(parseQuota('Total: 1 TiB\nUsed: 2.5 GiB\nFree: 1021.5 GiB'), {
    totalBytes: 1099511627776,
    usedBytes: 2684354560,
  });
  assert.equal(parseQuota('quota unavailable'), null);
});
