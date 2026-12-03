// Page-contract sweep (UI-SPEC "Tests that make these constraints enforceable", plan 02-08):
// every HTML page of the phase is fetched through the Worker and held to the same contract —
// exact CSP and header set, one h1, French, skip link, footer sentence, noindex, at most one
// primary button, and no inline style, no script and no cross-origin asset. The pages are
// listed as one data table; a new page of the product joins the sweep by adding a row. Phase 3
// (plan 03-10) adds every contact and message page, each in its states, with its shell and its
// primary-button count, plus the redirects of a visitor without a session. Phase 4 (plan 04-12)
// adds /confirmer/:id in all its states, its POST responses (403, 409 twice) and /envois-en-attente,
// with no danger-styled button anywhere. Phase 04.1 (plan 04.1-03) adds /notifications in every
// state of its section « Dans Claude » and the refusals of its switch; plans 04.1-05 and 04.1-06 add
// the browser section and the page script; plan 04.1-07 closes the phase with the not-configured
// state, the one-script and one-policy sweeps, the no-delay-figure sweep on the copy of the three
// pages that speak about notifications, and the sweep of the signed-in navigation.
import { createExecutionContext, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import { safeNext } from "../src/auth/next-url.ts";
import { fmtDuration } from "../src/core/policy/egress.ts";
import { REMIND_INTERVAL_MS } from "../src/core/reminders.ts";
import {
  CSP_AUTHORIZE,
  CSP_COPY,
  CSP_NOTIFICATIONS,
  CSP_PAGE,
} from "../src/ui/page.tsx";
import {
  authorizeAndApprove,
  BASE,
  CLAUDE_CALLBACK,
  exchangeCode,
  mcpRpc,
  pkcePair,
  registerClient,
  signInTestUser,
  startAuthorize,
} from "./helpers/oauth-flow.ts";
import { accountWithClaude, type ClaudeAccount } from "./helpers/phase3.ts";
import { buildJourney, type Journey } from "./helpers/phase3-journey.ts";
import {
  buildHeldJourney,
  fillSendBucket,
  type HeldJourney,
} from "./helpers/phase4-journey.ts";
import { recallOnWeb } from "./helpers/phase5.ts";
import {
  browse,
  buildPhase5Journey,
  type Phase5Journey,
} from "./helpers/phase5-journey.ts";
import {
  buildPhase6World,
  type Phase6World,
} from "./helpers/phase6-journey.ts";
import { heldReply, replyPair, sentReply } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOnWeb,
  postMultipart,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { decode, freshEmail, freshIp, page, post } from "./helpers/signin.ts";
import { newBrowserKeys } from "./helpers/webpush-decrypt.ts";

const BROWSER = { Accept: "text/html,application/xhtml+xml" };

interface Fixtures {
  named: string;
  unnamed: string;
  probeId: string;
  grantId: string;
}

interface PageCase {
  name: string;
  status: number;
  // "copy": a page with copy buttons (plan 08-07): CSP_COPY, exactly the one deferred copier
  // script, and the hidden attribute only inside the copy controls.
  csp?: "authorize" | "notifications" | "copy";
  // /notifications only: the one page that loads a script (plan 04.1-06).
  script?: boolean;
  // /notifications without Web Push configured: no script, but the server still renders the
  // hidden state blocks (plan 04.1-07).
  hiddenBlocks?: boolean;
  // The response comes from the Hono app directly (a custom env), not through the Worker entry:
  // no-transform is appended at the entry only, so Cache-Control stays the bare no-store.
  viaApp?: boolean;
  // Phase-3 pages: which shell the page uses (focus has no navigation) and, when set, the exact
  // number of primary buttons (the reading, link and refused pages carry none).
  shell?: "focus" | "app";
  primary?: number;
  // Phase-4 pages: no button of the danger style (a send is cancelled with a secondary button).
  noDanger?: boolean;
  load: (
    f: Fixtures,
    j: Journey,
    h: HeldJourney,
  ) => Promise<{ response: Response; html: string }>;
}

async function fetched(path: string, cookie?: string) {
  const { response, html } = await page(path, cookie);
  return { response, html };
}

// The sweep, one row per page of the phase.
const CASES: PageCase[] = [
  { name: "/connexion", status: 200, load: () => fetched("/connexion") },
  {
    name: "the code page (after asking for a code)",
    status: 200,
    load: async () => {
      const response = await post(
        "/connexion/email",
        { email: freshEmail("ui"), next: "/installer" },
        { ip: freshIp() },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "/bienvenue",
    status: 200,
    load: (f) => fetched("/bienvenue?next=%2Finstaller", f.unnamed),
  },
  {
    name: "/authorize",
    status: 200,
    csp: "authorize",
    load: async (f) => {
      const { client } = await registerClient(
        [CLAUDE_CALLBACK],
        "Claude (test)",
      );
      const { challenge } = await pkcePair();
      const start = await startAuthorize(
        {
          clientId: client.client_id,
          redirectUri: CLAUDE_CALLBACK,
          challenge,
          state: "ui-pages",
        },
        { session: f.named },
      );
      return {
        response: new Response(start.html, {
          status: start.status,
          headers: start.headers,
        }),
        html: start.html,
      };
    },
  },
  {
    name: "/installer signed out",
    status: 200,
    csp: "copy",
    load: () => fetched("/installer"),
  },
  {
    name: "/installer signed in",
    status: 200,
    csp: "copy",
    load: (f) => fetched("/installer", f.named),
  },
  {
    name: "/appareils",
    status: 200,
    load: (f) => fetched("/appareils", f.named),
  },
  {
    name: "the revoke confirmation",
    status: 200,
    load: (f) => fetched(`/appareils/${f.grantId}/retirer`, f.named),
  },
  { name: "/securite", status: 200, load: () => fetched("/securite") },
  { name: "/security", status: 200, load: () => fetched("/security") },
  {
    name: "/spike/sonde/:id",
    status: 200,
    load: (f) => fetched(`/spike/sonde/${f.probeId}`),
  },
  {
    name: "the 403 page",
    status: 403,
    load: async () => {
      const response = await post(
        "/connexion/email",
        { email: freshEmail("ui"), next: "/installer" },
        {
          ip: freshIp(),
          headers: { Origin: "https://evil.example", ...BROWSER },
        },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "the 404 page",
    status: 404,
    load: async () => {
      const response = await SELF.fetch(`${BASE}/nope`, {
        redirect: "manual",
        headers: BROWSER,
      });
      return { response, html: await response.text() };
    },
  },
  // Phase 3: contacts.
  {
    name: "/contacts (a request to confirm, a contact)",
    status: 200,
    shell: "app",
    load: (_f, j) => fetched("/contacts", j.alice.cookie),
  },
  {
    name: "the one-time link page",
    csp: "copy",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (_f, j) => {
      const created = await post(
        "/contacts/invitations",
        {},
        { cookie: j.alice.cookie },
      );
      return fetched(created.headers.get("Location") ?? "", j.alice.cookie);
    },
  },
  {
    name: "the « déjà affiché » page",
    status: 200,
    shell: "app",
    load: (_f, j) => fetched(j.usedTicketPath, j.alice.cookie),
  },
  {
    name: "/invitations/:token",
    status: 200,
    shell: "focus",
    load: (_f, j) => fetched(j.openInvitationPath, j.dora.cookie),
  },
  {
    name: "/invitations/:token, unknown link (404)",
    status: 404,
    shell: "focus",
    load: (_f, j) => fetched(`/invitations/${"A".repeat(43)}`, j.dora.cookie),
  },
  {
    name: "/contacts/demandes/:id",
    status: 200,
    shell: "focus",
    load: (_f, j) => fetched(j.requestPath, j.alice.cookie),
  },
  {
    name: "/contacts/demandes/:id, unknown request (404)",
    status: 404,
    shell: "app",
    load: (_f, j) =>
      fetched("/contacts/demandes/inv_AAAAAAAAAAAAAAAAAAAAAA", j.alice.cookie),
  },
  // Phase 3: messages.
  {
    name: "/messages, empty",
    status: 200,
    shell: "app",
    load: (_f, j) => fetched("/messages", j.dora.cookie),
  },
  {
    name: "/messages, populated",
    status: 200,
    csp: "copy",
    shell: "app",
    load: (_f, j) => fetched("/messages", j.bruno.cookie),
  },
  {
    name: "/messages/:id, decision",
    status: 200,
    csp: "copy",
    shell: "focus",
    load: (_f, j) => fetched(j.delivered.path, j.bruno.cookie),
  },
  {
    name: "/messages/:id, reading",
    status: 200,
    csp: "copy",
    shell: "app",
    primary: 0,
    load: (_f, j) => fetched(j.accepted.path, j.bruno.cookie),
  },
  {
    name: "/messages/:id, refused",
    status: 200,
    shell: "app",
    primary: 0,
    load: (_f, j) => fetched(j.refused.path, j.bruno.cookie),
  },
  {
    name: "/messages/:id, no longer available",
    status: 404,
    shell: "app",
    load: (_f, j) => fetched(j.unavailable.path, j.bruno.cookie),
  },
  {
    name: "/messages/:id, unknown message (404)",
    status: 404,
    shell: "app",
    load: (_f, j) =>
      fetched("/messages/msg_AAAAAAAAAAAAAAAAAAAAAA", j.bruno.cookie),
  },
  {
    name: "/messages/:id, hash mismatch (500)",
    status: 500,
    shell: "app",
    load: (_f, j) => fetched(j.corrupted.path, j.bruno.cookie),
  },
];

const LONG_ID = "0".repeat(32);

async function posted(
  path: string,
  cookie: string,
  headers?: Record<string, string>,
) {
  const response = await post(path, {}, { cookie, headers });
  return { response, html: await response.text() };
}

// Phase 4: the held-send confirmation page in every state, its refused POST responses and the
// list of held sends. Every row is held to the same page contract, in the shell and with the
// number of primary buttons the UI-SPEC gives it, and none carries a danger button.
const PHASE4_CASES: PageCase[] = [
  {
    name: "/confirmer/:id, pending",
    status: 200,
    shell: "focus",
    primary: 1,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.pending.path, h.b.cookie),
  },
  {
    name: "/confirmer/:id, recipient is the sender of the message read",
    status: 200,
    shell: "focus",
    primary: 1,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.sameSender.path, h.b.cookie),
  },
  {
    name: "/confirmer/:id, invisible characters in the text",
    status: 200,
    shell: "focus",
    primary: 1,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.invisible.path, h.b.cookie),
  },
  {
    name: "/confirmer/:id, confirmed",
    status: 200,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.confirmed.path, h.b.cookie),
  },
  {
    name: "/confirmer/:id, cancelled",
    status: 200,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.cancelled.path, h.b.cookie),
  },
  {
    name: "/confirmer/:id, expired",
    status: 200,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.expired.path, h.b.cookie),
  },
  {
    name: "/confirmer/:id, unknown request (404)",
    status: 404,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched(`/confirmer/${LONG_ID}`, h.b.cookie),
  },
  {
    name: "/confirmer/:id, hash mismatch (500)",
    status: 500,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched(h.mismatch.path, h.b.cookie),
  },
  {
    name: "POST /confirmer/:id/envoyer, recipient no longer a contact (409)",
    status: 409,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) =>
      posted(`${h.recipientGone.path}/envoyer`, h.recipientGone.cookie),
  },
  {
    // The request is kept: the page offers the same confirmation again, so it has its one
    // primary button, in the decision (focus) shell.
    name: "POST /confirmer/:id/envoyer, hourly cap reached (409)",
    status: 409,
    shell: "focus",
    primary: 1,
    noDanger: true,
    load: async (_f, _j, h) => {
      await fillSendBucket(h.atCap.userId);
      return posted(`${h.atCap.path}/envoyer`, h.atCap.cookie);
    },
  },
  {
    name: "POST /confirmer/:id/envoyer, cross-origin (403)",
    status: 403,
    noDanger: true,
    load: (_f, _j, h) =>
      posted(`${h.pending.path}/envoyer`, h.b.cookie, {
        Origin: "https://evil.example",
        ...BROWSER,
      }),
  },
  {
    name: "POST /confirmer/:id/annuler, cross-origin (403)",
    status: 403,
    noDanger: true,
    load: (_f, _j, h) =>
      posted(`${h.pending.path}/annuler`, h.b.cookie, {
        Origin: "https://evil.example",
        ...BROWSER,
      }),
  },
  {
    name: "/envois-en-attente, empty",
    status: 200,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched("/envois-en-attente", h.empty.cookie),
  },
  {
    name: "/envois-en-attente, populated",
    status: 200,
    shell: "app",
    primary: 0,
    noDanger: true,
    load: (_f, _j, h) => fetched("/envois-en-attente", h.b.cookie),
  },
  ...["envoye", "annule", "deja-traite"].map(
    (msg): PageCase => ({
      name: `/envois-en-attente?msg=${msg}`,
      status: 200,
      shell: "app",
      primary: 0,
      noDanger: true,
      load: (_f, _j, h) => fetched(`/envois-en-attente?msg=${msg}`, h.b.cookie),
    }),
  ),
];

async function buildFixtures(): Promise<Fixtures> {
  const named = await signInTestUser(freshEmail("ui"));
  // An account that has not chosen its display name yet reaches /bienvenue.
  const unnamedEmail = freshEmail("ui-sans-nom");
  const ip = freshIp();
  await post(
    "/connexion/email",
    { email: unnamedEmail, next: "/installer" },
    { ip },
  );
  const { testOutbox } = await import("../src/email/sender.ts");
  const mail = testOutbox()
    .filter((candidate) => candidate.to === unnamedEmail)
    .at(-1);
  const code = /^([0-9]{6}) /.exec(mail?.subject ?? "")?.[1] ?? "";
  const accepted = await post(
    "/connexion/code",
    { email: unnamedEmail, code, next: "/installer" },
    { ip },
  );
  const unnamed = accepted.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

  // One connected Claude for /appareils, its confirmation page and the probe.
  const { client } = await registerClient([CLAUDE_CALLBACK], "Claude (test)");
  const authorized = await authorizeAndApprove({
    clientId: client.client_id,
    redirectUri: CLAUDE_CALLBACK,
    session: named,
  });
  const tokens = await exchangeCode({
    clientId: client.client_id,
    code: authorized.code,
    verifier: authorized.verifier,
    redirectUri: CLAUDE_CALLBACK,
  });
  const list = await page("/appareils", named);
  const grantId =
    /href="\/appareils\/([A-Za-z0-9_-]{16})\/retirer"/.exec(list.html)?.[1] ??
    "";
  const call = await mcpRpc(
    String(tokens.json.access_token),
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "markdown_image_probe", arguments: {} },
    },
    { protocolVersion: "2025-06-18" },
  );
  const probeId = String(call.body?.result?.structuredContent?.probeId ?? "");
  return {
    named,
    unnamed,
    probeId,
    grantId,
  };
}

// Every src and every <link href> must be same-origin and absolute-path.
function assetReferences(html: string): string[] {
  const refs: string[] = [];
  for (const match of html.matchAll(/\bsrc="([^"]*)"/g)) {
    refs.push(match[1] ?? "");
  }
  for (const match of html.matchAll(/<link\b[^>]*\bhref="([^"]*)"/g)) {
    refs.push(match[1] ?? "");
  }
  return refs;
}

// The copy controls (button and status line) are the only place of a copy page that renders the
// hidden attribute: the script reveals them when the Clipboard API exists.
function withoutCopyControls(html: string): string {
  return html.replace(/<div class="copy-control">[\s\S]*?<\/p><\/div>/g, "");
}

function violations(
  name: string,
  testCase: Omit<PageCase, "load">,
  response: Response,
  html: string,
): string[] {
  const found: string[] = [];
  const rule = (ok: boolean, message: string) => {
    if (!ok) {
      found.push(`${name}: ${message}`);
    }
  };
  const text = decode(html);
  const headers = response.headers;
  rule(response.status === testCase.status, `status ${response.status}`);
  rule(
    (headers.get("content-type") ?? "").startsWith("text/html"),
    "content-type is not text/html",
  );
  rule(
    headers.get("content-security-policy") ===
      (testCase.csp === "authorize"
        ? CSP_AUTHORIZE
        : testCase.csp === "notifications"
          ? CSP_NOTIFICATIONS
          : testCase.csp === "copy"
            ? CSP_COPY
            : CSP_PAGE),
    "CSP is not the exact string of the page type",
  );
  rule(
    headers.get("x-frame-options") === "DENY",
    "X-Frame-Options is not DENY",
  );
  rule(
    headers.get("referrer-policy") === "no-referrer",
    "Referrer-Policy is not no-referrer",
  );
  rule(
    headers.get("x-content-type-options") === "nosniff",
    "X-Content-Type-Options is not nosniff",
  );
  const expectedCache = testCase.viaApp ? "no-store" : "no-store, no-transform";
  rule(
    headers.get("cache-control") === expectedCache,
    `Cache-Control is not ${expectedCache}`,
  );
  rule((html.match(/<h1[\s>]/g) ?? []).length === 1, "not exactly one h1");
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
  rule(
    levels.every((level, i) => i === 0 || level <= (levels[i - 1] ?? 0) + 1),
    `heading levels skip a rank (${levels.join("")})`,
  );
  rule(
    /<html lang="fr" data-theme="(?:sombre|clair|systeme)">/.test(html),
    "no lang fr and data-theme on the root element",
  );
  rule(
    html.includes('<a class="skip-link" href="#contenu">'),
    "no skip link to #contenu",
  );
  rule(
    html.includes('<meta name="robots" content="noindex"/>'),
    "no noindex robots meta",
  );
  rule(
    text.includes(
      `${env.PRODUCT_NAME} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
    ),
    "footer sentence missing",
  );
  rule(
    (html.match(/btn--primary/g) ?? []).length <= 1,
    "more than one primary button",
  );
  if (testCase.primary !== undefined) {
    rule(
      (html.match(/btn--primary/g) ?? []).length === testCase.primary,
      `expected exactly ${testCase.primary} primary buttons`,
    );
  }
  if (testCase.shell) {
    rule(
      html.includes('<nav class="nav"') === (testCase.shell === "app"),
      `not in the ${testCase.shell} shell`,
    );
  }
  if (testCase.noDanger) {
    rule(!html.includes("btn--danger"), "a danger-styled button");
  }
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  rule(new Set(ids).size === ids.length, "a duplicate id attribute");
  rule(!html.includes("<style"), "inline <style>");
  rule(!html.includes(" style="), "style attribute");
  if (testCase.script) {
    rule(
      (html.match(/<script[\s\S]*?<\/script>/g) ?? []).join("") ===
        '<script src="/assets/push/activer.js" defer=""></script>',
      "not exactly the one deferred page script",
    );
  } else if (testCase.csp === "copy") {
    rule(
      (html.match(/<script[\s\S]*?<\/script>/g) ?? []).join("") ===
        '<script src="/assets/copier.js" defer=""></script>',
      "not exactly the one deferred copier script",
    );
    rule(/<button\b[^>]*\sdata-copier="/.test(html), "no copy button");
    rule(
      !/\shidden[\s=>/]/.test(withoutCopyControls(html)),
      "hidden attribute outside the copy controls",
    );
  } else {
    rule(!html.includes("<script"), "script element");
    rule(!/<button\b[^>]*\sdata-copier="/.test(html), "a copy button");
    if (!testCase.hiddenBlocks) {
      rule(
        !/\shidden[\s=>/]/.test(html),
        "hidden attribute outside /notifications",
      );
    }
  }
  rule(!html.includes("unsafe-inline"), "unsafe-inline in the page");
  const refs = assetReferences(html);
  rule(refs.length > 0, "no stylesheet or asset reference at all");
  for (const ref of refs) {
    rule(
      ref.startsWith("/") && !ref.startsWith("//"),
      `cross-origin or relative asset reference ${ref}`,
    );
  }
  return found;
}

describe("page contract sweep", () => {
  it("holds every HTML page of the phase to the same contract", async () => {
    const fixtures = await buildFixtures();
    const journey = await buildJourney();
    const held = await buildHeldJourney("ui-earlier");
    expect(fixtures.grantId).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(fixtures.probeId).toMatch(/^[0-9a-f]{32}$/);
    const all: string[] = [];
    for (const testCase of CASES) {
      const { response, html } = await testCase.load(fixtures, journey, held);
      all.push(...violations(testCase.name, testCase, response, html));
    }
    expect(all).toEqual([]);
  });

  it("lists the thirteen pages of phase 2 and the fifteen page states of phase 3", () => {
    expect(CASES).toHaveLength(13 + 15);
    expect(CASES.filter((testCase) => testCase.shell)).toHaveLength(15);
  });

  it("holds every phase-4 page and state to the same contract", async () => {
    const fixtures = await buildFixtures();
    const journey = await buildJourney();
    const held = await buildHeldJourney("ui4");
    const all: string[] = [];
    for (const testCase of PHASE4_CASES) {
      const { response, html } = await testCase.load(fixtures, journey, held);
      all.push(...violations(testCase.name, testCase, response, html));
    }
    expect(all).toEqual([]);
  });

  it("lists twelve confirmation states and refusals and five states of the list of held sends", () => {
    expect(PHASE4_CASES).toHaveLength(12 + 5);
    expect(PHASE4_CASES.every((testCase) => testCase.noDanger)).toBe(true);
    expect(
      PHASE4_CASES.filter((testCase) =>
        testCase.name.includes("envois-en-attente"),
      ),
    ).toHaveLength(5);
  });

  it("holds /notifications, every state of « Dans Claude » and the refusals of its switch, to the same contract", async () => {
    const email = freshEmail("ui41");
    const cookie = await signInTestUser(email);
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(email)
      .first<{ id: string }>();
    expect(row).not.toBeNull();
    const userId = row?.id ?? "";
    const at = Date.parse("2026-11-20T08:07:00Z");
    const setPref = (enabled: 0 | 1, via: "claude" | "web") =>
      env.DB.prepare(
        `INSERT INTO reminder_pref (user_id, enabled, updated_at, updated_via)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled,
           updated_at = excluded.updated_at, updated_via = excluded.updated_via`,
      )
        .bind(userId, enabled, at, via)
        .run();
    const refusal = async (headers: Record<string, string>, fields = {}) => {
      const response = await post("/notifications/rappels", fields, {
        cookie,
        headers: { ...BROWSER, ...headers },
      });
      return { response, html: await response.text() };
    };
    const all: string[] = [];
    const hold = (
      name: string,
      status: number,
      shown: { response: Response; html: string },
      primary = 0,
    ) => {
      // The page itself (a GET) loads the one script, under its own policy, and holds the one
      // primary button of the activation block; the refusals of its forms are status pages.
      const page = name.startsWith("/notifications");
      const testCase: PageCase = {
        name,
        status,
        shell: "app",
        primary: page ? 1 : primary,
        noDanger: true,
        csp: page ? "notifications" : undefined,
        script: page,
        load: async () => shown,
      };
      all.push(...violations(name, testCase, shown.response, shown.html));
    };
    let count = 0;
    hold(
      "/notifications, default",
      200,
      await fetched("/notifications", cookie),
    );
    count += 1;
    await setPref(0, "claude");
    hold(
      "/notifications, off from Claude",
      200,
      await fetched("/notifications", cookie),
    );
    count += 1;
    await setPref(0, "web");
    hold(
      "/notifications, off from the site",
      200,
      await fetched("/notifications", cookie),
    );
    count += 1;
    await setPref(1, "claude");
    hold(
      "/notifications, back on",
      200,
      await fetched("/notifications", cookie),
    );
    count += 1;
    for (const msg of ["rappels-desactives", "rappels-actives", "inconnu"]) {
      hold(
        `/notifications?msg=${msg}`,
        200,
        await fetched(`/notifications?msg=${msg}`, cookie),
      );
      count += 1;
    }
    hold(
      "POST /notifications/rappels, foreign origin",
      403,
      await refusal({ Origin: "https://evil.example" }, { rappels: "off" }),
      1,
    );
    count += 1;
    hold(
      "POST /notifications/rappels, unknown value",
      400,
      await refusal({}, { rappels: "maybe" }),
      1,
    );
    count += 1;
    expect(all).toEqual([]);
    expect(count).toBe(4 + 3 + 2);
  });

  it("holds the browser section of /notifications, its list, its flashes and the refusals of its three forms, to the same contract", async () => {
    const email = freshEmail("ui41b");
    const cookie = await signInTestUser(email);
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(email)
      .first<{ id: string }>();
    const userId = row?.id ?? "";
    const keys = await newBrowserKeys();
    const ids: string[] = [];
    for (const [index, service] of (
      ["google", "mozilla", "apple", "microsoft"] as const
    ).entries()) {
      const id = `psh_${crypto.randomUUID().replaceAll("-", "").slice(0, 22)}`;
      ids.push(id);
      await env.DB.prepare(
        `INSERT INTO push_subscription
           (id, user_id, endpoint, p256dh, auth, service, created_at, last_success_at, last_failure_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
      )
        .bind(
          id,
          userId,
          `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID().replaceAll("-", "")}`,
          keys.p256dh,
          keys.auth,
          service,
          1000 + index,
          index === 0 ? null : 5000,
          index === 2 ? 6000 : null,
        )
        .run();
    }
    const all: string[] = [];
    const hold = (
      name: string,
      status: number,
      shown: { response: Response; html: string },
      primary = 0,
    ) => {
      // The page itself (a GET) loads the one script, under its own policy, and holds the one
      // primary button of the activation block; the refusals of its forms are status pages.
      const page = name.startsWith("/notifications");
      const testCase: PageCase = {
        name,
        status,
        shell: "app",
        primary: page ? 1 : primary,
        noDanger: true,
        csp: page ? "notifications" : undefined,
        script: page,
        load: async () => shown,
      };
      all.push(...violations(name, testCase, shown.response, shown.html));
    };
    let count = 0;
    hold(
      "/notifications, four browsers, none bound",
      200,
      await fetched("/notifications", cookie),
    );
    count += 1;
    hold(
      "/notifications, four browsers, one bound",
      200,
      await fetched("/notifications", `${cookie}; relay_push=${ids[0]}`),
    );
    count += 1;
    for (const msg of [
      "activees",
      "desactivees",
      "tout-desactive",
      "essai-envoye",
      "essai-echec",
      "essai-expire",
      "essai-limite",
    ]) {
      hold(
        `/notifications?msg=${msg}`,
        200,
        await fetched(`/notifications?msg=${msg}`, cookie),
      );
      count += 1;
    }
    for (const path of [
      "/notifications/essai",
      "/notifications/desabonnement",
      "/notifications/tout-desactiver",
    ]) {
      const forged = await post(
        path,
        {},
        { cookie, headers: { ...BROWSER, Origin: "https://evil.example" } },
      );
      hold(
        `POST ${path}, foreign origin`,
        403,
        { response: forged, html: await forged.text() },
        1,
      );
      count += 1;
    }
    expect(all).toEqual([]);
    expect(count).toBe(2 + 7 + 3);
    expect(
      await env.DB.prepare(
        "SELECT count(*) AS n FROM push_subscription WHERE user_id = ?1",
      )
        .bind(userId)
        .first<{ n: number }>(),
    ).toEqual({ n: 4 });
  });

  it("holds /notifications to the contract when Web Push is not configured: the page policy, no script, the hidden blocks still rendered", async () => {
    const email = freshEmail("ui41c");
    const cookie = await signInTestUser(email);
    const response = await app.fetch(
      new Request(`${BASE}/notifications`, {
        headers: { ...BROWSER, Cookie: cookie },
      }),
      { ...env, VAPID_PUBLIC_KEY: undefined } as unknown as Env,
      createExecutionContext(),
    );
    const html = await response.text();
    const testCase: PageCase = {
      name: "/notifications, not configured",
      status: 200,
      shell: "app",
      primary: 1,
      noDanger: true,
      hiddenBlocks: true,
      viaApp: true,
      load: async () => ({ response, html }),
    };
    expect(violations(testCase.name, testCase, response, html)).toEqual([]);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(html).toContain('data-cle=""');
  });

  it("allows one script per exception: /notifications only its own, a copy page only the copier, every other page none", async () => {
    const email = freshEmail("ui41d");
    const cookie = await signInTestUser(email);
    const scripted = await fetched("/notifications", cookie);
    expect(scripted.response.headers.get("content-security-policy")).toBe(
      CSP_NOTIFICATIONS,
    );
    expect(scripted.html.match(/<script\b/g) ?? []).toHaveLength(1);
    expect(scripted.html).toContain(
      '<script src="/assets/push/activer.js" defer=""></script>',
    );
    expect(scripted.html).not.toContain("copier.js");
    const copying = await fetched("/installer", cookie);
    expect(copying.response.headers.get("content-security-policy")).toBe(
      CSP_COPY,
    );
    expect(copying.html.match(/<script\b/g) ?? []).toHaveLength(1);
    expect(copying.html).toContain(
      '<script src="/assets/copier.js" defer=""></script>',
    );
    expect(copying.html).not.toContain("activer.js");
    for (const path of [
      "/securite",
      "/security",
      "/appareils",
      "/messages",
      "/contacts",
      "/envois-en-attente",
    ]) {
      const shown = await fetched(path, cookie);
      expect(shown.response.headers.get("content-security-policy"), path).toBe(
        CSP_PAGE,
      );
      expect(shown.html, path).not.toContain("<script");
      expect(/\shidden[\s=>/]/.test(shown.html), path).toBe(false);
    }
  });

  it("states no delay on the pages that speak about notifications", async () => {
    const email = freshEmail("ui41e");
    const cookie = await signInTestUser(email);
    const interval = fmtDuration(REMIND_INTERVAL_MS);
    const copyOf = (html: string) =>
      decode(html)
        .replace(/<[^>]*>/g, " ")
        .replaceAll("\u00a0", " ")
        .replaceAll("\u202f", " ")
        // The one sentence that may state a duration is the reminder interval, built from the
        // constant; dates carry no duration word.
        .replaceAll(interval, "");
    const DELAY =
      /minute|seconde|instantan|temps réel|immédiat|\d\s*heures?\b/i;
    const pages: [string, string][] = [];
    for (const path of [
      "/notifications",
      "/notifications?msg=rappels-desactives",
      "/notifications?msg=rappels-actives",
      "/notifications?msg=activees",
      "/notifications?msg=desactivees",
      "/notifications?msg=tout-desactive",
      "/notifications?msg=essai-envoye",
      "/notifications?msg=essai-echec",
      "/notifications?msg=essai-expire",
      "/notifications?msg=essai-limite",
      "/installer",
      "/appareils",
    ]) {
      const shown = await fetched(path, cookie);
      expect(shown.response.status, path).toBe(200);
      pages.push([path, copyOf(shown.html)]);
    }
    // The sweep has teeth: the interval sentence is on /notifications, and removing it is what
    // lets the page pass.
    expect(decode((await fetched("/notifications", cookie)).html)).toContain(
      interval,
    );
    for (const [path, copy] of pages) {
      expect(copy.match(DELAY)?.[0], path).toBeUndefined();
    }
    expect(DELAY.test("réponse instantanée")).toBe(true);
    expect(DELAY.test("dans quelques minutes")).toBe(true);
    expect(DELAY.test("pendant 2 heures")).toBe(true);
  });

  it("adds no « Notifications » item to the signed-in navigation of /notifications, /messages and /appareils", async () => {
    const email = freshEmail("ui41f");
    const cookie = await signInTestUser(email);
    const rowsOf: number[] = [];
    for (const path of ["/notifications", "/messages", "/appareils"]) {
      const { html } = await fetched(path, cookie);
      const nav = /<nav class="nav"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
      expect(nav, path).not.toBe("");
      expect(decode(nav), path).not.toMatch(/Notifications/i);
      expect(nav, path).not.toContain('href="/notifications"');
      rowsOf.push((nav.match(/<li\b/g) ?? []).length);
    }
    // The same items on every page: the navigation is not tailored to the page.
    expect(new Set(rowsOf).size).toBe(1);
  });

  it("sends a visitor without a session from /notifications to the sign-in page with its context sentence", async () => {
    const anonymous = await SELF.fetch(`${BASE}/notifications`, {
      redirect: "manual",
    });
    await anonymous.text();
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.getSetCookie()).toEqual([]);
    const location = anonymous.headers.get("location") ?? "";
    expect(location).toBe(
      `/connexion?next=${encodeURIComponent("/notifications")}`,
    );
    expect(safeNext("/notifications")).toBe("/notifications");
    const signIn = await page(location);
    expect(decode(signIn.html)).toMatch(
      /Connectez-vous pour régler vos notifications\./,
    );
  });

  it("serves the downloaded file with the file header set, not as a page", async () => {
    const journey = await buildJourney();
    const response = await SELF.fetch(
      `${BASE}${journey.accepted.path}/original.md`,
      { redirect: "manual", headers: { Cookie: journey.bruno.cookie } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="brief-msg_[A-Za-z0-9_-]{22}\.md"$/,
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    await response.arrayBuffer();
  });
});

describe("visitors without a session on the phase-3 pages", () => {
  it("are sent to /connexion?next= with an allow-listed path and its context sentence", async () => {
    const journey = await buildJourney();
    const rows: { path: string; next: string; sentence: RegExp }[] = [
      {
        path: "/contacts",
        next: "/contacts",
        sentence: /Connectez-vous pour continuer\./,
      },
      {
        path: journey.usedTicketPath,
        next: "/contacts",
        sentence: /Connectez-vous pour continuer\./,
      },
      {
        path: journey.openInvitationPath,
        next: journey.openInvitationPath,
        sentence: /Vous avez reçu une invitation à devenir contact\./,
      },
      {
        path: journey.requestPath,
        next: journey.requestPath,
        sentence: /Quelqu'un a répondu à votre invitation\./,
      },
      {
        path: "/messages",
        next: "/messages",
        sentence: /Connectez-vous pour continuer\./,
      },
      {
        path: journey.delivered.path,
        next: journey.delivered.path,
        sentence: /Vous avez reçu un message\./,
      },
      {
        path: journey.accepted.path,
        next: journey.accepted.path,
        sentence: /Vous avez reçu un message\./,
      },
    ];
    for (const row of rows) {
      const anonymous = await SELF.fetch(`${BASE}${row.path}`, {
        redirect: "manual",
      });
      await anonymous.text();
      expect(anonymous.status, row.path).toBe(302);
      const location = anonymous.headers.get("location") ?? "";
      expect(location, row.path).toBe(
        `/connexion?next=${encodeURIComponent(row.next)}`,
      );
      expect(safeNext(row.next), row.path).toBe(row.next);
      const signIn = await page(location);
      expect(signIn.response.status).toBe(200);
      expect(decode(signIn.html), row.path).toMatch(row.sentence);
    }
  });

  it("never sign anybody in by a link: a GET without cookie sets no cookie and shows no content", async () => {
    const journey = await buildJourney();
    for (const path of [
      journey.openInvitationPath,
      journey.requestPath,
      journey.delivered.path,
    ]) {
      const anonymous = await SELF.fetch(`${BASE}${path}`, {
        redirect: "manual",
      });
      await anonymous.text();
      expect(anonymous.headers.getSetCookie(), path).toEqual([]);
    }
  });
});

describe("visitors without a session on the phase-4 pages", () => {
  it("are sent to /connexion?next= with an allow-listed path and its context sentence", async () => {
    const held = await buildHeldJourney("ui4-anon");
    const rows: { path: string; sentence: RegExp }[] = [
      {
        path: held.pending.path,
        sentence:
          /Votre Claude a demandé un envoi qui attend votre confirmation\./,
      },
      {
        path: "/envois-en-attente",
        sentence: /Connectez-vous pour consulter vos envois en attente\./,
      },
    ];
    for (const row of rows) {
      const anonymous = await SELF.fetch(`${BASE}${row.path}`, {
        redirect: "manual",
      });
      await anonymous.text();
      expect(anonymous.status, row.path).toBe(302);
      expect(anonymous.headers.getSetCookie(), row.path).toEqual([]);
      const location = anonymous.headers.get("location") ?? "";
      expect(location, row.path).toBe(
        `/connexion?next=${encodeURIComponent(row.path)}`,
      );
      expect(safeNext(row.path), row.path).toBe(row.path);
      const signIn = await page(location);
      expect(signIn.response.status).toBe(200);
      expect(decode(signIn.html), row.path).toMatch(row.sentence);
    }
  });

  it("answers a POST without a session with the sign-in redirect, never a page of the request", async () => {
    const held = await buildHeldJourney("ui4-post");
    for (const action of ["envoyer", "annuler"]) {
      const response = await post(`${held.pending.path}/${action}`, {});
      const body = await response.text();
      expect([302, 303, 401, 403], action).toContain(response.status);
      expect(body, action).not.toContain("KANARI");
    }
  });
});

// Phase 5 (plan 05-09): every page and state of the sender's follow-up, the recall confirmation,
// the contact management and the recipient-side deltas, held to the same contract. Built through
// the real routes (buildPhase5Journey). The shell, the number of primary buttons and the solid
// danger button are per row: focus only on the three confirmation pages (and the invitation
// pages), btn--primary only on the /envois empty state of a user without contact, btn--danger
// only on the three confirmation pages, and the outlined danger button nowhere.
interface Phase5Case {
  name: string;
  status: number;
  shell: "focus" | "app";
  primary?: number;
  // True on the three confirmation pages: the solid danger button is the one emphasised action.
  danger: boolean;
  // /appareils keeps its phase-2 outlined danger buttons on the list rows.
  phase2Danger?: boolean;
  // The page carries copy buttons (plan 08-07): CSP_COPY and the one copier script.
  copy?: boolean;
  load: (p: Phase5Journey) => Promise<{ response: Response; html: string }>;
}

const BAD_ORIGIN = { Origin: "https://evil.example", ...BROWSER };

function phase5Get(
  name: string,
  status: number,
  shell: "focus" | "app",
  path: (p: Phase5Journey) => string,
  who: (p: Phase5Journey) => string,
  extra: Partial<Phase5Case> = {},
): Phase5Case {
  return {
    name,
    status,
    shell,
    // The status page of a 404 carries its one action as the primary button (phase 2).
    primary: status === 404 ? undefined : 0,
    danger: false,
    load: async (p) => {
      const { response, html } = await browse(path(p), who(p));
      return { response, html };
    },
    ...extra,
  };
}

function phase5Post(
  name: string,
  path: (p: Phase5Journey) => string,
  who: (p: Phase5Journey) => string,
): Phase5Case {
  return {
    name,
    status: 403,
    shell: "app",
    danger: false,
    load: async (p) => {
      const response = await post(
        path(p),
        {},
        { cookie: who(p), headers: BAD_ORIGIN },
      );
      return { response, html: await response.text() };
    },
  };
}

const A = (p: Phase5Journey) => p.a.cookie;
const PHASE5_CASES: Phase5Case[] = [
  // P22 /envois
  phase5Get(
    "/envois, empty without a contact",
    200,
    "app",
    () => "/envois",
    (p) => p.d.cookie,
    { primary: 1 },
  ),
  phase5Get(
    "/envois, empty with a contact",
    200,
    "app",
    () => "/envois",
    (p) => p.e.cookie,
  ),
  phase5Get(
    "/envois, six states and a corrupted one",
    200,
    "app",
    () => "/envois",
    A,
  ),
  phase5Get(
    "/envois, 51 messages",
    200,
    "app",
    () => "/envois",
    (p) => p.s.cookie,
  ),
  phase5Get(
    "/envois, held-sends line",
    200,
    "app",
    () => "/envois",
    (p) => p.b.cookie,
  ),
  phase5Get("/envois, flash", 200, "app", () => "/envois?msg=rappele", A),
  // P23 /envois/:id
  ...(
    ["delivered", "accepted", "read", "refused", "recalled", "expired"] as const
  ).map((state) =>
    phase5Get(
      `/envois/:id, ${state}`,
      200,
      "app",
      (p) => `/envois/${p.ids[state]}`,
      A,
      { copy: true },
    ),
  ),
  phase5Get(
    "/envois/:id, flash rappele",
    200,
    "app",
    (p) => `/envois/${p.ids.recalled}?msg=rappele`,
    A,
    { copy: true },
  ),
  phase5Get(
    "/envois/:id, flash rappel-impossible",
    200,
    "app",
    (p) => `/envois/${p.ids.read}?msg=rappel-impossible`,
    A,
    { copy: true },
  ),
  phase5Get(
    "/envois/:id, unknown (404)",
    404,
    "app",
    () => "/envois/msg_AAAAAAAAAAAAAAAAAAAAAA",
    A,
  ),
  phase5Get(
    "/envois/:id, opened by the recipient (404)",
    404,
    "app",
    (p) => `/envois/${p.ids.delivered}`,
    (p) => p.b.cookie,
  ),
  phase5Get(
    "/envois/:id, hash mismatch (500)",
    500,
    "app",
    (p) => `/envois/${p.ids.corrupted}`,
    A,
    { copy: true },
  ),
  // P24 /envois/:id/rappeler
  phase5Get(
    "/envois/:id/rappeler, delivered",
    200,
    "focus",
    (p) => `/envois/${p.ids.delivered}/rappeler`,
    A,
    { danger: true },
  ),
  phase5Get(
    "/envois/:id/rappeler, accepted",
    200,
    "focus",
    (p) => `/envois/${p.ids.accepted}/rappeler`,
    A,
    { danger: true },
  ),
  phase5Get(
    "/envois/:id/rappeler, unknown (404)",
    404,
    "app",
    () => "/envois/msg_AAAAAAAAAAAAAAAAAAAAAA/rappeler",
    A,
  ),
  phase5Post(
    "POST /envois/:id/rappeler, cross-origin (403)",
    (p) => `/envois/${p.ids.delivered}/rappeler`,
    A,
  ),
  // /contacts and P25-P28
  phase5Get(
    "/contacts, active, blocked and removed",
    200,
    "app",
    () => "/contacts",
    A,
    { primary: undefined },
  ),
  phase5Get(
    "/contacts, flash contact-supprime",
    200,
    "app",
    () => "/contacts?msg=contact-supprime",
    A,
    { primary: undefined },
  ),
  phase5Get(
    "/contacts, flash contact-bloque",
    200,
    "app",
    () => "/contacts?msg=contact-bloque",
    A,
    { primary: undefined },
  ),
  phase5Get(
    "/contacts, flash contact-debloque",
    200,
    "app",
    () => "/contacts?msg=contact-debloque",
    A,
    { primary: undefined },
  ),
  phase5Get(
    "/contacts/:id, active",
    200,
    "app",
    (p) => `/contacts/${p.ctB}`,
    A,
  ),
  phase5Get(
    "/contacts/:id, blocked",
    200,
    "app",
    (p) => `/contacts/${p.ctH}`,
    A,
  ),
  phase5Get(
    "/contacts/:id, removed (404)",
    404,
    "app",
    (p) => `/contacts/${p.ctGone}`,
    A,
  ),
  phase5Get(
    "/contacts/:id, unknown (404)",
    404,
    "app",
    () => "/contacts/ct_AAAAAAAAAAAAAAAAAAAAAA",
    A,
  ),
  phase5Get(
    "/contacts/:id/supprimer",
    200,
    "focus",
    (p) => `/contacts/${p.ctB}/supprimer`,
    A,
    { danger: true },
  ),
  phase5Get(
    "/contacts/:id/bloquer",
    200,
    "focus",
    (p) => `/contacts/${p.ctB}/bloquer`,
    A,
    { danger: true },
  ),
  phase5Get(
    "/contacts/:id/supprimer, removed (404)",
    404,
    "app",
    (p) => `/contacts/${p.ctGone}/supprimer`,
    A,
  ),
  phase5Post(
    "POST /contacts/:id/supprimer, cross-origin (403)",
    (p) => `/contacts/${p.ctB}/supprimer`,
    A,
  ),
  phase5Post(
    "POST /contacts/:id/bloquer, cross-origin (403)",
    (p) => `/contacts/${p.ctB}/bloquer`,
    A,
  ),
  phase5Post(
    "POST /contacts/:id/debloquer, cross-origin (403)",
    (p) => `/contacts/${p.ctH}/debloquer`,
    A,
  ),
  // Recipient-side deltas
  phase5Get(
    "/invitations/:token, a blocked person's link",
    200,
    "focus",
    (p) => p.hLinkPath,
    A,
    // The inherited status page: its one action « Voir mes contacts » is the primary button.
    { primary: undefined },
  ),
  phase5Get(
    "/messages, with « Rappelé » and « Expiré »",
    200,
    "app",
    () => "/messages",
    (p) => p.b.cookie,
    { primary: undefined, copy: true },
  ),
  phase5Get(
    "/messages/:id, decision (transparency)",
    200,
    "focus",
    (p) => `/messages/${p.ids.delivered}`,
    (p) => p.b.cookie,
    { primary: undefined, copy: true },
  ),
  phase5Get(
    "/messages/:id, reading, recall line",
    200,
    "app",
    (p) => `/messages/${p.ids.accepted}`,
    (p) => p.b.cookie,
    { copy: true },
  ),
  phase5Get(
    "/messages/:id, reading, handed to Claude",
    200,
    "app",
    (p) => `/messages/${p.ids.read}`,
    (p) => p.b.cookie,
    { copy: true },
  ),
  phase5Get(
    "/messages/:id, refused",
    200,
    "app",
    (p) => `/messages/${p.ids.refused}`,
    (p) => p.b.cookie,
  ),
  phase5Get(
    "/messages/:id, recalled",
    404,
    "app",
    (p) => `/messages/${p.ids.recalled}`,
    (p) => p.b.cookie,
  ),
  phase5Get(
    "/messages/:id, expired",
    404,
    "app",
    (p) => `/messages/${p.ids.expired}`,
    (p) => p.b.cookie,
  ),
  phase5Get("/appareils, install line", 200, "app", () => "/appareils", A, {
    phase2Danger: true,
  }),
];

// The GET pages a visitor without a session is sent away from.
const PHASE5_GUARDED_PATHS = (p: Phase5Journey): string[] => [
  "/envois",
  `/envois/${p.ids.delivered}`,
  `/envois/${p.ids.delivered}/rappeler`,
  `/contacts/${p.ctB}`,
  `/contacts/${p.ctB}/supprimer`,
  `/contacts/${p.ctB}/bloquer`,
];

describe("phase 5 pages", () => {
  let p: Phase5Journey;
  beforeAll(async () => {
    p = await buildPhase5Journey("ui5");
  });

  it("holds every phase-5 page and state to the page contract", async () => {
    const all: string[] = [];
    for (const row of PHASE5_CASES) {
      const { response, html } = await row.load(p);
      all.push(
        ...violations(
          row.name,
          {
            name: row.name,
            status: row.status,
            shell: row.shell,
            primary: row.primary,
            csp: row.copy ? "copy" : undefined,
            noDanger: !row.danger && !row.phase2Danger,
          },
          response,
          html,
        ),
      );
      // The outlined danger button keeps its phase-2 scope (the list rows of /appareils).
      if (!row.phase2Danger && html.includes("btn--danger-outline")) {
        all.push(`${row.name}: an outlined danger button`);
      }
      // The solid danger button is the one emphasised action of the three confirmation pages.
      if (row.danger && (html.match(/btn--danger\b/g) ?? []).length !== 1) {
        all.push(`${row.name}: not exactly one solid danger button`);
      }
    }
    expect(all).toEqual([]);
  });

  it("uses the focus shell, a primary button and a solid danger button only where the UI-SPEC puts them", () => {
    expect(
      PHASE5_CASES.filter((row) => row.shell === "focus").map(
        (row) => row.name,
      ),
    ).toEqual([
      "/envois/:id/rappeler, delivered",
      "/envois/:id/rappeler, accepted",
      "/contacts/:id/supprimer",
      "/contacts/:id/bloquer",
      "/invitations/:token, a blocked person's link",
      "/messages/:id, decision (transparency)",
    ]);
    expect(
      PHASE5_CASES.filter((row) => row.primary === 1).map((row) => row.name),
    ).toEqual(["/envois, empty without a contact"]);
    expect(
      PHASE5_CASES.filter((row) => row.danger).map((row) => row.name),
    ).toEqual([
      "/envois/:id/rappeler, delivered",
      "/envois/:id/rappeler, accepted",
      "/contacts/:id/supprimer",
      "/contacts/:id/bloquer",
    ]);
  });

  it("sends a visitor without a session to /connexion?next= with an allow-listed path", async () => {
    for (const path of PHASE5_GUARDED_PATHS(p)) {
      const anonymous = await SELF.fetch(`${BASE}${path}`, {
        redirect: "manual",
      });
      await anonymous.text();
      expect(anonymous.status, path).toBe(302);
      expect(anonymous.headers.getSetCookie(), path).toEqual([]);
      expect(anonymous.headers.get("location"), path).toBe(
        `/connexion?next=${encodeURIComponent(path)}`,
      );
      expect(safeNext(path), path).toBe(path);
    }
  });
});

// Phase 6 (plan 06-12): every page and state of the invitation family under the same contract, with
// its shell, its exact number of primary buttons (UI-SPEC « Primary buttons of phase 6 »), the solid
// danger button on the retire page only, and the outlined danger button nowhere. The /i/*,
// /invitation and /invitation-fermee responses also carry the link-page headers.
interface Phase6Case {
  name: string;
  status: number;
  shell: "focus" | "app";
  // The exact number of primary buttons; undefined where the status page of a 404 decides.
  primary?: number;
  // The retire page: exactly one solid danger button.
  danger?: boolean;
  // The page carries copy buttons (plan 08-07): CSP_COPY and the one copier script.
  copy?: boolean;
  // Loaded from the Hono app directly (a custom env), not through the Worker entry.
  viaApp?: boolean;
  load: (w: Phase6World) => Promise<{ response: Response; html: string }>;
}

const UNKNOWN_TOKEN = "f".repeat(40);

function phase6Get(
  name: string,
  status: number,
  shell: "focus" | "app",
  path: (w: Phase6World) => string,
  who: (w: Phase6World) => string | undefined,
  extra: Partial<Phase6Case> = {},
): Phase6Case {
  return {
    name,
    status,
    shell,
    primary: status === 404 ? undefined : 0,
    load: async (w) => {
      const { response, html } = await browse(path(w), who(w));
      return { response, html };
    },
    ...extra,
  };
}

const NONE = () => undefined;
const SENDER = (w: Phase6World) => w.sender.cookie;

function phase6Post(
  name: string,
  status: number,
  path: (w: Phase6World) => string,
  fields: (w: Phase6World) => Record<string, string>,
  who: (w: Phase6World) => string | undefined,
  primary: number,
): Phase6Case {
  return {
    name,
    status,
    shell: "focus",
    primary,
    load: async (w) => {
      const response = await post(path(w), fields(w), { cookie: who(w) });
      return { response, html: await response.text() };
    },
  };
}

const PHASE6_CASES: Phase6Case[] = [
  // P33, P34, P35, P35-X, own, neutral, closed
  phase6Get(
    "/i/:token, landing, signed out",
    200,
    "focus",
    (w) => `/i/${w.pending.token}`,
    NONE,
    { primary: 1 },
  ),
  phase6Get(
    "/i/:token, landing, session of another address",
    200,
    "focus",
    (w) => `/i/${w.pending.token}`,
    (w) => w.stranger.cookie,
    { primary: 1 },
  ),
  phase6Post(
    "/i/:token/code, code entry (P34)",
    200,
    (w) => `/i/${w.pending.token}/code`,
    (w) => ({ email: w.pending.address }),
    NONE,
    1,
  ),
  phase6Get(
    "/i/:token, decision after proof (P35)",
    200,
    "focus",
    (w) => `/i/${w.proven.token}`,
    (w) => w.proven.cookie,
    { primary: 1 },
  ),
  phase6Get(
    "/i/:token, the invitee blocked the sender (P35-X)",
    200,
    "focus",
    (w) => `/i/${w.blocked.token}`,
    (w) => w.blocker.cookie,
  ),
  phase6Get(
    "/i/:token, own invitation",
    200,
    "focus",
    (w) => `/i/${w.pending.token}`,
    SENDER,
  ),
  phase6Get(
    "/i/:token, neutral ended page (unknown token)",
    404,
    "focus",
    () => `/i/${UNKNOWN_TOKEN}`,
    NONE,
  ),
  phase6Get(
    "/i/:token, neutral ended page (malformed token)",
    404,
    "focus",
    () => "/i/pas-un-jeton",
    NONE,
  ),
  phase6Get(
    "/i/:token, neutral ended page (declined)",
    404,
    "focus",
    (w) => `/i/${w.declined.token}`,
    NONE,
  ),
  // P37, P38, P39, P40
  phase6Get(
    "/i/:token/refuser, before proof (P37)",
    200,
    "focus",
    (w) => `/i/${w.pending.token}/refuser`,
    NONE,
    { primary: 1 },
  ),
  phase6Get(
    "/i/:token/refuser, after proof (P37)",
    200,
    "focus",
    (w) => `/i/${w.proven.token}/refuser`,
    (w) => w.proven.cookie,
    { primary: 1 },
  ),
  phase6Get(
    "/i/:token/signaler, before proof (P38)",
    200,
    "focus",
    (w) => `/i/${w.pending.token}/signaler`,
    NONE,
    { primary: 1 },
  ),
  phase6Get(
    "/i/:token/signaler, after proof (P38)",
    200,
    "focus",
    (w) => `/i/${w.proven.token}/signaler`,
    (w) => w.proven.cookie,
    { primary: 1 },
  ),
  phase6Post(
    "/i/:token/signaler, without a reason (P38 error)",
    400,
    (w) => `/i/${w.pending.token}/signaler`,
    () => ({}),
    NONE,
    1,
  ),
  phase6Get(
    "/invitation, backup code (P39)",
    200,
    "focus",
    () => "/invitation",
    NONE,
    { primary: 1 },
  ),
  phase6Post(
    "/invitation, unknown code (P39 error)",
    400,
    () => "/invitation",
    () => ({ code: "ZZZZ-ZZZZ-ZZZZ" }),
    NONE,
    1,
  ),
  phase6Get(
    "/invitation-fermee, refused (P40)",
    200,
    "focus",
    () => "/invitation-fermee?motif=refusee",
    NONE,
  ),
  phase6Get(
    "/invitation-fermee, reported without follow-up (P40)",
    200,
    "focus",
    () => "/invitation-fermee?motif=signalee-sans-suite",
    NONE,
  ),
  {
    name: "/i/:token while invitations are closed (P41)",
    status: 503,
    shell: "focus",
    primary: 0,
    viaApp: true,
    load: async (w) => {
      const response = await app.request(
        `${BASE}/i/${w.pending.token}`,
        { headers: { ...BROWSER } },
        { ...env, INVITATIONS_ENABLED: "false" },
      );
      return { response, html: await response.text() };
    },
  },
  // P36
  phase6Get(
    "/premiers-pas/:id, waiting, no Claude (W1)",
    200,
    "app",
    (w) => `/premiers-pas/${w.claimed.invitationId}`,
    (w) => w.claimed.cookie,
    { primary: 1, copy: true },
  ),
  phase6Get(
    "/premiers-pas/:id, waiting, Claude connected (W2)",
    200,
    "app",
    (w) => `/premiers-pas/${w.claimedWithClaude.invitationId}`,
    (w) => w.claimedWithClaude.cookie,
    { copy: true },
  ),
  phase6Get(
    "/premiers-pas/:id, released, no Claude (R1)",
    200,
    "app",
    (w) => `/premiers-pas/${w.confirmed.invitationId}`,
    (w) => w.confirmed.cookie,
    { primary: 1, copy: true },
  ),
  phase6Get(
    "/premiers-pas/:id, released, Claude connected (R2)",
    200,
    "app",
    (w) => `/premiers-pas/${w.confirmedWithClaude.invitationId}`,
    (w) => w.confirmedWithClaude.cookie,
    { copy: true },
  ),
  phase6Get(
    "/premiers-pas/:id, ended (E)",
    200,
    "app",
    (w) => `/premiers-pas/${w.ended.id}`,
    (w) => w.ended.inviteeCookie,
  ),
  phase6Get(
    "/premiers-pas/:id, the sender asks (404)",
    404,
    "app",
    (w) => `/premiers-pas/${w.claimed.invitationId}`,
    SENDER,
  ),
  // P42
  ...(
    [
      ["pending", (w: Phase6World) => w.pending.invitationId],
      ["claimed", (w: Phase6World) => w.claimed.invitationId],
      ["confirmed", (w: Phase6World) => w.confirmed.invitationId],
      ["declined", (w: Phase6World) => w.declined.id],
      ["reported", (w: Phase6World) => w.reported.id],
      ["not confirmed", (w: Phase6World) => w.senderDeclined.id],
      ["revoked", (w: Phase6World) => w.revoked.id],
      ["expired, stored", (w: Phase6World) => w.expiredStored.id],
      ["expired, read-time", (w: Phase6World) => w.expiredRead.id],
    ] as const
  ).map(([state, id]) =>
    phase6Get(
      `/partager/:id, ${state}`,
      200,
      "app",
      (w) => `/partager/${id(w)}`,
      SENDER,
      { copy: state === "pending" },
    ),
  ),
  phase6Get(
    "/partager/:id, a stranger asks (404)",
    404,
    "app",
    (w) => `/partager/${w.pending.invitationId}`,
    (w) => w.stranger.cookie,
  ),
  // P43, P44
  phase6Get(
    "/partager/:id/retirer, retire confirmation (P43)",
    200,
    "focus",
    (w) => `/partager/${w.pending.invitationId}/retirer`,
    SENDER,
    { danger: true },
  ),
  phase6Get(
    "/contacts/demandes/:id, invitation variant (P44)",
    200,
    "focus",
    (w) => `/contacts/demandes/${w.claimed.requestId}`,
    SENDER,
    { primary: 1 },
  ),
  // Deltas
  phase6Get(
    "/contacts, with invitations",
    200,
    "app",
    () => "/contacts",
    SENDER,
    {
      primary: 1,
    },
  ),
  phase6Get(
    "/envois, with unreleased invitations",
    200,
    "app",
    () => "/envois",
    SENDER,
  ),
  phase6Get(
    "/envois/:id, unreleased invitation",
    200,
    "app",
    (w) => `/envois/${w.pending.messageId}`,
    SENDER,
  ),
  phase6Get(
    "/securite, with the invitations section",
    200,
    "app",
    () => "/securite",
    SENDER,
  ),
  phase6Get(
    "/connexion, coming from an invitation link",
    200,
    "focus",
    (w) => `/connexion?next=${encodeURIComponent(`/i/${w.pending.token}`)}`,
    NONE,
    { primary: 1 },
  ),
];

// The GET pages a visitor without a session is sent away from.
const PHASE6_GUARDED_PATHS = (w: Phase6World): string[] => [
  `/premiers-pas/${w.claimed.invitationId}`,
  `/partager/${w.pending.invitationId}`,
  `/partager/${w.pending.invitationId}/retirer`,
  `/contacts/demandes/${w.claimed.requestId}`,
  "/contacts",
  "/envois",
];

describe("phase 6 pages", { timeout: 120_000 }, () => {
  let w: Phase6World;
  beforeAll(async () => {
    w = await buildPhase6World("ui6");
  });

  it("holds every phase-6 page and state to the page contract", async () => {
    const all: string[] = [];
    for (const row of PHASE6_CASES) {
      const { response, html } = await row.load(w);
      all.push(
        ...violations(
          row.name,
          {
            name: row.name,
            status: row.status,
            shell: row.shell,
            primary: row.primary,
            csp: row.copy ? "copy" : undefined,
            noDanger: !row.danger,
            viaApp: row.viaApp,
          },
          response,
          html,
        ),
      );
      if (html.includes("btn--danger-outline")) {
        all.push(`${row.name}: an outlined danger button`);
      }
      if (row.danger && (html.match(/btn--danger\b/g) ?? []).length !== 1) {
        all.push(`${row.name}: not exactly one solid danger button`);
      }
      // /i/*, /invitation and /invitation-fermee carry the link-page headers and a generic head.
      if (/^\/(i\/|invitation)/.test(row.name)) {
        const h = response.headers;
        if (h.get("x-robots-tag") !== "noindex") {
          all.push(`${row.name}: no X-Robots-Tag noindex`);
        }
        if (/<meta[^>]+(og:|twitter:|name="description")/.test(html)) {
          all.push(`${row.name}: a description, og or twitter meta`);
        }
      }
    }
    expect(all).toEqual([]);
  });

  it("uses the focus shell, the primaries and the solid danger button only where the UI-SPEC puts them", () => {
    expect(PHASE6_CASES.length).toBeGreaterThanOrEqual(40);
    // The retire page is the one page of the phase with a danger-styled button.
    expect(
      PHASE6_CASES.filter((row) => row.danger).map((row) => row.name),
    ).toEqual(["/partager/:id/retirer, retire confirmation (P43)"]);
    // The pages that carry no primary: the connected and ended guides, every share page, the
    // outcome, the closed and neutral pages, the own-invitation and blocked-by-viewer pages.
    const noPrimary = PHASE6_CASES.filter((row) => row.primary === 0).map(
      (row) => row.name,
    );
    for (const name of [
      "/i/:token, own invitation",
      "/i/:token, the invitee blocked the sender (P35-X)",
      "/premiers-pas/:id, waiting, Claude connected (W2)",
      "/premiers-pas/:id, released, Claude connected (R2)",
      "/premiers-pas/:id, ended (E)",
      "/partager/:id, pending",
      "/partager/:id, confirmed",
      "/partager/:id, revoked",
      "/invitation-fermee, refused (P40)",
      "/i/:token while invitations are closed (P41)",
    ]) {
      expect(noPrimary, name).toContain(name);
    }
  });

  it("sends a visitor without a session to /connexion with the path when it is allow-listed", async () => {
    for (const path of PHASE6_GUARDED_PATHS(w)) {
      const anonymous = await SELF.fetch(`${BASE}${path}`, {
        redirect: "manual",
      });
      await anonymous.text();
      expect(anonymous.status, path).toBe(302);
      expect(anonymous.headers.getSetCookie(), path).toEqual([]);
      const location = anonymous.headers.get("location") ?? "";
      expect(location.startsWith("/connexion"), path).toBe(true);
      if (safeNext(path) === path) {
        expect(location, path).toBe(
          `/connexion?next=${encodeURIComponent(path)}`,
        );
      }
    }
    // The three phase-6 sender and invitee pages are allow-listed (UI-SPEC: next allow-list).
    for (const path of PHASE6_GUARDED_PATHS(w).slice(0, 2)) {
      expect(safeNext(path), path).toBe(path);
    }
  });
});

// Phase 8 (plan 08-05): every page and state that a reply adds, under the same contract. The pages of
// the pair of a reply: the held reply (open, refused by a cap, no longer able to leave), the list of
// held sends with a reply, the inbox and the sent list with a reply row, the decision and the
// reading of a reply, the sent view of a reply and the closed states of a recalled one. Plan 08-07
// moves the pages that carry a copy field to the copy policy; the rest stay on the page policy.
interface Phase8World {
  a: ClaudeAccount;
  b: ClaudeAccount;
  // Open held reply of b (its page, the list of held sends).
  open: string;
  // A reply of b that a has not accepted, one that a accepted, one that b recalled.
  delivered: string;
  accepted: string;
  recalled: string;
  // A held reply whose confirmation hits the hourly cap, and one whose parent was erased.
  atCap: { path: string; cookie: string; userId: string };
  cannotLeave: { path: string; cookie: string };
}

interface Phase8Case {
  name: string;
  status: number;
  shell: "focus" | "app";
  primary: number;
  // The page carries copy buttons (plan 08-07): CSP_COPY and the one copier script.
  copy?: boolean;
  load: (w: Phase8World) => Promise<{ response: Response; html: string }>;
}

async function buildPhase8World(): Promise<Phase8World> {
  const { a, b, parentId } = await replyPair("ui8");
  const replyId = async (text: string): Promise<string> =>
    (await sentReply(b, parentId, text)).messageId;
  // Before b reads anything: three replies, each held and confirmed on the web (quick task M1:
  // every reply is held).
  const delivered = await replyId("Réponse livrée, en attente de décision.");
  const accepted = await replyId("Réponse acceptée par son destinataire.");
  const recalled = await replyId("Réponse rappelée par son auteur.");
  const acceptedOnWeb = await post(
    `/messages/${accepted}/accepter`,
    {},
    { cookie: a.cookie },
  );
  if (acceptedOnWeb.status !== 303) {
    throw new Error("accept refused");
  }
  const recalledOnWeb = await recallOnWeb(b, recalled);
  if (recalledOnWeb.status !== 303) {
    throw new Error("recall refused");
  }
  // Then b reads: the next replies are held for the web.
  const open = await heldReply(
    b,
    parentId,
    "Réponse en attente de confirmation.",
  );

  const capped = await replyPair("ui8-cap");
  const cappedHeld = await heldReply(
    capped.b,
    capped.parentId,
    "Réponse bloquée par le plafond.",
  );
  const gone = await replyPair("ui8-gone");
  const goneHeld = await heldReply(
    gone.b,
    gone.parentId,
    "Réponse dont le message d'origine a disparu.",
  );
  await env.DB.batch([
    env.DB.prepare("DELETE FROM message_key WHERE message_id = ?1").bind(
      gone.parentId,
    ),
    env.DB.prepare("DELETE FROM message WHERE id = ?1").bind(gone.parentId),
  ]);
  return {
    a,
    b,
    open: open.pendingId,
    delivered,
    accepted,
    recalled,
    atCap: {
      path: `/confirmer/${cappedHeld.pendingId}`,
      cookie: capped.b.cookie,
      userId: capped.b.id,
    },
    cannotLeave: {
      path: `/confirmer/${goneHeld.pendingId}`,
      cookie: gone.b.cookie,
    },
  };
}

const PHASE8_CASES: Phase8Case[] = [
  {
    name: "/confirmer/:id, a held reply",
    status: 200,
    shell: "focus",
    primary: 1,
    load: async (w) => fetched(`/confirmer/${w.open}`, w.b.cookie),
  },
  {
    name: "POST /confirmer/:id/envoyer, a reply at the hourly cap (409)",
    status: 409,
    shell: "focus",
    primary: 1,
    load: async (w) => {
      await fillSendBucket(w.atCap.userId);
      return posted(`${w.atCap.path}/envoyer`, w.atCap.cookie);
    },
  },
  {
    name: "/confirmer/:id, a reply whose original is gone, before the confirmation",
    status: 200,
    shell: "focus",
    primary: 1,
    load: async (w) => fetched(w.cannotLeave.path, w.cannotLeave.cookie),
  },
  {
    name: "POST /confirmer/:id/envoyer, a reply that can no longer leave (409)",
    status: 409,
    shell: "app",
    primary: 0,
    load: async (w) =>
      posted(`${w.cannotLeave.path}/envoyer`, w.cannotLeave.cookie),
  },
  {
    name: "/envois-en-attente, with a held reply",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) => fetched("/envois-en-attente", w.b.cookie),
  },
  {
    name: "/messages, with reply rows",
    status: 200,
    shell: "app",
    primary: 0,
    copy: true,
    load: async (w) => fetched("/messages", w.a.cookie),
  },
  {
    name: "/messages/:id, a reply to decide",
    status: 200,
    shell: "focus",
    primary: 1,
    copy: true,
    load: async (w) => fetched(`/messages/${w.delivered}`, w.a.cookie),
  },
  {
    name: "/messages/:id, a reply to read",
    status: 200,
    shell: "app",
    primary: 0,
    copy: true,
    load: async (w) => fetched(`/messages/${w.accepted}`, w.a.cookie),
  },
  {
    name: "/messages/:id, a recalled reply (404)",
    status: 404,
    shell: "app",
    primary: 0,
    load: async (w) => fetched(`/messages/${w.recalled}`, w.a.cookie),
  },
  {
    name: "/envois, with reply rows",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) => fetched("/envois", w.b.cookie),
  },
  {
    name: "/envois/:id, a delivered reply",
    status: 200,
    shell: "app",
    primary: 0,
    copy: true,
    load: async (w) => fetched(`/envois/${w.delivered}`, w.b.cookie),
  },
  {
    name: "/envois/:id, a recalled reply",
    status: 200,
    shell: "app",
    primary: 0,
    copy: true,
    load: async (w) => fetched(`/envois/${w.recalled}`, w.b.cookie),
  },
];

describe("phase 8 pages", { timeout: 120_000 }, () => {
  let w: Phase8World;
  beforeAll(async () => {
    w = await buildPhase8World();
  });

  it("holds every page and state of a reply to the page contract, copy policy only where a page holds a copy button", async () => {
    const all: string[] = [];
    for (const row of PHASE8_CASES) {
      const { response, html } = await row.load(w);
      all.push(
        ...violations(
          row.name,
          {
            name: row.name,
            status: row.status,
            shell: row.shell,
            primary: row.primary,
            csp: row.copy ? "copy" : undefined,
            noDanger: true,
          },
          response,
          html,
        ),
      );
    }
    expect(all).toEqual([]);
  });

  it("names the reply on the pages that show one", async () => {
    for (const name of [
      "/confirmer/:id, a held reply",
      "/envois-en-attente, with a held reply",
      "/messages, with reply rows",
      "/messages/:id, a reply to decide",
      "/messages/:id, a reply to read",
      "/envois, with reply rows",
      "/envois/:id, a delivered reply",
    ]) {
      const row = PHASE8_CASES.find((candidate) => candidate.name === name);
      const { html } = await (row as Phase8Case).load(w);
      expect(decode(html).toLowerCase(), name).toContain("réponse");
    }
  });

  it("lists twelve pages and states", () => {
    expect(PHASE8_CASES).toHaveLength(12);
    expect(PHASE8_CASES.filter((row) => row.status !== 200)).toHaveLength(3);
  });
});

// Phase 9 (plan 09-05): the skill deposit under the same contract, in each of its states (empty, form,
// refusal, too large, cap, cross-origin). The app shell, no script, no copy button, no danger button,
// the exact count of primary buttons: one on the form and its re-renders, none on the empty state.
interface Phase9Case {
  name: string;
  status: number;
  shell: "focus" | "app";
  primary?: number;
  // The manifest of a skill carries a copy button: its pages take the copy policy (plan 09-06).
  csp?: "copy";
  load: (w: Phase9World) => Promise<{ response: Response; html: string }>;
}

interface Phase9World {
  a: ClaudeAccount;
  contact: string;
  lonely: ClaudeAccount;
  capped: ClaudeAccount;
  cappedContact: string;
  // Plan 09-06: a skill to examine, an installed one (message and skill pages), a withdrawn one and
  // one marked removed, all of the same reader.
  reader: ClaudeAccount;
  delivered: string;
  installedMessage: string;
  installId: string;
  withdrawnId: string;
  removedId: string;
  installedReader: ClaudeAccount;
  withdrawnReader: ClaudeAccount;
  removedReader: ClaudeAccount;
  // Plan 09-07: the sender of the delivered skill (its page and the list), and a person with no install.
  senderSkillId: string;
  // Plan 09-09: a new version waiting for the reader who installed the previous one, and an install
  // that a newer version replaced.
  versionMessage: string;
  versionReader: ClaudeAccount;
  replacedId: string;
  replacedReader: ClaudeAccount;
  // Plan 09-09: a skill its sender can withdraw (the confirmation page) and one already withdrawn.
  withdrawableId: string;
  withdrawableSender: ClaudeAccount;
  withdrawnMessageId: string;
  withdrawnSender: ClaudeAccount;
}

async function contactOf(owner: string, other: string): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
  )
    .bind(owner, other)
    .first<{ id: string }>();
  return String(row?.id);
}

async function buildPhase9World(): Promise<Phase9World> {
  const pair = await skillPair("ui9");
  const capped = await skillPair("ui9-cap");
  const cappedContact = await contactOf(capped.a.id, capped.b.id);
  for (let n = 0; n < 3; n += 1) {
    const held = await postMultipart(
      "/skills/envoyer",
      {
        fields: {
          contact: cappedContact,
          skill_text: sampleSkill(`ui9-plafond-${n}`),
        },
      },
      { cookie: capped.a.cookie },
    );
    if (held.status !== 303) {
      throw new Error("deposit refused");
    }
  }
  const delivered = await deliveredSkill(pair, sampleSkill("ui9-a-examiner"));
  const installed = await installedSkillPair("ui9-inst");
  const withdrawn = await installedSkillPair("ui9-with");
  const removed = await installedSkillPair("ui9-rem");
  await env.DB.prepare(
    "UPDATE skill_install SET withdrawn_at = ?1 WHERE id = ?2",
  )
    .bind(Date.now(), withdrawn.installId)
    .run();
  await env.DB.prepare(
    `UPDATE skill_install SET removed_at = ?1, purged_at = ?1, ciphertext = NULL, wrap = NULL,
            wrap_ref = NULL WHERE id = ?2`,
  )
    .bind(Date.now(), removed.installId)
    .run();
  const next = (name: string) => `${sampleSkill(name)}\nUne ligne de plus.\n`;
  const versioned = await installedSkillPair("ui9-ver", sampleSkill("ui9-ver"));
  const versionDelivered = await deliveredSkill(versioned, next("ui9-ver"));
  const replaced = await installedSkillPair("ui9-rpl", sampleSkill("ui9-rpl"));
  const replacedNext = await deliveredSkill(replaced, next("ui9-rpl"));
  if ((await installOnWeb(replaced.b, replacedNext.messageId)).status !== 303) {
    throw new Error("replacement install refused");
  }
  const withdrawable = await installedSkillPair("ui9-wdb");
  const gone = await installedSkillPair("ui9-wdn");
  const withdrawal = await post(
    `/envois/${gone.messageId}/retirer`,
    {},
    { cookie: gone.a.cookie },
  );
  if (withdrawal.status !== 303) {
    throw new Error("withdrawal refused");
  }
  return {
    a: pair.a,
    contact: await contactOf(pair.a.id, pair.b.id),
    lonely: await accountWithClaude("ui9-lonely", "Personne Seule"),
    capped: capped.a,
    cappedContact,
    reader: pair.b,
    delivered: delivered.messageId,
    installedMessage: installed.messageId,
    installId: installed.installId,
    withdrawnId: withdrawn.installId,
    removedId: removed.installId,
    installedReader: installed.b,
    withdrawnReader: withdrawn.b,
    removedReader: removed.b,
    senderSkillId: delivered.messageId,
    versionMessage: versionDelivered.messageId,
    versionReader: versioned.b,
    replacedId: replaced.installId,
    replacedReader: replaced.b,
    withdrawableId: withdrawable.messageId,
    withdrawableSender: withdrawable.a,
    withdrawnMessageId: gone.messageId,
    withdrawnSender: gone.a,
  };
}

const PHASE9_CASES: Phase9Case[] = [
  {
    name: "/skills/envoyer, with contacts",
    status: 200,
    shell: "app",
    primary: 1,
    load: async (w) => fetched("/skills/envoyer", w.a.cookie),
  },
  {
    name: "/skills/envoyer, no contact",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) => fetched("/skills/envoyer", w.lonely.cookie),
  },
  {
    name: "POST /skills/envoyer, a refused skill (422)",
    status: 422,
    shell: "app",
    primary: 1,
    load: async (w) => {
      const response = await postMultipart(
        "/skills/envoyer",
        { fields: { contact: w.contact, skill_text: "Pas d'en-tête.\n" } },
        { cookie: w.a.cookie },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "POST /skills/envoyer, a file that is not SKILL.md (422)",
    status: 422,
    shell: "app",
    primary: 1,
    load: async (w) => {
      const response = await postMultipart(
        "/skills/envoyer",
        {
          fields: { contact: w.contact },
          file: { field: "skill_file", name: "ton.zip", bytes: "PK" },
        },
        { cookie: w.a.cookie },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "POST /skills/envoyer, too large (413)",
    status: 413,
    shell: "app",
    primary: 1,
    load: async (w) => {
      const response = await postMultipart(
        "/skills/envoyer",
        {
          fields: { contact: w.contact },
          file: {
            field: "skill_file",
            name: "SKILL.md",
            bytes: new Uint8Array(300_100).fill(0x61),
          },
        },
        { cookie: w.a.cookie },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "POST /skills/envoyer, the held-request cap (409)",
    status: 409,
    shell: "app",
    primary: 1,
    load: async (w) => {
      const response = await postMultipart(
        "/skills/envoyer",
        {
          fields: {
            contact: w.cappedContact,
            skill_text: sampleSkill("ui9-plafond-x"),
          },
        },
        { cookie: w.capped.cookie },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "POST /skills/envoyer, cross-origin (403)",
    status: 403,
    shell: "app",
    load: async (w) => {
      const response = await postMultipart(
        "/skills/envoyer",
        { fields: { contact: w.contact, skill_text: sampleSkill("ui9-x") } },
        { cookie: w.a.cookie, headers: { Origin: "https://evil.example" } },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "/messages/:id, a skill to examine",
    status: 200,
    shell: "focus",
    primary: 1,
    csp: "copy",
    load: async (w) => fetched(`/messages/${w.delivered}`, w.reader.cookie),
  },
  {
    name: "/messages/:id, an installed skill",
    status: 200,
    shell: "app",
    primary: 1,
    load: async (w) =>
      fetched(`/messages/${w.installedMessage}`, w.installedReader.cookie),
  },
  {
    name: "/skills/:id, installed",
    status: 200,
    shell: "app",
    primary: 1,
    csp: "copy",
    load: async (w) =>
      fetched(`/skills/${w.installId}`, w.installedReader.cookie),
  },
  {
    name: "/skills/:id, withdrawn by the sender",
    status: 200,
    shell: "app",
    primary: 0,
    csp: "copy",
    load: async (w) =>
      fetched(`/skills/${w.withdrawnId}`, w.withdrawnReader.cookie),
  },
  {
    name: "/messages/:id, a new version of an installed skill",
    status: 200,
    shell: "focus",
    primary: 1,
    csp: "copy",
    load: async (w) =>
      fetched(`/messages/${w.versionMessage}`, w.versionReader.cookie),
  },
  {
    name: "/skills/:id, replaced by a newer version",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) =>
      fetched(`/skills/${w.replacedId}`, w.replacedReader.cookie),
  },
  {
    name: "/skills/:id, marked removed",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) =>
      fetched(`/skills/${w.removedId}`, w.removedReader.cookie),
  },
  {
    name: "/skills/:id, unknown (404)",
    status: 404,
    shell: "app",
    load: async (w) =>
      fetched("/skills/sk_AAAAAAAAAAAAAAAAAAAAAA", w.installedReader.cookie),
  },
  // Plan 09-07: the list of the received skills (with installs, empty) and the sender's page of a skill.
  {
    name: "/skills, with installs",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) => fetched("/skills", w.installedReader.cookie),
  },
  {
    name: "/skills, empty",
    status: 200,
    shell: "app",
    primary: 0,
    load: async (w) => fetched("/skills", w.lonely.cookie),
  },
  {
    name: "/envois/:id/retirer, a skill to withdraw",
    status: 200,
    shell: "focus",
    primary: 1,
    load: async (w) =>
      fetched(
        `/envois/${w.withdrawableId}/retirer`,
        w.withdrawableSender.cookie,
      ),
  },
  {
    name: "/envois/:id, a withdrawn skill",
    status: 200,
    shell: "app",
    primary: 0,
    // The receipt hash of a skill whose text is gone keeps its copy button.
    csp: "copy",
    load: async (w) =>
      fetched(`/envois/${w.withdrawnMessageId}`, w.withdrawnSender.cookie),
  },
  {
    name: "/envois/:id, the sender's skill",
    status: 200,
    shell: "app",
    csp: "copy",
    load: async (w) => fetched(`/envois/${w.senderSkillId}`, w.a.cookie),
  },
];

describe("phase 9 pages", { timeout: 120_000 }, () => {
  let w: Phase9World;
  beforeAll(async () => {
    w = await buildPhase9World();
  });

  it("holds the skill deposit and its refusals to the page contract", async () => {
    const all: string[] = [];
    for (const row of PHASE9_CASES) {
      const { response, html } = await row.load(w);
      all.push(
        ...violations(
          row.name,
          {
            name: row.name,
            status: row.status,
            shell: row.shell,
            primary: row.primary,
            csp: row.csp,
            noDanger: true,
          },
          response,
          html,
        ),
      );
    }
    expect(all).toEqual([]);
  });

  it("lists twenty pages and states, six of them refusals", () => {
    expect(PHASE9_CASES).toHaveLength(20);
    expect(PHASE9_CASES.filter((row) => row.status !== 200)).toHaveLength(6);
  });

  it("sends a visitor without a session to /connexion?next=/skills/envoyer, on GET and on POST", async () => {
    const asked = await SELF.fetch(`${BASE}/skills/envoyer`, {
      redirect: "manual",
    });
    await asked.text();
    expect(asked.status).toBe(302);
    expect(asked.headers.getSetCookie()).toEqual([]);
    expect(asked.headers.get("location")).toBe(
      `/connexion?next=${encodeURIComponent("/skills/envoyer")}`,
    );
    expect(safeNext("/skills/envoyer")).toBe("/skills/envoyer");
    const posted = await postMultipart("/skills/envoyer", {
      fields: { skill_text: sampleSkill("ui9-visiteur") },
    });
    await posted.text();
    expect(posted.status).toBe(302);
    expect(posted.headers.get("location")).toBe(
      `/connexion?next=${encodeURIComponent("/skills/envoyer")}`,
    );
  });
});

describe("the probe status page in the shared shell", () => {
  it("shows its two counters as figures inside dl.facts, with attribute-free dt and dd", async () => {
    const fixtures = await buildFixtures();
    const { html } = await page(`/spike/sonde/${fixtures.probeId}`);
    expect(html).toContain('<dl class="facts facts--figures">');
    expect(html).toMatch(/<\/dt><dd>0<\/dd>/);
    expect((html.match(/<dt>/g) ?? []).length).toBe(2);
    expect((html.match(/<dd>/g) ?? []).length).toBe(2);
    expect(decode(html)).toContain(
      "<title>Sonde d'image Markdown — HopBrief</title>",
    );
    expect(html).not.toContain('aria-current="page"');
  });
});
