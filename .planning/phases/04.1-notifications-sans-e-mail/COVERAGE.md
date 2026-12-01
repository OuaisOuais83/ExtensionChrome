# API Coverage — Phase 04.1 (Web Push protocol, `@block65/webcrypto-web-push` 2.0.0, browser Push API, Notifications API, Service Worker API)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.
> Surfaces touched by plans 04.1-01 to 04.1-07: the Web Push protocol towards the browser vendors' push services (RFC 8030 message delivery, RFC 8291 payload encryption, RFC 8292 VAPID), reached through the pinned library `@block65/webcrypto-web-push` 2.0.0; in the browser, the Push API (`PushManager`), the Notifications API (`Notification`, `showNotification`) and the Service Worker API, through the two scripts of 04.1-06. The MCP SDK, D1, WebCrypto and the Cron Trigger are used exactly as re-decided in the phase-4 matrix (`../04-lecture-dans-claude-sans-danger/COVERAGE.md`); this phase adds one tool (`set_reminders`) and one isolated hourly job, no new capability of those surfaces. The npm registry is used once at execution time for the legitimacy check, not by the product.

## Web Push protocol (push services of Google, Mozilla, Apple, Microsoft)

| capability | decision | reason |
|---|---|---|
| push message delivery (`POST` to the subscription endpoint, RFC 8030 §5) | INTEGRATE | |
| `TTL` header | INTEGRATE | |
| `Urgency` header | INTEGRATE | |
| `Topic` header (replacement of undelivered messages) | INTEGRATE | |
| `aes128gcm` payload encryption with padding (RFC 8291) | INTEGRATE | |
| VAPID authorization, `vapid` scheme (RFC 8292) | INTEGRATE | |
| response handling: 201, 404 and 410 (subscription gone), 413, 429, 400, 403, 5xx | INTEGRATE | |
| push message receipts (`Prefer: respond-async`, RFC 8030 §5.1, §6) | OPT-OUT | not needed — one best-effort attempt; the arrival e-mail is the safety net and the outcome is recorded from the 201 |
| deleting an undelivered push message (RFC 8030 §7) | OPT-OUT | not needed — TTL and Topic bound and coalesce undelivered notices |
| subscription sets (RFC 8030 §4) | OPT-OUT | not needed — one subscription per browser, at most 10 per user |
| retry after 429 or 5xx (`Retry-After`) | OPT-OUT | not needed — no retry by design; failure_count feeds the hourly purge and the e-mail covers the arrival |
| legacy `aesgcm` encoding and `WebPush` auth scheme | OPT-OUT | explicitly out of scope — deprecated; Apple accepts only `aes128gcm` + `vapid` (research « State of the Art ») |
| legacy vendor APIs (FCM server keys, APNs certificates, WNS secrets) | OPT-OUT | explicitly out of scope — standard Web Push only, one code path for every desktop browser |
| Declarative Web Push payload format (Safari) | OPT-OUT | not needed yet — the service worker displays the notice; revisit with NOTIF-03 (iPhone PWA, milestone 2) |

## `@block65/webcrypto-web-push` 2.0.0

| capability | decision | reason |
|---|---|---|
| payload encryption for a subscription (aes128gcm, constant 4096-octet padding) | INTEGRATE | |
| VAPID `Authorization` header builder (ES256 JWT, 12 h expiry) | INTEGRATE | |
| full request builder (`buildPushPayload`) | OPT-OUT | not needed — its default TTL of 60 s is wrong for this product (research Pitfall 8); the request is built from the two primitives with explicit headers |
| VAPID key generation helper | OPT-OUT | not needed — keys are generated once with WebCrypto by `scripts/vapid-keys.ts` (04.1-07) |

## Browser Push API (`PushManager`, `PushSubscription`)

| capability | decision | reason |
|---|---|---|
| `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` | INTEGRATE | |
| `pushManager.getSubscription()` | INTEGRATE | |
| `PushSubscription.toJSON()` (endpoint, expirationTime, keys) | INTEGRATE | |
| `PushSubscription.unsubscribe()` | INTEGRATE | |
| `pushManager.permissionState()` | OPT-OUT | not needed — `Notification.permission` gives the same three states on every target browser |
| `pushsubscriptionchange` event in the worker | OPT-OUT | not needed — the worker's policy is `default-src 'none'` (it fetches nothing and holds no session); a rotated subscription answers 404 or 410, its row is deleted and the user re-enables in one click |
| silent pushes (`userVisibleOnly: false`) | OPT-OUT | explicitly out of scope — refused by Chrome and Safari; every push shows a notice |

## Notifications API

| capability | decision | reason |
|---|---|---|
| `Notification.permission`; prompt through `subscribe()` on a click | INTEGRATE | |
| `registration.showNotification(title, { body, tag, lang, dir, data })` | INTEGRATE | |
| `notificationclick` handling with `clients.openWindow` | INTEGRATE | |
| `notification.close()` | INTEGRATE | |
| notification actions (buttons) | OPT-OUT | explicitly out of scope — an « Accepter » action would skip the web preview (RECV-02, UI-SPEC D84) |
| `icon`, `image`, `badge` | OPT-OUT | explicitly out of scope — no image asset added in this phase (UI-SPEC D84) |
| `requireInteraction`, `silent`, `renotify`, `vibrate`, `timestamp` | OPT-OUT | not needed — default system behaviour; tag per message keeps each brief clickable |
| `notificationclose` event | OPT-OUT | not needed — no tracking of dismissals |
| `Notification.requestPermission()` called separately | OPT-OUT | not needed — `subscribe()` triggers the prompt from the click gesture; kept as the research A5 fallback if Safari requires it |

## Service Worker API

| capability | decision | reason |
|---|---|---|
| `navigator.serviceWorker.register(url, { scope, updateViaCache: "none" })` | INTEGRATE | |
| `install` with `skipWaiting()` | INTEGRATE | |
| `push` event with `event.waitUntil` | INTEGRATE | |
| `registration.unregister()` on « Désactiver sur ce navigateur » | INTEGRATE | |
| `fetch` event (request interception) | OPT-OUT | explicitly out of scope — the worker must never control or intercept a page (scope `/assets/push/`, ROADMAP criterion 4) |
| `navigator.serviceWorker.ready` | OPT-OUT | not needed — never resolves for a page outside the scope (research Pitfall 6); the registration's active worker is used |
| `importScripts`, caches, background sync, periodic sync | OPT-OUT | explicitly out of scope — the worker fetches and stores nothing |
| `clients.claim()` and messaging between page and worker | OPT-OUT | not needed — the worker controls no page and receives nothing from it |
