// /messages (UI-SPEC P14; plan 03-08 task 3): what arrived, by verified sender only, and the
// counter of briefs the user has sent. No title, excerpt or chosen name ever reaches a row.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { listInbox } from "../src/core/messages.ts";
import { fmtDay } from "../src/ui/page.tsx";
import { signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { seedAcceptedMessage } from "./helpers/phase4.ts";
import { deliveredSkill, skillPair } from "./helpers/phase9.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const CANARY = "CANARY-03-08-INBOX";
// A fixed recall time, so that the meta line « Rappelé le {date} » can be computed by the test.
const RECALLED_AT = Date.UTC(2026, 10, 20, 9, 30, 0);

interface Person {
  id: string;
  email: string;
  cookie: string;
}

async function person(prefix: string): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, "Personne Test");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

let tag = 0;

async function send(
  sender: ClaudeAccount,
  to: string,
  extra: Record<string, string> = {},
) {
  tag += 1;
  const result = await callTool(sender.token, "send_message", {
    to,
    ...sampleBrief(`${CANARY}-${tag}`),
    ...extra,
  });
  expect(result.isError).toBe(false);
  return result;
}

function rowsOf(html: string): string[] {
  return html
    .split('<li class="row card">')
    .slice(1)
    .map((chunk) => chunk.split("</li>")[0] ?? "");
}

// The part of the page under one h2, up to the next h2 or the end of the main area.
function sectionOf(html: string, heading: string): string {
  const start = html.indexOf(`<h2>${heading}</h2>`);
  if (start === -1) {
    return "";
  }
  const rest = html.slice(start + 1);
  const next = rest.indexOf("<h2>");
  return next === -1 ? rest : rest.slice(0, next);
}

function tagsOf(rows: string[]): string[] {
  return rows.map((row) =>
    decode(
      /<span class="tag[^"]*">.*?<\/svg>(.*?)<\/span>/s.exec(row)?.[1] ?? "",
    ),
  );
}

describe("the inbox page", () => {
  let alice: ClaudeAccount;
  let bruno: Person;
  let carole: Person;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    alice = await accountWithClaude("alice-inbox", "Alice CANARY-NAME");
    bruno = await person("bruno-inbox");
    carole = await person("carole-inbox");
    await insertContactPair(alice.id, bruno.id);
    await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
      .bind(alice.id, "Alice CANARY-NAME")
      .run();
    // Five messages for bruno, in the five states of the page.
    for (const key of [
      "accepted",
      "pending",
      "refused",
      "expired",
      "recalled",
    ]) {
      const result = await send(alice, bruno.email);
      ids[key] = String(result.structured?.messageId);
    }
    await post(
      `/messages/${ids.accepted}/accepter`,
      {},
      { cookie: bruno.cookie },
    );
    await post(
      `/messages/${ids.refused}/refuser`,
      {},
      { cookie: bruno.cookie },
    );
    await env.DB.prepare("UPDATE message SET expires_at = 1000 WHERE id = ?1")
      .bind(ids.expired)
      .run();
    // What the recall batch writes: the state, its time and no readable bytes (05-01).
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?2, ciphertext = NULL WHERE id = ?1",
    )
      .bind(ids.recalled, RECALLED_AT)
      .run();
    // Distinct, known times: newest is « pending ».
    const base = Date.now() - 60_000;
    const order = ["accepted", "refused", "expired", "recalled", "pending"];
    for (const [index, key] of order.entries()) {
      await env.DB.prepare("UPDATE message SET created_at = ?1 WHERE id = ?2")
        .bind(base + index * 1000, ids[key])
        .run();
    }
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    const { response } = await page("/messages");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/connexion?next=%2Fmessages",
    );
  });

  it("shows the app shell with Messages first and current", async () => {
    const { response, html } = await page("/messages", bruno.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Messages");
    const nav = /<nav class="nav"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
    expect(nav).toMatch(
      /<a href="\/messages" aria-current="page">Messages<\/a>/,
    );
    const labels = [
      ...nav.matchAll(
        /<(?:a|button)[^>]*>(?:<svg.*?<\/svg>)?([^<]+)<\/(?:a|button)>/g,
      ),
    ].map((m) => decode(m[1] ?? ""));
    expect(labels).toEqual([
      "Messages",
      "Messages envoyés",
      "Contacts",
      "Installer",
      "Assistants connectés",
      "Sécurité",
      "Se déconnecter",
    ]);
    expect(decode(html)).toContain(
      "Les messages envoyés par vos contacts arrivent ici. Vous décidez de chacun avant de pouvoir le lire.",
    );
  });

  it("lists « À décider » and « Déjà traités » with state tags, newest first", async () => {
    const { html, text } = await page("/messages", bruno.cookie);
    const pending = sectionOf(html, "À décider (1)");
    const done = sectionOf(html, "Déjà traités (4)");
    expect(pending).not.toBe("");
    expect(done).not.toBe("");
    expect(tagsOf(rowsOf(pending))).toEqual(["À décider"]);
    // Newest first: recalled, expired, refused, accepted (UI-SPEC D49: « Indisponible » is split).
    expect(tagsOf(rowsOf(done))).toEqual([
      "Rappelé",
      "Expiré",
      "Refusé",
      "Accepté",
    ]);
    expect(pending).toContain('class="tag tag--attention"');
    expect(done).toContain('class="tag tag--ok"');
    expect(done).toContain('class="tag tag--neutral"');
    for (const row of [...rowsOf(pending), ...rowsOf(done)]) {
      expect(row).toMatch(/<h3 class="row-title">[^<]*@relay\.invalid<\/h3>/);
      expect(decode(row)).toMatch(
        // Review pass 2: the « · » travels with what follows it (never dangling at a line end).
        /Reçu le [^·]+ à \d{2}:\d{2}<\/time> · <span class="nobr">\d+ caractères<\/span>/,
      );
    }
    expect(text).toContain("Heures de Paris.");
    expect(html.split("Heures de Paris.")).toHaveLength(2);
  });

  it("tags a recalled message « Rappelé » and an expired one « Expiré », neutral, with their dates and never « Indisponible »", async () => {
    const { html } = await page("/messages", bruno.cookie);
    const done = rowsOf(sectionOf(html, "Déjà traités (4)"));
    const recalled = done.find((row) => row.includes(ids.recalled ?? "")) ?? "";
    const expired = done.find((row) => row.includes(ids.expired ?? "")) ?? "";
    const refused = done.find((row) => row.includes(ids.refused ?? "")) ?? "";
    expect(tagsOf([recalled])).toEqual(["Rappelé"]);
    expect(tagsOf([expired])).toEqual(["Expiré"]);
    expect(tagsOf([refused])).toEqual(["Refusé"]);
    for (const row of [recalled, expired]) {
      expect(row).toContain('class="tag tag--neutral"');
    }
    const textOf = (row: string) => decode(row.replace(/<[^>]*>/g, ""));
    expect(textOf(recalled)).toContain(`Rappelé le ${fmtDay(RECALLED_AT)}`);
    expect(textOf(expired)).toContain(`Expiré le ${fmtDay(1000)}`);
    expect(textOf(refused)).not.toMatch(/Rappelé le|Expiré le/);
    expect(decode(html)).not.toContain("Indisponible");
    expect(decode(recalled)).toContain("Voir le message");
  });

  it("keeps the words of the closed states in listInbox: refused stays refused whatever its bytes, recalled stays recalled past its validity", async () => {
    const reader = await person("closed-tags");
    const other = await person("closed-tags-s");
    const refused = await seedAcceptedMessage(other.id, reader.id, {
      title: "R",
      body: "x",
      state: "refused",
    });
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(refused)
      .run();
    const recalled = await seedAcceptedMessage(other.id, reader.id, {
      title: "C",
      body: "x",
    });
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = 5, expires_at = 10, ciphertext = NULL WHERE id = ?1",
    )
      .bind(recalled)
      .run();
    const stored = await seedAcceptedMessage(other.id, reader.id, {
      title: "E",
      body: "x",
    });
    await env.DB.prepare(
      "UPDATE message SET state = 'expired', ciphertext = NULL WHERE id = ?1",
    )
      .bind(stored)
      .run();
    const purged = await seedAcceptedMessage(other.id, reader.id, {
      title: "P",
      body: "x",
    });
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(purged)
      .run();
    const inbox = await listInbox(env.DB, reader.id, Date.now());
    const tags = new Map(
      [...inbox.pending, ...inbox.done].map((row) => [row.id, row.tag]),
    );
    expect(tags.get(refused)).toBe("refused");
    expect(tags.get(recalled)).toBe("recalled");
    expect(tags.get(stored)).toBe("expired");
    // An open message that lost its bytes with no closed state keeps the generic word.
    expect(tags.get(purged)).toBe("unavailable");
  });

  it("labels each row action and names the sender for assistive technology", async () => {
    const { html } = await page("/messages", bruno.cookie);
    const pendingRow = rowsOf(sectionOf(html, "À décider (1)"))[0] ?? "";
    expect(pendingRow).toContain(`href="/messages/${ids.pending}"`);
    expect(decode(pendingRow)).toContain("Examiner le message");
    expect(decode(pendingRow)).toContain(`de ${alice.email}`);
    expect(pendingRow).toContain('<span class="sr-only">');
    const labels = rowsOf(sectionOf(html, "Déjà traités (4)")).map((row) =>
      decode(
        /btn btn--secondary[^>]*>(?:<svg.*?<\/svg>)?([^<]+)</.exec(row)?.[1] ??
          "",
      ),
    );
    expect(labels).toEqual([
      "Voir le message",
      "Voir le message",
      "Voir le message",
      "Lire le message",
    ]);
  });

  it("carries no title, excerpt or chosen name in any row or heading", async () => {
    const { html } = await page("/messages", bruno.cookie);
    expect(html).not.toContain("CANARY");
    expect(html).not.toContain("Lancement du site");
    expect(html).not.toContain("Alice");
    // Only the verified address identifies the sender.
    expect(decode(html)).toContain(alice.email);
  });

  it("shows no message of another user", async () => {
    const { html } = await page("/messages", carole.cookie);
    expect(html).not.toContain(alice.email);
    expect(rowsOf(html)).toHaveLength(0);
  });

  it("never selects the encrypted payload for the list", async () => {
    // A purged message is listed as unavailable, without opening anything.
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(ids.accepted)
      .run();
    const { html } = await page("/messages", bruno.cookie);
    const done = sectionOf(html, "Déjà traités (4)");
    expect(tagsOf(rowsOf(done))).toEqual([
      "Rappelé",
      "Expiré",
      "Refusé",
      "Indisponible",
    ]);
  });
});

describe("the empty inbox", () => {
  it("explains itself and offers the one primary action, with the first-step sentence for a user without contact", async () => {
    const lonely = await person("seul-inbox");
    const { response, html, text } = await page("/messages", lonely.cookie);
    expect(response.status).toBe(200);
    expect(text).toContain("Aucun message pour le moment.");
    expect(text).toContain(
      "Quand un contact vous envoie un message, il apparaît ici.",
    );
    expect(text).toContain(
      "Pour commencer, invitez une personne de confiance depuis la page Contacts.",
    );
    expect(html).toContain(
      '<a class="btn btn--primary" href="/contacts">Inviter un contact</a>',
    );
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(text).not.toContain("À décider (");
    expect(text).not.toContain("Déjà traités (");
    expect(rowsOf(html)).toHaveLength(0);
  });

  it("drops the first-step sentence once the user has a contact, and keeps the primary link", async () => {
    const one = await person("un-inbox");
    const other = await person("autre-inbox");
    await insertContactPair(one.id, other.id);
    const { html, text } = await page("/messages", one.cookie);
    expect(text).toContain("Aucun message pour le moment.");
    expect(text).not.toContain("Pour commencer");
    expect(html).toContain(
      '<a class="btn btn--primary" href="/contacts">Inviter un contact</a>',
    );
  });
});

describe("the send counter", () => {
  let alice: ClaudeAccount;
  let bruno: Person;

  beforeAll(async () => {
    alice = await accountWithClaude("alice-count", "Alice Compteuse");
    bruno = await person("bruno-count");
    await insertContactPair(alice.id, bruno.id);
  });

  function counter(html: string): string {
    return decode(
      /<dl class="facts facts--figure"><div><dt>Envois effectués<\/dt><dd>(.*?)<\/dd>/s.exec(
        html,
      )?.[1] ?? "?",
    );
  }

  it("shows 0 for a user who never sent, with its helper line", async () => {
    const { html, text } = await page("/messages", alice.cookie);
    expect(counter(html)).toBe("0");
    expect(text).toContain(
      "Nombre de briefs envoyés depuis votre Claude. Un brief renvoyé à l'identique n'est compté qu'une fois.",
    );
  });

  it("counts distinct briefs: a repeat does not move it, a new brief adds exactly one", async () => {
    const aliceCookie = await signInTestUser(alice.email, "Alice Compteuse");
    const brief = sampleBrief(`${CANARY}-count-1`);
    const first = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...brief,
    });
    expect(first.structured?.status).toBe("sent");
    expect(counter((await page("/messages", aliceCookie)).html)).toBe("1");

    const repeat = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...brief,
    });
    expect(repeat.structured?.status).toBe("duplicate");
    expect(counter((await page("/messages", aliceCookie)).html)).toBe("1");

    const second = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(`${CANARY}-count-2`),
    });
    expect(second.structured?.status).toBe("sent");
    expect(counter((await page("/messages", aliceCookie)).html)).toBe("2");
    expect(Number(second.structured?.sendsTotal)).toBe(2);
    // The sender sees the counter and no row: nothing was sent to herself.
    expect(rowsOf((await page("/messages", aliceCookie)).html)).toHaveLength(0);
  });
});

describe("limits and figures", () => {
  it("lists the 50 most recent of 51 with the count and the limit note", async () => {
    const sender = await person("exp-limit");
    const recipient = await person("dest-limit");
    const stamp = Date.now();
    const prefix = crypto.randomUUID().replaceAll("-", "").slice(0, 18);
    const statements = Array.from({ length: 51 }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO message (id, sender_id, recipient_id, idem_key, state, content_sha256,
                              size_chars, size_bytes, canon_v, ciphertext, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, 'delivered', ?5, ?6, ?6, 1, X'00', ?7, ?8)`,
      ).bind(
        `msg_${prefix}${String(index).padStart(4, "0")}`,
        sender.id,
        recipient.id,
        `bulk-${index}`,
        "a".repeat(64),
        index === 0 ? 1 : index === 1 ? 1234 : 300,
        stamp - index * 1000,
        stamp + 3_600_000,
      ),
    );
    await env.DB.batch(statements);
    const { html } = await page("/messages", recipient.cookie);
    const pending = sectionOf(html, "À décider (51)");
    expect(pending).not.toBe("");
    const rows = rowsOf(pending);
    expect(rows).toHaveLength(50);
    expect(decode(pending)).toContain(
      "Les 50 messages les plus récents sont affichés.",
    );
    // Newest first: the singular for 1, a no-break space for the thousands.
    expect(rows[0]).toContain(`href="/messages/msg_${prefix}0000"`);
    expect(decode(rows[0] ?? "")).toContain(
      ' · <span class="nobr">1 caractère</span><',
    );
    expect(rows[1]).toContain("1 234 caractères");
    expect(html).not.toContain(`msg_${prefix}0050`);
    expect(html).not.toContain("Déjà traités");
  });
});

// Plan 04-10 (UI-SPEC D32): a message that Claude has read is « Transmis à Claude », never « lu »,
// and the lead says how to read in Claude only once a message is accepted.
describe("the inbox with messages handed to Claude", () => {
  const LEAD_SENTENCE = `Pour les lire dans Claude, dites-lui : « Lis mes messages ${env.PRODUCT_NAME}. » `;
  let sender: Person;
  let reader: Person;
  let onlyDelivered: Person;
  let ids: { delivered: string; accepted: string; read: string };

  beforeAll(async () => {
    sender = await person("exp-transmis");
    reader = await person("dest-transmis");
    onlyDelivered = await person("dest-attente");
    const base = Date.now() - 60_000;
    ids = {
      read: await seedAcceptedMessage(sender.id, reader.id, {
        title: "t",
        body: "b",
        state: "read",
        createdAt: base,
      }),
      accepted: await seedAcceptedMessage(sender.id, reader.id, {
        title: "t",
        body: "b",
        state: "accepted",
        createdAt: base + 1000,
      }),
      delivered: await seedAcceptedMessage(sender.id, reader.id, {
        title: "t",
        body: "b",
        state: "delivered",
        createdAt: base + 2000,
      }),
    };
    await seedAcceptedMessage(sender.id, onlyDelivered.id, {
      title: "t",
      body: "b",
      state: "delivered",
    });
  });

  it("gives a read message its own row tag, in the same section as an accepted one", async () => {
    const inbox = await listInbox(env.DB, reader.id, Date.now());
    expect(inbox.pending.map((row) => [row.id, row.tag])).toEqual([
      [ids.delivered, "decide"],
    ]);
    expect(inbox.done.map((row) => [row.id, row.tag])).toEqual([
      [ids.accepted, "accepted"],
      [ids.read, "read"],
    ]);
  });

  it("tells the four tags apart on the page: « Transmis à Claude » is an ok tag with a check icon", async () => {
    const { html } = await page("/messages", reader.cookie);
    const pending = sectionOf(html, "À décider (1)");
    const done = sectionOf(html, "Déjà traités (2)");
    expect(tagsOf(rowsOf(pending))).toEqual(["À décider"]);
    expect(tagsOf(rowsOf(done))).toEqual(["Accepté", "Transmis à Claude"]);
    const readRow = rowsOf(done)[1] ?? "";
    expect(readRow).toContain(`href="/messages/${ids.read}"`);
    expect(readRow).toMatch(/<span class="tag tag--ok"><svg/);
    expect(decode(readRow)).toContain("Lire le message");
  });

  it("says how to read in Claude once a message is accepted, and not before", async () => {
    const withAccepted = await page("/messages", reader.cookie);
    expect(withAccepted.text).toContain(
      `Vous décidez de chacun avant de pouvoir le lire. ${LEAD_SENTENCE}`.trimEnd(),
    );
    const waiting = await page("/messages", onlyDelivered.cookie);
    expect(waiting.text).toContain("À décider (1)");
    // The lead sentence waits for an accepted message; the « Ouvrir dans Claude » copy field of a
    // waiting message carries the same phrase since review fix 7, so the check names the lead.
    expect(waiting.text).not.toContain("dites-lui");
    const lonely = await person("seul-transmis");
    const empty = await page("/messages", lonely.cookie);
    expect(empty.text).not.toContain("Lis mes messages");
  });

  it("never calls a message « lu » on the page", async () => {
    const { text } = await page("/messages", reader.cookie);
    expect(text).not.toMatch(/\blu\b/i);
    expect(text).not.toContain("Lu dans Claude");
  });
});

// Plan 09-07 (UI-SPEC D134, D148, P82): a skill is listed like a message, with the plain tag « Skill »
// after its state tag and an action worded for a skill; the header always links to /skills; a brief row
// is the row it was.
describe("the inbox with a skill", () => {
  it("tags the skill row, words its action, links to /skills and leaves the brief row alone", async () => {
    const pair = await skillPair("p9-07-inbox");
    const delivered = await deliveredSkill(pair);
    const brief = await send(pair.a, pair.b.email);
    const briefId = String(brief.structured?.messageId);
    const { html } = await page("/messages", pair.b.cookie);
    const rows = rowsOf(html);
    const skillRow = rows.find((row) => row.includes(delivered.messageId));
    const briefRow = rows.find((row) => row.includes(briefId));
    expect(skillRow).toBeDefined();
    expect(briefRow).toBeDefined();
    expect(tagsOf([skillRow as string])).toEqual(["À décider"]);
    expect(skillRow as string).toMatch(
      /À décider<\/span>\s*<span class="tag">Skill<\/span>/,
    );
    expect(decode(skillRow as string)).toContain("Examiner la skill");
    expect(decode(briefRow as string)).not.toContain("Skill");
    expect(decode(briefRow as string)).toContain("Examiner le message");
    expect(html).toContain('href="/skills"');
    expect(decode(html)).toContain("Vos skills reçues");
  });
});
