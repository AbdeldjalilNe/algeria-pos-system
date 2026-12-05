/**
 * Dz POS Pro — Lightweight Offline Licensing & 50-Hour Evaluation Engine
 *
 * - Zero external dependencies (Node built-ins + Electron safeStorage only)
 * - Hardware Machine ID derived from Motherboard SMBIOS UUID + BIOS/BaseBoard +
 *   CPU + Windows MachineGuid (ZERO disk-drive serial dependency)
 * - Short 20-character activation key: DZP1-XXXX-XXXX-XXXX-XXXX (80-bit HMAC-SHA256)
 * - Pure 50-hour trial from first boot, persisted across 3 tamper-resistant anchors:
 *     1) %APPDATA%\algeria-pos-system\.sys_tr.dat  (DPAPI safeStorage)
 *     2) %PROGRAMDATA%\DzPOS\.sys_tr.dat           (DPAPI safeStorage)
 *     3) SQLite StoreSettings.firstRunDate         (survives file deletion)
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { app, safeStorage } = require('electron');

const TRIAL_HOURS = 24;
const TRIAL_EPOCH = 'v1.1-24h';
const HOUR_MS = 60 * 60 * 1000;
const TRIAL_MS = TRIAL_HOURS * HOUR_MS;

const CLOCK_SKEW_MS = 15 * 60 * 1000; // 15-minute tolerance for normal Windows NTP adjustments
const HEARTBEAT_WRITE_MS = 5 * 60 * 1000;

// Unambiguous 32-char Base32 alphabet (no 0/O or 1/I — phone/WhatsApp friendly)
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// 256-bit verification key reconstructed at runtime (matches external keygen.cjs)
const _M = [15, 245, 77, 207, 0, 202, 9, 18, 230, 3, 44, 51, 247, 33, 187, 114, 174, 14, 30, 186, 136, 90, 124, 99, 44, 180, 128, 132, 35, 153, 65, 7];
const _X = [224, 15, 225, 210, 7, 44, 51, 128, 37, 184, 109, 179, 219, 16, 40, 20, 82, 81, 61, 77, 117, 161, 48, 96, 228, 18, 85, 222, 229, 153, 147, 114];

function getMasterSecret() {
  const buf = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) {
    buf[i] = _X[i] ^ _M[i];
  }
  return buf;
}

const isPackagedApp = () => Boolean(app && app.isPackaged);

function nowMs() {
  if (!isPackagedApp() && process.env.DZPOS_TEST_TIME_OFFSET_HOURS) {
    const offsetH = Number(process.env.DZPOS_TEST_TIME_OFFSET_HOURS);
    if (Number.isFinite(offsetH)) {
      return Date.now() + Math.round(offsetH * HOUR_MS);
    }
  }
  return Date.now();
}

// Convert arbitrary buffer bytes into N Base32 chars (5 bits per char)
function encodeBase32Chars(buf, charCount) {
  let out = '';
  let bitBuf = 0;
  let bitsLeft = 0;
  let idx = 0;
  while (out.length < charCount) {
    if (bitsLeft < 5) {
      bitBuf = (bitBuf << 8) | (idx < buf.length ? buf[idx++] : 0);
      bitsLeft += 8;
    }
    bitsLeft -= 5;
    out += ALPHABET[(bitBuf >>> bitsLeft) & 31];
  }
  return out;
}

// --- HARDWARE MACHINE ID (NO DISK DRIVE SERIAL) ---
const DUMMY_VALUES = new Set([
  '',
  'default string',
  'to be filled by o.e.m.',
  'none',
  'not applicable',
  'not specified',
  'system manufacturer',
  'system product name',
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
]);

function cleanHwValue(val) {
  if (!val) return '';
  const cleaned = String(val).trim().replace(/\s+/g, ' ');
  if (DUMMY_VALUES.has(cleaned.toLowerCase())) return '';
  return cleaned;
}

function readWinRegValue(regKey, valueName) {
  try {
    const regExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    const cmd = fs.existsSync(regExe) ? regExe : 'reg.exe';
    const out = execFileSync(cmd, ['query', regKey, '/v', valueName], {
      windowsHide: true,
      timeout: 1500,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const re = new RegExp(`\\b${valueName}\\s+REG_\\w+\\s+(.+)`, 'i');
    const match = re.exec(out);
    return match ? cleanHwValue(match[1]) : '';
  } catch {
    return '';
  }
}

let cachedMachineId = null;

function getMachineId() {
  if (!isPackagedApp() && process.env.DZPOS_TEST_MACHINE_ID) {
    return normalizeMachineId(process.env.DZPOS_TEST_MACHINE_ID);
  }
  if (cachedMachineId) return cachedMachineId;

  const parts = [];
  if (process.platform === 'win32') {
    // 1. Motherboard SMBIOS hardware config UUID (Windows kernel registry mirror — zero disk serial)
    const hwUuid = readWinRegValue('HKLM\\SYSTEM\\HardwareConfig', 'LastConfig');
    if (hwUuid) parts.push(`hw:${hwUuid.toLowerCase()}`);

    // 2. Windows Cryptography MachineGuid
    const machGuid = readWinRegValue('HKLM\\SOFTWARE\\Microsoft\\Cryptography', 'MachineGuid');
    if (machGuid) parts.push(`mg:${machGuid.toLowerCase()}`);

    // 3. Physical Motherboard & BIOS identifiers
    const bbMfg = readWinRegValue('HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', 'BaseBoardManufacturer');
    const bbProd = readWinRegValue('HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', 'BaseBoardProduct');
    const biosVendor = readWinRegValue('HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', 'BIOSVendor');
    if (bbMfg) parts.push(`bm:${bbMfg.toLowerCase()}`);
    if (bbProd) parts.push(`bp:${bbProd.toLowerCase()}`);
    if (biosVendor) parts.push(`bv:${biosVendor.toLowerCase()}`);

    // 4. Physical CPU model identifier
    const cpuName = readWinRegValue('HKLM\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0', 'ProcessorNameString');
    if (cpuName) parts.push(`cpu:${cpuName.toLowerCase()}`);
  } else {
    try {
      if (fs.existsSync('/etc/machine-id')) {
        const mid = cleanHwValue(fs.readFileSync('/etc/machine-id', 'utf8'));
        if (mid) parts.push(`lin:${mid.toLowerCase()}`);
      }
    } catch {
      // ignore
    }
  }

  // Deterministic fallback if a restricted environment hides all registry values
  if (parts.length === 0) {
    const cpus = os.cpus();
    parts.push(`fb:${os.hostname()}|${os.arch()}|${cpus?.[0]?.model || 'unknown'}`);
  }

  const digest = crypto.createHash('sha256').update(`DZPOS-HWID-V1|${parts.join('|')}`).digest();
  const code12 = encodeBase32Chars(digest, 12);
  cachedMachineId = `DZP-${code12.slice(0, 4)}-${code12.slice(4, 8)}-${code12.slice(8, 12)}`;
  return cachedMachineId;
}

function normalizeMachineId(raw) {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.startsWith('DZP') && clean.length === 15) {
    return `DZP-${clean.slice(3, 7)}-${clean.slice(7, 11)}-${clean.slice(11, 15)}`;
  }
  return String(raw || '').trim().toUpperCase();
}

// --- 20-CHARACTER PHONE/WHATSAPP ACTIVATION TOKEN ---
function deriveActivationKey(machineId) {
  const normId = normalizeMachineId(machineId);
  const mac = crypto
    .createHmac('sha256', getMasterSecret())
    .update(`DZPOS-PRO:ACTIVATE:V1:${normId}`)
    .digest();
  const body16 = encodeBase32Chars(mac, 16);
  return `DZP1-${body16.slice(0, 4)}-${body16.slice(4, 8)}-${body16.slice(8, 12)}-${body16.slice(12, 16)}`;
}

function verifyActivationKey(rawInput, machineId) {
  const cleanInput = String(rawInput || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanInput.length !== 20 || !cleanInput.startsWith('DZP1')) return false;
  const expected = deriveActivationKey(machineId).replace(/-/g, '');
  const a = Buffer.from(cleanInput, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// --- DPAPI-ENCRYPTED DUAL-ANCHOR STORAGE ---
function getAnchorPaths(filename) {
  if (!isPackagedApp() && process.env.DZPOS_TEST_LICENSE_DIR) {
    const root = process.env.DZPOS_TEST_LICENSE_DIR;
    return [
      path.join(root, 'appdata', filename),
      path.join(root, 'programdata', filename),
    ];
  }
  const userDataDir = app?.getPath ? app.getPath('userData') : path.join(os.homedir(), '.dzpos');
  const programDataRoot = process.env.PROGRAMDATA || process.env.ALLUSERSPROFILE || userDataDir;
  return [
    path.join(userDataDir, filename),
    path.join(programDataRoot, 'DzPOS', filename),
  ];
}

function readSecureAnchor(filePath) {
  if (!fs.existsSync(filePath)) return { data: null, exists: false };
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (raw && raw.v === 1 && typeof raw.p === 'string') {
      if (raw.c === 'dpapi') {
        if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
          return { data: null, exists: true };
        }
        const plain = safeStorage.decryptString(Buffer.from(raw.p, 'base64'));
        return { data: JSON.parse(plain), exists: true };
      }
      if (raw.c === 'hmac') {
        // Non-DPAPI fallback verified by HMAC integrity tag
        const expectedSig = crypto
          .createHmac('sha256', getMasterSecret())
          .update(`ANCHOR:${raw.p}`)
          .digest('hex');
        if (raw.s !== expectedSig) return { data: null, exists: true };
        return { data: JSON.parse(Buffer.from(raw.p, 'base64').toString('utf8')), exists: true };
      }
    }
    return { data: null, exists: true };
  } catch {
    // Decryption fails if copied from a different Windows machine/user or hand-edited
    return { data: null, exists: true };
  }
}

function writeSecureAnchor(filePath, obj) {
  try {
    const json = JSON.stringify(obj);
    let envelope;
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(json).toString('base64');
      envelope = { v: 1, c: 'dpapi', p: enc };
    } else {
      const b64 = Buffer.from(json, 'utf8').toString('base64');
      const sig = crypto.createHmac('sha256', getMasterSecret()).update(`ANCHOR:${b64}`).digest('hex');
      envelope = { v: 1, c: 'hmac', p: b64, s: sig };
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(envelope), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function persistDualAnchor(filename, obj) {
  const [primary, secondary] = getAnchorPaths(filename);
  writeSecureAnchor(primary, obj);
  writeSecureAnchor(secondary, obj);
}

// --- THIRD ANCHOR IN SQLITE (StoreSettings.firstRunDate + latest DB timestamp) ---
async function readDbAnchors(prisma) {
  if (!prisma) return { firstRunMs: null, latestActivityMs: null };
  try {
    const [settingsRows, saleRows, logRows] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT firstRunDate FROM StoreSettings WHERE id = 1`).catch(() => []),
      prisma.$queryRawUnsafe(`SELECT MAX(createdAt) as mx FROM Sale`).catch(() => []),
      prisma.$queryRawUnsafe(`SELECT MAX(createdAt) as mx FROM AuditLog`).catch(() => []),
    ]);

    const parseDbDate = (v) => {
      if (v === null || v === undefined || v === '') return null;
      if (typeof v === 'number') return Number.isFinite(v) ? v : null;
      const ms = Date.parse(String(v));
      return Number.isFinite(ms) ? ms : null;
    };

    const firstRunMs = parseDbDate(settingsRows?.[0]?.firstRunDate);
    const saleMx = parseDbDate(saleRows?.[0]?.mx);
    const logMx = parseDbDate(logRows?.[0]?.mx);
    const latestActivityMs = Math.max(saleMx || 0, logMx || 0) || null;
    return { firstRunMs, latestActivityMs };
  } catch {
    return { firstRunMs: null, latestActivityMs: null };
  }
}

async function writeDbFirstRunDate(prisma, isoDate, { forceOverwrite = false } = {}) {
  if (!prisma || !isoDate) return;
  try {
    await prisma.storeSettings.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });
    if (forceOverwrite) {
      await prisma.$executeRawUnsafe(
        `UPDATE StoreSettings SET firstRunDate = ? WHERE id = 1`,
        isoDate
      );
    } else {
      await prisma.$executeRawUnsafe(
        `UPDATE StoreSettings SET firstRunDate = ? WHERE id = 1 AND firstRunDate IS NULL`,
        isoDate
      );
    }
  } catch {
    // Non-fatal: dual DPAPI anchors still persist trial state
  }
}

// --- LICENSE EVALUATION ENGINE ---
let cachedStatus = null;
let knownSessionStartMs = null;

function buildActivatedStatus(machineId, activatedAt) {
  return {
    state: 'ACTIVATED',
    activated: true,
    locked: false,
    machineId,
    activatedAt: activatedAt || null,
    trialStartedAt: null,
    trialEndsAt: null,
    trialHours: TRIAL_HOURS,
    hoursRemaining: null,
    minutesRemaining: null,
    reason: null,
  };
}

function readActivatedLicense(machineId) {
  const [primaryPath, secondaryPath] = getAnchorPaths('.sys_act.dat');
  const p = readSecureAnchor(primaryPath);
  const s = readSecureAnchor(secondaryPath);

  for (const candidate of [p.data, s.data]) {
    if (
      candidate &&
      typeof candidate.token === 'string' &&
      normalizeMachineId(candidate.machineId) === machineId &&
      verifyActivationKey(candidate.token, machineId)
    ) {
      // Auto-heal missing secondary/primary anchor
      if (!p.data || !s.data) {
        persistDualAnchor('.sys_act.dat', candidate);
      }
      return candidate;
    }
  }
  return null;
}

async function evaluateLicense(prisma, { forceHeartbeatWrite = false } = {}) {
  const machineId = getMachineId();
  const now = nowMs();

  // 1. Activated permanent license ALWAYS wins and permanently disables the 50h limit!
  const activatedRecord = readActivatedLicense(machineId);
  if (activatedRecord) {
    cachedStatus = buildActivatedStatus(machineId, activatedRecord.activatedAt);
    return cachedStatus;
  }

  // 2. Load 3-anchor trial state
  const [trPrimaryPath, trSecondaryPath] = getAnchorPaths('.sys_tr.dat');
  const primary = readSecureAnchor(trPrimaryPath);
  const secondary = readSecureAnchor(trSecondaryPath);
  const { firstRunMs, latestActivityMs } = await readDbAnchors(prisma);

  let state = primary.data || secondary.data;
  let tamperedReason = null;

  if (!state && (primary.exists || secondary.exists)) {
    // Anchor files exist but cannot decrypt (copied from another PC or hand-edited)
    tamperedReason = 'machine-mismatch';
    const isoNow = new Date(now).toISOString();
    state = {
      v: 1,
      epoch: TRIAL_EPOCH,
      machineId,
      startedAt: isoNow,
      lastSeenAt: isoNow,
      tampered: true,
      tamperedReason,
    };
    persistDualAnchor('.sys_tr.dat', state);
  } else if (!state) {
    // Genuine first boot OR user deleted both .sys_tr.dat files (recovered from SQLite firstRunDate / memory!)
    const startMs = knownSessionStartMs || firstRunMs || now;
    knownSessionStartMs = startMs;
    const startedIso = new Date(startMs).toISOString();
    const lastSeenMs = Math.max(startMs, latestActivityMs || 0, now);
    state = {
      v: 1,
      epoch: TRIAL_EPOCH,
      machineId,
      startedAt: startedIso,
      lastSeenAt: new Date(lastSeenMs).toISOString(),
      tampered: false,
      tamperedReason: null,
    };
    persistDualAnchor('.sys_tr.dat', state);
    if (!firstRunMs) {
      await writeDbFirstRunDate(prisma, startedIso);
    }
  } else if (normalizeMachineId(state.machineId) === machineId && state.epoch !== TRIAL_EPOCH) {
    // One-time v1.0 -> v1.1 trial epoch upgrade: grants a fresh 24h wall-clock trial from v1.1 first boot
    // without touching products/sales/debts, while never bypassing machine-mismatch or resetting again on v1.1.
    const startedIso = new Date(now).toISOString();
    knownSessionStartMs = now;
    state = {
      v: 1,
      epoch: TRIAL_EPOCH,
      machineId,
      startedAt: startedIso,
      lastSeenAt: startedIso,
      tampered: false,
      tamperedReason: null,
    };
    persistDualAnchor('.sys_tr.dat', state);
    await writeDbFirstRunDate(prisma, startedIso, { forceOverwrite: true });
  } else {
    // Existing readable trial state — validate integrity & earliest start anchor
    const parsedStart = Date.parse(state.startedAt);
    const effectiveStartMs =
      firstRunMs && Number.isFinite(parsedStart)
        ? Math.min(firstRunMs, parsedStart)
        : Number.isFinite(parsedStart)
          ? parsedStart
          : firstRunMs || now;

    knownSessionStartMs = effectiveStartMs;

    if (normalizeMachineId(state.machineId) !== machineId) {
      tamperedReason = 'machine-mismatch';
    } else if (state.tampered) {
      tamperedReason = state.tamperedReason || 'unreadable';
    } else {
      const lastSeenMs = Date.parse(state.lastSeenAt);
      const maxKnownPast = Math.max(
        Number.isFinite(lastSeenMs) ? lastSeenMs : 0,
        latestActivityMs || 0
      );
      if (maxKnownPast > 0 && now < maxKnownPast - CLOCK_SKEW_MS) {
        tamperedReason = 'clock-rollback';
      }
    }

    const effectiveStartIso = new Date(effectiveStartMs).toISOString();
    const lastSeenParsed = Date.parse(state.lastSeenAt);
    const shouldWriteHeartbeat =
      forceHeartbeatWrite ||
      Boolean(tamperedReason) ||
      !primary.data ||
      !secondary.data ||
      effectiveStartIso !== state.startedAt ||
      !Number.isFinite(lastSeenParsed) ||
      now - lastSeenParsed >= HEARTBEAT_WRITE_MS;

    if (shouldWriteHeartbeat) {
      state = {
        ...state,
        startedAt: effectiveStartIso,
        lastSeenAt: new Date(Math.max(now, Number.isFinite(lastSeenParsed) ? lastSeenParsed : 0)).toISOString(),
        tampered: Boolean(tamperedReason || state.tampered),
        tamperedReason: tamperedReason || state.tamperedReason || null,
      };
      persistDualAnchor('.sys_tr.dat', state);
    }

    if (!firstRunMs) {
      await writeDbFirstRunDate(prisma, effectiveStartIso);
    }
  }

  const startMs = Date.parse(state.startedAt);
  const endsMs = Number.isFinite(startMs) ? startMs + TRIAL_MS : now;
  const remainingMs = Math.max(0, endsMs - now);
  const expired = remainingMs <= 0;

  const finalState = tamperedReason ? 'TAMPERED' : expired ? 'EXPIRED' : 'TRIAL';
  const locked = finalState === 'EXPIRED' || finalState === 'TAMPERED';

  cachedStatus = {
    state: finalState,
    activated: false,
    locked,
    machineId,
    activatedAt: null,
    trialStartedAt: state.startedAt,
    trialEndsAt: new Date(endsMs).toISOString(),
    trialHours: TRIAL_HOURS,
    hoursRemaining: Math.floor(remainingMs / HOUR_MS),
    minutesRemaining: Math.floor((remainingMs % HOUR_MS) / 60000),
    reason: tamperedReason,
  };
  return cachedStatus;
}

async function activateLicense(rawToken, prisma) {
  const machineId = getMachineId();
  if (!verifyActivationKey(rawToken, machineId)) {
    return {
      success: false,
      message: 'Clé d’activation invalide pour cet ordinateur / مفتاح التفعيل غير صالح لهذا الحاسوب',
      status: cachedStatus || (await evaluateLicense(prisma)),
    };
  }

  const normalizedToken = deriveActivationKey(machineId);
  const record = {
    v: 1,
    machineId,
    token: normalizedToken,
    activatedAt: new Date(nowMs()).toISOString(),
  };
  persistDualAnchor('.sys_act.dat', record);

  // Cleanly re-evaluate so cachedStatus flips permanently to ACTIVATED
  const status = await evaluateLicense(prisma);
  return {
    success: true,
    status,
  };
}

function getCachedLicenseStatus() {
  return cachedStatus;
}

function isAppLocked() {
  return Boolean(cachedStatus && cachedStatus.locked);
}

function resetCacheForTests() {
  if (!isPackagedApp()) {
    cachedStatus = null;
    cachedMachineId = null;
    knownSessionStartMs = null;
  }
}

module.exports = {
  TRIAL_HOURS,
  getMachineId,
  normalizeMachineId,
  deriveActivationKey,
  verifyActivationKey,
  evaluateLicense,
  activateLicense,
  getCachedLicenseStatus,
  isAppLocked,
  resetCacheForTests,
};

