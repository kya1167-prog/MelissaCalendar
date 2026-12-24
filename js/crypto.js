// 密码 --PBKDF2--> 包装密钥 --AES-GCM--> 数据密钥（随机）--AES-GCM--> 日记
export const ITERATIONS = 600_000;

const subtle = globalThis.crypto.subtle;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export class WrongPasswordError extends Error {
  constructor() {
    super('密码错误，或资料已损坏');
    this.name = 'WrongPasswordError';
  }
}

export function toBase64(bytes) {
  let binary = '';
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary);
}
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function passwordKey(password, salt, iterations) {
  const material = await subtle.importKey('raw', encoder.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function encrypt(key, bytes, context) {
  const iv = random(12);
  const data = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(context) }, key, bytes);
  return { iv: toBase64(iv), data: toBase64(data) };
}

async function decrypt(key, box, context) {
  try {
    return await subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(box.iv), additionalData: encoder.encode(context) },
      key, fromBase64(box.data),
    );
  } catch {
    throw new WrongPasswordError();
  }
}

export async function sealWithPassword(password, bytes, context, iterations = ITERATIONS) {
  const salt = random(16);
  const key = await passwordKey(password, salt, iterations);
  return { v: 1, iterations, salt: toBase64(salt), ...(await encrypt(key, bytes, context)) };
}

export async function openWithPassword(password, sealed, context) {
  const key = await passwordKey(password, fromBase64(sealed.salt), sealed.iterations);
  return decrypt(key, sealed, context);
}

const importDataKey = (raw) => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function createVault(password, iterations = ITERATIONS) {
  const raw = random(32);
  const keyFile = await sealWithPassword(password, raw, 'data-key', iterations);
  return { keyFile, dataKey: await importDataKey(raw) };
}

export async function openVault(password, keyFile) {
  return importDataKey(await openWithPassword(password, keyFile, 'data-key'));
}

/** 改密码：只重新包装数据密钥，日记不用重写。 */
export async function rewrapVault(oldPassword, newPassword, keyFile, iterations = ITERATIONS) {
  const raw = await openWithPassword(oldPassword, keyFile, 'data-key');
  return sealWithPassword(newPassword, raw, 'data-key', iterations);
}

/** context 绑定文件路径，防止密文被搬到别的文件。 */
export async function encryptJson(dataKey, value, context) {
  return { v: 1, ...(await encrypt(dataKey, encoder.encode(JSON.stringify(value)), context)) };
}

export async function decryptJson(dataKey, box, context) {
  return JSON.parse(decoder.decode(await decrypt(dataKey, box, context)));
}
