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
  registerImageProbeTool(server, { env });
  registerMeasureTextTool(server);
  return server;
}
