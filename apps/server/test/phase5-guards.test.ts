// Phase 5 guards (plan 05-09, UI-SPEC « Post-build review gate » items 1, 3 and the security row
// of « UI Considerations »): reading a phase-5 page never writes, a wrong id gets the same page
// whoever asks, no phase-5 action touches the phase-4 read gate (read_taint) or the held sends
// (pending_send), and phase 5 adds no CSS class, no token and exactly two icons.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { retryStuckNotifications } from "../src/core/notify.ts";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import { Icon, type IconName } from "../src/ui/components.tsx";
import { CURRENT_CSS_CLASSES, classSetOf } from "./helpers/css-classes.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import { callTool } from "./helpers/phase3.ts";
import { person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  becomeContacts,
  contactIdOf,
  endContactOnWeb,
  forceNotificationPending,
  recallOnWeb,
} from "./helpers/phase5.ts";
import {
  allTables,
  browse,
  buildPhase5Journey,
  type Phase5Journey,
  partsBrief,
} from "./helpers/phase5-journey.ts";
import { h1Of } from "./helpers/signin.ts";

let j: Phase5Journey;

beforeAll(async () => {
  j = await buildPhase5Journey("p5g");
});

const UNKNOWN_MESSAGE = "msg_AAAAAAAAAAAAAAAAAAAAAA";
const UNKNOWN_CONTACT = "ct_AAAAAAAAAAAAAAAAAAAAAA";

describe("reading a phase-5 page writes nothing", () => {
  it("leaves every table identical after ten GETs of the six pages of gate 3, in every state", async () => {
    const tables = await allTables();
    expect(tables.length).toBeGreaterThan(10);
    expect(tables).toEqual(expect.arrayContaining(["message", "contact"]));
    const sender = [
      "/envois",
      "/envois?msg=rappele",
      ...Object.values(j.ids).flatMap((id) => [
        `/envois/${id}`,
        `/envois/${id}/rappeler`,
      ]),
      `/envois/${j.ids.recalled}?msg=rappele`,
      `/envois/${j.ids.read}?msg=rappel-impossible`,
      `/envois/${UNKNOWN_MESSAGE}`,
      "/envois/pas-un-id",
    ];
    const contacts = [
      j.ctB,
      j.ctH,
      j.ctGone,
      UNKNOWN_CONTACT,
      "pas-un-id",
    ].flatMap((id) => [
      `/contacts/${id}`,
      `/contacts/${id}/supprimer`,
      `/contacts/${id}/bloquer`,
    ]);
    const before = await tableSnapshot(tables);
    for (let visit = 0; visit < 10; visit += 1) {
      for (const path of [...sender, ...contacts]) {
        await browse(path, j.a.cookie);
      }
      // The recipient, a stranger and a visitor without a session read the same pages too.
      for (const id of Object.values(j.ids)) {
        await browse(`/envois/${id}`, j.b.cookie);
        await browse(`/envois/${id}/rappeler`, j.c.cookie);
        await browse(`/envois/${id}`);
      }
      await browse(`/contacts/${j.ctB}`, j.c.cookie);
      await browse("/envois", j.b.cookie);
    }
    expect(await tableSnapshot(tables)).toBe(before);
  });
});

describe("a wrong id gets one page", () => {
  // The viewer's own held-sends item of the navigation is the viewer's fact, not the page's.
  const unified = (html: string, shown: string, email: string): string =>
    html
      .replace(/<li><a href="\/envois-en-attente">[^<]*<\/a><\/li>/, "")
      // The carried return path exists only for an id of the right shape (a format fact).
      .replace(/<input type="hidden" name="next" value="[^"]*"\s*\/?>/g, "")
      .replaceAll(email, "{email}")
      .replaceAll(shown, "{id}")
      .replace(/<title>.*?<\/title>/s, "");

  it("answers a byte-identical 404 on /envois/:id to a stranger, the recipient, an unknown and a malformed id", async () => {
    const id = j.ids.delivered;
    const answers = [
      { who: j.c, path: id, shown: id },
      { who: j.b, path: id, shown: id },
      { who: j.c, path: UNKNOWN_MESSAGE, shown: UNKNOWN_MESSAGE },
      { who: j.c, path: "pas-un-id", shown: "pas-un-id" },
      // The recipient asking for the page of the recall confirmation gets the same page.
      { who: j.b, path: `${id}/rappeler`, shown: id },
    ];
    const bodies: string[] = [];
    for (const answer of answers) {
      const { response, html } = await browse(
        `/envois/${answer.path}`,
        answer.who.cookie,
      );
      expect(response.status, answer.path).toBe(404);
      expect(h1Of(html), answer.path).toBe("Ce message est introuvable");
      expect(html, answer.path).not.toContain("KANARIBRIEF");
      bodies.push(unified(html, answer.shown, answer.who.email));
    }
    // The path of the unknown and of the malformed id is not echoed; compare after removing it.
    const first = bodies[0] ?? "";
    for (const [index, body] of bodies.entries()) {
      expect(body.replaceAll("pas-un-id", "{id}"), `answer ${index}`).toBe(
        first,
      );
    }
  });

  it("answers one 404 on /contacts/:id for a removed, an unknown, a foreign and a malformed id", async () => {
    const answers = [
      { who: j.a, path: `/contacts/${j.ctGone}`, shown: j.ctGone },
      {
        who: j.a,
        path: `/contacts/${UNKNOWN_CONTACT}`,
        shown: UNKNOWN_CONTACT,
      },
      { who: j.c, path: `/contacts/${j.ctB}`, shown: j.ctB },
      { who: j.a, path: "/contacts/pas-un-id", shown: "pas-un-id" },
      { who: j.a, path: `/contacts/${j.ctGone}/supprimer`, shown: j.ctGone },
      { who: j.c, path: `/contacts/${j.ctB}/bloquer`, shown: j.ctB },
    ];
    const bodies: string[] = [];
    for (const answer of answers) {
      const { response, html } = await browse(answer.path, answer.who.cookie);
      expect(response.status, answer.path).toBe(404);
      expect(h1Of(html), answer.path).toBe("Ce contact n'existe plus");
      bodies.push(
        unified(html, answer.shown, answer.who.email).replace(
          /<input type="hidden" name="next" value="[^"]*"\s*\/?>/g,
          "",
        ),
      );
    }
    for (const [index, body] of bodies.entries()) {
      expect(body, `answer ${index}`).toBe(bodies[0]);
    }
  });
});

describe("no phase-5 action touches the read gate or the held sends (UI-SPEC D52)", () => {
  const GATE = ["read_taint", "pending_send"];

  async function unchanged(label: string, run: () => Promise<unknown>) {
    const before = await tableSnapshot(GATE);
    await run();
    expect(await tableSnapshot(GATE), label).toBe(before);
  }

  it("starts from a tainted reader who holds a send", async () => {
    const rows = await tableSnapshot(GATE);
    const parsed = JSON.parse(rows) as {
      read_taint: { user_id: string }[];
      pending_send: { user_id: string; status: string }[];
    };
    expect(parsed.read_taint.map((row) => row.user_id)).toContain(j.b.id);
    expect(
      parsed.pending_send.filter(
        (row) => row.user_id === j.b.id && row.status === "pending",
      ),
    ).toHaveLength(1);
  });

  it("leaves both tables identical after a recall, a delete, a block, an unblock, list_sent, the hourly run and the e-mail retry", async () => {
    // A recall of a message of the tainted reader's contact: b sends nothing (b is held), so a
    // sends a new brief to b and recalls it.
    await unchanged("recall", async () => {
      const sent = await callTool(j.a.token, "send_message", {
        to: j.b.email,
        ...partsBrief("guards-recall"),
      });
      expect(sent.isError).toBe(false);
      const recalled = await recallOnWeb(
        j.a,
        String(sent.structured?.messageId),
      );
      expect(recalled.status).toBe(303);
      expect(recalled.headers.get("Location")).toMatch(/msg=rappele$/);
    });

    // The tainted reader deletes one contact and blocks, then unblocks, another.
    const k = await person("p5g-k", "Karim Contact");
    const l = await person("p5g-l", "Lou Contact");
    await becomeContacts(j.b, k);
    await becomeContacts(j.b, l);
    const ctK = await contactIdOf(j.b.id, k.id);
    const ctL = await contactIdOf(j.b.id, l.id);
    await unchanged("delete", async () => {
      expect((await endContactOnWeb(j.b, ctK, "supprimer")).status).toBe(303);
    });
    await unchanged("block", async () => {
      expect((await endContactOnWeb(j.b, ctL, "bloquer")).status).toBe(303);
    });
    await unchanged("unblock", async () => {
      expect((await endContactOnWeb(j.b, ctL, "debloquer")).status).toBe(303);
    });

    await unchanged("list_sent", async () => {
      expect((await callTool(j.a.token, "list_sent", {})).isError).toBe(false);
      expect((await callTool(j.b.token, "list_sent", {})).isError).toBe(false);
    });

    await unchanged("hourly run", async () => {
      await runEgressMaintenance(env.DB, Date.now());
    });
    // A run in a month: every message is past its validity and the taint has long ended in time,
    // but no phase-5 step rewrites the taint row.
    const taintBefore = await tableSnapshot(["read_taint"]);
    await runEgressMaintenance(env.DB, Date.now() + 31 * 24 * 3600 * 1000);
    expect(await tableSnapshot(["read_taint"])).toBe(taintBefore);

    await unchanged("e-mail retry", async () => {
      const row = await env.DB.prepare(
        "SELECT ref_id FROM notification WHERE kind = 'message_received' LIMIT 1",
      ).first<{ ref_id: string }>();
      if (row) {
        await forceNotificationPending("message_received", row.ref_id);
        await env.DB.prepare(
          "UPDATE notification SET created_at = ?1 WHERE kind = 'message_received' AND ref_id = ?2",
        )
          .bind(Date.now() - 10 * 60 * 1000, row.ref_id)
          .run();
      }
      await retryStuckNotifications(env, Date.now());
    });
  });
});

describe("phase 5 adds no CSS class, no token and two icons", () => {
  it("serves a stylesheet whose class set is the phase-3 set plus the phase-6 classes and whose header carries the phase-5 stamp", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    const css = await response.text();
    // Compared with the one class-set definition (single definition since 07-01).
    expect(classSetOf(css)).toEqual(CURRENT_CSS_CLASSES);
    expect(css).toContain(
      "/* phase 5: no new token · no new class · icons added: undo-2, ban · pre-emit critique: P4 H4 E4 S4 R5 V4 */",
    );
    // The stamp sits in the header, before the tokens.
    expect(css.indexOf("phase 5: no new token")).toBeLessThan(
      css.indexOf("/* Tokens."),
    );
  });

  it("has exactly the phase-4 icon names plus undo-2 and ban", () => {
    // Exhaustive over IconName: a name added to or dropped from the type breaks the typecheck.
    const NAMES = {
      info: true,
      "alert-circle": true,
      "check-circle": true,
      check: true,
      "external-link": true,
      "chevron-down": true,
      mail: true,
      clock: true,
      x: true,
      download: true,
      user: true,
      "undo-2": true,
      ban: true,
    } satisfies Record<IconName, true>;
    const phase4 = [
      "info",
      "alert-circle",
      "check-circle",
      "check",
      "external-link",
      "chevron-down",
      "mail",
      "clock",
      "x",
      "download",
      "user",
    ];
    expect(Object.keys(NAMES).sort()).toEqual(
      [...phase4, "undo-2", "ban"].sort(),
    );
    for (const name of Object.keys(NAMES)) {
      const html = String(Icon({ name: name as IconName }).toString());
      expect(html, name).toContain('aria-hidden="true"');
    }
  });
});
