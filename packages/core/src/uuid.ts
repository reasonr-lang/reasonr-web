// A random identifier (UUID v4). crypto.randomUUID exists only in a secure
// context (HTTPS or localhost); a page opened by a LAN address over HTTP
// builds one from crypto.getRandomValues, which works everywhere.
// React Native has no Web Crypto: the mobile runtime gives it (expo-crypto),
// and without it Math.random serves the identifiers of forms.
export function randomUUID(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
