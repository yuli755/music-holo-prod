import * as fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ASSETS_PATH = 'platform-android/android/app/src/main/assets';
const APK_PATH = 'platform-android/android/app/build/outputs/apk/debug/app-debug.apk';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

function assetPaths(repositoryRoot) {
  const root = fs.realpathSync(repositoryRoot);
  const assets = path.resolve(root, ASSETS_PATH);
  if (!inside(root, assets)) throw new Error('Unsafe Android assets path');
  // Refuse junctions/symlinks before any directory swap or removal.
  let cursor = root;
  for (const segment of ASSETS_PATH.split('/')) {
    cursor = path.join(cursor, segment);
    if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) throw new Error(`Unsafe linked assets path: ${cursor}`);
  }
  const destination = path.join(assets, 'public');
  if (fs.existsSync(destination) && fs.lstatSync(destination).isSymbolicLink()) throw new Error('Unsafe linked public assets');
  return { root, assets, destination };
}

export function validateExport(exportRoot) {
  const htmlPath = path.join(exportRoot, 'index.html');
  if (!fs.existsSync(htmlPath)) throw new Error(`Missing static export: ${htmlPath}`);
  const html = fs.readFileSync(htmlPath, 'utf8');
  const references = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => match[1]).filter((url) => /^\/?_next\//.test(url));
  if (!references.length) throw new Error('Export index.html has no Next.js bundles');
  for (const url of references) {
    const target = path.resolve(exportRoot, decodeURIComponent(url.split(/[?#]/)[0].replace(/^\//, '')));
    if (!inside(exportRoot, target) || !fs.existsSync(target)) throw new Error(`Missing exported bundle: ${url}`);
  }
}

export function syncExportAssets(repositoryRoot, buildInfo) {
  const { root, assets, destination } = assetPaths(repositoryRoot);
  const configPath = path.join(root, 'capacitor.config.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (config.appId !== 'com.musicholo.app') throw new Error('Unexpected Capacitor appId');
  const exportRoot = path.join(root, 'out');
  validateExport(exportRoot);
  fs.mkdirSync(assets, { recursive: true });
  const staging = path.join(assets, `.holo-assets-${randomUUID()}`);
  const backup = path.join(assets, `.holo-backup-${randomUUID()}`);
  let movedPrevious = false;
  try {
    fs.cpSync(exportRoot, staging, { recursive: true, dereference: true });
    fs.writeFileSync(path.join(staging, 'build-info.json'), `${JSON.stringify(buildInfo, null, 2)}\n`);
    validateExport(staging);
    if (fs.existsSync(destination)) { fs.renameSync(destination, backup); movedPrevious = true; }
    try { fs.renameSync(staging, destination); }
    catch (error) {
      if (movedPrevious) { fs.renameSync(backup, destination); movedPrevious = false; }
      throw error;
    }
    fs.writeFileSync(path.join(assets, 'capacitor.config.json'), `${JSON.stringify(config, null, 2)}\n`);
  } finally {
    // Both paths are generated children of the verified assets directory.
    for (const temporary of [staging, backup]) {
      if (path.dirname(temporary) !== assets) throw new Error('Unsafe temporary assets path');
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { recursive: true, force: true });
    }
  }
  return destination;
}

export function runStep(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Command failed (${result.status ?? result.signal}): ${command}`);
}

function gitOutput(root, args) {
  const temporary = fs.mkdtempSync(path.join(tmpdir(), 'holo-git-'));
  const output = path.join(temporary, 'output');
  const fd = fs.openSync(output, 'w');
  try {
    runStep('git', args, { cwd: root, stdio: ['ignore', fd, 'inherit'] });
    fs.closeSync(fd);
    return fs.readFileSync(output);
  } finally {
    // A failed command may leave the descriptor open; closing twice is harmless here.
    try { fs.closeSync(fd); } catch { /* already closed */ }
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

export function collectProvenance(root) {
  const revision = gitOutput(root, ['rev-parse', 'HEAD']).toString().trim();
  const status = gitOutput(root, ['status', '--porcelain=v1']).toString();
  const diff = gitOutput(root, ['diff', 'HEAD', '--binary']);
  const untracked = gitOutput(root, ['ls-files', '--others', '--exclude-standard', '-z']).toString().split('\0')
    .filter((name) => name && !name.startsWith('tools-windows/scripts/logs/') && !name.startsWith('artifacts/')).sort();
  const hash = createHash('sha256');
  for (const name of untracked) {
    const file = path.join(root, name);
    if (fs.statSync(file).isFile()) hash.update(name).update('\0').update(fs.readFileSync(file));
  }
  return { revision, dirty: status.length > 0, diffSha256: sha256(diff), untrackedSha256: hash.digest('hex'), builtAt: new Date().toISOString() };
}

/**
 * 解析 Gradle wrapper 的绝对路径。
 *
 * 踩过的坑：Windows 组策略/安全设置可能启用
 * `NoDefaultCurrentDirectoryInExePath`，此时 cmd 不再从当前目录解析命令，
 * 相对路径 `gradlew.bat` 会报「不是内部或外部命令」，而文件其实就在 cwd 里。
 * 绝对路径不受该设置影响；文件缺失时给出明确错误而不是交给 cmd 猜。
 */
export function gradleWrapperPath(root) {
  const cwd = path.join(root, 'platform-android/android');
  const name = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew';
  const wrapper = path.join(cwd, name);
  if (!fs.existsSync(wrapper)) throw new Error(`Missing Gradle wrapper: ${wrapper}`);
  return { cwd, wrapper };
}

function gradleBuild(root, run, env, injected) {
  const cwd = path.join(root, 'platform-android/android');
  const name = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew';
  // 注入 run 的测试可以没有真实 wrapper；真实构建必须先确认 wrapper 存在
  const wrapper = injected ? path.join(cwd, name) : gradleWrapperPath(root).wrapper;
  if (process.platform === 'win32') {
    run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', wrapper, 'testDebugUnitTest', 'assembleDebug', '--no-daemon'], { cwd, env });
  } else {
    run(wrapper, ['testDebugUnitTest', 'assembleDebug', '--no-daemon'], { cwd, env });
  }
}

export function buildApk(repositoryRoot, options = {}) {
  const root = fs.realpathSync(repositoryRoot);
  const run = options.run || runStep;
  const provenance = options.provenance || collectProvenance(root);
  const env = { ...process.env, ...options.env, NEXT_OUTPUT_EXPORT: '1' };
  run(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'build'], { cwd: root, env });
  const destination = syncExportAssets(root, provenance);
  const apk = path.resolve(root, APK_PATH);
  if (!inside(root, apk) || !apk.endsWith(path.normalize(APK_PATH))) throw new Error('Unsafe APK output path');
  const previous = fs.existsSync(apk) ? fs.readFileSync(apk) : null;
  // A successful command must produce an APK in this invocation; an old file is insufficient.
  if (fs.existsSync(apk)) fs.rmSync(apk);
  try { gradleBuild(root, run, env, Boolean(options.run)); }
  catch (error) { if (previous) fs.writeFileSync(apk, previous); throw error; }
  if (!fs.existsSync(apk)) {
    if (previous) fs.writeFileSync(apk, previous);
    throw new Error('Gradle returned success without producing app-debug.apk');
  }
  const content = fs.readFileSync(apk);
  const artifactRoot = path.resolve(root, options.outputDirectory || 'artifacts/android');
  fs.mkdirSync(artifactRoot, { recursive: true });
  const fingerprint = sha256(content);
  const name = `MusicHolo-${provenance.revision.slice(0, 8)}-${fingerprint.slice(0, 12)}-debug.apk`;
  const published = path.join(artifactRoot, name);
  fs.copyFileSync(apk, published);
  const manifest = { ...provenance, apk: name, sha256: fingerprint, bytes: content.length, variant: 'debug', assets: path.relative(root, destination) };
  const manifestPath = `${published}.json`;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { apk: published, manifest: manifestPath, sha256: fingerprint };
}

function javaEnvironment() {
  const candidates = [process.env.JAVA_HOME, 'D:/JAVA/JDK/jdk-21', 'C:/Program Files/Java/jdk-21', 'C:/Program Files/Android/Android Studio/jbr'];
  for (const home of candidates.filter(Boolean)) {
    const release = path.join(home, 'release');
    if (!fs.existsSync(release)) continue;
    const major = Number(fs.readFileSync(release, 'utf8').match(/JAVA_VERSION="(\d+)/)?.[1]);
    if (major >= 21) return { JAVA_HOME: home, PATH: `${path.join(home, 'bin')}${path.delimiter}${process.env.PATH || ''}` };
  }
  throw new Error('JDK 21+ required; set JAVA_HOME before building');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--sync-only') {
      console.log(syncExportAssets(root, collectProvenance(root)));
    } else {
      if (args.length) throw new Error('Usage: node build-apk.mjs [--sync-only]');
      console.log(JSON.stringify(buildApk(root, { env: javaEnvironment() }), null, 2));
    }
  } catch (error) { console.error(`[build-apk] ${error.message}`); process.exitCode = 1; }
}
