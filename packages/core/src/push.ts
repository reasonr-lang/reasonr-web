// The device's push token (compiler plan 0053, U4): the browser's Web
// Push subscription with the engine's key (the manifest's pushKey), else,
// in test mode, a token the device keeps.

/** pushSubscription subscribes the browser with a VAPID public key: its subscription as JSON; null — no push here. */
export async function pushSubscription(key: string): Promise<string | null> {
  if (!key || typeof navigator === "undefined" || !("serviceWorker" in navigator) || typeof PushManager === "undefined") return null;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return null;
  const old = await reg.pushManager.getSubscription();
  const sub = old ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64url(key) }));
  return JSON.stringify(sub);
}

function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

const deviceKey = "reasonr.device";

/** deviceToken is a token the device keeps across visits: test mode's stand-in for a push subscription. */
export function deviceToken(): string {
  try {
    const kept = globalThis.localStorage?.getItem(deviceKey);
    if (kept) return kept;
  } catch {
    // storage is unavailable
  }
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const token = "device-" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  try {
    globalThis.localStorage?.setItem(deviceKey, token);
  } catch {
    // storage is unavailable
  }
  return token;
}
