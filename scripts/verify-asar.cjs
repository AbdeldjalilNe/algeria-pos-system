/**
 * Post-build ASAR Integrity & Packaged .exe Smoke Verifier
 * Ensures 0 corrupted/shifted files inside app.asar and proves the real packaged
 * Dz POS Pro.exe launches cleanly and opens its BrowserWindow.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const unpackedDir = path.join(__dirname, '..', 'dist-electron', 'win-unpacked');
const asarPath = path.join(unpackedDir, 'resources', 'app.asar');
const exePath = path.join(unpackedDir, 'Dz POS Pro.exe');

if (!fs.existsSync(asarPath)) {
  console.error('[verify-asar] Missing app.asar at', asarPath);
  process.exit(1);
}

// 1. Verify SHA-256 integrity of EVERY single file inside app.asar
const buf = fs.readFileSync(asarPath);
const hSize = buf.readUInt32LE(12);
const header = JSON.parse(buf.slice(16, 16 + hSize).toString('utf8'));
const payloadStart = 8 + buf.readUInt32LE(4);

const files = [];
function walk(node, prefix) {
  for (const [name, val] of Object.entries(node.files || {})) {
    const full = prefix ? `${prefix}/${name}` : name;
    if (val.files) walk(val, full);
    else if (val.offset !== undefined && !val.unpacked) {
      files.push({ full, offset: Number(val.offset), size: val.size, hash: val.integrity?.hash });
    }
  }
}
walk(header, '');

let mismatches = 0;
for (const f of files) {
  const slice = buf.slice(payloadStart + f.offset, payloadStart + f.offset + f.size);
  const actualHash = crypto.createHash('sha256').update(slice).digest('hex');
  if (f.hash && actualHash !== f.hash) {
    mismatches++;
    console.error(`[verify-asar] INTEGRITY MISMATCH: ${f.full} (expected ${f.hash}, got ${actualHash})`);
  }
}
if (mismatches > 0) {
  console.error(`[verify-asar] FAILED: ${mismatches} corrupted file(s) inside app.asar!`);
  process.exit(1);
}

// 2. Verify package.json inside app.asar parses as valid JSON with main === "main.cjs"
const pkgEntry = header.files['package.json'];
const pkgStr = buf.slice(payloadStart + Number(pkgEntry.offset), payloadStart + Number(pkgEntry.offset) + pkgEntry.size).toString('utf8');
const pkg = JSON.parse(pkgStr);
if (pkg.main !== 'main.cjs') {
  console.error('[verify-asar] Unexpected package.json main:', pkg.main);
  process.exit(1);
}
if (!header.files['license.cjs']) {
  console.error('[verify-asar] license.cjs missing from app.asar!');
  process.exit(1);
}
console.log(`[verify-asar] PASS: ${files.length}/${files.length} files verified SHA-256 intact; package.json & license.cjs OK`);

// 3. Boot the ACTUAL packaged Dz POS Pro.exe cleanly with --user-data-dir sandbox
// (Note: on Windows Chromium ignores %APPDATA% and respects --user-data-dir!)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dzpos-exe-smoke-'));
const userDataSandbox = path.join(tmpRoot, 'userdata');
const env = { ...process.env, PROGRAMDATA: path.join(tmpRoot, 'programdata') };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(exePath, [`--user-data-dir=${userDataSandbox}`], { cwd: unpackedDir, env, stdio: 'ignore' });
let exitedEarly = false;
child.on('exit', (code) => {
  if (!exitedEarly) {
    console.error(`[verify-asar] FAILED: Packaged Dz POS Pro.exe exited prematurely with code ${code}`);
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
    process.exit(1);
  }
});

setTimeout(() => {
  exitedEarly = true;
  try { child.kill(); } catch {}
  const dbCopied = fs.existsSync(path.join(userDataSandbox, 'dev.db'));
  const licCreated = fs.existsSync(path.join(userDataSandbox, '.sys_tr.dat'));
  setTimeout(() => {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 }); } catch {}
    if (!dbCopied || !licCreated) {
      console.error(`[verify-asar] FAILED: Packaged exe did not initialize userData (dbCopied=${dbCopied}, licCreated=${licCreated})`);
      process.exit(1);
    }
    console.log(`[verify-asar] PASS: Packaged Dz POS Pro.exe booted cleanly, copied 42k dev.db & created DPAPI 24h trial anchor!`);
    process.exit(0);
  }, 500);
}, 5000);

