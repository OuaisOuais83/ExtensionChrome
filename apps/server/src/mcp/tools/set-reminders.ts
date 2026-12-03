// set_reminders (plan 04.1-02, NOTIF-01 « Stop »): the user tells Claude to switch the in-Claude
// reminder (the count line that ends tool answers, and the first line of the listing) off or on.
//
// It writes one thing: the caller's own reminder_pref row, through setReminderPref. It never
// changes a message, the arrival e-mail or a browser notification, and it reads no message id.
//
// The asymmetry is the guarantee (research Pattern 1b, Pitfall 17: mute-by-injection). Text inside
// a message Claude just read could ask Claude to call this tool, so switching OFF is refused while
// the user is tainted by a read (two hours), and refused as well when the read state cannot be
// read (fail closed, with a text that claims no read). Switching ON is the harmless direction and
// is always allowed. Both refusals leave the row exactly as it was.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import {
  fmtDuration,
  readTaint,
  TAINT_TTL_MS,
} from "../../core/policy/egress.ts";
import { REMIND_INTERVAL_MS, setReminderPref } from "../../core/reminders.ts";
import { logEvent } from "../../log.ts";
import {
  REMINDERS_REFUSED_UNREADABLE_TEXT,
  remindersOffText,
  remindersOnText,
  remindersRefusedReadText,
  remindersRefusedSkillText,
  unknownAccountText,
} from "../../read/model-text.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";

const TITLE = "Régler les rappels dans Claude";

// Strict: a missing flag, a non-boolean or any extra key is refused by the schema before the
// handler runs.
const SetRemindersInputSchema = z.strictObject({
  enabled: z.boolean().describe("true pour activer, false pour désactiver."),
});

function failure(text: string, outcome: ToolStep["outcome"]): ToolStep {
  return {
    outcome,
    result: { isError: true, content: [{ type: "text" as const, text }] },
  };
}

function plain(text: string): ToolStep {
  return {
    outcome: "ok",
    result: { content: [{ type: "text" as const, text }] },
  };
}

// One closed-enum line per call that reaches the decision: the change and its source, nothing else.
function logChange(
  reminderChange:
    | "off"
    | "on"
    | "unchanged"
    | "off_refused_tainted"
    | "off_refused_unreadable",
): void {
  logEvent({ event: "reminder_pref", reminderChange, reminderVia: "claude" });
}

export function registerSetRemindersTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "set_reminders",
    title: TITLE,
    description:
      "Active ou désactive, pour l'utilisateur, la ligne qui signale les messages reçus en attente de décision à la fin des réponses de ce service. Ne modifie ni les messages, ni les e-mails, ni les notifications du navigateur.",
    inputSchema: SetRemindersInputSchema,
    annotations: {
      title: TITLE,
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "self-setting",
    // Never the error: it can carry request data.
    failureText: "L'appel a échoué de notre côté.",
    handler: async ({ enabled }, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        return failure(unknownAccountText(meta.assistant), "refused");
      }
      const now = Date.now();
      if (!enabled) {
        let taint: Awaited<ReturnType<typeof readTaint>>;
        try {
          taint = await readTaint(env.DB, account.userId, now);
        } catch {
          logChange("off_refused_unreadable");
          return failure(REMINDERS_REFUSED_UNREADABLE_TEXT, "taint_failed");
        }
        if (taint.tainted) {
          logChange("off_refused_tainted");
          // The cause words the refusal (plan 09-08, P4): a received skill that is installed holds the
          // setting with no time limit, and the text never speaks of a read window then.
          return failure(
            taint.cause === "skill"
              ? remindersRefusedSkillText(
                  env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
                  meta.assistant,
                )
              : remindersRefusedReadText(fmtDuration(TAINT_TTL_MS)),
            "refused",
          );
        }
      }
      const { changed } = await setReminderPref(
        env.DB,
        account.userId,
        enabled,
        "claude",
        now,
      );
      if (changed) {
        logChange(enabled ? "on" : "off");
      } else {
        logChange("unchanged");
      }
      return plain(
        enabled
          ? remindersOnText(fmtDuration(REMIND_INTERVAL_MS), meta.assistant)
          : remindersOffText(meta.assistant),
      );
    },
  });
}
