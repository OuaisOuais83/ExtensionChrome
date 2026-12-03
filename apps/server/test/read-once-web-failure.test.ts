// The web read of a read-once brief erases nothing unless its page was fully built (quick fix
// 2026-12-03-phase10-review-fixes, finding 3, LOW). The thread of the message and the HTML of the
// reading page are built inside consumeReadOnce's render hook, before the batch that erases: a
// failure while building (here, the thread read) leaves the text unread and intact on the server,
// and the next read shows it in full.
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { consumeReadOnce } from "../src/core/read-once.ts";
import worker from "../src/index.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { dbFailingOn } from "./helpers/in-process.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./helpers/phase3.ts";
import { keyCount, messageRow } from "./helpers/phase5.ts";
import { briefPair } from "./helpers/phase10.ts";
import { freshIp, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

async function acceptedReadOnce(
  a: ClaudeAccount,
  b: ClaudeAccount,
  tag: string,
): Promise<string> {
  const sent = await callTool(a.token, "send_message", {
    to: b.email,
    ...sampleBrief(tag),
    read_once: true,
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  const id = String(sent.structured?.messageId);
  const accepted = await post(
    `/messages/${id}/accepter`,
    {},
    { cookie: b.cookie },
  );
  expect(accepted.status).toBe(303);
  return id;
}

async function readOnceColumns(id: string) {
  return env.DB.prepare(
    "SELECT state, read_at, ciphertext IS NULL AS gone FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{ state: string; read_at: number | null; gone: number }>();
}

describe("read once on the web: nothing is erased before the page is built (finding 3)", () => {
  it("a failure of the thread read leaves the text unread and intact, and the next read shows it", async () => {
    const { a, b } = await briefPair("ro-fail");
    const id = await acceptedReadOnce(a, b, "CANARY-RO-FAIL");
    // The thread query of threadFor fails; every other statement runs.
    const failing = {
      ...env,
      DB: dbFailingOn(/OR m\.thread_id = \?1/),
    } as unknown as Env;
    let failed: Response | null = null;
    try {
      failed = await worker.fetch(
        new Request(`${BASE}/messages/${id}/lire`, {
          method: "POST",
          redirect: "manual",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "CF-Connecting-IP": freshIp(),
            Origin: BASE,
            Cookie: b.cookie,
          },
          body: "",
        }),
        failing,
        createExecutionContext(),
      );
    } catch {
      failed = null;
    }
    if (failed !== null) {
      expect(failed.status).not.toBe(200);
      expect(await failed.text()).not.toContain("CANARY-RO-FAIL");
    }
    const row = await readOnceColumns(id);
    expect(row?.read_at).toBeNull();
    expect(row?.state).toBe("accepted");
    expect(row?.gone).toBe(0);
    expect(await keyCount(id)).toBe(1);

    const read = await post(`/messages/${id}/lire`, {}, { cookie: b.cookie });
    expect(read.status).toBe(200);
    expect(await read.text()).toContain("CANARY-RO-FAIL");
    expect((await messageRow(id))?.ciphertext).toBeNull();
  });

  it("consumeReadOnce erases nothing when an asynchronous render rejects", async () => {
    const { a, b } = await briefPair("ro-reject");
    const id = await acceptedReadOnce(a, b, "CANARY-RO-REJECT");
    const ring = await keyringFromEnv(env);
    await expect(
      consumeReadOnce(env.DB, ring, id, b.id, Date.now(), {
        surface: "web",
        render: async () => {
          throw new Error("injected render failure");
        },
      }),
    ).rejects.toThrow("injected render failure");
    const row = await readOnceColumns(id);
    expect(row?.read_at).toBeNull();
    expect(row?.gone).toBe(0);
    expect(await keyCount(id)).toBe(1);
  });
});
