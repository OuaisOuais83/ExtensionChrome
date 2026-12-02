// The web deposit of a skill (plan 09-05, SKILL-01, UI-SPEC D142, D147, D150; decisions E1, E2, E12,
// S17 of phase 9): the second way to send a skill, ending on the same confirmation page as the tool.
// GET lists the person's active mutual contacts and the two sources (a file named SKILL.md, or the
// pasted text). POST checks the same origin, then the session, then bounds the body BEFORE any
// parsing (300 000 bytes, declared or counted while reading: a chunked body has no length), takes
// exactly one source, decodes a file as strict UTF-8, and hands the text and the chosen contact id to
// prepareSkill, the very preparation of share_skill. The request it creates is held (cause « always »:
// a skill is always confirmed by the person), so nothing leaves before /confirmer/:id.
//
// A refusal re-renders this page with one sentence from the shared table (skillRuleSentence): never a
// character of the submitted text outside the person's own text area. The chosen contact id is
// compared to the caller's own contact rows by the preparation; anything that is not a contact id
// (an e-mail, a name) is not looked up at all.

import { POWER_FIELDS, type PowerField, SKILL_RULES } from "@relay/shared";
import type { Context } from "hono";
import { isSameOriginPost, type SessionUser } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { CONTACT_ID_PATTERN } from "../core/contacts.ts";
import { dispatchNotification } from "../core/notify.ts";
import { holdSend } from "../core/policy/egress.ts";
import {
  listSkillRecipients,
  prepareSkill,
  type SkillRecipient,
} from "../core/skill.ts";
import { logEvent } from "../log.ts";
import {
  holdRefusalText,
  SKILL_FAILED_TEXT,
  SKILL_NOT_CONTACT_TEXT,
} from "../read/model-text.ts";
import { type SkillRuleCode, skillRuleSentence } from "../read/skill-text.ts";
import {
  Alert,
  Button,
  ChoiceField,
  Details,
  FileField,
  TextAreaField,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { keyringFromEnv } from "../vault/vault.ts";
import { redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const PATH = "/skills/envoyer";
// A skill is at most 100 000 bytes; the rest is the multipart framing, the contact id and a margin.
// Percent-encoding of a pasted text never reaches it without already being past the 100 Ko rule.
const MAX_BODY_BYTES = 300_000;
const SUMMARY_ID = "resume-erreurs";
const NAV = { signedIn: true } as const;

const COPY = {
  title: "Envoyer une skill",
  heading: "Envoyer une skill à un contact",
  lead: "Une skill d'un seul fichier, SKILL.md, au format Agent Skills. Avant qu'elle parte, vous vérifierez sur la page suivante le texte exact et son empreinte.",
  recipient: "Destinataire",
  nameNote: "nom choisi par ce contact",
  fileLabel: "Fichier SKILL.md",
  fileHelper: "Le fichier doit s'appeler SKILL.md.",
  separator: "ou",
  textLabel: "Coller le texte de SKILL.md",
  textHelper: "Le texte complet, en-tête compris.",
  refuses: (product: string) => `Ce que ${product} refuse`,
  submit: "Vérifier avant l'envoi",
  empty: "Vous n'avez pas encore de contact confirmé.",
  emptyAction: "Ajouter un contact",
  tooLarge: "Le fichier dépasse 100 Ko.",
  bothSources:
    "Choisissez l'une des deux façons : un fichier, ou le texte collé.",
  noRecipient: "Choisissez un destinataire.",
  duplicate: "Cette skill a déjà été envoyée à ce contact.",
  duplicateLink: "Voir cet envoi",
  capLink: "Voir les envois en attente",
  refusedPrefix: "Skill refusée : ",
  goFile: "Revoir le fichier",
  goText: "Revoir le texte collé",
  goContact: "Choisir un destinataire",
} as const;

type Target = "contact" | "skill_file" | "skill_text";

// What the page tells after a refusal: the summary lead (and where it points), and the error of the
// field it is about. Always a sentence of this module or of the shared table.
interface Problem {
  lead: string;
  target?: Target;
  fieldError?: string;
  // A link in the summary when the refusal is not about one field.
  link?: { href: string; text: string };
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// The refusals the page lists in « Ce que {produit} refuse »: the rule sentences of the table, without
// the number of a line (the list is read before any file exists).
function refusedList(product: string): string[] {
  const own: Partial<Record<SkillRuleCode, string>> = {
    champ_double: "un champ de l'en-tête apparaît deux fois",
    champ_de_pouvoir: `un champ de l'en-tête donne des pouvoirs à la skill (${POWER_FIELDS.join(", ")})`,
    champ_non_standard:
      "un champ de l'en-tête est hors du format standard (name, description, license, compatibility, metadata)",
  };
  const codes: SkillRuleCode[] = [...SKILL_RULES, "pas_skill_md"];
  return codes.map((rule) => own[rule] ?? skillRuleSentence({ rule }, product));
}

interface PageProps {
  productName: string;
  recipients: readonly SkillRecipient[];
  chosen?: string;
  text?: string;
  problem?: Problem;
}

function targetHref(target: Target, recipients: readonly SkillRecipient[]) {
  if (target === "contact") {
    const first = recipients[0];
    return first === undefined ? "#contact" : `#contact-${first.contactId}`;
  }
  return `#${target}`;
}

const TARGET_LINK: Record<Target, string> = {
  contact: COPY.goContact,
  skill_file: COPY.goFile,
  skill_text: COPY.goText,
};

function DepositPage(props: PageProps) {
  const { problem, recipients } = props;
  const errorOf = (target: Target): string | undefined =>
    problem?.target === target && problem.fieldError !== undefined
      ? fr(problem.fieldError)
      : undefined;
  return (
    <Page
      title={COPY.title}
      productName={props.productName}
      shell="app"
      nav={NAV}
      activeNav="envoyes"
    >
      <div class="flow-page">
        <h1>{COPY.heading}</h1>
        <p>{fr(COPY.lead)}</p>
        {problem ? (
          <Alert
            kind="error"
            lead={fr(problem.lead)}
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            {problem.link ? (
              <p>
                <a href={problem.link.href}>{fr(problem.link.text)}</a>
              </p>
            ) : problem.target ? (
              <p>
                <a href={targetHref(problem.target, recipients)}>
                  {TARGET_LINK[problem.target]}
                </a>
              </p>
            ) : null}
          </Alert>
        ) : null}
        {recipients.length === 0 ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(COPY.empty)}</h2>
            <Button variant="secondary" href="/contacts">
              {COPY.emptyAction}
            </Button>
          </section>
        ) : (
          <form method="post" action={PATH} enctype="multipart/form-data">
            <ChoiceField
              type="radio"
              name="contact"
              legend={COPY.recipient}
              error={errorOf("contact")}
              options={recipients.map((recipient) => ({
                value: recipient.contactId,
                label: recipient.email,
                helper:
                  recipient.name === undefined
                    ? undefined
                    : fr(`${recipient.name} (${COPY.nameNote})`),
                checked: recipient.contactId === props.chosen,
              }))}
            />
            <FileField
              name="skill_file"
              label={COPY.fileLabel}
              helper={fr(COPY.fileHelper)}
              error={errorOf("skill_file")}
            />
            <p class="caption">{COPY.separator}</p>
            <TextAreaField
              name="skill_text"
              label={COPY.textLabel}
              helper={fr(COPY.textHelper)}
              error={errorOf("skill_text")}
              value={props.text}
            />
            <Details summary={fr(COPY.refuses(props.productName))}>
              <ul class="scope-list">
                {refusedList(props.productName).map((sentence) => (
                  <li>{fr(`${capitalise(sentence)}.`)}</li>
                ))}
              </ul>
            </Details>
            <div class="actions">
              <Button variant="primary">{COPY.submit}</Button>
            </div>
          </form>
        )}
      </div>
    </Page>
  );
}

async function renderDeposit(
  c: Ctx,
  user: SessionUser,
  init: {
    status?: number;
    chosen?: string;
    text?: string;
    problem?: Problem;
  } = {},
): Promise<Response> {
  const recipients = await listSkillRecipients(c.env.DB, user.id);
  return renderPage(
    <DepositPage
      productName={c.env.PRODUCT_NAME}
      recipients={recipients}
      chosen={init.chosen}
      text={init.text}
      problem={init.problem}
    />,
    { status: init.status },
  );
}

export async function skillEnvoyerGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, PATH);
  if (user instanceof Response) {
    return user;
  }
  return renderDeposit(c, user);
}

// The body, or null when it is above the bound. The declared length is checked first; the stream is
// then counted as it is read, so a chunked body (no length) or a lying one is cut at the bound and
// never held in memory (T-09-23).
async function readBounded(request: Request): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) {
    return null;
  }
  if (request.body === null) {
    return new Uint8Array();
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

type ShareOutcome = NonNullable<
  Parameters<typeof logEvent>[0]["skillShareOutcome"]
>;
type LoggedRule = NonNullable<Parameters<typeof logEvent>[0]["skillRule"]>;

// Every log line of the deposit is a skill_share event on the web surface: a closed outcome, and for
// a refusal by rule the closed rule code. Never a name, a size, a hash or an address.
function logShare(outcome: ShareOutcome, rule?: LoggedRule): void {
  logEvent({
    event: "skill_share",
    skillShareOutcome: outcome,
    ...(rule === undefined ? {} : { skillRule: rule }),
    surface: "web",
  });
}

function ruleProblem(sentence: string, target: Target): Problem {
  return {
    lead: `${COPY.refusedPrefix}${sentence}.`,
    target,
    fieldError: `${capitalise(sentence)}.`,
  };
}

const STRICT_UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export async function skillEnvoyerPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const user = await requireUser(c, PATH);
  if (user instanceof Response) {
    return user;
  }
  const product = c.env.PRODUCT_NAME;

  // 1. The size, before any parsing.
  const body = await readBounded(c.req.raw);
  if (body === null) {
    logShare("refused_rule", "trop_gros");
    return renderDeposit(c, user, {
      status: 413,
      problem: { lead: COPY.tooLarge, target: "skill_file" },
    });
  }
  let form: FormData;
  try {
    form = await new Response(body, {
      headers: { "content-type": c.req.header("content-type") ?? "" },
    }).formData();
  } catch {
    return renderStatus(400, product);
  }

  const contactField = form.get("contact");
  const contact = typeof contactField === "string" ? contactField.trim() : "";
  const fileField = form.get("skill_file");
  const file =
    fileField instanceof File && (fileField.name !== "" || fileField.size > 0)
      ? fileField
      : null;
  const pastedField = form.get("skill_text");
  const pasted = typeof pastedField === "string" ? pastedField : "";
  const refuse = (
    status: number,
    problem: Problem,
    outcome: ShareOutcome,
    rule?: LoggedRule,
  ) => {
    logShare(outcome, rule);
    return renderDeposit(c, user, {
      status,
      chosen: contact,
      text: pasted,
      problem,
    });
  };
  const refuseRule = (
    rule: SkillRuleCode,
    target: Target,
    line?: number,
    field?: PowerField,
  ) =>
    refuse(
      422,
      ruleProblem(skillRuleSentence({ rule, line, field }, product), target),
      "refused_rule",
      rule,
    );

  // 2. Exactly one source.
  if (file !== null && pasted.trim() !== "") {
    return refuse(
      422,
      { lead: COPY.bothSources, target: "skill_file" },
      "refused_rule",
    );
  }

  // 3. A file is SKILL.md and nothing else (never an archive), and strict UTF-8.
  let text = pasted;
  let target: Target = "skill_text";
  if (file !== null) {
    target = "skill_file";
    if (file.name.toLowerCase() !== "skill.md") {
      return refuseRule("pas_skill_md", target);
    }
    try {
      text = STRICT_UTF8.decode(await file.arrayBuffer());
    } catch {
      return refuseRule("encodage", target);
    }
  }

  // 4. The rule, then the recipient, then the held request (the preparation checks in this order).
  const ring = await keyringFromEnv(c.env);
  const prepared = await prepareSkill(
    { db: c.env.DB, ring, senderId: user.id },
    // Only a contact id is looked up: an e-mail or a name would reach the resolver's other tiers.
    { to: CONTACT_ID_PATTERN.test(contact) ? contact : "", text },
  );
  if (!prepared.ok) {
    if (prepared.reason === "invalid") {
      return refuseRule(
        prepared.refusal.rule,
        target,
        prepared.refusal.line,
        prepared.refusal.field,
      );
    }
    if (prepared.reason === "conflict") {
      return refuse(500, { lead: SKILL_FAILED_TEXT }, "failed");
    }
    return refuse(
      422,
      contact === ""
        ? {
            lead: COPY.noRecipient,
            target: "contact",
            fieldError: COPY.noRecipient,
          }
        : {
            lead: SKILL_NOT_CONTACT_TEXT,
            target: "contact",
            fieldError: SKILL_NOT_CONTACT_TEXT,
          },
      "refused_contact",
    );
  }

  // 5. An identical skill already sent to this contact today: the same send, nothing new.
  const { prepared: send } = prepared;
  if (send.existing) {
    logShare("duplicate");
    return renderDeposit(c, user, {
      status: 409,
      chosen: contact,
      text: pasted,
      problem: {
        lead: COPY.duplicate,
        link: {
          href: `/envois/${send.existing.messageId}`,
          text: COPY.duplicateLink,
        },
      },
    });
  }

  // 6. Held for the person, always (E12): the tool's hold, within the same caps.
  const hold = await holdSend(c.env.DB, ring, send, null, Date.now());
  if (hold.kind === "refused") {
    logEvent({ event: "rate_limit", limitCode: hold.code });
    return refuse(
      409,
      {
        lead: holdRefusalText(hold),
        link: { href: "/envois-en-attente", text: COPY.capLink },
      },
      "refused_cap",
    );
  }
  // The e-mail that points to the list of held sends, as the tool path does (announceHeldSend):
  // queued after the answer when pending, logged when the throttle suppressed it, nothing for an
  // identical request that already existed.
  const { notification } = hold;
  if (notification?.state === "pending") {
    logEvent({
      event: "notification",
      notifyKind: "send_pending",
      notifyOutcome: "queued",
    });
    c.executionCtx.waitUntil(dispatchNotification(c.env, notification.id));
  } else if (notification?.state === "suppressed") {
    logEvent({
      event: "notification",
      notifyKind: "send_pending",
      notifyOutcome: "suppressed",
    });
  }
  logShare("held");
  return redirect(`/confirmer/${hold.pendingId}`, 303);
}
