// send_message and the invitation path (plan 06-07, INV-01): every result of UI-SPEC « Model-facing
// text contract » in the order of D75, the to_email parameter under the flag, the active-contact
// shortcut, and the account-existence oracle that stays closed (an existing account that is no
// contact answers exactly like an unknown address, D76). Expected copy is built from
// env.PRODUCT_NAME and env.PUBLIC_BASE_URL; large strings are compared as booleans.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { endContact } from "../src/core/contacts.ts";
import { INVITATION_RESULT_ERRORS } from "../src/read/invite-text.ts";
import { isoUtc } from "../src/read/model-text.ts";
import { callInProcess } from "./helpers/in-process.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
  type ToolCall,
} from "./helpers/phase3.ts";
import {
  acceptInvitation,
  ageAccount,
  invitationRow,
  inviteByTool,
  mailsTo,
  plainAccount,
  proveMailbox,
  senderCounters,
  taintAccount,
} from "./helpers/phase6.ts";
import { freshEmail } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const SITE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CODE =
  /\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/g;
const LINK = new RegExp(`${SITE}/i/[0-9a-f]{40}`, "g");
const FORBIDDEN = /wa\.me|mailto|signal|suspen|opposition|bloqu/i;

// Every call of the suite, to run the vocabulary rules over all of them at the end.
const seen: { call: ToolCall; address: string | null }[] = [];

async function send(
  account: ClaudeAccount,
  args: Record<string, unknown>,
  address: string | null,
): Promise<ToolCall> {
  const call = await callTool(account.token, "send_message", args);
  seen.push({ call, address });
  return call;
}

// The text of a result with everything that legitimately differs between two addresses replaced
// by a marker: the hint, the link token, the backup code, the ISO dates.
function shape(text: string, address: string): string {
  const hint = `${address.slice(0, 1)}***@${address.split("@")[1]}`;
  return text
    .replaceAll(hint, "{HINT}")
    .replace(/\/i\/[0-9a-f]{40}/g, "/i/{TOKEN}")
    .replace(CODE, "{CODE}")
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g, "{ISO}");
}

describe("send_message with an address", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;

  beforeAll(async () => {
    alice = await accountWithClaude("create-a", "Alice Créatrice");
    await ageAccount(alice.id);
  });

  it("creates an invitation with the seven lines of the contract, the hint and an ISO date", async () => {
    const address = freshEmail("paul");
    const call = await send(
      alice,
      {
        to: "Destinataire",
        to_email: address,
        ...sampleBrief("CANARY-CREATE"),
      },
      address,
    );
    expect(call.isError).toBe(false);
    const lines = call.text.split("\n");
    expect(lines).toHaveLength(7);
    const hint = `${address.slice(0, 1)}***@${address.split("@")[1]}`;
    expect(lines[0]).toBe(
      "Invitation créée. Le brief est retenu : il n'est remis qu'après acceptation par la personne invitée puis confirmation du contact par l'utilisateur sur le site.",
    );
    expect(lines[1]).toBe(
      `${PRODUCT} n'écrit pas à cette adresse. L'utilisateur transmet lui-même le lien, par WhatsApp, par e-mail ou autrement.`,
    );
    expect(
      lines[2]?.startsWith(
        `Adresse invitée : ${hint} (seuls la première lettre et le domaine sont conservés). Taille : `,
      ),
    ).toBe(true);
    expect(lines[2]).toMatch(
      /Lien valable jusqu'au \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\.$/,
    );
    expect(lines[3]).toMatch(
      new RegExp(`^Lien à transmettre : ${SITE}/i/[0-9a-f]{40}$`),
    );
    expect(
      lines[4]?.startsWith("Texte proposé pour la transmission : « "),
    ).toBe(true);
    expect(lines[5]).toMatch(/^Code de secours si le lien ne s'ouvre pas : /);
    expect(lines[6]).toBe(
      "Le lien, le code et des boutons d'envoi par WhatsApp et par e-mail figurent aussi dans la rubrique « Contacts » du site.",
    );
    const invitation = call.structured?.invitation;
    expect(call.structured?.status).toBe("invitation");
    expect(invitation?.outcome).toBe("created");
    expect(invitation?.indice).toBe(hint);
    expect(invitation?.link).toBe(
      lines[3]?.replace("Lien à transmettre : ", ""),
    );
    expect(String(invitation?.backupCode)).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
    );
    expect(typeof invitation?.sizeChars).toBe("number");
    expect(new Date(String(invitation?.expiresAt)).getTime()).toBeGreaterThan(
      Date.now(),
    );
    // The typed address appears nowhere, in the text or in the structured content.
    expect(JSON.stringify(call.raw).includes(address)).toBe(false);
  });

  it("answers the same call again with identical text and structured content, whatever the idempotency key", async () => {
    const address = freshEmail("replay");
    const first = await send(
      alice,
      { to: address, ...sampleBrief("CANARY-REPLAY") },
      address,
    );
    const before = await senderCounters(alice.id);
    const again = await send(
      alice,
      {
        to: address,
        idempotency_key: "key-for-the-replay-1234",
        ...sampleBrief("CANARY-REPLAY"),
      },
      address,
    );
    expect(first.isError).toBe(false);
    expect(again.text === first.text).toBe(true);
    expect(
      JSON.stringify(again.structured) === JSON.stringify(first.structured),
    ).toBe(true);
    const after = await senderCounters(alice.id);
    expect(after.invitations).toBe(before.invitations);
    expect(after.ledger).toBe(before.ledger);
    expect(after.units).toBe(before.units);
  });

  it("refuses another brief while the first is pending, with the existing link and code and nothing written", async () => {
    const address = freshEmail("pending");
    const first = await send(
      alice,
      { to: address, ...sampleBrief("CANARY-FIRST") },
      address,
    );
    const link = LINK.exec(first.text)?.[0] ?? "";
    LINK.lastIndex = 0;
    const before = await senderCounters(alice.id);
    const second = await send(
      alice,
      { to: address, ...sampleBrief("CANARY-SECOND") },
      address,
    );
    expect(second.isError).toBe(true);
    const hint = `${address.slice(0, 1)}***@${address.split("@")[1]}`;
    expect(
      second.text.startsWith(
        `MESSAGE NON ENVOYÉ : une invitation est déjà en attente pour l'adresse ${hint}. Elle contient le brief envoyé le `,
      ),
    ).toBe(true);
    expect(second.text).toMatch(
      /le brief envoyé le \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z ; le nouveau brief n'est pas parti\./,
    );
    expect(second.text.includes(`Lien à transmettre : ${link}`)).toBe(true);
    const code = first.structured?.invitation?.backupCode as string;
    expect(
      second.text.includes(
        `Code de secours : ${code}, à saisir sur ${SITE}/invitation.`,
      ),
    ).toBe(true);
    expect(
      second.text.endsWith(
        "Pour remplacer le brief, l'utilisateur peut retirer l'invitation en attente dans la rubrique « Contacts » du site, puis demander un nouvel envoi.",
      ),
    ).toBe(true);
    expect(await senderCounters(alice.id)).toEqual(before);
  });

  it("answers « accepted by the invitee » without link or code, tainted or not", async () => {
    const address = freshEmail("accepted");
    const invited = await inviteByTool(alice, address, "CANARY-ACC");
    const cookie = await proveMailbox(invited.token, address);
    const accepted = await acceptInvitation(cookie, invited.token);
    expect(accepted.status).toBe(303);
    const row = await invitationRow(invited.invitationId);
    expect(row?.state).toBe("claimed");
    const expected = `Invitation acceptée par la personne invitée le ${isoUtc(Number(row?.claimed_at))}. En attente de la confirmation du contact par l'utilisateur sur le web : ${SITE}/contacts. Le brief reste retenu jusqu'à cette confirmation. Aucun nouveau brief n'est parti.`;

    const before = await senderCounters(alice.id);
    const clear = await send(
      alice,
      { to: address, ...sampleBrief("CANARY-ACC-2") },
      address,
    );
    expect(clear.isError).toBe(false);
    expect(clear.text).toBe(expected);
    expect(clear.structured?.status).toBe("invitation");
    expect(clear.structured?.invitation?.outcome).toBe("accepted_awaiting");
    expect(clear.structured?.invitation?.link).toBeUndefined();
    expect(clear.structured?.invitation?.backupCode).toBeUndefined();

    await taintAccount(alice.id);
    const tainted = await send(
      alice,
      { to: address, ...sampleBrief("CANARY-ACC-3") },
      address,
    );
    expect(tainted.isError).toBe(false);
    expect(tainted.text).toBe(expected);
    expect(await senderCounters(alice.id)).toEqual(before);
    await env.DB.prepare("DELETE FROM read_taint WHERE user_id = ?1")
      .bind(alice.id)
      .run();
  });

  it("takes the phase-3 path for the address of an active contact, with no invitation row", async () => {
    const bob = await accountWithClaude("create-bob", "Bruno Contact");
    await insertContactPair(alice.id, bob.id);
    const invitations = await countRows("brief_invitation", "sender_id = ?1", [
      alice.id,
    ]);
    const call = await send(
      alice,
      {
        to: "Bruno",
        to_email: bob.email.toUpperCase(),
        ...sampleBrief("CANARY-CONTACT"),
      },
      bob.email,
    );
    expect(call.isError).toBe(false);
    expect(call.text.startsWith(`Brief envoyé à ${bob.email}`)).toBe(true);
    expect(call.structured?.status).toBe("sent");
    expect(
      await countRows("message", "sender_id = ?1 AND recipient_id = ?2", [
        alice.id,
        bob.id,
      ]),
    ).toBe(1);
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(invitations);
  });

  it("answers an existing account that is no contact, an ex-contact, a blocked person and a blocker exactly like an unknown address", async () => {
    const existing = await plainAccount("exists-c", "Camille Existante");
    const removed = await plainAccount("exists-d", "Denis Retiré");
    const blocked = await plainAccount("exists-e", "Emma Bloquée");
    const blocker = await plainAccount("exists-f", "Félix Bloqueur");
    const pairD = await insertContactPair(alice.id, removed.id);
    await endContact(env.DB, alice.id, pairD.aToB, "removed", Date.now());
    const pairE = await insertContactPair(alice.id, blocked.id);
    await endContact(env.DB, alice.id, pairE.aToB, "blocked", Date.now());
    const pairF = await insertContactPair(alice.id, blocker.id);
    await endContact(env.DB, blocker.id, pairF.bToA, "blocked", Date.now());
    const stranger = freshEmail("exists-unknown");

    const cases = [
      stranger,
      existing.email,
      removed.email,
      blocked.email,
      blocker.email,
    ];
    const results: { shape: string; structured: string; delta: unknown }[] = [];
    for (const address of cases) {
      const before = await senderCounters(alice.id);
      const call = await send(
        alice,
        { to: address, ...sampleBrief("CANARY-ORACLE") },
        address,
      );
      const after = await senderCounters(alice.id);
      expect(call.isError).toBe(false);
      expect(mailsTo(address)).toBe(0);
      const hint = `${address.slice(0, 1)}***@${address.split("@")[1]}`;
      results.push({
        shape: shape(call.text, address),
        structured: shape(
          JSON.stringify({
            ...call.structured,
            invitation: {
              ...call.structured?.invitation,
              expiresAt: "",
              link: "",
              backupCode: "",
              indice: "",
            },
          }),
          address,
        ).replaceAll(hint, ""),
        delta: {
          invitations: after.invitations - before.invitations,
          ledger: after.ledger - before.ledger,
          units: after.units - before.units,
          mails: after.mails - before.mails,
          notifications: after.notifications - before.notifications,
        },
      });
    }
    const [unknown, ...others] = results;
    expect(unknown?.shape.startsWith("Invitation créée.")).toBe(true);
    for (const other of others) {
      expect(other.shape === unknown?.shape).toBe(true);
      expect(other.structured === unknown?.structured).toBe(true);
      expect(other.delta).toEqual(unknown?.delta);
    }
    expect(unknown?.delta).toEqual({
      invitations: 1,
      ledger: 1,
      units: 2,
      mails: 0,
      notifications: 0,
    });
  });

  it("refuses an invalid address and the user's own address with their codes and writes nothing", async () => {
    const before = await senderCounters(alice.id);
    for (const address of ["pàul@exemple.fr", "pas-une-adresse", " "]) {
      const call = await send(
        alice,
        {
          to: "Destinataire",
          to_email: address,
          ...sampleBrief("CANARY-INVALID"),
        },
        address,
      );
      expect(call.isError).toBe(true);
      expect(
        call.text.startsWith(
          "Envoi refusé (adresse_invalide) : l'adresse e-mail indiquée n'est pas valide.",
        ),
      ).toBe(true);
      expect(call.text.endsWith("Aucun message n'est parti.")).toBe(true);
    }
    // The 254-character bound is the parameter's own schema (golden): 255 characters never reach
    // the handler, and nothing is written.
    const long = `${"a".repeat(243)}@exemple.fr`;
    expect(long).toHaveLength(255);
    const tooLong = await send(
      alice,
      { to: "Destinataire", to_email: long, ...sampleBrief("CANARY-LONG") },
      null,
    );
    expect(tooLong.isError).toBe(true);
    expect(tooLong.text.includes("Invitation créée")).toBe(false);
    for (const address of [alice.email, alice.email.toUpperCase()]) {
      const own = await send(
        alice,
        { to: "Destinataire", to_email: address, ...sampleBrief("CANARY-OWN") },
        address,
      );
      expect(own.isError).toBe(true);
      expect(own.text).toBe(
        "Envoi refusé (adresse_utilisateur) : cette adresse est celle du compte de l'utilisateur. Aucun message n'est parti.",
      );
    }
    expect(await senderCounters(alice.id)).toEqual(before);
  });

  it("answers the flag-off text for any address while invitations are closed, and writes nothing", async () => {
    const closedEnv = { ...env, INVITATIONS_ENABLED: "false" } as Env;
    const before = await senderCounters(alice.id);
    for (const address of ["x@exemple.fr", alice.email, "pàul@exemple.fr"]) {
      const call = await callInProcess(closedEnv, alice.id, "send_message", {
        to: address,
        ...sampleBrief("CANARY-CLOSED"),
      });
      expect(call.isError).toBe(true);
      expect(call.blocks[0]).toBe(
        `Invitation non créée (invitations_pas_ouvertes) : les invitations par lien ne sont pas encore ouvertes sur ${PRODUCT}. Aucun message n'est parti. Un lien d'invitation à devenir contact peut être créé sur ${SITE}/contacts ; une fois le contact confirmé des deux côtés, l'envoi devient possible.`,
      );
      expect(call.blocks[0]?.includes("limite")).toBe(false);
    }
    expect(await senderCounters(alice.id)).toEqual(before);
  });

  it("keeps the isError flag of every invitation code in one record", () => {
    expect(INVITATION_RESULT_ERRORS.invitations_pas_ouvertes).toBe(true);
    expect(INVITATION_RESULT_ERRORS.adresse_invalide).toBe(true);
    expect(INVITATION_RESULT_ERRORS.adresse_utilisateur).toBe(true);
    expect(INVITATION_RESULT_ERRORS.limite_invitations_jour).toBe(true);
    expect(INVITATION_RESULT_ERRORS.limite_invitations_nouveau_compte).toBe(
      true,
    );
    expect(INVITATION_RESULT_ERRORS.limite_invitations_en_attente).toBe(true);
    expect(INVITATION_RESULT_ERRORS.limite_invitations_service).toBe(true);
    expect(INVITATION_RESULT_ERRORS.invitation_en_attente).toBe(true);
    expect(INVITATION_RESULT_ERRORS.invitation_creee).toBe(false);
    expect(INVITATION_RESULT_ERRORS.invitation_acceptee).toBe(false);
  });

  it("never echoes the typed address and never names a share URL, a report, an opt-out or a block", () => {
    expect(seen.length).toBeGreaterThan(10);
    for (const { call, address } of seen) {
      const everything = JSON.stringify(call.raw);
      expect(FORBIDDEN.test(everything)).toBe(false);
      if (address !== null) {
        expect(call.text.includes(address)).toBe(false);
        expect(everything.includes(address)).toBe(false);
      }
    }
  });
});
