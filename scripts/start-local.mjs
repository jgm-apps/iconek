#!/usr/bin/env node
/**
 * Runs Conek on this computer: installs and builds on the first run, starts the server and opens
 * the browser. Used by start-conek.bat (Windows) and start-conek.sh / start-conek.command (Mac, Linux).
 *
 * Data is kept in server/data next to this folder. Close the window (or press Ctrl+C) to stop.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 3001);
const win = process.platform === 'win32';
const npm = win ? 'npm.cmd' : 'npm';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`\nConek needs Node.js 22.13 or newer (this computer has ${process.versions.node}).\nDownload the LTS version from https://nodejs.org, install it, then start Conek again.\n`);
  process.exit(1);
}

const step = (label, args) => {
  console.log(`\n▶ ${label}…`);
  const r = spawnSync(npm, args, { cwd: root, stdio: 'inherit', shell: win });
  if (r.status !== 0) {
    console.error(`\n✗ ${label} failed. Check your internet connection and try again.\n`);
    process.exit(1);
  }
};

const stamp = path.join(root, 'node_modules', '.conek-installed');
const lock = path.join(root, 'package-lock.json');
if (!fs.existsSync(stamp) || fs.statSync(lock).mtimeMs > fs.statSync(stamp).mtimeMs) {
  step('Installing Conek (first run only, a few minutes)', ['install', '--no-audit', '--no-fund']);
  fs.writeFileSync(stamp, new Date().toISOString());
}
const built = fs.existsSync(path.join(root, 'client', 'dist', 'index.html')) && fs.existsSync(path.join(root, 'server', 'dist', 'index.js'));
if (!built || process.argv.includes('--rebuild')) step('Building Conek', ['run', 'build']);

const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => a.address);
// The teacher's browser opens http://localhost (so the microphone and camera are allowed); Conek shows students
// the network address in join codes and QR codes.
const url = `http://localhost:${port}`;
const studentUrl = lan[0] ? `http://${lan[0]}:${port}` : null;

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'dist/index.js'], {
  cwd: path.join(root, 'server'),
  stdio: ['inherit', 'pipe', 'inherit'],
  env: { ...process.env, PORT: String(port) },
});
let opened = false;
server.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (!opened && /listening on/.test(String(chunk))) {
    opened = true;
    console.log(`\n✓ Conek is running at ${url}`);
    if (studentUrl) console.log(`  Students on the same Wi-Fi open ${studentUrl} (or scan the QR code when you start a lesson).`);
    console.log('  Leave this window open while you use Conek. Close it (or press Ctrl+C) to stop.\n');
    if (!process.env.NO_BROWSER) {
      const [cmd, args] = win ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
      spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    }
  }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));
server.on('exit', (code) => process.exit(code ?? 0));
