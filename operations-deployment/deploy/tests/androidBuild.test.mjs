import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { syncExportAssets, buildApk, runStep, gradleWrapperPath } from '../../../tools-windows/scripts/android/build-apk.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'holo-build-test-'));
  const assets = path.join(root, 'platform-android/android/app/src/main/assets');
  mkdirSync(path.join(root, 'out/_next/static'), { recursive: true });
  mkdirSync(path.join(assets, 'public'), { recursive: true });
  writeFileSync(path.join(root, 'out/index.html'), '<script src="/_next/static/current.js"></script>');
  writeFileSync(path.join(root, 'out/_next/static/current.js'), 'current bundle');
  writeFileSync(path.join(root, 'out/manifest.json'), '{}');
  writeFileSync(path.join(assets, 'public/stale.js'), 'old bundle');
  writeFileSync(path.join(assets, 'capacitor.plugins.json'), '["keep-plugin-registration"]');
  writeFileSync(path.join(root, 'capacitor.config.json'), JSON.stringify({ appId: 'com.musicholo.app', webDir: 'out' }));
  return { root, assets, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('sync packages exported HTML and referenced bundles, removes stale public assets, and keeps plugin registration', () => {
  const f = fixture();
  try {
    syncExportAssets(f.root, { revision: 'test-revision', dirty: true });
    assert.equal(readFileSync(path.join(f.assets, 'public/_next/static/current.js'), 'utf8'), 'current bundle');
    assert.match(readFileSync(path.join(f.assets, 'public/index.html'), 'utf8'), /current\.js/);
    assert.equal(existsSync(path.join(f.assets, 'public/stale.js')), false);
    assert.equal(readFileSync(path.join(f.assets, 'capacitor.plugins.json'), 'utf8'), '["keep-plugin-registration"]');
    assert.equal(JSON.parse(readFileSync(path.join(f.assets, 'public/build-info.json'), 'utf8')).revision, 'test-revision');
    assert.equal(JSON.parse(readFileSync(path.join(f.assets, 'capacitor.config.json'), 'utf8')).webDir, 'out');
  } finally { f.cleanup(); }
});

test('missing export leaves previously packaged assets intact', () => {
  const f = fixture();
  try {
    rmSync(path.join(f.root, 'out/index.html'));
    assert.throws(() => syncExportAssets(f.root, {}), /index\.html/);
    assert.equal(readFileSync(path.join(f.assets, 'public/stale.js'), 'utf8'), 'old bundle');
  } finally { f.cleanup(); }
});

test('missing referenced bundle is rejected before replacing existing assets', () => {
  const f = fixture();
  try {
    rmSync(path.join(f.root, 'out/_next/static/current.js'));
    assert.throws(() => syncExportAssets(f.root, {}), /current\.js/);
    assert.equal(existsSync(path.join(f.assets, 'public/stale.js')), true);
  } finally { f.cleanup(); }
});

test('source tree must contain an Android project before assets can be replaced', () => {
  const f = fixture();
  try {
    rmSync(path.join(f.root, 'capacitor.config.json'));
    assert.throws(() => syncExportAssets(f.root, {}), /capacitor\.config\.json/);
    assert.equal(existsSync(path.join(f.assets, 'public/stale.js')), true);
  } finally { f.cleanup(); }
});

test('a failed child command reports failure rather than accepting an old output', () => {
  assert.throws(() => runStep(process.execPath, ['-e', 'process.exit(7)'], { cwd: repository }), /7/);
});

test('missing Gradle wrapper is reported before attempting the build', () => {
  const f = fixture();
  try {
    // fixture 只有 assets，没有 platform-android/android/gradlew*
    assert.throws(() => gradleWrapperPath(f.root), /Missing Gradle wrapper/);
  } finally { f.cleanup(); }
});

test('failed web build never syncs assets or publishes a stale APK', () => {
  const f = fixture();
  try {
    const old = path.join(f.root, 'platform-android/android/app/build/outputs/apk/debug');
    mkdirSync(old, { recursive: true });
    writeFileSync(path.join(old, 'app-debug.apk'), 'stale-apk');
    const calls = [];
    assert.throws(() => buildApk(f.root, {
      run: (command, args) => { calls.push([command, args]); throw new Error('web-build-failed'); },
      provenance: { revision: 'fixture', dirty: true },
    }), /web-build-failed/);
    assert.equal(calls.length, 1);
    assert.equal(existsSync(path.join(f.assets, 'public/stale.js')), true);
    assert.equal(existsSync(path.join(f.root, 'artifacts/android')), false);
  } finally { f.cleanup(); }
});

test('failed Gradle build cannot publish an APK left by an older build', () => {
  const f = fixture();
  try {
    const old = path.join(f.root, 'platform-android/android/app/build/outputs/apk/debug');
    mkdirSync(old, { recursive: true });
    writeFileSync(path.join(old, 'app-debug.apk'), 'stale-apk');
    let calls = 0;
    assert.throws(() => buildApk(f.root, {
      run: () => { if (++calls === 2) throw new Error('gradle-failed'); },
      provenance: { revision: 'fixture', dirty: true },
    }), /gradle-failed/);
    assert.equal(existsSync(path.join(f.root, 'artifacts/android')), false);
  } finally { f.cleanup(); }
});
