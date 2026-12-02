// The recipient's half of a skill (plan 09-06, SKILL-01, UI-SPEC D138 to D140, P74 to P78,
// threats T-09-26 to T-09-31): the web preview of a delivered skill, the atomic install on the web
// (the only acceptance of a skill), the installed page with its counted guide, and the archive built
// from the sealed installed copy. Escape every invisible character of a test text as \uXXXX: the
// edit tool may write the raw character.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { markTransmitted } from "../src/core/messages.ts";
import {
  getInstall,
  INSTALL_ID_PATTERN,
  installSkill,
  installSubject,
  openInstalledCopy,
} from "../src/core/skill-install.ts";
import { CSP_COPY } from "../src/ui/page.tsx";
import { open } from "../src/vault/vault.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installOf,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { decode, freshIp, h1Of, page, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const strip = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();

const CANARY_NAME = "canary-skill-name";
const CANARY_DESC = "CANARY-06-DESC";
const CANARY_BODY = "CANARY-06-BODY";

// A skill whose name, description and body carry a canary each, with the three things the preview
// must show as text: Markdown, an HTML tag and an invisible character.
function previewSkill(name = CANARY_NAME): string {
  return [
    "---",
    `name: ${name}`,
    `description: ${CANARY_DESC} relance les clients en retard.`,
    "---",
    "",
    `# ${CANARY_BODY}`,
    "",
    "Voir [le lien](https://exemple.invalid/x) puis <script>alert(1)</script>.",
    "Texte avec un espace de largeur nulle​caché.",
    "",
  ].join("\n");
}

function installerPost(
  who: { cookie?: string },
  messageId: string,
  headers: Record<string, string> = {},
) {
  return post(
    `/messages/${messageId}/installer`,
    {},
    { cookie: who.cookie, headers },
  );
}

async function messageRow(id: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare("SELECT * FROM message WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
  return row as Record<string, unknown>;
}

describe("preview", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let stranger: ClaudeAccount;
  let messageId: string;
  let sha256: string;
  let html = "";
  let text = "";

  beforeAll(async () => {
    const pair = await skillPair("p9-06-preview");
    a = pair.a;
    b = pair.b;
    stranger = await accountWithClaude("p9-06-stranger", "Personne Autre");
    const delivered = await deliveredSkill(pair, previewSkill());
    messageId = delivered.messageId;
    sha256 = delivered.sha256;
    const shown = await page(`/messages/${messageId}`, b.cookie);
    expect(shown.response.status).toBe(200);
    html = shown.html;
    text = strip(shown.html);
  });

  it("shows the D138 decision view: heading, verified sender, contact date, received date", () => {
    expect(h1Of(html)).toBe("Examiner cette skill avant de l'installer");
    expect(text).toContain("Skill envoyée par");
    expect(text).toContain(a.email);
    expect(text).toContain("Adresse vérifiée par");
    expect(text).toMatch(/Dans vos contacts depuis le \d/);
    expect(text).toMatch(/Reçue le \d/);
    expect(text).not.toContain("Vous avez reçu un message");
  });

  it("shows the name as untrusted inline text and the description as an untrusted block", () => {
    expect(html).toContain(CANARY_NAME);
    expect(html).toContain(CANARY_DESC);
    // The name sits in the facts as inline untrusted text; the description in a block of its own.
    expect(html).toMatch(
      new RegExp(`<dt>Nom</dt><dd>.*${CANARY_NAME}.*</dd>`, "s"),
    );
    expect(text).toContain("Description");
    expect(html).toContain('class="untrusted');
  });

  it("states the warning, the hold and the version-free preview in the UI-SPEC words", () => {
    expect(text).toContain(
      "Une skill donne des consignes que votre Claude suivra dans toutes vos conversations, sans vous redemander.",
    );
    expect(text).toContain(
      `Installez-la seulement si vous faites confiance à ${a.email}`,
    );
    expect(text).toContain(
      "Elle peut aussi demander à votre Claude d'agir avec vos autres connecteurs",
    );
    expect(text).toContain(
      "Tant qu'une skill reçue est installée, chaque envoi",
    );
    expect(html).toContain("alert--warn");
    expect(text).not.toContain("Nouvelle version d'une skill installée");
  });

  it("lists the flags with their disclaimer and never a verdict", () => {
    expect(text).toMatch(/Signalements \(\d+\)/);
    expect(text).toContain("Cette analyse cherche quelques motifs connus.");
    expect(text).toContain("Elle ne garantit rien");
    expect(html).toContain('href="#L8"');
    for (const verdict of ["sans danger", "Aucun risque"]) {
      expect(text).not.toContain(verdict);
    }
    expect(text).not.toMatch(/\bsûre?\b/);
  });

  it("shows the manifest: the SHA-256 equals the one the sender confirmed, and says it is not signed", () => {
    expect(html).toContain(sha256);
    expect(text).toContain("Empreinte SHA-256");
    expect(text).toContain("n'est pas signée par l'expéditeur");
    expect(text).toMatch(/Taille \d[\d ]* octets/);
  });

  it("shows the raw numbered text: no Markdown, no HTML, no link, invisible characters marked", () => {
    expect(html).toContain('class="skill-source"');
    expect(html).toContain('id="L1"');
    expect(html).toContain('id="L6"');
    expect(html).toContain(`# ${CANARY_BODY}`);
    // The text is escaped and never interpreted.
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain('href="https://exemple.invalid');
    expect(html).toContain("[le lien](https://exemple.invalid/x)");
    expect(html).not.toContain(`<h1>${CANARY_BODY}`);
    // The zero-width space is a visible marker, never the raw character.
    expect(html).toContain("[U+200B]");
    expect(html).not.toContain("​");
  });

  it("puts « Refuser cette skill » before « Installer cette skill », with exactly one primary button", () => {
    const refuse = html.indexOf("Refuser cette skill");
    const install = html.indexOf("Installer cette skill");
    expect(refuse).toBeGreaterThan(0);
    expect(install).toBeGreaterThan(refuse);
    expect(html).toContain(`action="/messages/${messageId}/refuser"`);
    expect(html).toContain(`action="/messages/${messageId}/installer"`);
    expect((html.match(/btn--primary/g) ?? []).length).toBe(1);
    expect(h1Of(html)).not.toBe("");
    expect((html.match(/<h1[\s>]/g) ?? []).length).toBe(1);
    expect(text).toContain(`Vous décidez pour cette skill (`);
    expect(text).toContain(
      "L'installation se termine dans Claude : la page suivante donne le fichier et les étapes.",
    );
    // No generic acceptance form for a skill.
    expect(html).not.toContain("/accepter");
  });

  it("carries the copier policy for the one copy button of the manifest, and nothing else", async () => {
    const shown = await page(`/messages/${messageId}`, b.cookie);
    expect(shown.response.headers.get("content-security-policy")).toBe(
      CSP_COPY,
    );
    expect(
      (shown.html.match(/<script\b/g) ?? []).length,
      "one copier script",
    ).toBe(1);
    expect((shown.html.match(/data-copier=/g) ?? []).length).toBe(1);
  });

  it("writes nothing when it is shown: the message is still delivered and no install exists", async () => {
    const row = await messageRow(messageId);
    expect(row.state).toBe("delivered");
    expect(row.accepted_at).toBeNull();
    expect(await installOf(messageId)).toBeNull();
  });

  it("is the same 404 page for the sender, a stranger and an unknown id", async () => {
    const sender = await page(`/messages/${messageId}`, a.cookie);
    const other = await page(`/messages/${messageId}`, stranger.cookie);
    expect(sender.response.status).toBe(404);
    expect(other.response.status).toBe(404);
    expect(sender.html).not.toContain(CANARY_NAME);
    expect(other.html).not.toContain(CANARY_BODY);
    expect(sender.html).not.toContain("Examiner cette skill");
  });

  it("refuses to show a text that does not match its stored hash", async () => {
    const pair = await skillPair("p9-06-corrupt");
    const delivered = await deliveredSkill(pair, sampleSkill("corrompue"));
    await env.DB.prepare("UPDATE message SET content_sha256 = ?1 WHERE id = ?2")
      .bind("0".repeat(64), delivered.messageId)
      .run();
    const shown = await page(`/messages/${delivered.messageId}`, pair.b.cookie);
    expect(shown.response.status).toBe(500);
    expect(shown.html).not.toContain("corrompue");
    expect(shown.html).not.toContain("skill-source");
  });

  it("leaves the preview of a brief and of a reply to the phase-3 page", async () => {
    const pair = await skillPair("p9-06-brief");
    const sent = await (await import("./helpers/phase3.ts")).callTool(
      pair.a.token,
      "send_message",
      {
        to: pair.b.email,
        ...sampleBrief(),
      },
    );
    const shown = await page(
      `/messages/${String(sent.structured?.messageId)}`,
      pair.b.cookie,
    );
    expect(h1Of(shown.html)).toBe("Vous avez reçu un message");
    expect(shown.html).toContain("/accepter");
    expect(shown.html).not.toContain("/installer");
  });
});

describe("install", () => {
  it("accepts and installs in one act: one row with a sealed copy of the exact text, then 303 to the install page", async () => {
    const pair = await skillPair("p9-06-install");
    const delivered = await deliveredSkill(pair, previewSkill("installee-un"));
    const capture = captureConsole();
    let response: Response;
    try {
      response = await installerPost(pair.b, delivered.messageId);
    } finally {
      capture.restore();
    }
    expect(response.status).toBe(303);
    const row = await installOf(delivered.messageId);
    expect(row).not.toBeNull();
    const location = String(response.headers.get("Location"));
    expect(location).toBe(`/skills/${String(row?.id)}?msg=installee`);
    expect(String(row?.id)).toMatch(INSTALL_ID_PATTERN);
    expect(row?.user_id).toBe(pair.b.id);
    expect(row?.sender_id).toBe(pair.a.id);
    expect(row?.content_sha256).toBe(delivered.sha256);
    expect(row?.size_bytes).toBe(
      new TextEncoder().encode(delivered.canonical).length,
    );
    expect(row?.removed_at).toBeNull();
    expect(row?.replaced_at).toBeNull();
    expect(row?.withdrawn_at).toBeNull();
    expect(row?.purged_at).toBeNull();
    const message = await messageRow(delivered.messageId);
    expect(message.state).toBe("accepted");
    expect(message.accepted_via).toBe("web");
    expect(message.accepted_at).toBe(row?.installed_at);
    // The copy is sealed: no plaintext in the row, and it opens only under its own subject.
    expect(JSON.stringify(row)).not.toContain("installee-un");
    const ring = await ringOf();
    const wrap = {
      kind: "kms" as const,
      keyRef: String(row?.wrap_ref),
      wrapped: new Uint8Array(row?.wrap as ArrayBuffer),
    };
    const clear = await open(
      ring,
      installSubject(String(row?.id)),
      new Uint8Array(row?.ciphertext as ArrayBuffer),
      [wrap],
    );
    expect(clear).toBe(delivered.canonical);
    await expect(
      open(
        ring,
        "skl_AAAAAAAAAAAAAAAAAAAAAA",
        new Uint8Array(row?.ciphertext as ArrayBuffer),
        [wrap],
      ),
    ).rejects.toThrow();
    // The log line is closed enums only.
    const events = capture.lines.flatMap((line) => {
      try {
        const entry = JSON.parse(line) as Record<string, unknown>;
        return entry.event === "skill_install" ? [entry] : [];
      } catch {
        return [];
      }
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.skillInstallOutcome).toBe("installed");
    expect(capture.text()).not.toContain("installee-un");
    expect(capture.text()).not.toContain(String(row?.id));
    expect(capture.text()).not.toContain(delivered.messageId);
  });

  it("reads the installed copy back through openInstalledCopy, re-hashed, and fails closed on a mismatch", async () => {
    const pair = await skillPair("p9-06-open");
    const delivered = await deliveredSkill(pair, sampleSkill("ouverte"));
    await installerPost(pair.b, delivered.messageId);
    const row = await installOf(delivered.messageId);
    const install = await getInstall(env.DB, String(row?.id), pair.b.id);
    expect(install).not.toBeNull();
    const ring = await ringOf();
    const opened = await openInstalledCopy(
      ring,
      install as NonNullable<typeof install>,
    );
    expect(opened).toEqual({ ok: true, text: delivered.canonical });
    const tampered = {
      ...(install as NonNullable<typeof install>),
      contentSha256: "f".repeat(64),
    };
    expect(await openInstalledCopy(ring, tampered)).toEqual({ ok: false });
    // The reader is the owner only: another user gets no row.
    expect(await getInstall(env.DB, String(row?.id), pair.a.id)).toBeNull();
  });

  it("changes nothing on a second submit from another tab: one row, then « déjà traité »", async () => {
    const pair = await skillPair("p9-06-double");
    const delivered = await deliveredSkill(pair);
    const first = await installerPost(pair.b, delivered.messageId);
    expect(first.status).toBe(303);
    const second = await installerPost(pair.b, delivered.messageId);
    expect(second.status).toBe(303);
    expect(second.headers.get("Location")).toBe(
      `/messages/${delivered.messageId}?msg=deja-traite`,
    );
    expect(await countRows("skill_install", "user_id = ?1", [pair.b.id])).toBe(
      1,
    );
  });

  it("resolves two simultaneous submits to one install and one « déjà traité », never an error (I3)", async () => {
    const pair = await skillPair("p9-06-race");
    const delivered = await deliveredSkill(pair);
    const results = await Promise.all([
      installerPost(pair.b, delivered.messageId),
      installerPost(pair.b, delivered.messageId),
      installerPost(pair.b, delivered.messageId),
    ]);
    expect(results.map((r) => r.status)).toEqual([303, 303, 303]);
    const locations = results.map((r) => String(r.headers.get("Location")));
    expect(locations.filter((l) => l.startsWith("/skills/sk_"))).toHaveLength(
      1,
    );
    expect(
      locations.filter(
        (l) => l === `/messages/${delivered.messageId}?msg=deja-traite`,
      ),
    ).toHaveLength(2);
    expect(await countRows("skill_install", "user_id = ?1", [pair.b.id])).toBe(
      1,
    );
  });

  it("answers « déjà traité » at the core when the loser reaches the batch at the same instant (I3)", async () => {
    const pair = await skillPair("p9-06-core-race");
    const delivered = await deliveredSkill(pair);
    const ring = await ringOf();
    const now = Date.now();
    const one = await installSkill(env.DB, ring, {
      messageId: delivered.messageId,
      recipientId: pair.b.id,
      now,
    });
    const two = await installSkill(env.DB, ring, {
      messageId: delivered.messageId,
      recipientId: pair.b.id,
      now,
    });
    expect(one.kind).toBe("installed");
    expect(two.kind).toBe("already_decided");
    expect(await countRows("skill_install", "user_id = ?1", [pair.b.id])).toBe(
      1,
    );
  });

  it("changes nothing for the sender, a stranger, a cross-origin post and a visitor", async () => {
    const pair = await skillPair("p9-06-others");
    const stranger = await accountWithClaude("p9-06-others-s", "Autre");
    const delivered = await deliveredSkill(pair);
    const bySender = await installerPost(pair.a, delivered.messageId);
    const byStranger = await installerPost(stranger, delivered.messageId);
    expect(bySender.status).toBe(303);
    expect(bySender.headers.get("Location")).toBe(
      `/messages/${delivered.messageId}`,
    );
    expect(byStranger.status).toBe(303);
    const cross = await installerPost(pair.b, delivered.messageId, {
      Origin: "https://evil.example",
    });
    expect(cross.status).toBe(403);
    const visitor = await SELF.fetch(
      `${BASE}/messages/${delivered.messageId}/installer`,
      {
        method: "POST",
        redirect: "manual",
        headers: { Origin: BASE, "CF-Connecting-IP": freshIp() },
      },
    );
    // The sign-in redirect of every protected page (requireUser).
    expect(visitor.status).toBe(302);
    expect(String(visitor.headers.get("Location"))).toContain("/connexion");
    expect((await messageRow(delivered.messageId)).state).toBe("delivered");
    expect(await installOf(delivered.messageId)).toBeNull();
  });

  it("changes nothing for an expired, refused or recalled skill, and for a brief", async () => {
    const pair = await skillPair("p9-06-closed");
    const expired = await deliveredSkill(pair, sampleSkill("expiree"));
    await env.DB.prepare("UPDATE message SET expires_at = ?1 WHERE id = ?2")
      .bind(Date.now() - 1000, expired.messageId)
      .run();
    const refused = await deliveredSkill(pair, sampleSkill("refusee"));
    const refusal = await post(
      `/messages/${refused.messageId}/refuser`,
      {},
      { cookie: pair.b.cookie },
    );
    expect(refusal.status).toBe(303);
    const recalled = await deliveredSkill(pair, sampleSkill("rappelee"));
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?1, ciphertext = NULL WHERE id = ?2",
    )
      .bind(Date.now(), recalled.messageId)
      .run();
    for (const id of [
      expired.messageId,
      refused.messageId,
      recalled.messageId,
    ]) {
      const answer = await installerPost(pair.b, id);
      expect(answer.status, id).toBe(303);
      expect(String(answer.headers.get("Location"))).not.toContain(
        "/skills/sk_",
      );
      expect(await installOf(id), id).toBeNull();
    }
    expect((await messageRow(refused.messageId)).state).toBe("refused");
    expect((await messageRow(expired.messageId)).state).toBe("delivered");

    const brief = await (await import("./helpers/phase3.ts")).callTool(
      pair.a.token,
      "send_message",
      {
        to: pair.b.email,
        ...sampleBrief(),
      },
    );
    const briefId = String(brief.structured?.messageId);
    const answer = await installerPost(pair.b, briefId);
    expect(answer.status).toBe(303);
    expect(answer.headers.get("Location")).toBe(`/messages/${briefId}`);
    expect((await messageRow(briefId)).state).toBe("delivered");
    expect(await countRows("skill_install", "user_id = ?1", [pair.b.id])).toBe(
      0,
    );
  });

  it("keeps the generic acceptance closed to a skill (S10)", async () => {
    const pair = await skillPair("p9-06-generic");
    const delivered = await deliveredSkill(pair);
    const accepted = await post(
      `/messages/${delivered.messageId}/accepter`,
      {},
      { cookie: pair.b.cookie },
    );
    expect(accepted.status).toBe(303);
    expect((await messageRow(delivered.messageId)).state).toBe("delivered");
    expect(await installOf(delivered.messageId)).toBeNull();
  });

  it("refuses with the existing route, and a refused skill cannot then be installed", async () => {
    const pair = await skillPair("p9-06-refuse");
    const delivered = await deliveredSkill(pair);
    const refusal = await post(
      `/messages/${delivered.messageId}/refuser`,
      {},
      { cookie: pair.b.cookie },
    );
    expect(refusal.status).toBe(303);
    const after = await installerPost(pair.b, delivered.messageId);
    expect(after.status).toBe(303);
    expect(await installOf(delivered.messageId)).toBeNull();
    const shown = await page(`/messages/${delivered.messageId}`, pair.b.cookie);
    expect(shown.html).not.toContain("skill-source");
  });

  it("shows the short « Skill installée » page for an installed skill, never the source", async () => {
    const pair = await skillPair("p9-06-after");
    const delivered = await deliveredSkill(pair, previewSkill("apres-install"));
    await installerPost(pair.b, delivered.messageId);
    const row = await installOf(delivered.messageId);
    const shown = await page(`/messages/${delivered.messageId}`, pair.b.cookie);
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe("Skill installée");
    expect(shown.html).toContain(`href="/skills/${String(row?.id)}"`);
    expect(shown.html).not.toContain("skill-source");
    expect(shown.html).not.toContain(CANARY_BODY);
    expect(shown.html).not.toContain("apres-install");
    expect(shown.html).not.toContain(delivered.sha256);
    // The raw file route of the generic reading is closed to a skill too.
    const original = await SELF.fetch(
      `${BASE}/messages/${delivered.messageId}/original.md`,
      { headers: { Cookie: pair.b.cookie }, redirect: "manual" },
    );
    expect(original.status).toBe(404);
    expect(await original.text()).not.toContain(CANARY_BODY);
  });

  it("answers the double submit of the install form with « déjà traité » on the page (flash)", async () => {
    const pair = await skillPair("p9-06-flash");
    const delivered = await deliveredSkill(pair);
    await installerPost(pair.b, delivered.messageId);
    const shown = await page(
      `/messages/${delivered.messageId}?msg=deja-traite`,
      pair.b.cookie,
    );
    expect(strip(shown.html)).toContain(
      "Ce message avait déjà été traité depuis un autre onglet ou un autre appareil.",
    );
  });
});

describe("the gate on the reading of an installed skill (B3)", () => {
  it("lets the read mark through only while an active install of the caller exists", async () => {
    const pair = await skillPair("p9-06-gate");
    const delivered = await deliveredSkill(pair, sampleSkill("porte"));
    const now = Date.now();
    // A skill message forced into « accepted » with no install row: never transmitted.
    await env.DB.prepare(
      "UPDATE message SET state = 'accepted', accepted_at = ?1, accepted_via = 'web' WHERE id = ?2",
    )
      .bind(now, delivered.messageId)
      .run();
    expect(
      await markTransmitted(env.DB, delivered.messageId, pair.b.id, now),
    ).toBe(false);
    expect((await messageRow(delivered.messageId)).read_at).toBeNull();
    // The real install: refused here because the message is already accepted, so reset and use it.
    await env.DB.prepare(
      "UPDATE message SET state = 'delivered', accepted_at = NULL, accepted_via = NULL WHERE id = ?1",
    )
      .bind(delivered.messageId)
      .run();
    const installed = await installSkill(env.DB, await ringOf(), {
      messageId: delivered.messageId,
      recipientId: pair.b.id,
      now,
    });
    expect(installed.kind).toBe("installed");
    const installId = String((await installOf(delivered.messageId))?.id);
    expect(
      await markTransmitted(env.DB, delivered.messageId, pair.a.id, now),
    ).toBe(false);
    // Removed or replaced: the mark is refused again (the hold keeps its own rule in 09-08).
    await env.DB.prepare(
      "UPDATE skill_install SET removed_at = ?1 WHERE id = ?2",
    )
      .bind(now, installId)
      .run();
    expect(
      await markTransmitted(env.DB, delivered.messageId, pair.b.id, now),
    ).toBe(false);
    await env.DB.prepare(
      "UPDATE skill_install SET removed_at = NULL, replaced_at = ?1 WHERE id = ?2",
    )
      .bind(now, installId)
      .run();
    expect(
      await markTransmitted(env.DB, delivered.messageId, pair.b.id, now),
    ).toBe(false);
    await env.DB.prepare(
      "UPDATE skill_install SET replaced_at = NULL WHERE id = ?1",
    )
      .bind(installId)
      .run();
    expect(
      await markTransmitted(env.DB, delivered.messageId, pair.b.id, now),
    ).toBe(true);
  });

  it("keeps the brief and reply read marks exactly as before", async () => {
    const pair = await skillPair("p9-06-gate-brief");
    const sent = await (await import("./helpers/phase3.ts")).callTool(
      pair.a.token,
      "send_message",
      {
        to: pair.b.email,
        ...sampleBrief(),
      },
    );
    const id = String(sent.structured?.messageId);
    await post(`/messages/${id}/accepter`, {}, { cookie: pair.b.cookie });
    expect(await markTransmitted(env.DB, id, pair.b.id, Date.now())).toBe(true);
  });
});
