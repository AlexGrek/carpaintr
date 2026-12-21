#!/usr/bin/env node
// Runs Android tooling with a consistent JDK 17 and SDK environment on any OS.
const { spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const androidDir = path.join(appDir, 'android');
const isWindows = process.platform === 'win32';
const exe = name => (isWindows ? `${name}.exe` : name);

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function findSdk() {
  const home = os.homedir();
  const fallback = {
    win32: path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
    darwin: path.join(home, 'Library', 'Android', 'sdk'),
  }[process.platform] || path.join(home, 'Android', 'Sdk');
  const sdk = [process.env.ANDROID_HOME, fallback].find(d => d && fs.existsSync(d));
  return sdk || fail('Android SDK not found. Install Android Studio or set ANDROID_HOME.');
}

function isJdk17(dir) {
  try {
    return /JAVA_VERSION="17\./.test(fs.readFileSync(path.join(dir, 'release'), 'utf8'));
  } catch {
    return false;
  }
}

function findJdk() {
  const candidates = [process.env.JAVA_HOME];
  if (process.platform === 'darwin') {
    try {
      candidates.push(execFileSync('/usr/libexec/java_home', ['-v', '17'], { encoding: 'utf8' }).trim());
    } catch {}
  }
  const roots = isWindows
    ? ['C:\\Program Files\\Microsoft', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java']
    : ['/usr/lib/jvm'];
  for (const root of roots) {
    if (fs.existsSync(root)) {
      candidates.push(...fs.readdirSync(root).map(name => path.join(root, name)));
    }
  }
  return candidates.find(d => d && isJdk17(d)) || fail('JDK 17 not found. Install it or set JAVA_HOME.');
}

const sdk = findSdk();
const jdk = findJdk();
const pathKey = Object.keys(process.env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
const env = {
  ...process.env,
  ANDROID_HOME: sdk,
  JAVA_HOME: jdk,
  [pathKey]: [
    path.join(jdk, 'bin'),
    path.join(sdk, 'platform-tools'),
    path.join(sdk, 'emulator'),
    process.env[pathKey],
  ].join(path.delimiter),
};

function run(command, args, cwd = appDir) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function gradle(...args) {
  if (isWindows) run('cmd', ['/c', '.\\gradlew.bat', ...args], androidDir);
  else run('./gradlew', args, androidDir);
}

// Versions come from android/build.gradle so they are declared only once.
function gradleExt(name) {
  const source = fs.readFileSync(path.join(androidDir, 'build.gradle'), 'utf8');
  const match = source.match(new RegExp(`${name}\\s*=\\s*"?([\\d.]+)"?`));
  return match ? match[1] : fail(`${name} not found in android/build.gradle`);
}

function installSdkPackages() {
  const tool = path.join(sdk, 'cmdline-tools', 'latest', 'bin', exe('android'));
  if (!fs.existsSync(tool)) {
    fail('Android command-line tools not found. Install "Android SDK Command-line Tools (latest)" in Android Studio.');
  }
  const packages = [
    'platform-tools',
    'emulator',
    `platforms/android-${gradleExt('compileSdkVersion')}.0`,
    `build-tools/${gradleExt('buildToolsVersion')}`,
    `ndk/${gradleExt('ndkVersion')}`,
    'cmake/3.22.1',
  ];
  for (const name of packages) run(tool, ['--no-metrics', 'sdk', 'install', name]);
}

function startEmulator(requested) {
  const emulator = path.join(sdk, 'emulator', exe('emulator'));
  const list = execFileSync(emulator, ['-list-avds'], { env, encoding: 'utf8' });
  const avds = list.split(/\r?\n/).filter(line => /^[\w.-]+$/.test(line));
  const avd = requested || avds[0];
  if (!avd) fail('No virtual device. Create one in Android Studio > Device Manager.');
  run(emulator, ['-avd', avd]);
}

const [command, arg] = process.argv.slice(2);
switch (command) {
  case 'doctor':
    console.log(`Node         ${process.version}\nJAVA_HOME    ${jdk}\nANDROID_HOME ${sdk}`);
    run(path.join(sdk, 'platform-tools', exe('adb')), ['devices']);
    break;
  case 'sdk':
    installSdkPackages();
    break;
  case 'emulator':
    startEmulator(arg);
    break;
  case 'run':
    run(process.execPath, [path.join(appDir, 'node_modules', 'react-native', 'cli.js'), 'run-android']);
    break;
  case 'apk': {
    const variant = arg || 'debug';
    if (!['debug', 'release'].includes(variant)) fail('VARIANT must be debug or release.');
    gradle(variant === 'release' ? 'assembleRelease' : 'assembleDebug');
    console.log(`APK: ${path.join(androidDir, 'app', 'build', 'outputs', 'apk', variant)}`);
    break;
  }
  case 'clean':
    gradle('clean');
    break;
  default:
    fail('Usage: android.js doctor|sdk|emulator [avd]|run|apk [debug|release]|clean');
}
