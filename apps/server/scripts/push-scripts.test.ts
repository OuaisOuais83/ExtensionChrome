// Driven tests of the two browser scripts of phase 04.1 (plan 04.1-06, UI-SPEC D80, D81, D84, P45,
// P47, P51, decisions N15 and N16): the service worker public/assets/push/sw.js and the opt-in
// script public/assets/push/activer.js. workerd forbids code generation from strings, so these run
// in Node: each case builds a fresh node:vm context holding fake browser globals, runs the real
// file text in it, drives the events and reads what the script did. The literal rules (no
// user-visible string, no text or HTML sink) are checked on the source text itself.
//
// Run by Node 22 type stripping: node --test scripts/push-scripts.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createContext, runInContext } from "node:vm";

const PUSH_DIR = path.join(
  import.meta.dirname,
  "..",
  "public",
  "assets",
  "push",
);
const SW = readFileSync(path.join(PUSH_DIR, "sw.js"), "utf8");
const ACTIVER = readFileSync(path.join(PUSH_DIR, "activer.js"), "utf8");

// Objects built inside a vm context have the prototypes of that context: compare plain copies.
function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value ?? null));
}

// Lets every promise chain of the script run to its end.
async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

const ORIGIN = "https://app.example.test";
const ID = `msg_${"A1b2C3d4E5f6G7h8I9j0K-".slice(0, 22)}`;

// ---------------------------------------------------------------------------------------------
// sw.js
// ---------------------------------------------------------------------------------------------

type Handler = (event: Record<string, unknown>) => unknown;

interface Worker {
  listeners: Map<string, Handler[]>;
  shown: Array<{ title: string; options: unknown }>;
  opened: string[];
  skipped: () => number;
}

function loadWorker(): Worker {
  const listeners = new Map<string, Handler[]>();
  const shown: Array<{ title: string; options: unknown }> = [];
  const opened: string[] = [];
  let skipped = 0;
  const self = {
    addEventListener(type: string, handler: Handler) {
      listeners.set(type, [...(listeners.get(type) ?? []), handler]);
    },
    skipWaiting() {
      skipped += 1;
      return Promise.resolve();
    },
    registration: {
      showNotification(title: string, options: unknown) {
        shown.push({ title, options: plain(options) });
        return Promise.resolve();
      },
    },
    clients: {
      openWindow(url: string) {
        opened.push(url);
        return Promise.resolve(null);
      },
    },
    location: { origin: ORIGIN },
  };
  runInContext(SW, createContext({ self, URL }));
  return { listeners, shown, opened, skipped: () => skipped };
}

async function dispatch(
  worker: Worker,
  type: string,
  event: Record<string, unknown>,
): Promise<{ waited: number }> {
  const waits: Promise<unknown>[] = [];
  const full = {
    ...event,
    waitUntil(promise: Promise<unknown>) {
      waits.push(Promise.resolve(promise));
    },
  };
  for (const handler of worker.listeners.get(type) ?? []) {
    handler(full);
  }
  await Promise.all(waits);
  return { waited: waits.length };
}

function pushData(payload: unknown): Record<string, unknown> {
  return { data: { json: () => payload } };
}

const ARRIVAL = {
  v: 1,
  type: "arrivee",
  id: ID,
  title: "Titre",
  body: "Corps du texte",
};
const ASK = "Lis mes messages HopBrief.";
const CLAUDE_URL = `https://claude.ai/new?q=${encodeURIComponent(ASK)}`;
const TEST_NOTICE = { v: 1, type: "essai", title: "Essai", body: "Corps" };

describe("sw.js: push", () => {
  it("shows an arrival with the payload title and body, the id as tag and the decision page as target", async () => {
    const worker = loadWorker();
    const { waited } = await dispatch(worker, "push", pushData(ARRIVAL));
    assert.equal(waited, 1);
    assert.equal(worker.shown.length, 1);
    assert.equal(worker.shown[0]?.title, "Titre");
    assert.deepEqual(worker.shown[0]?.options, {
      body: "Corps du texte",
      tag: ID,
      lang: "fr",
      dir: "ltr",
      data: { path: `/messages/${ID}` },
    });
  });

  it("adds the Ouvrir dans Claude action only when the payload carries a valid phrase", async () => {
    const worker = loadWorker();
    await dispatch(worker, "push", pushData({ ...ARRIVAL, ask: ASK }));
    assert.deepEqual(worker.shown[0]?.options, {
      body: "Corps du texte",
      tag: ID,
      lang: "fr",
      dir: "ltr",
      actions: [{ action: "claude", title: "Ouvrir dans Claude" }],
      data: { path: `/messages/${ID}`, ask: ASK },
    });
    for (const ask of ["", "x".repeat(121), 5, null, ["a"], { a: 1 }]) {
      const other = loadWorker();
      await dispatch(other, "push", pushData({ ...ARRIVAL, ask }));
      assert.equal(other.shown.length, 1);
      assert.deepEqual(plain(other.shown[0]?.options), {
        body: "Corps du texte",
        tag: ID,
        lang: "fr",
        dir: "ltr",
        data: { path: `/messages/${ID}` },
      });
    }
    // The test notice never carries the action, whatever the payload says.
    const test = loadWorker();
    await dispatch(test, "push", pushData({ ...TEST_NOTICE, ask: ASK }));
    assert.deepEqual(plain(test.shown[0]?.options), {
      body: "Corps",
      tag: "essai",
      lang: "fr",
      dir: "ltr",
      data: { path: "/notifications" },
    });
  });

  it("shows the test notice with the tag essai and the settings page as target, ignoring any id", async () => {
    const worker = loadWorker();
    await dispatch(worker, "push", pushData(TEST_NOTICE));
    await dispatch(worker, "push", pushData({ ...TEST_NOTICE, id: ID }));
    assert.equal(worker.shown.length, 2);
    for (const shown of worker.shown) {
      assert.deepEqual(shown.options, {
        body: "Corps",
        tag: "essai",
        lang: "fr",
        dir: "ltr",
        data: { path: "/notifications" },
      });
    }
  });

  it("accepts the length caps exactly and nothing above", async () => {
    const worker = loadWorker();
    await dispatch(
      worker,
      "push",
      pushData({ ...ARRIVAL, title: "t".repeat(80), body: "b".repeat(300) }),
    );
    assert.equal(worker.shown.length, 1);
    await dispatch(
      worker,
      "push",
      pushData({ ...ARRIVAL, title: "t".repeat(81) }),
    );
    await dispatch(
      worker,
      "push",
      pushData({ ...ARRIVAL, body: "b".repeat(301) }),
    );
    assert.equal(worker.shown.length, 1);
  });

  it("shows nothing for a missing, undecodable or invalid payload", async () => {
    const worker = loadWorker();
    const invalid: Array<Record<string, unknown>> = [
      { data: null },
      {},
      {
        data: {
          json() {
            throw new SyntaxError("not json");
          },
        },
      },
      pushData(null),
      pushData("text"),
      pushData(5),
      pushData([ARRIVAL]),
      pushData({ ...ARRIVAL, v: 2 }),
      pushData({ ...ARRIVAL, v: "1" }),
      pushData({ ...ARRIVAL, v: undefined }),
      pushData({ ...ARRIVAL, type: "autre" }),
      pushData({ ...ARRIVAL, type: undefined }),
      pushData({ ...ARRIVAL, title: undefined }),
      pushData({ ...ARRIVAL, title: "" }),
      pushData({ ...ARRIVAL, title: 7 }),
      pushData({ ...ARRIVAL, body: undefined }),
      pushData({ ...ARRIVAL, body: "" }),
      pushData({ ...ARRIVAL, body: ["x"] }),
      pushData({ ...ARRIVAL, id: undefined }),
      pushData({ ...ARRIVAL, id: "msg_short" }),
      pushData({ ...ARRIVAL, id: `${ID}x` }),
      pushData({ ...ARRIVAL, id: "../../etc/passwd" }),
      pushData({ ...ARRIVAL, id: `/messages/${ID}` }),
      pushData({ ...ARRIVAL, id: 12 }),
    ];
    for (const event of invalid) {
      const { waited } = await dispatch(worker, "push", event);
      assert.equal(waited, 1, "the push work is always handed to waitUntil");
    }
    assert.deepEqual(worker.shown, []);
  });
});

describe("sw.js: notificationclick", () => {
  async function click(worker: Worker, data: unknown, action?: string) {
    let closed = 0;
    await dispatch(worker, "notificationclick", {
      ...(action === undefined ? {} : { action }),
      notification: {
        close() {
          closed += 1;
        },
        data,
      },
    });
    return closed;
  }

  it("closes the notification and opens exactly the decision page or the settings page", async () => {
    const worker = loadWorker();
    assert.equal(await click(worker, { path: `/messages/${ID}` }), 1);
    assert.equal(await click(worker, { path: "/notifications" }), 1);
    assert.deepEqual(worker.opened, [
      `${ORIGIN}/messages/${ID}`,
      `${ORIGIN}/notifications`,
    ]);
  });

  it("opens claude.ai with the fixed phrase on the claude action, and the decision page on a plain click", async () => {
    const worker = loadWorker();
    const data = { path: `/messages/${ID}`, ask: ASK };
    assert.equal(await click(worker, data, "claude"), 1);
    assert.equal(await click(worker, data, ""), 1);
    assert.equal(await click(worker, data), 1);
    assert.deepEqual(worker.opened, [
      CLAUDE_URL,
      `${ORIGIN}/messages/${ID}`,
      `${ORIGIN}/messages/${ID}`,
    ]);
  });

  it("opens nothing on the claude action without a valid phrase, and ignores other action names", async () => {
    const worker = loadWorker();
    for (const data of [
      { path: `/messages/${ID}` },
      { path: `/messages/${ID}`, ask: "" },
      { path: `/messages/${ID}`, ask: "x".repeat(121) },
      { path: `/messages/${ID}`, ask: 5 },
      null,
    ]) {
      assert.equal(await click(worker, data, "claude"), 1);
    }
    assert.deepEqual(worker.opened, []);
    await click(worker, { path: `/messages/${ID}`, ask: ASK }, "autre");
    assert.deepEqual(worker.opened, [`${ORIGIN}/messages/${ID}`]);
  });

  it("opens nothing for any other path, an absolute URL, a traversal or a missing path", async () => {
    const worker = loadWorker();
    const hostile: unknown[] = [
      { path: "https://evil.test/" },
      { path: "//evil.test" },
      { path: "//evil.test/messages/x" },
      { path: "/messages/../x" },
      { path: "/messages/" },
      { path: "/messages" },
      { path: `/messages/${ID}/extra` },
      { path: `/messages/${ID}?next=https://evil.test` },
      { path: `/messages/msg_short` },
      { path: "/notifications/x" },
      { path: "/notifications?x=1" },
      { path: "javascript:alert(1)" },
      { path: 5 },
      { path: null },
      { path: ["/notifications"] },
      {},
      null,
      undefined,
      "/notifications",
    ];
    for (const data of hostile) {
      assert.equal(await click(worker, data), 1);
    }
    assert.deepEqual(worker.opened, []);
  });
});

describe("sw.js: listeners", () => {
  it("registers exactly install, push and notificationclick, and install skips waiting", async () => {
    const worker = loadWorker();
    assert.deepEqual([...worker.listeners.keys()].sort(), [
      "install",
      "notificationclick",
      "push",
    ]);
    for (const handlers of worker.listeners.values()) {
      assert.equal(handlers.length, 1);
    }
    await dispatch(worker, "install", {});
    assert.equal(worker.skipped(), 1);
  });
});

// ---------------------------------------------------------------------------------------------
// activer.js
// ---------------------------------------------------------------------------------------------

const ETATS = [
  "sans-script",
  "actif",
  "non-pris-en-charge",
  "a-activer",
  "en-cours",
  "bloque",
  "echec-navigateur",
  "echec-service",
  "echec-session",
  "echec-limite",
  "echec-autre",
] as const;

const ECHECS = ETATS.filter((etat) => etat.startsWith("echec-"));

const KEY_BYTES = Uint8Array.from(
  { length: 65 },
  (_, index) => (index * 7 + 4) % 256,
);
const KEY = Buffer.from(KEY_BYTES).toString("base64url");

interface Block {
  dataset: { etat: string };
  hidden: boolean;
}

interface Options {
  serviceWorker?: boolean;
  pushManager?: boolean;
  notification?: boolean;
  permission?: "default" | "granted" | "denied";
  abonne?: "oui" | "non";
  // Overrides the key of data-cle.
  key?: string;
  // What getSubscription() resolves: a subscription or null.
  existing?: boolean;
  subscribeFails?: boolean;
  registerFails?: boolean;
  // The registration has no active worker yet; activate() makes it active.
  inactive?: boolean;
  // A status, "reject" (network error) or "pending" (held until releaseFetch).
  fetch?: number | "reject" | "pending";
}

interface Harness {
  blocks: Map<string, Block>;
  calls: string[];
  registers: unknown[];
  subscribeArgs: Array<Record<string, unknown>>;
  fetches: unknown[];
  assigns: string[];
  button: {
    attrs: Map<string, string>;
    focused: () => number;
  };
  submits: () => number;
  click(): Promise<void>;
  submitDisable(): Promise<{ prevented: number }>;
  submitTest(): { handlers: number };
  visible(): string[];
  releaseFetch(status: number | "reject"): Promise<void>;
  fireTimers(): Promise<void>;
  activate(): Promise<void>;
}

async function load(options: Options = {}): Promise<Harness> {
  const {
    serviceWorker = true,
    pushManager = true,
    notification = true,
    permission = "default",
    abonne = "non",
  } = options;
  const calls: string[] = [];
  const registers: unknown[] = [];
  const subscribeArgs: Array<Record<string, unknown>> = [];
  const fetches: unknown[] = [];
  const assigns: string[] = [];
  const timers: Array<() => void> = [];
  let heldFetch: ((status: number | "reject") => void) | null = null;

  const blocks = new Map<string, Block>();
  for (const etat of ETATS) {
    blocks.set(etat, {
      dataset: { etat },
      hidden: !(
        (etat === "sans-script" && abonne === "non") ||
        (etat === "actif" && abonne === "oui")
      ),
    });
  }

  const handlersOf = () => new Map<string, Array<(event: unknown) => void>>();
  const buttonHandlers = handlersOf();
  const buttonAttrs = new Map<string, string>();
  let focused = 0;
  const button = {
    dataset: { action: "activer" },
    addEventListener(type: string, handler: (event: unknown) => void) {
      buttonHandlers.set(type, [...(buttonHandlers.get(type) ?? []), handler]);
    },
    setAttribute(name: string, value: string) {
      buttonAttrs.set(name, value);
    },
    removeAttribute(name: string) {
      buttonAttrs.delete(name);
    },
    focus() {
      focused += 1;
    },
  };
  const otherButton = () => ({
    dataset: {},
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    focus() {},
  });

  let submitted = 0;
  const makeForm = (action: string) => {
    const handlers = handlersOf();
    return {
      handlers,
      getAttribute: (name: string) => (name === "action" ? action : null),
      addEventListener(type: string, handler: (event: unknown) => void) {
        handlers.set(type, [...(handlers.get(type) ?? []), handler]);
      },
      submit() {
        calls.push(`submit:${action}`);
        submitted += 1;
      },
    };
  };
  const testForm = makeForm("/notifications/essai");
  const disableForm = makeForm("/notifications/desabonnement");

  const region = {
    dataset: { cle: options.key ?? KEY, abonne },
    children: [...blocks.values()],
    getElementsByTagName(tag: string) {
      if (tag === "button") {
        return [otherButton(), button, otherButton()];
      }
      if (tag === "form") {
        return [testForm, disableForm];
      }
      return [];
    },
  };

  const subscription = {
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      expirationTime: null,
      keys: { p256dh: "pp", auth: "aa" },
    }),
    unsubscribe() {
      calls.push("unsubscribe");
      return Promise.resolve(true);
    },
  };
  let stored: typeof subscription | null = options.existing
    ? subscription
    : null;

  const stateListeners: Array<() => void> = [];
  const installing = {
    state: "installing",
    addEventListener(_type: string, handler: () => void) {
      stateListeners.push(handler);
    },
  };
  const registration: Record<string, unknown> = {
    active: options.inactive ? null : { state: "activated" },
    installing: options.inactive ? installing : null,
    waiting: null,
    pushManager: {
      subscribe(argument: Record<string, unknown>) {
        calls.push("subscribe");
        subscribeArgs.push(argument);
        if (options.subscribeFails) {
          return Promise.reject(new Error("refused"));
        }
        stored = subscription;
        return Promise.resolve(subscription);
      },
      getSubscription() {
        calls.push("getSubscription");
        return Promise.resolve(stored);
      },
    },
    unregister() {
      calls.push("unregister");
      return Promise.resolve(true);
    },
  };

  const globals: Record<string, unknown> = {
    document: {
      getElementById: (id: string) => (id === "notifications" ? region : null),
    },
    navigator: serviceWorker
      ? {
          serviceWorker: {
            register(url: string, registerOptions: unknown) {
              calls.push("register");
              registers.push(plain({ url, options: registerOptions }));
              return options.registerFails
                ? Promise.reject(new Error("blocked"))
                : Promise.resolve(registration);
            },
          },
        }
      : {},
    location: {
      assign(url: string) {
        assigns.push(url);
      },
    },
    fetch(url: string, init: Record<string, unknown>) {
      calls.push("fetch");
      fetches.push(plain({ url, init: { ...init, signal: undefined } }));
      if (options.fetch === "reject") {
        return Promise.reject(new TypeError("network"));
      }
      if (options.fetch === "pending") {
        return new Promise((resolve, reject) => {
          heldFetch = (status) =>
            status === "reject"
              ? reject(new TypeError("network"))
              : resolve({ status });
          const signal = init.signal as AbortSignal | undefined;
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      return Promise.resolve({ status: options.fetch ?? 204 });
    },
    AbortController,
    setTimeout(callback: () => void) {
      timers.push(callback);
      return timers.length;
    },
    clearTimeout() {},
  };
  if (notification) {
    globals.Notification = {
      permission,
      requestPermission() {
        calls.push("requestPermission");
        return Promise.resolve(permission);
      },
    };
  }
  if (pushManager) {
    globals.PushManager = function PushManager() {};
  }

  runInContext(ACTIVER, createContext(globals));
  await settle();

  const visible = () =>
    [...blocks.values()]
      .filter((block) => !block.hidden)
      .map((block) => block.dataset.etat)
      .sort();

  return {
    blocks,
    calls,
    registers,
    subscribeArgs,
    fetches,
    assigns,
    button: { attrs: buttonAttrs, focused: () => focused },
    submits: () => submitted,
    async click() {
      for (const handler of buttonHandlers.get("click") ?? []) {
        handler({ preventDefault() {} });
      }
      await settle();
    },
    async submitDisable() {
      let prevented = 0;
      for (const handler of disableForm.handlers.get("submit") ?? []) {
        handler({
          preventDefault() {
            prevented += 1;
          },
        });
      }
      await settle();
      return { prevented };
    },
    submitTest() {
      return { handlers: testForm.handlers.get("submit")?.length ?? 0 };
    },
    visible,
    async releaseFetch(status) {
      heldFetch?.(status);
      await settle();
    },
    async fireTimers() {
      for (const callback of timers) {
        callback();
      }
      await settle();
    },
    async activate() {
      installing.state = "activated";
      registration.active = installing;
      for (const handler of stateListeners) {
        handler();
      }
      await settle();
    },
  };
}

describe("activer.js: the initial state", () => {
  it("shows only non-pris-en-charge when a browser feature is missing, and registers nothing", async () => {
    for (const missing of ["serviceWorker", "pushManager", "notification"]) {
      const h = await load({ [missing]: false });
      assert.deepEqual(h.visible(), ["non-pris-en-charge"], missing);
      assert.equal(h.blocks.get("sans-script")?.hidden, true, missing);
      assert.deepEqual(h.registers, [], missing);
      assert.equal(h.calls.includes("register"), false, missing);
    }
  });

  it("hides the no-script line and shows a-activer for a browser that was never asked", async () => {
    const h = await load({ permission: "default", abonne: "non" });
    assert.deepEqual(h.visible(), ["a-activer"]);
  });

  it("shows bloque when the permission is denied, also when the server knows a subscription", async () => {
    assert.deepEqual(
      (await load({ permission: "denied", abonne: "non" })).visible(),
      ["bloque"],
    );
    assert.deepEqual(
      (
        await load({ permission: "denied", abonne: "oui", existing: true })
      ).visible(),
      ["bloque"],
    );
  });

  it("shows a-activer when the permission is default, even when the server knows a subscription", async () => {
    const h = await load({ permission: "default", abonne: "oui" });
    assert.deepEqual(h.visible(), ["a-activer"]);
  });

  it("shows actif only when the server, the permission and the browser all agree", async () => {
    const agree = await load({
      permission: "granted",
      abonne: "oui",
      existing: true,
    });
    assert.deepEqual(agree.visible(), ["actif"]);
    const noSubscription = await load({
      permission: "granted",
      abonne: "oui",
      existing: false,
    });
    assert.deepEqual(noSubscription.visible(), ["a-activer"]);
    const unknownToServer = await load({
      permission: "granted",
      abonne: "non",
      existing: true,
    });
    assert.deepEqual(unknownToServer.visible(), ["a-activer"]);
    const none = await load({
      permission: "granted",
      abonne: "non",
      existing: false,
    });
    assert.deepEqual(none.visible(), ["a-activer"]);
  });

  it("registers the worker at load with its scope and updateViaCache none, and asks for nothing before a click", async () => {
    const h = await load({ permission: "default" });
    assert.deepEqual(h.registers, [
      {
        url: "/assets/push/sw.js",
        options: { scope: "/assets/push/", updateViaCache: "none" },
      },
    ]);
    assert.equal(h.calls.includes("requestPermission"), false);
    assert.equal(h.calls.includes("subscribe"), false);
    assert.equal(h.calls.includes("fetch"), false);
  });

  it("waits for the worker to be active before reading the subscription", async () => {
    const h = await load({
      permission: "granted",
      abonne: "oui",
      existing: false,
      inactive: true,
    });
    assert.equal(h.calls.includes("getSubscription"), false);
    assert.deepEqual(
      h.visible(),
      ["actif"],
      "the server block stays meanwhile",
    );
    await h.activate();
    assert.equal(h.calls.includes("getSubscription"), true);
    assert.deepEqual(h.visible(), ["a-activer"]);
  });

  it("falls back to a-activer when the registration fails on a granted browser", async () => {
    const h = await load({
      permission: "granted",
      abonne: "oui",
      registerFails: true,
    });
    assert.deepEqual(h.visible(), ["a-activer"]);
  });
});

describe("activer.js: the click", () => {
  it("subscribes before any request, posts the subscription, then navigates on 204", async () => {
    const h = await load({ permission: "default", fetch: 204 });
    await h.click();
    assert.deepEqual(
      h.calls.filter((call) => call === "subscribe" || call === "fetch"),
      ["subscribe", "fetch"],
    );
    assert.equal(h.calls.includes("requestPermission"), false);
    const argument = h.subscribeArgs[0] ?? {};
    assert.equal(argument.userVisibleOnly, true);
    assert.deepEqual(
      Array.from(argument.applicationServerKey as Uint8Array),
      Array.from(KEY_BYTES),
    );
    assert.deepEqual(h.fetches, [
      {
        url: "/notifications/abonnements",
        init: {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: "https://fcm.googleapis.com/fcm/send/abc",
            expirationTime: null,
            keys: { p256dh: "pp", auth: "aa" },
          }),
        },
      },
    ]);
    assert.deepEqual(h.assigns, ["/notifications?msg=activees"]);
  });

  it("shows en-cours and marks the button busy while the request is pending", async () => {
    const h = await load({ permission: "default", fetch: "pending" });
    await h.click();
    assert.deepEqual(h.visible(), ["a-activer", "en-cours"]);
    assert.equal(h.button.attrs.get("aria-busy"), "true");
    assert.deepEqual(h.assigns, []);
    await h.releaseFetch(204);
    assert.deepEqual(h.assigns, ["/notifications?msg=activees"]);
  });

  const failures: Array<[string, Options, string]> = [
    ["a subscribe() rejection", { subscribeFails: true }, "echec-navigateur"],
    ["a 422", { fetch: 422 }, "echec-service"],
    ["a 401", { fetch: 401 }, "echec-session"],
    ["a 429", { fetch: 429 }, "echec-limite"],
    ["a 500", { fetch: 500 }, "echec-autre"],
    ["a 403", { fetch: 403 }, "echec-autre"],
    ["a 400", { fetch: 400 }, "echec-autre"],
    ["a 415", { fetch: 415 }, "echec-autre"],
    ["a 200", { fetch: 200 }, "echec-autre"],
    ["a network error", { fetch: "reject" }, "echec-autre"],
  ];
  for (const [name, options, block] of failures) {
    it(`maps ${name} to ${block}, keeps the retry button and shows exactly one failure`, async () => {
      const h = await load({ permission: "default", ...options });
      await h.click();
      assert.deepEqual(h.visible(), ["a-activer", block].sort());
      assert.equal(h.button.attrs.has("aria-busy"), false);
      assert.ok(h.button.focused() >= 1, "focus stays on the button");
      assert.deepEqual(h.assigns, []);
      assert.equal(
        h.calls.includes("fetch"),
        !options.subscribeFails,
        "no request leaves when subscribe() fails",
      );
    });
  }

  it("treats a request that never answers as echec-autre once the timeout fires", async () => {
    const h = await load({ permission: "default", fetch: "pending" });
    await h.click();
    assert.deepEqual(h.visible(), ["a-activer", "en-cours"]);
    await h.fireTimers();
    assert.deepEqual(h.visible(), ["a-activer", "echec-autre"]);
    assert.equal(h.button.attrs.has("aria-busy"), false);
  });

  it("hides the previous failure first when the button is clicked again", async () => {
    const h = await load({ permission: "default", fetch: "pending" });
    await h.click();
    await h.releaseFetch(422);
    assert.deepEqual(h.visible(), ["a-activer", "echec-service"]);
    await h.click();
    assert.deepEqual(h.visible(), ["a-activer", "en-cours"]);
    await h.releaseFetch(401);
    assert.deepEqual(h.visible(), ["a-activer", "echec-session"]);
    for (const etat of ECHECS) {
      assert.equal(h.blocks.get(etat)?.hidden, etat !== "echec-session", etat);
    }
  });

  it("waits for the worker to be active, then subscribes", async () => {
    const h = await load({ permission: "default", inactive: true });
    await h.click();
    assert.equal(h.calls.includes("subscribe"), false);
    await h.activate();
    assert.equal(h.calls.includes("subscribe"), true);
    assert.deepEqual(h.assigns, ["/notifications?msg=activees"]);
  });

  it("ignores a second click while the first is running", async () => {
    const h = await load({ permission: "default", fetch: "pending" });
    await h.click();
    await h.click();
    assert.equal(h.calls.filter((call) => call === "subscribe").length, 1);
  });

  it("sends nothing and shows echec-navigateur when data-cle is not base64url", async () => {
    const h = await load({ permission: "default", key: "not*a*key" });
    await h.click();
    assert.deepEqual(h.visible(), ["a-activer", "echec-navigateur"]);
    assert.equal(h.calls.includes("subscribe"), false);
    assert.equal(h.calls.includes("fetch"), false);
  });
});

describe("activer.js: switching off on this browser", () => {
  it("unsubscribes and unregisters before the form is submitted", async () => {
    const h = await load({
      permission: "granted",
      abonne: "oui",
      existing: true,
    });
    const { prevented } = await h.submitDisable();
    assert.equal(prevented, 1);
    const tail = h.calls.slice(h.calls.indexOf("unsubscribe"));
    assert.deepEqual(tail, [
      "unsubscribe",
      "unregister",
      "submit:/notifications/desabonnement",
    ]);
    assert.equal(h.submits(), 1);
  });

  it("still submits the form when the browser has no subscription", async () => {
    const h = await load({
      permission: "granted",
      abonne: "oui",
      existing: false,
    });
    await h.submitDisable();
    assert.equal(h.submits(), 1);
  });

  it("intercepts only the form of /notifications/desabonnement", async () => {
    const h = await load({
      permission: "granted",
      abonne: "oui",
      existing: true,
    });
    assert.equal(h.submitTest().handlers, 0);
  });
});

// ---------------------------------------------------------------------------------------------
// Literal rules (UI-SPEC D81, Post-build review gate item 2)
// ---------------------------------------------------------------------------------------------

// Every quoted string and template literal of a script, comments and regular expression literals
// skipped. Small on purpose: it reads the two files of this plan, nothing else.
function literals(source: string): string[] {
  const found: string[] = [];
  let at = 0;
  let last = "";
  while (at < source.length) {
    const ch = source[at] ?? "";
    const next = source[at + 1] ?? "";
    if (ch === "/" && next === "/") {
      while (at < source.length && source[at] !== "\n") {
        at += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", at + 2);
      at = end < 0 ? source.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      let value = "";
      let cursor = at + 1;
      while (cursor < source.length && source[cursor] !== ch) {
        if (source[cursor] === "\\") {
          value += source[cursor] ?? "";
          cursor += 1;
        }
        value += source[cursor] ?? "";
        cursor += 1;
      }
      found.push(value);
      at = cursor + 1;
      last = ch;
      continue;
    }
    if (ch === "/" && (last === "" || "(,=:[!&|?{};".includes(last))) {
      let cursor = at + 1;
      let inClass = false;
      while (cursor < source.length) {
        const c = source[cursor];
        if (c === "\\") {
          cursor += 2;
          continue;
        }
        if (c === "[") {
          inClass = true;
        } else if (c === "]") {
          inClass = false;
        } else if (c === "/" && !inClass) {
          break;
        }
        cursor += 1;
      }
      at = cursor + 1;
      while (/[a-z]/.test(source[at] ?? "")) {
        at += 1;
      }
      last = "/";
      continue;
    }
    if (!/\s/.test(ch)) {
      last = ch;
    }
    at += 1;
  }
  return found;
}

const LITERAL_SHAPE = /^[A-Za-z0-9_./:#?=-]*$/;

// The two literals of the « Ouvrir dans Claude » action, allowed in sw.js on purpose (owner
// decision 2026-12-01): the fixed address prefix of claude.ai and the label of the action. The
// phrase itself is never in the worker: the server writes it into the payload.
const SW_CLAUDE_URL = "https://claude.ai/new?q=";
const SW_CLAUDE_LABEL = "Ouvrir dans Claude";
function allowedInSw(name: string, value: string): boolean {
  return (
    name === "sw.js" && (value === SW_CLAUDE_URL || value === SW_CLAUDE_LABEL)
  );
}

const FILES = [
  ["sw.js", SW],
  ["activer.js", ACTIVER],
] as const;

describe("literal rules", () => {
  it("reads strings, skipping comments and regular expressions", () => {
    const sample = [
      '// "in a comment"',
      "/* 'in a block' */",
      'const a = "one";',
      "const b = 'two';",
      'const c = /^x"y$/.test(a);',
      "const d = a / 2;",
      'const e = "q\\"r";',
    ].join("\n");
    assert.deepEqual(literals(sample), ["one", "two", 'q\\"r']);
  });

  for (const [name, source] of FILES) {
    it(`${name}: every string literal is an identifier, a path or an event name`, () => {
      const bad = literals(source).filter(
        (value) => !LITERAL_SHAPE.test(value) && !allowedInSw(name, value),
      );
      assert.deepEqual(bad, []);
    });

    it(`${name}: no URL, no text sink, no code generation, ASCII only`, () => {
      for (const value of literals(source)) {
        assert.equal(
          /^(https?:)?\/\//.test(value) && !allowedInSw(name, value),
          false,
          value,
        );
      }
      const forbidden: Array<[string, RegExp]> = [
        ["innerHTML", /innerHTML/],
        ["outerHTML", /outerHTML/],
        ["insertAdjacentHTML", /insertAdjacentHTML/],
        ["textContent", /textContent/],
        ["innerText", /innerText/],
        ["document.write", /document\s*\.\s*write/],
        ["eval", /\beval\b/],
        ["Function(", /\bFunction\s*\(/],
        ["importScripts", /importScripts/],
        ["setTimeout with a string", /setTimeout\s*\(\s*["'`]/],
        ["XMLHttpRequest", /XMLHttpRequest/],
        ["import()", /\bimport\s*\(/],
      ];
      for (const [label, pattern] of forbidden) {
        assert.equal(pattern.test(source), false, `${name} holds ${label}`);
      }
      for (const ch of source) {
        assert.ok(
          ch.charCodeAt(0) < 128,
          `${name} holds a non-ASCII character`,
        );
      }
    });
  }

  it("activer.js: finds elements by id, tag or data attribute, never by class", () => {
    for (const forbidden of [
      /querySelector/,
      /getElementsByClassName/,
      /classList/,
      /className/,
    ]) {
      assert.equal(forbidden.test(ACTIVER), false, String(forbidden));
    }
    for (const value of literals(ACTIVER)) {
      assert.equal(value.startsWith("."), false, value);
      assert.equal(value.startsWith("#"), false, value);
    }
  });

  it("activer.js: the data-etat names it uses are the eleven names of the page", () => {
    const table = /ETAT\s*=\s*\{([^}]*)\}/.exec(ACTIVER)?.[1] ?? "";
    const used = literals(table).sort();
    const known = new Set<string>(used);
    assert.deepEqual(used, [...ETATS].sort());
    // Any other literal that has the shape of a state name must be in the table.
    for (const value of literals(ACTIVER)) {
      if (/^(echec|non|a|en|sans)-[a-z-]+$/.test(value)) {
        assert.ok(known.has(value), value);
      }
    }
  });

  it("sw.js: no fetch listener, no importScripts and no brand or display text", () => {
    assert.equal(/["']fetch["']/.test(SW), false);
    assert.equal(/importScripts/.test(SW), false);
    for (const value of literals(SW)) {
      assert.equal(/\s/.test(value) && value !== SW_CLAUDE_LABEL, false, value);
    }
    // The fixed address and the label are there, and no phrase and no product name.
    assert.ok(literals(SW).includes(SW_CLAUDE_URL));
    assert.ok(literals(SW).includes(SW_CLAUDE_LABEL));
    assert.equal(
      /Ouvre mes briefs|Lis mes messages/.test(SW.replace(/\/\/.*$/gm, "")),
      false,
    );
    assert.equal(/HopBrief/.test(SW.replace(/\/\/.*$/gm, "")), false);
  });
});
