// Service worker of the browser notifications (UI-SPEC D84, P51; decision N15).
// Registered with the scope /assets/push/, under which no page lives: it controls no reading
// page. It has no fetch listener and loads no other script. It holds no text of its own: what
// it shows is the title and the body the server wrote and encrypted for this browser, and
// when they are missing or invalid it shows nothing. A click opens the decision page of one
// message or the settings page, and nothing else; the path is checked here and never taken
// from the payload as a URL. The one other target is the "Ouvrir dans Claude" action.

const ID = /^msg_[A-Za-z0-9_-]{22}$/;
const SETTINGS = "/notifications";
const READING = "/messages/";
const MAX_TITLE = 80;
const MAX_BODY = 300;
// The "Ouvrir dans Claude" action: a fixed address and a phrase the server wrote into the
// payload (built from the product name only, never from a message). Only the phrase is taken from
// the payload, and it only ever lands after this prefix.
const CLAUDE_ACTION = "claude";
const CLAUDE_LABEL = "Ouvrir dans Claude";
const CLAUDE_NEW = "https://claude.ai/new?q=";
const MAX_ASK = 120;

function text(value, max) {
  return typeof value === "string" && value.length > 0 && value.length <= max
    ? value
    : null;
}

// What to show for a decoded payload, or null.
function notice(data) {
  if (data === null || typeof data !== "object" || data.v !== 1) {
    return null;
  }
  const title = text(data.title, MAX_TITLE);
  const body = text(data.body, MAX_BODY);
  if (title === null || body === null) {
    return null;
  }
  if (data.type === "essai") {
    return { title: title, body: body, tag: "essai", path: SETTINGS };
  }
  if (data.type === "arrivee" && typeof data.id === "string" && ID.test(data.id)) {
    return {
      title: title,
      body: body,
      tag: data.id,
      path: READING + data.id,
      ask: text(data.ask, MAX_ASK),
    };
  }
  return null;
}

function show(event) {
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    data = null;
  }
  const shown = notice(data);
  if (shown === null) {
    return Promise.resolve();
  }
  const options = {
    body: shown.body,
    tag: shown.tag,
    lang: "fr",
    dir: "ltr",
    data: { path: shown.path },
  };
  if (shown.ask !== undefined && shown.ask !== null) {
    options.actions = [{ action: CLAUDE_ACTION, title: CLAUDE_LABEL }];
    options.data.ask = shown.ask;
  }
  return self.registration.showNotification(shown.title, options);
}

// The only two targets a click may open.
function target(path) {
  if (path === SETTINGS) {
    return path;
  }
  if (
    typeof path === "string" &&
    path.startsWith(READING) &&
    ID.test(path.slice(READING.length))
  ) {
    return path;
  }
  return null;
}

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("push", function (event) {
  event.waitUntil(show(event));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  const data = event.notification.data;
  const known = data !== null && typeof data === "object";
  if (event.action === CLAUDE_ACTION) {
    const ask = known ? text(data.ask, MAX_ASK) : null;
    if (ask !== null) {
      event.waitUntil(self.clients.openWindow(CLAUDE_NEW + encodeURIComponent(ask)));
    }
    return;
  }
  const path = target(known ? data.path : null);
  if (path === null) {
    return;
  }
  event.waitUntil(self.clients.openWindow(new URL(path, self.location.origin).href));
});
