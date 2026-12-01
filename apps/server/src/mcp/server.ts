import { McpServer } from "@modelcontextprotocol/server";
import type { AccountProps } from "../auth/account.ts";
import { registerFindContactsTool } from "./tools/find-contacts.ts";
import { registerImageProbeTool } from "./tools/image-probe.ts";
import { registerListInboxTool } from "./tools/list-inbox.ts";
import { registerMeasureTextTool } from "./tools/measure-text.ts";
import { registerOpenMessageTool } from "./tools/open-message.ts";
import { registerPingTool } from "./tools/ping.ts";
import { registerSendMessageTool } from "./tools/send-message.ts";
import { registerWhoamiTool } from "./tools/whoami.ts";

// Per-request metadata holder: filled by the handler (client capabilities read from the request)
// and by the server factory (protocol era), read by tools.
export interface RequestMeta {
  era: "legacy" | "modern" | undefined;
  clientCaps: string | undefined;
}

export interface BuildMcpServerArgs {
  props: AccountProps;
  env: Env;
  meta: RequestMeta;
  waitUntil: (promise: Promise<unknown>) => void;
}

// The phase-1 spike tools (markdown_image_probe, measure_text) exist for the plan 01-07
// measurements only (research Pitfall 10): one loads an image from this host and one echoes
// text, neither belongs on the production surface. Fail closed: only the exact value "on"
// enables them; absent, empty or any other value is off. The same predicate guards the spike
// routes in app.ts.
export function spikeToolsEnabled(env: Pick<Env, "SPIKE_TOOLS">): boolean {
  return env.SPIKE_TOOLS === "on";
}

// A fresh, stateless server per request. No `instructions` field: the directory policy forbids
// behavioral instructions in server metadata.
export function buildMcpServer({
  props,
  env,
  meta,
  waitUntil,
}: BuildMcpServerArgs): McpServer {
  const server = new McpServer({
    name: "relay",
    version: "0.1.0",
    title: env.PRODUCT_NAME,
  });
  registerPingTool(server, { props, env, meta });
  registerWhoamiTool(server, { props, env });
  registerFindContactsTool(server, { props, env });
  registerSendMessageTool(server, { props, env, waitUntil });
  registerListInboxTool(server, { props, env });
  registerOpenMessageTool(server, { props, env });
  if (spikeToolsEnabled(env)) {
    registerImageProbeTool(server, { env });
    registerMeasureTextTool(server);
  }
  return server;
}
