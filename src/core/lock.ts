/** App PIN (PBKDF2-SHA256, 200k iterations) and auto-lock timer. */
import { settings, updateSettings } from './settings';

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function hashPin(pin: string, saltHex: string): Promise<string> {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 200_000 }, base, 256);
  return hex(bits);
}

export function validPin(pin: string) {
  return /^\d{4,8}$/.test(pin);
}

export async function setPin(pin: string) {
  if (!validPin(pin)) throw new Error('PIN must be 4–8 digits');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  await updateSettings({ pinSalt: salt, pinHash: await hashPin(pin, salt) });
}

export async function clearPin() {
  await updateSettings({ pinSalt: '', pinHash: '' });
}

export async function checkPin(pin: string): Promise<boolean> {
  const s = settings();
  if (!s.pinHash) return true;
  return (await hashPin(pin, s.pinSalt)) === s.pinHash;
}

/** Calls onLock after `minutes` without input, or when the app was hidden for that long. */
export function startAutoLock(onLock: () => void): () => void {
  let last = Date.now();
  let hiddenAt = 0;
  const bump = () => { last = Date.now(); };
  const vis = () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt) { const m = settings().autoLockMinutes; if (m && settings().pinHash && Date.now() - hiddenAt >= m * 60_000) onLock(); hiddenAt = 0; }
  };
  const iv = setInterval(() => {
    const m = settings().autoLockMinutes;
    if (m && settings().pinHash && Date.now() - last >= m * 60_000) { last = Date.now(); onLock(); }
  }, 15_000);
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, bump, { passive: true });
  document.addEventListener('visibilitychange', vis);
  return () => {
    clearInterval(iv);
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.removeEventListener(ev, bump);
    document.removeEventListener('visibilitychange', vis);
  };
}
