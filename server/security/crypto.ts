import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const ALGORITHM = 'aes-256-gcm';

// Keep key strictly in server memory (or from env if supplied). Never logged or exposed.
const runtimeFallbackKey = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const envKey = process.env.MAILDESK_ENCRYPTION_KEY;
  if (envKey && envKey.trim().length > 0) {
    return crypto.createHash('sha256').update(envKey.trim()).digest();
  }
  return runtimeFallbackKey;
}

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecret(payload: EncryptedPayload): string {
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(payload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrLoopbackIP(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    return isPrivateOrLoopbackIPv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrLoopbackIPv4(mapped);
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function assertSafeImapHost(host: string, port: number): Promise<void> {
  const trimmed = host.trim().toLowerCase();
  if (!trimmed || trimmed.length > 253) {
    throw new Error('El servidor IMAP no es válido.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('El puerto IMAP debe estar entre 1 y 65535.');
  }
  if (
    trimmed === 'localhost' ||
    trimmed.endsWith('.local') ||
    trimmed.endsWith('.internal') ||
    trimmed.includes('://') ||
    trimmed.includes('/') ||
    trimmed.includes(' ')
  ) {
    throw new Error('La dirección del servidor IMAP no está permitida.');
  }

  if (net.isIP(trimmed)) {
    if (isPrivateOrLoopbackIP(trimmed)) {
      throw new Error('No se permiten direcciones IP locales o privadas como servidor IMAP.');
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(trimmed, { all: true });
  } catch {
    throw new Error(`No se pudo resolver el servidor IMAP "${host}". Verifica el nombre de host.`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No se encontraron registros DNS para "${host}".`);
  }

  for (const record of records) {
    if (isPrivateOrLoopbackIP(record.address)) {
      throw new Error('El servidor IMAP apunta a una dirección de red privada no permitida.');
    }
  }
}

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

export function sanitizePathSegment(input: string, fallback = 'elemento'): string {
  const cleaned = input
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '');

  const base = cleaned.length > 0 ? cleaned.slice(0, 96) : fallback;
  if (WINDOWS_RESERVED_NAMES.has(base.toUpperCase())) {
    return `_${base}`;
  }
  if (base === '.' || base === '..') {
    return fallback;
  }
  return base;
}

export function resolveConfinedPath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const safeSegments = segments.map((s) => sanitizePathSegment(s));
  const target = path.resolve(resolvedBase, ...safeSegments);
  if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Ruta fuera del directorio permitido.');
  }
  return target;
}

export function resolveConfinedRelativePath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const target = path.resolve(resolvedBase, normalized);
  if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Ruta relativa fuera del directorio permitido.');
  }
  return target;
}
