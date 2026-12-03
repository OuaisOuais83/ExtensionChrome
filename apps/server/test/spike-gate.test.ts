// The phase-1 spike tools and routes are behind SPIKE_TOOLS (plan 04-04, research Pitfall 10):
// fail closed (only the exact value "on" enables them), tested here in-process with env copies.
// The Worker-level tests (image-probe, measure-text, tool-surface) run with the test binding "on"
// and must pass unchanged.
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import { buildMcpServer, spikeToolsEnabled } from "../src/mcp/server.ts";
import { createProbe, getProbe } from "../src/spike/image-probe.ts";

const PRODUCTION_TOOLS = [
  "find_contacts",
  "get_brief_template",
  "list_inbox",
  "list_sent",
  "open_message",
  "ping",
  "reply_to_message",
  "send_brief_version",
  "send_message",
  "send_to_list",
  "set_reminders",
  "share_skill",
  "whoami",
];
const SPIKE_ONLY = ["markdown_image_probe", "measure_text"];

type SpikeSetting = "on" | "off" | "" | "ON" | "true" | undefined;

function envWith(setting: SpikeSetting): Env {
  const copy = { ...env } as Record<string, unknown>;
  if (setting === undefined) {
    delete copy.SPIKE_TOOLS;
  } else {
    copy.SPIKE_TOOLS = setting;
  }
  return copy as unknown as Env;
}

// The same authInfo shape src/mcp/handler.ts builds: extra.relay carries props, env and meta.
async function listToolNames(setting: SpikeSetting): Promise<string[]> {
  const envCopy = envWith(setting);
  const handler = createMcpHandler((rc) => {
    const relay = rc.authInfo?.extra?.relay as {
      props: { userId: string; authorizedAt: string };
      env: Env;
      meta: { era: "legacy" | "modern" | undefined; clientCaps: undefined };
      grantId: string;
    };
    relay.meta.era = rc.era;
    return buildMcpServer({
      props: relay.props,
      env: relay.env,
      meta: relay.meta,
      waitUntil: () => {},
      grantId: relay.grantId,
    });
  });
  const response = await handler.fetch(
    new Request("http://localhost:8787/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
    }),
    {
      authInfo: {
        token: "test-token",
        clientId: "test-client",
        scopes: ["mcp:tools"],
        extra: {
          relay: {
            props: {
              userId: "u-spike-gate-0123456789abcdef",
              authorizedAt: new Date().toISOString(),
            },
            env: envCopy,
            meta: { era: undefined, clientCaps: undefined },
            grantId: "AbCdEfGhIjKlMnOp",
          },
        },
      },
    },
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  const payload = (response.headers.get("content-type") ?? "").includes(
    "text/event-stream",
  )
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter(Boolean)
        .at(-1)
    : text;
  const body = JSON.parse(payload as string);
  return (body.result.tools as Array<{ name: string }>)
    .map((tool) => tool.name)
    .sort();
}

async function route(
  path: string,
  setting: SpikeSetting,
): Promise<{ status: number; body: string }> {
  const response = await app.fetch(
    new Request(`http://localhost:8787${path}`),
    envWith(setting) as never,
    createExecutionContext(),
  );
  return {
    status: response.status,
    body: new TextDecoder().decode(await response.arrayBuffer()),
  };
}

describe("spikeToolsEnabled", () => {
  it("is true only for the exact value on (fail closed)", () => {
    expect(spikeToolsEnabled({ SPIKE_TOOLS: "on" })).toBe(true);
    for (const value of ["off", "", "ON", "true", "1", " on", undefined]) {
      expect(spikeToolsEnabled({ SPIKE_TOOLS: value } as never)).toBe(false);
    }
    expect(spikeToolsEnabled({} as never)).toBe(false);
  });
});

describe("tools/list", () => {
  it("holds exactly the phase tools when SPIKE_TOOLS is off", async () => {
    expect(await listToolNames("off")).toEqual(PRODUCTION_TOOLS);
  });

  it("holds exactly the phase tools when SPIKE_TOOLS is absent", async () => {
    expect(await listToolNames(undefined)).toEqual(PRODUCTION_TOOLS);
  });

  it("holds exactly the phase tools for any value other than on", async () => {
    expect(await listToolNames("")).toEqual(PRODUCTION_TOOLS);
    expect(await listToolNames("ON")).toEqual(PRODUCTION_TOOLS);
  });

  it("adds the two spike tools when SPIKE_TOOLS is on", async () => {
    expect(await listToolNames("on")).toEqual(
      [...PRODUCTION_TOOLS, ...SPIKE_ONLY].sort(),
    );
  });
});

describe("spike routes", () => {
  it("answers the catch-all 404 when SPIKE_TOOLS is off or absent, and writes no probe row", async () => {
    const probeId = await createProbe(env.DB);
    const catchAll = await route("/nope-catch-all", "off");
    expect(catchAll.status).toBe(404);

    for (const setting of ["off", undefined] as const) {
      for (const path of [
        "/spike/corpus/5000",
        `/spike/sonde/${probeId}`,
        `/p/${probeId}.png`,
      ]) {
        const answer = await route(path, setting);
        expect(answer.status, `${path} ${String(setting)}`).toBe(404);
        expect(answer.body).toBe(catchAll.body);
      }
    }
    const row = await getProbe(env.DB, probeId);
    expect(row?.hits_anthropic).toBe(0);
    expect(row?.hits_other).toBe(0);
  });

  it("answers as in phase 1 when SPIKE_TOOLS is on", async () => {
    const probeId = await createProbe(env.DB);
    const corpus = await route("/spike/corpus/5000", "on");
    expect(corpus.status).toBe(200);
    expect(corpus.body.length).toBeGreaterThan(1000);

    const sonde = await route(`/spike/sonde/${probeId}`, "on");
    expect(sonde.status).toBe(200);

    const image = await route(`/p/${probeId}.png`, "on");
    expect(image.status).toBe(200);
    const row = await getProbe(env.DB, probeId);
    expect((row?.hits_anthropic ?? 0) + (row?.hits_other ?? 0)).toBe(1);
  });
});
