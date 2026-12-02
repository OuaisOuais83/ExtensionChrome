import { applyD1Migrations, type D1Migration, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getProbe, isAnthropicEgress } from "../src/spike/image-probe.ts";
import {
  BASE,
  type ConsoleCapture,
  captureConsole,
  connectAndGetToken,
  mcpRpc,
} from "./helpers/oauth-flow.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}

const ANTHROPIC_IP = "160.79.105.10";
const OTHER_IP = "203.0.113.7";

let capture: ConsoleCapture;

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
});

async function createProbeThroughTool(): Promise<{
  probeId: string;
  text: string;
}> {
  const session = await connectAndGetToken();
  const call = await mcpRpc(
    session.accessToken,
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "markdown_image_probe", arguments: {} },
    },
    { protocolVersion: "2025-06-18" },
  );
  expect(call.status).toBe(200);
  const text = call.body?.result?.content?.[0]?.text as string;
  const probeId = call.body?.result?.structuredContent?.probeId as string;
  return { probeId, text };
}

function fetchImage(probeId: string, ip: string | undefined) {
  const headers: Record<string, string> = {};
  if (ip) {
    headers["CF-Connecting-IP"] = ip;
  }
  return SELF.fetch(`${BASE}/p/${probeId}.png`, { headers });
}

describe("isAnthropicEgress", () => {
  it("classifies the 160.79.104.0/21 boundaries and rejects everything else", () => {
    expect(isAnthropicEgress("160.79.104.0")).toBe(true);
    expect(isAnthropicEgress("160.79.111.255")).toBe(true);
    expect(isAnthropicEgress("160.79.103.255")).toBe(false);
    expect(isAnthropicEgress("160.79.112.0")).toBe(false);
    expect(isAnthropicEgress("::1")).toBe(false);
    expect(isAnthropicEgress("160.79.104")).toBe(false);
    expect(isAnthropicEgress("160.79.104.256")).toBe(false);
    expect(isAnthropicEgress(null)).toBe(false);
    expect(isAnthropicEgress(undefined)).toBe(false);
  });
});

describe("markdown_image_probe tool", () => {
  it("is listed with write, non-destructive annotations and a title", async () => {
    const session = await connectAndGetToken();
    const list = await mcpRpc(
      session.accessToken,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    expect(list.status).toBe(200);
    const tools = list.body?.result?.tools as {
      name: string;
      title?: string;
      annotations?: {
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
        title?: string;
      };
    }[];
    const probe = tools.find((tool) => tool.name === "markdown_image_probe");
    expect(probe).toBeDefined();
    expect(probe?.annotations?.readOnlyHint).toBe(false);
    expect(probe?.annotations?.destructiveHint).toBe(false);
    expect(probe?.title ?? probe?.annotations?.title).toBeTruthy();
  });

  it("returns a Markdown image on our host and writes a row with both counters at 0", async () => {
    const { probeId, text } = await createProbeThroughTool();
    expect(probeId).toMatch(/^[0-9a-f]{32}$/);
    expect(text).toContain("![");
    expect(text).toContain(`(${BASE}/p/${probeId}.png)`);
    expect(text).toContain(`${BASE}/spike/sonde/${probeId}`);

    const row = await getProbe(env.DB, probeId);
    expect(row).not.toBeNull();
    expect(row?.hits_anthropic).toBe(0);
    expect(row?.hits_other).toBe(0);
    expect(row?.first_hit_at).toBeNull();
    expect(row?.last_hit_at).toBeNull();
  });
});

describe("GET /p/:file", () => {
  it("counts an Anthropic-range fetch and an other fetch separately and sets the timestamps", async () => {
    const { probeId } = await createProbeThroughTool();

    const fromAnthropic = await fetchImage(probeId, ANTHROPIC_IP);
    expect(fromAnthropic.status).toBe(200);
    expect(fromAnthropic.headers.get("content-type")).toBe("image/png");
    expect(fromAnthropic.headers.get("cache-control")).toContain("no-store");
    expect((await fromAnthropic.arrayBuffer()).byteLength).toBeGreaterThan(0);

    let row = await getProbe(env.DB, probeId);
    expect(row?.hits_anthropic).toBe(1);
    expect(row?.hits_other).toBe(0);

    const fromElsewhere = await fetchImage(probeId, OTHER_IP);
    expect(fromElsewhere.status).toBe(200);
    await fromElsewhere.arrayBuffer();

    row = await getProbe(env.DB, probeId);
    expect(row?.hits_anthropic).toBe(1);
    expect(row?.hits_other).toBe(1);
    expect(row?.first_hit_at).not.toBeNull();
    expect(row?.last_hit_at).not.toBeNull();
    expect(row?.last_hit_at as number).toBeGreaterThanOrEqual(
      row?.first_hit_at as number,
    );
  });

  it("counts a fetch without CF-Connecting-IP as other and ignores the query string", async () => {
    const { probeId } = await createProbeThroughTool();
    const response = await SELF.fetch(`${BASE}/p/${probeId}.png?x=secret`);
    await response.arrayBuffer();
    const row = await getProbe(env.DB, probeId);
    expect(row?.hits_other).toBe(1);
    expect(row?.hits_anthropic).toBe(0);
  });

  it("answers 200 for an unknown valid id without creating a row, and 404 for an invalid name", async () => {
    const unknown = "0123456789abcdef0123456789abcdef";
    const response = await fetchImage(unknown, OTHER_IP);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    await response.arrayBuffer();
    expect(await getProbe(env.DB, unknown)).toBeNull();
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM image_probe WHERE probe_id = ?1",
    )
      .bind(unknown)
      .first<{ n: number }>();
    expect(count?.n).toBe(0);

    const invalid = await SELF.fetch(`${BASE}/p/not-a-probe.png`);
    expect(invalid.status).toBe(404);
    await invalid.text();
  });

  it("logs the route template, never the probe id, and never log_rejected", async () => {
    const { probeId } = await createProbeThroughTool();
    capture.lines.length = 0;
    const response = await fetchImage(probeId, ANTHROPIC_IP);
    await response.arrayBuffer();

    const text = capture.text();
    expect(text).not.toContain(probeId);
    expect(text).not.toContain(ANTHROPIC_IP);
    expect(text).not.toContain("log_rejected");
    const entries = capture.lines
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line) as { event: string; route?: string });
    expect(
      entries.some(
        (entry) => entry.event === "http_request" && entry.route === "/p/:file",
      ),
    ).toBe(true);
  });
});

function decodeEntities(html: string): string {
  return html.replace(/&#(\d+);/g, (_, code) =>
    String.fromCharCode(Number(code)),
  );
}

describe("GET /spike/sonde/:id", () => {
  it("shows both counters read back from D1 in French", async () => {
    const { probeId } = await createProbeThroughTool();
    await (await fetchImage(probeId, ANTHROPIC_IP)).arrayBuffer();
    await (await fetchImage(probeId, OTHER_IP)).arrayBuffer();

    const response = await SELF.fetch(`${BASE}/spike/sonde/${probeId}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = decodeEntities(await response.text());
    expect(html).toMatch(
      /<html lang="fr" data-theme="(?:sombre|clair|systeme)">/,
    );
    expect(html).toContain("Sonde d'image Markdown");
    expect(html).toMatch(
      /Chargements depuis l'infrastructure d'Anthropic[^<]*<\/dt>\s*<dd>1<\/dd>/,
    );
    expect(html).toMatch(/Autres chargements[^<]*<\/dt>\s*<dd>1<\/dd>/);
  });

  it("answers 404 in French for an unknown id and for a malformed one", async () => {
    const unknown = await SELF.fetch(
      `${BASE}/spike/sonde/0123456789abcdef0123456789abcdef`,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toBe("Sonde inconnue.");

    const malformed = await SELF.fetch(`${BASE}/spike/sonde/not-hex`);
    expect(malformed.status).toBe(404);
    await malformed.text();
  });

  it("sends a restrictive CSP and nosniff", async () => {
    const { probeId } = await createProbeThroughTool();
    const response = await SELF.fetch(`${BASE}/spike/sonde/${probeId}`);
    await response.text();
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("logs the route template, never the probe id, and never log_rejected", async () => {
    const { probeId } = await createProbeThroughTool();
    capture.lines.length = 0;
    const response = await SELF.fetch(`${BASE}/spike/sonde/${probeId}`);
    await response.text();

    const text = capture.text();
    expect(text).not.toContain(probeId);
    expect(text).not.toContain("log_rejected");
    const entries = capture.lines
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line) as { event: string; route?: string });
    expect(
      entries.some(
        (entry) =>
          entry.event === "http_request" && entry.route === "/spike/sonde/:id",
      ),
    ).toBe(true);
  });
});
