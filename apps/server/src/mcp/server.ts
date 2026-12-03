import { McpServer } from "@modelcontextprotocol/server";
import type { AccountProps } from "../auth/account.ts";
import type { RelayToolContext } from "./register.ts";
import { registerFindContactsTool } from "./tools/find-contacts.ts";
import { registerGetBriefTemplateTool } from "./tools/get-brief-template.ts";
import { registerImageProbeTool } from "./tools/image-probe.ts";
import { registerListInboxTool } from "./tools/list-inbox.ts";
import { registerListSentTool } from "./tools/list-sent.ts";
import { registerMeasureTextTool } from "./tools/measure-text.ts";
import { registerOpenMessageTool } from "./tools/open-message.ts";
import { registerPingTool } from "./tools/ping.ts";
import { registerReplyToMessageTool } from "./tools/reply-to-message.ts";
import { registerSendBriefVersionTool } from "./tools/send-brief-version.ts";
import { registerSendMessageTool } from "./tools/send-message.ts";
import { registerSendToListTool } from "./tools/send-to-list.ts";
import { registerSetRemindersTool } from "./tools/set-reminders.ts";
import { registerShareSkillTool } from "./tools/share-skill.ts";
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
  // The verified grant of the connected Claude: the call rate is counted on it (register.ts).
  grantId: string;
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
  grantId,
}: BuildMcpServerArgs): McpServer {
  const server = new McpServer({
    name: "relay",
    version: "0.1.0",
    title: env.PRODUCT_NAME,
  });
  // The production tools all go through registerRelayTool (src/mcp/register.ts): each declares
  // its effect and the egress gate is applied by the wrapper.
  const ctx: RelayToolContext = { props, env, meta, waitUntil, grantId };
  registerPingTool(server, ctx);
  registerWhoamiTool(server, ctx);
  registerFindContactsTool(server, ctx);
  registerGetBriefTemplateTool(server, ctx);
  registerSendMessageTool(server, ctx);
  registerSendBriefVersionTool(server, ctx);
  registerSendToListTool(server, ctx);
  registerReplyToMessageTool(server, ctx);
  registerShareSkillTool(server, ctx);
  registerListInboxTool(server, ctx);
  registerListSentTool(server, ctx);
  registerOpenMessageTool(server, ctx);
  registerSetRemindersTool(server, ctx);
  // The spike tools are not production tools: they stay outside the wrapper and exist only
  // while SPIKE_TOOLS is exactly "on".
  if (spikeToolsEnabled(env)) {
    registerImageProbeTool(server, { env });
    registerMeasureTextTool(server);
  }
  return server;
}
