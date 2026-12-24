import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_CHANGELOG,
  APP_VERSION,
  compareSemver,
  getServerVersionPayload,
  isNewerAppVersion,
} from '../src/features/app-update/app-version.ts';

test('compareSemver orders numeric major.minor.patch versions accurately', () => {
  assert.equal(compareSemver('1.3.0', '1.2.2'), 1);
  assert.equal(compareSemver('1.10.0', '1.9.9'), 1);
  assert.equal(compareSemver('2.0.0', '1.99.99'), 1);
  assert.equal(compareSemver('v1.3.0', '1.3.0'), 0);
  assert.equal(compareSemver('1.2.2', '1.3.0'), -1);
});

test('isNewerAppVersion detects both version bumps and same-version buildId changes', () => {
  assert.equal(
    isNewerAppVersion({ version: '1.2.2', buildId: 'abc111' }, { version: '1.3.0', buildId: 'abc111' }),
    true,
  );
  assert.equal(
    isNewerAppVersion({ version: '1.3.0', buildId: 'build-a' }, { version: '1.3.0', buildId: 'build-b' }),
    true,
  );
  assert.equal(
    isNewerAppVersion({ version: '1.3.0', buildId: 'build-a' }, { version: '1.3.0', buildId: 'build-a' }),
    false,
  );
  assert.equal(
    isNewerAppVersion({ version: '1.4.0', buildId: 'build-a' }, { version: '1.3.0', buildId: 'build-b' }),
    false,
  );
});

test('getServerVersionPayload returns current version, release summary, and changelog', () => {
  const payload = getServerVersionPayload();
  assert.equal(payload.version, APP_VERSION);
  assert.ok(payload.buildId.length > 0);
  assert.ok(payload.changelog.length >= 2);
  assert.equal(payload.latestRelease.version, APP_CHANGELOG[0].version);
  assert.ok(payload.latestRelease.highlights.length >= 1);
});
