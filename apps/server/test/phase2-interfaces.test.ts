// Wave 0 of phase 3: a typed, running proof that every phase-2 interface the phase builds on
// exists under the name and path recorded in the « Interface reconciliation » table of
// 03-01-SUMMARY.md. Imports are by actual path, so typecheck fails if one disappears.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  type AccountProps,
  AccountPropsSchema,
  resolveAccount,
} from "../src/auth/account.ts";
import {
  isSameOriginPost,
  readSession,
  type SessionUser,
} from "../src/auth/internal.ts";
import { DEFAULT_NEXT, safeNext } from "../src/auth/next-url.ts";
import {
  type EmailSender,
  type MailMessage,
  selectSender,
  testOutbox,
} from "../src/email/sender.ts";
import { checkGrantActive } from "../src/oauth/grants.ts";
import {
  Alert,
  Button,
  Card,
  CommandBlock,
  DefinitionList,
  Details,
  ListRow,
  Tag,
} from "../src/ui/components.tsx";
import {
  fr,
  NAV_ITEMS,
  Page,
  renderPage,
  renderStatus,
  StatusPage,
} from "../src/ui/page.tsx";
import {
  BASE,
  captureConsole,
  connectAndGetToken,
  mcpRpc,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

const COMPONENTS = {
  Alert,
  Button,
  Card,
  CommandBlock,
  DefinitionList,
  Details,
  ListRow,
  Page,
  StatusPage,
  Tag,
} as const;

const FUNCTIONS = {
  captureConsole,
  checkGrantActive,
  connectAndGetToken,
  decode,
  fr,
  isSameOriginPost,
  mcpRpc,
  page,
  post,
  readSession,
  renderPage,
  renderStatus,
  resolveAccount,
  safeNext,
  selectSender,
  signInTestUser,
  testOutbox,
} as const;

describe("phase-2 interfaces used by phase 3", () => {
  it("exports every function and component under its reconciled name", () => {
    for (const [name, value] of Object.entries(FUNCTIONS)) {
      expect(typeof value, name).toBe("function");
    }
    for (const [name, value] of Object.entries(COMPONENTS)) {
      expect(typeof value, name).toBe("function");
    }
    expect(Array.isArray(NAV_ITEMS)).toBe(true);
    expect(BASE).toBe("http://localhost:8787");
  });

  it("keeps the account props strict and typed", () => {
    const props: AccountProps = {
      userId: "user_abcdefgh",
      authorizedAt: new Date().toISOString(),
    };
    expect(AccountPropsSchema.safeParse(props).success).toBe(true);
    expect(
      AccountPropsSchema.safeParse({ ...props, email: "a@b.invalid" }).success,
    ).toBe(false);
  });

  it("holds the Better Auth user table and the phase-2 migrations", async () => {
    const info = await env.DB.prepare('PRAGMA table_info("user")').all<{
      name: string;
    }>();
    const columns = info.results.map((row) => row.name);
    for (const column of ["id", "name", "email", "emailVerified"]) {
      expect(columns).toContain(column);
    }
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    ).all<{ name: string }>();
    const names = tables.results.map((row) => row.name);
    expect(names).toContain("user");
    expect(names).toContain("connector_grant");
  });

  it("reads a named session and resolves the account", async () => {
    const email = freshEmail("iface");
    const cookie = await signInTestUser(email, "Alice Interface");
    const user: SessionUser | null = await readSession(
      env,
      new Request(`${BASE}/messages/x`, { headers: { Cookie: cookie } }),
    );
    expect(user).not.toBeNull();
    expect(user?.email).toBe(email);
    expect(user?.name).toBe("Alice Interface");
    expect(user?.emailVerified).toBe(true);
    expect(typeof user?.id).toBe("string");
    const account = await resolveAccount(env.DB, user?.id ?? "");
    expect(account).toEqual({
      userId: user?.id,
      name: "Alice Interface",
      email,
    });
    expect(
      await readSession(env, new Request(`${BASE}/messages/x`)),
    ).toBeNull();
  });

  it("checks the same origin of a POST", () => {
    const withOrigin = (origin: string) =>
      new Request(`${BASE}/x`, { method: "POST", headers: { Origin: origin } });
    expect(isSameOriginPost(withOrigin("http://localhost:8787"), env)).toBe(
      true,
    );
    expect(isSameOriginPost(withOrigin("https://evil.example"), env)).toBe(
      false,
    );
    expect(
      isSameOriginPost(new Request(`${BASE}/x`, { method: "POST" }), env),
    ).toBe(false);
  });

  it("keeps the next allow-list and its default", () => {
    expect(safeNext("/installer")).toBe("/installer");
    expect(safeNext("https://evil.example")).toBe(DEFAULT_NEXT);
    expect(DEFAULT_NEXT).toBe("/installer");
  });

  it("selects the in-memory e-mail transport under test", () => {
    const sender: EmailSender = selectSender(env);
    expect(sender.transport).toBe("test");
    const outbox: MailMessage[] = testOutbox();
    expect(Array.isArray(outbox)).toBe(true);
  });

  it("connects a Claude and lists the phase-2 tools", async () => {
    const email = freshEmail("iface-mcp");
    const session = await connectAndGetToken({ email });
    expect(session.accessToken.length).toBeGreaterThan(10);
    const listed = await mcpRpc(
      session.accessToken,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    expect(listed.status).toBe(200);
    const tools = (listed.body?.result?.tools ?? []) as { name: string }[];
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("ping");
    expect(names).toContain("whoami");
  });
});
