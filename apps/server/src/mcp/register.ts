// The one registration path of the connector's production tools (plan 04-05, research Pattern 1,
// decision R12). Every production tool is registered through registerRelayTool and declares what
// it does to the world:
//
//   none              reads or answers with server-authored facts only
//   read-third-party  hands third-party text to Claude (and so records the read)
//   egress            sends something out under the user's name
//   self-setting      writes only the caller's own preference (plan 04.1-02): never a message,
//                     never anything outbound; declared not read-only, not destructive, not
//                     open-world
//
// The egress gate lives here and nowhere else: a tool declared egress supplies the four steps
// prepare, replay, held and commit, and the wrapper decides which one runs (a repeat replays, a
// tainted user is held, otherwise the send commits). An egress definition without those steps does
// not compile, so a future write tool cannot skip the gate. Every call starts with the call rate of
// its grant (plan 04-08) and, whatever its path or its failure, ends with one tool_outcome log line
// (tool name and outcome enum only). An admitted call ends, after its handler, with the reminder
// claim of plan 04.1-01: when messages await the user's decision and none was signalled lately,
// one factual count line is appended as a trailing text block.
import type {
  CallToolResult,
  McpServer,
  ToolAnnotations,
} from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { AccountProps } from "../auth/account.ts";
import { dispatchNotification } from "../core/notify.ts";
import {
  type HeldRequest,
  type HoldCause,
  holdSend,
  type ListHoldInput,
  logHoldRefusal,
  readTaint,
} from "../core/policy/egress.ts";
import { admitCall } from "../core/policy/limits.ts";
import { claimReminder } from "../core/reminders.ts";
import type { PreparedSend } from "../core/send-message.ts";
import { type LogEvent, logEvent } from "../log.ts";
import {
  callRefusedText,
  holdRefusalText,
  pendingCountText,
} from "../read/model-text.ts";
import type { Keyring } from "../vault/vault.ts";
import type { RequestMeta } from "./server.ts";

export type ToolEffect =
  | "none"
  | "read-third-party"
  | "egress"
  | "self-setting";

export type ToolOutcome = NonNullable<LogEvent["toolOutcome"]>;

// What a tool call or an egress step produces: the answer and the closed outcome that is logged.
export interface ToolStep {
  result: CallToolResult;
  outcome: ToolOutcome;
  // Ids of the received messages this answer showed to Claude (plan 04.1-01, decision N3): they are
  // stamped as signalled after the handler, so the reminder does not announce them again. Only
  // list_inbox fills it.
  signalled?: readonly string[];
}

// The deps buildMcpServer has for one request.
export interface RelayToolContext {
  props: AccountProps;
  env: Env;
  meta: RequestMeta;
  // The Worker's ctx.waitUntil, bound: background work that may outlive the answer.
  waitUntil: (promise: Promise<unknown>) => void;
  // The grant of this connected Claude (verified active before the server is built). Required: a
  // context without it does not compile, so no tool can run outside the call rate.
  grantId: string;
}

// A send that is ready to leave: validated, resolved, nothing written yet.
export interface EgressReady {
  prepared: PreparedSend;
  ring: Keyring;
}

// A send to a send list that is ready to be held (plan 10-09, decisions F6, G16): validated, the list
// resolved, nothing written. It has no PreparedSend: no recipient exists until the human confirms, so
// there is nothing to replay and nothing to commit from a model call.
export interface ListEgressReady {
  list: ListHoldInput;
  ring: Keyring;
  // The members who would receive it now: for the held answer only, never a name.
  memberCount: number;
}

export type EgressPrepare =
  | { refusal: ToolStep }
  | { ready: EgressReady }
  | { list: ListEgressReady };

type ToolArgs<Schema extends z.ZodType | undefined> = Schema extends z.ZodType
  ? z.output<Schema>
  : undefined;

type RelayAnnotations = Required<
  Pick<
    ToolAnnotations,
    | "title"
    | "readOnlyHint"
    | "destructiveHint"
    | "idempotentHint"
    | "openWorldHint"
  >
>;

interface BaseToolDefinition<Schema extends z.ZodType | undefined> {
  name: string;
  title: string;
  // A static string: never derived from a user, a contact or a message.
  description: string;
  inputSchema?: Schema;
  outputSchema?: z.ZodType;
  annotations: RelayAnnotations;
  // The fixed answer to an unexpected throw. The error itself is never echoed: it can carry
  // request data.
  failureText: string;
  // Runs (and may log) when the call ended in an unexpected throw.
  onFailure?: () => void;
}

export interface PlainToolDefinition<Schema extends z.ZodType | undefined>
  extends BaseToolDefinition<Schema> {
  effect: "none" | "read-third-party" | "self-setting";
  handler: (args: ToolArgs<Schema>, ctx: RelayToolContext) => Promise<ToolStep>;
}

// When the wrapper holds a new egress for the human (quick task M1, 2026-12-02):
// - "after-read": only while the user is tainted (read window of open_message);
// - "always": every call, tainted or not. For a tool whose recipient is, by construction, the
//   author of a text the user received (reply_to_message): a read window cannot see a text pasted
//   from the web or a text still in the conversation after the window closed.
export type EgressHoldPolicy = "after-read" | "always";

export interface EgressToolDefinition<Schema extends z.ZodType | undefined>
  extends BaseToolDefinition<Schema> {
  effect: "egress";
  // Declared by every egress tool: there is no default.
  holdPolicy: EgressHoldPolicy;
  // Validates and resolves; writes nothing. A refusal is returned as is.
  prepare: (
    args: ToolArgs<Schema>,
    ctx: RelayToolContext,
  ) => Promise<EgressPrepare>;
  // The send already exists (same key or same text): no new egress, answered from the receipt.
  replay: (
    ready: EgressReady,
    ctx: RelayToolContext,
  ) => Promise<CallToolResult>;
  // The user read third-party text recently (or the tool always holds): nothing leaves, the request
  // is held for the human.
  held: (
    ready: EgressReady,
    hold: HeldRequest,
    ctx: RelayToolContext,
  ) => Promise<CallToolResult>;
  // Not tainted and not always held: the send commits.
  commit: (ready: EgressReady, ctx: RelayToolContext) => Promise<ToolStep>;
  // The answer to a held list send (plan 10-09): only a tool declared holdPolicy "always" has one, and
  // only a tool that has one may return { list } from prepare.
  heldList?: (
    ready: ListEgressReady,
    hold: HeldRequest,
    ctx: RelayToolContext,
  ) => Promise<CallToolResult>;
}

export type RelayToolDefinition<Schema extends z.ZodType | undefined> =
  | PlainToolDefinition<Schema>
  | EgressToolDefinition<Schema>;

const TOOL_NAME = /^[a-z0-9_]{1,64}$/;

// Declared effects of the tools registered on a server, for the tests.
const EFFECTS = new WeakMap<McpServer, Map<string, ToolEffect>>();

export function relayToolEffects(
  server: McpServer,
): ReadonlyMap<string, ToolEffect> {
  return EFFECTS.get(server) ?? new Map();
}

// Declared hold policies of the egress tools registered on a server, for the tests.
const HOLD_POLICIES = new WeakMap<McpServer, Map<string, EgressHoldPolicy>>();

export function relayEgressHoldPolicies(
  server: McpServer,
): ReadonlyMap<string, EgressHoldPolicy> {
  return HOLD_POLICIES.get(server) ?? new Map();
}

// Throws at server build time: a mis-declared tool never reaches a client.
function assertDeclaration(
  def: RelayToolDefinition<z.ZodType | undefined>,
): void {
  if (!TOOL_NAME.test(def.name)) {
    throw new Error(`tool_name_invalid:${def.name}`);
  }
  const { readOnlyHint, destructiveHint, openWorldHint } = def.annotations;
  if (def.effect === "none" && readOnlyHint !== true) {
    throw new Error(`tool_effect_none_needs_readonly:${def.name}`);
  }
  if (def.effect === "read-third-party" && readOnlyHint !== false) {
    throw new Error(`tool_effect_read_needs_write_hint:${def.name}`);
  }
  if (def.effect === "egress" && destructiveHint !== true) {
    throw new Error(`tool_effect_egress_needs_destructive:${def.name}`);
  }
  if (
    def.effect === "egress" &&
    def.holdPolicy !== "after-read" &&
    def.holdPolicy !== "always"
  ) {
    throw new Error(`tool_egress_hold_policy_invalid:${def.name}`);
  }
  // A self-setting tool writes (not read-only) but only the caller's own preference: it destroys
  // nothing and reaches nothing outside this service.
  if (
    def.effect === "self-setting" &&
    (readOnlyHint !== false ||
      destructiveHint !== false ||
      openWorldHint !== false)
  ) {
    throw new Error(`tool_effect_self_setting_invalid:${def.name}`);
  }
}

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

// The e-mail that points the person to the list of held sends (UI-SPEC D33): queued after the
// answer, never awaited, never able to change it. A request that already existed, and a row
// suppressed by the 10-minute throttle, send nothing. Shared with the held invitations of
// send_message (plan 06-09), which are held by the tool itself.
export function announceHeldSend(
  ctx: RelayToolContext,
  hold: Pick<HeldRequest, "notification">,
): void {
  const { notification } = hold;
  if (notification?.state === "pending") {
    logEvent({
      event: "notification",
      notifyKind: "send_pending",
      notifyOutcome: "queued",
    });
    ctx.waitUntil(dispatchNotification(ctx.env, notification.id));
  } else if (notification?.state === "suppressed") {
    logEvent({
      event: "notification",
      notifyKind: "send_pending",
      notifyOutcome: "suppressed",
    });
  }
}

// The egress gate (T-04-24). A repeat is no new egress and works while tainted. A tainted user's
// send is held server-side and only the human, on the web, can release it; a tool declared
// holdPolicy "always" is held on every call, tainted or not (quick task M1). A taint that cannot be
// read fails closed: nothing is committed.
// A list send is never replayed (a repeat lands on the identical open request by the dedupe index of
// holdSend), never committed from a model call and always held, whatever the taint (decision F6): a
// fan-out multiplies any exfiltration, so only the web confirmation, which shows every member's
// verified address, can release it (G16). The taint is still read: a failure answers taint_failed and
// nothing is held (fail closed, like every egress). A tool that returns a list without a heldList step
// or without holdPolicy "always" answers its failure text, and nothing is held.
async function runListEgress<Schema extends z.ZodType | undefined>(
  def: EgressToolDefinition<Schema>,
  ready: ListEgressReady,
  ctx: RelayToolContext,
): Promise<ToolStep> {
  const { heldList } = def;
  if (heldList === undefined || def.holdPolicy !== "always") {
    def.onFailure?.();
    return { result: failure(def.failureText), outcome: "failed" };
  }
  const now = Date.now();
  let taint: Awaited<ReturnType<typeof readTaint>>;
  try {
    taint = await readTaint(ctx.env.DB, ready.list.senderId, now);
  } catch {
    def.onFailure?.();
    return { result: failure(def.failureText), outcome: "taint_failed" };
  }
  const cause: HoldCause = taint.cause ?? "always";
  const hold = await holdSend(
    ctx.env.DB,
    ready.ring,
    ready.list,
    taint.sourceSenderId,
    now,
  );
  if (hold.kind === "refused") {
    logHoldRefusal(hold);
    return { result: failure(holdRefusalText(hold)), outcome: "limited" };
  }
  announceHeldSend(ctx, hold);
  return {
    result: await heldList(ready, { ...hold, cause }, ctx),
    outcome: hold.existing ? "held_existing" : "held",
  };
}

async function runEgress<Schema extends z.ZodType | undefined>(
  def: EgressToolDefinition<Schema>,
  args: ToolArgs<Schema>,
  ctx: RelayToolContext,
): Promise<ToolStep> {
  const step = await def.prepare(args, ctx);
  if ("refusal" in step) {
    return step.refusal;
  }
  if ("list" in step) {
    return runListEgress(def, step.list, ctx);
  }
  const { ready } = step;
  if (ready.prepared.existing) {
    return { result: await def.replay(ready, ctx), outcome: "replayed" };
  }
  const now = Date.now();
  let taint: Awaited<ReturnType<typeof readTaint>>;
  try {
    taint = await readTaint(ctx.env.DB, ready.prepared.senderId, now);
  } catch {
    def.onFailure?.();
    return { result: failure(def.failureText), outcome: "taint_failed" };
  }
  if (taint.tainted || def.holdPolicy === "always") {
    // The cause of the hold, for the reason the held answer gives (plan 09-08, S11).
    const cause: HoldCause = taint.cause ?? "always";
    const hold = await holdSend(
      ctx.env.DB,
      ready.ring,
      ready.prepared,
      taint.sourceSenderId,
      now,
    );
    if (hold.kind === "refused") {
      // A cap, decided in D1: nothing was created and no slot is kept. The text names no
      // recipient, title or brief text.
      logHoldRefusal(hold);
      return { result: failure(holdRefusalText(hold)), outcome: "limited" };
    }
    announceHeldSend(ctx, hold);
    return {
      result: await def.held(ready, { ...hold, cause }, ctx),
      outcome: hold.existing ? "held_existing" : "held",
    };
  }
  return def.commit(ready, ctx);
}

export function registerRelayTool<
  Schema extends z.ZodType | undefined = undefined,
>(
  server: McpServer,
  ctx: RelayToolContext,
  def: RelayToolDefinition<Schema>,
): void {
  assertDeclaration(def as RelayToolDefinition<z.ZodType | undefined>);

  const run = async (args: unknown): Promise<CallToolResult> => {
    let step: ToolStep;
    // Set once the call rate accepted the call: only an admitted call may claim a reminder, so a
    // refused or unreadable call costs no extra D1 work under abuse (decision N2).
    let admitted = false;
    try {
      // The call rate of this connected Claude, before any handler (T-04-42). A bucket that cannot
      // be read throws: the call is answered with the tool's failure text and nothing runs.
      const call = await admitCall(ctx.env.DB, ctx.grantId, Date.now());
      if (!call.ok) {
        logEvent({ event: "rate_limit", limitCode: "limite_appels" });
        step = {
          result: failure(callRefusedText(call.retryInSeconds)),
          outcome: "limited",
        };
      } else {
        admitted = true;
        step =
          def.effect === "egress"
            ? await runEgress(def, args as ToolArgs<Schema>, ctx)
            : await def.handler(args as ToolArgs<Schema>, ctx);
      }
    } catch {
      try {
        def.onFailure?.();
      } catch {
        // A failing hook never changes the answer.
      }
      step = { result: failure(def.failureText), outcome: "failed" };
    }
    // The count line (NOTIF-01, plan 04.1-01): after the handler, never before it (list_inbox must
    // read the stamps first), fail-soft. A failing claim leaves the answer as it is.
    let result = step.result;
    let reminderLine: "shown" | "failed" | undefined;
    if (admitted) {
      try {
        const claim = await claimReminder(
          ctx.env.DB,
          ctx.props.userId,
          Date.now(),
          step.signalled ?? [],
        );
        if (claim.claimed >= 1) {
          result = {
            ...step.result,
            content: [
              ...step.result.content,
              {
                type: "text" as const,
                text: pendingCountText(claim.total, ctx.env.PRODUCT_NAME),
              },
            ],
          };
          reminderLine = "shown";
        }
      } catch {
        reminderLine = "failed";
      }
    }
    logEvent({
      event: "tool_outcome",
      tool: def.name,
      toolOutcome: step.outcome,
      reminderLine,
    });
    return result;
  };

  const config = {
    title: def.title,
    description: def.description,
    annotations: def.annotations,
    ...(def.inputSchema ? { inputSchema: def.inputSchema } : {}),
    ...(def.outputSchema ? { outputSchema: def.outputSchema } : {}),
  };
  // The SDK calls (args, extra) when an input schema is registered and (extra) otherwise.
  const callback = def.inputSchema
    ? (args: unknown) => run(args)
    : () => run(undefined);
  server.registerTool(def.name, config as never, callback as never);

  let effects = EFFECTS.get(server);
  if (!effects) {
    effects = new Map();
    EFFECTS.set(server, effects);
  }
  effects.set(def.name, def.effect);

  if (def.effect === "egress") {
    let policies = HOLD_POLICIES.get(server);
    if (!policies) {
      policies = new Map();
      HOLD_POLICIES.set(server, policies);
    }
    policies.set(def.name, def.holdPolicy);
  }
}
