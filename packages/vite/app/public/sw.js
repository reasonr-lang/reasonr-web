// The service worker of the built-in bundle (plan 0033, §2): it caches the
// app shell so an installed app opens without the network. Data never
// comes from the cache: the app API and the public API go to the network.
const shell = "reasonr-shell-v1";

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(shell).then((c) => c.addAll(["./", "./manifest.webmanifest", "./icon.svg"])));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== shell).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith("/ui/")) return;
  if (url.pathname.startsWith("/ui/assets/")) {
    // Built assets have content hashes: the cache is enough.
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((resp) => {
      const copy = resp.clone();
      caches.open(shell).then((c) => c.put(e.request, copy));
      return resp;
    })));
    return;
  }
  // The page: the network first, the cached shell offline.
  e.respondWith(fetch(e.request).catch(() => caches.match("./").then((hit) => hit || Response.error())));
});

// A push notification (compiler plan 0053, U4): the engine's push
// integration sends the title, the text and the place in the app it opens.
self.addEventListener("push", (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch {
    m = { body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(self.registration.showNotification(m.title || "", { body: m.body || "", data: { link: m.link || "" }, icon: "/ui/icon.svg" }));
});

// A notification clicked opens its place: in a window of the app if one
// is open, else in a new one.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const link = new URL((e.notification.data && e.notification.data.link) || "/ui/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.location.origin + "/ui/"));
    if (open) return open.navigate(link).then((c) => (c || open).focus());
    return self.clients.openWindow(link);
  }));
});
