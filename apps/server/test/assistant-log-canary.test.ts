// Content hygiene of the phase-11 flows (plan 11-07, decisions F8 and G22, invariant I5, threat
// T-11-26). The client of an assistant is declared by the assistant, not by this service: its name,
// its redirect URIs, its client id (a CIMD document URL for ChatGPT) and the callback id inside a
// redirect path all reach the server. Canaries are placed in the client name, in the redirect path
// and in the callback id, then the journeys run: the CIMD flow of ChatGPT, a DCR flow per kind
// (chatgpt, lechat confidential, other), one tracer receive / read / held send / confirmed send on a
// non-Claude grant, and a GET of the three guide pages and of the connected-assistants page.
// No captured console line carries a canary, a redirect host, a CIMD URL or a client id; the
// assistant appears only as one of the closed enum values (the five kinds and « legacy »); the
// capture is not empty: the lines that must exist do exist, so the scan can fail.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { ASSISTANT_KINDS } from "../src/oauth/assistant.ts";
import {
  BASE,
  captureConsole,
  exchangeCode,
  mcpRpc,
  pkcePair,
  registerClient,
  signInTestUser,
  startAuthorize,
  submitConsent,
} from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { markersOf, openMessage } from "./helpers/phase4.ts";
import {
  acceptOnWeb,
  CHATGPT_CIMD_ID,
  registerConfidentialClient,
  tokenWithBasic,
  userIdOf,
} from "./helpers/phase11.ts";
import { freshEmail, page, post } from "./helpers/signin.ts";

// Distinct from every value of the other suites: the client name, the callback id of the ChatGPT
// redirect path and the path of the Le Chat redirect.
const CANARY_NAME = "CanaryClient7f3a";
const CANARY_CALLBACK_ID = "canarycb7f3a";
const CANARY_LECHAT_PATH = "canary7f3a";
const CANARY_BRIEF = "CANARY-11-07-BRIEF";
const CANARY_BACK = "CANARY-11-07-BACK";

const CHATGPT_REDIRECT = `https://chatgpt.com/connector/oauth/${CANARY_CALLBACK_ID}`;
const LECHAT_REDIRECT = `https://chat.mistral.ai/oauth/${CANARY_LECHAT_PATH}`;
const OTHER_REDIRECT = `https://assistant.example/${CANARY_LECHAT_PATH}`;

// What no log line may carry, compared in lower case. The CIMD URL contains « chatgpt.com » and
// « oauth/client.json ».
const NEEDLES = [
  CANARY_NAME,
  CANARY_CALLBACK_ID,
  CANARY_LECHAT_PATH,
  "chatgpt.com",
  "mistral.ai",
  "assistant.example",
  "oauth/client.json",
].map((needle) => needle.toLowerCase());

let capture: ReturnType<typeof captureConsole> | null = null;
afterEach(() => {
  capture?.restore();
  capture = null;
  vi.restoreAllMocks();
});

// Serves a CIMD document of ChatGPT's shape whose name and redirect path carry the canaries.
// Every other URL goes to the original fetch.
function canaryCimdSpy(): { seen: string[] } {
  const original = globalThis.fetch;
  const seen: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        input instanceof Request ? input.url : new URL(input).toString();
      if (url === CHATGPT_CIMD_ID) {
        seen.push(url);
        return new Response(
          JSON.stringify({
            client_id: CHATGPT_CIMD_ID,
            client_name: CANARY_NAME,
            redirect_uris: [CHATGPT_REDIRECT],
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return original(input, init);
    },
  );
  return { seen };
}

interface Connected {
  account: ClaudeAccount;
  clientId: string;
}

// The authorization code + PKCE flow of a known client for a named account; the token endpoint is
// called with the secret in HTTP Basic when the client is confidential.
async function connect(args: {
  prefix: string;
  clientId: string;
  redirectUri: string;
  secret?: string;
  name?: string;
}): Promise<Connected> {
  const email = freshEmail(args.prefix);
  const name = args.name ?? "Personne Canari";
  const cookie = await signInTestUser(email, name);
  const id = await userIdOf(email);
  const { verifier, challenge } = await pkcePair();
  const start = await startAuthorize(
    {
      clientId: args.clientId,
      redirectUri: args.redirectUri,
      challenge,
      state: `state-p11-07-${crypto.randomUUID().slice(0, 12)}`,
    },
    { session: cookie },
  );
  expect(start.status, `authorize ${args.prefix}`).toBe(200);
  const consent = await submitConsent({
    url: start.url,
    cookie: start.cookie,
    handle: start.handle,
    decision: "approve",
    accountProof: start.accountProof,
  });
  expect(consent.status, `consent ${args.prefix}`).toBe(302);
  const code = new URL(
    consent.location ?? "http://invalid.test",
  ).searchParams.get("code");
  expect(code, `code ${args.prefix}`).toBeTruthy();
  const tokens =
    args.secret === undefined
      ? await exchangeCode({
          clientId: args.clientId,
          code: String(code),
          verifier,
          redirectUri: args.redirectUri,
        })
      : await tokenWithBasic(
          {
            grant_type: "authorization_code",
            code: String(code),
            redirect_uri: args.redirectUri,
            code_verifier: verifier,
            resource: `${BASE}/mcp`,
          },
          args.clientId,
          args.secret,
        );
  expect(tokens.status, `token ${args.prefix}`).toBe(200);
  const token = String(tokens.json.access_token);
  const ping = await mcpRpc(
    token,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "ping", arguments: {} },
    },
    { protocolVersion: "2025-06-18" },
  );
  expect(ping.status, `ping ${args.prefix}`).toBe(200);
  return {
    account: { id, email, name, cookie, token },
    clientId: args.clientId,
  };
}

async function dcrConnect(
  prefix: string,
  redirectUri: string,
): Promise<Connected> {
  const registered = await registerClient([redirectUri], CANARY_NAME);
  expect(registered.status).toBe(201);
  return connect({
    prefix,
    clientId: registered.client.client_id,
    redirectUri,
  });
}

describe("the phase-11 flows over their whole journey", {
  timeout: 240_000,
}, () => {
  it("leaves no client name, redirect host or path, client id, CIMD URL or callback id in any log line, and the assistant only as a closed enum value", async () => {
    capture = captureConsole();

    // 1. The CIMD flow of ChatGPT: the Worker fetches the document at the client id.
    const spy = canaryCimdSpy();
    const cimd = await connect({
      prefix: "p11-07-cimd",
      clientId: CHATGPT_CIMD_ID,
      redirectUri: CHATGPT_REDIRECT,
    });
    expect(spy.seen, "the CIMD document was fetched").toContain(
      CHATGPT_CIMD_ID,
    );
    vi.restoreAllMocks();

    // 2. A DCR flow per kind: public chatgpt, confidential lechat, public other.
    const chatgpt = await dcrConnect("p11-07-dcr-chatgpt", CHATGPT_REDIRECT);
    const confidential = await registerConfidentialClient(
      [LECHAT_REDIRECT],
      CANARY_NAME,
    );
    expect(confidential.status).toBe(201);
    const lechat = await connect({
      prefix: "p11-07-dcr-lechat",
      clientId: confidential.clientId,
      redirectUri: LECHAT_REDIRECT,
      secret: confidential.clientSecret,
    });
    const other = await dcrConnect("p11-07-dcr-other", OTHER_REDIRECT);
    for (const connected of [cimd, chatgpt, lechat, other]) {
      expect(connected.account.token.length).toBeGreaterThan(10);
    }

    // 3. One tracer journey on a non-Claude grant: Léa (Claude) briefs Paul (the ChatGPT DCR
    // client above, with its own contact pair), Paul lists, accepts on the web, reads, then a send
    // of his is held and he confirms it on the web.
    const lea = await accountWithClaude("p11-07-lea", "Léa Expéditrice");
    const paul = chatgpt.account;
    await insertContactPair(lea.id, paul.id);
    const sent = await callTool(lea.token, "send_message", {
      to: paul.email,
      ...sampleBrief(CANARY_BRIEF),
    });
    expect(sent.isError).toBe(false);
    const messageId = String(sent.structured?.messageId);
    const listed = await callTool(paul.token, "list_inbox", {});
    expect(listed.isError).toBe(false);
    expect(listed.text).toContain(messageId);
    await acceptOnWeb(paul, messageId);
    const opened = await openMessage(paul.token, messageId);
    expect(opened.isError).toBe(false);
    expect(markersOf(opened.text).inside).toContain(CANARY_BRIEF);
    await env.DB.prepare("DELETE FROM rate_bucket").run();
    const held = await callTool(paul.token, "send_message", {
      to: lea.email,
      ...sampleBrief(CANARY_BACK),
    });
    expect(held.structured?.status).toBe("pending");
    const pendingId = String(held.structured?.confirmationUrl).split("/").pop();
    expect(
      (await page(`/confirmer/${pendingId}`, paul.cookie)).response.status,
    ).toBe(200);
    expect(
      (
        await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: paul.cookie },
        )
      ).status,
    ).toBe(303);

    // 4. The guides and the connected-assistants page.
    for (const path of [
      "/assistants",
      "/assistants/chatgpt",
      "/assistants/le-chat",
    ]) {
      const guide = await page(path);
      expect(guide.response.status, path).toBe(200);
    }
    const devices = await page("/appareils", paul.cookie);
    expect(devices.response.status).toBe(200);
    expect(
      devices.html,
      "positive control: the connected assistants page",
    ).toContain("Assistants connectés");

    // Logs.
    const lines = capture.lines;
    expect(lines.length).toBeGreaterThan(40);
    const text = capture.text().toLowerCase();
    for (const needle of NEEDLES) {
      expect(text, `a log line carries ${needle}`).not.toContain(needle);
    }
    for (const value of [cimd, chatgpt, lechat, other].map((c) => c.clientId)) {
      expect(text, "a log line carries a client id").not.toContain(
        value.toLowerCase(),
      );
    }
    const assistants = new Set<string>();
    const events = new Set<string>();
    const routes = new Set<string>();
    for (const line of lines) {
      const raw = JSON.parse(line) as Record<string, unknown>;
      const parsed = LogEventSchema.safeParse(raw);
      expect(
        parsed.success,
        `line outside the schema: ${line.slice(0, 80)}`,
      ).toBe(true);
      if (typeof raw.assistant === "string") {
        assistants.add(raw.assistant);
      }
      if (parsed.success) {
        events.add(parsed.data.event);
        if (parsed.data.route !== undefined) {
          expect(ROUTE_TEMPLATES).toContain(parsed.data.route);
          routes.add(parsed.data.route);
        }
      }
    }
    // The assistant appears only as one of the six enum values, and the journey produced the
    // values that matter: the proof is not an empty capture.
    const allowed: string[] = [...ASSISTANT_KINDS, "legacy"];
    expect(allowed).toHaveLength(6);
    for (const value of assistants) {
      expect(allowed, `assistant value ${value}`).toContain(value);
    }
    for (const kind of ["claude", "chatgpt", "lechat", "other"]) {
      expect(assistants, `no line with assistant ${kind}`).toContain(kind);
    }
    for (const event of ["authorize_decision", "mcp_request", "http_request"]) {
      expect(events, `no ${event} line over the journey`).toContain(event);
    }
    for (const route of [
      "/assistants",
      "/assistants/chatgpt",
      "/assistants/le-chat",
    ]) {
      expect(routes, `no log line for ${route}`).toContain(route);
    }
  });
});
