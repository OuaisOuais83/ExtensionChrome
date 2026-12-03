// The web composer of a brief (plan 10-11, BRIEF-05 on the web, decisions G22 and I4 of phase 10,
// UI-SPEC D164 and the refusal table, threats T-10-51 to T-10-55): the second way to write a brief,
// beside send_message, ending on the very same confirmation page.
//
// GET shows a template choice (links that prefill the skeleton), the destination (the caller's active
// mutual contacts, then their lists that have a member who could receive it), the six fields, the
// actions (one per line) and read once. With `?version_de=<id>` it is the composer of a NEW VERSION of
// a brief the caller sent: the destination is a fact, the fields are prefilled from the caller's own
// text, and read once is not offered.
//
// POST checks the same origin, then the session, then bounds the body BEFORE any parsing, then calls
// the functions of the tools (prepareSend for a contact, prepareListSend for a list, prepareVersion
// for a version) and HOLDS the request (holdSend): nothing is ever sent from here, the person
// confirms on /confirmer/:id. A refusal re-renders this page with the rule sentence on its field and
// every typed value; the destination is looked up among the caller's own contacts and lists only
// (anything else is « choisissez un destinataire ou une liste »), and the text prefilled in version
// mode is read only for the sender's own open, versionable brief whose hash it proves (T-10-53).
//
// Logging: closed outcomes only (message_send, list_send); never a list name, an address, a template
// id, an action or a character of the brief.

import {
  ACTION_LIMITS,
  BRIEF_LIMITS,
  BRIEF_TEMPLATES,
  type Brief,
  type BriefRefusal,
  isTemplateId,
  TEMPLATE_IDS,
  type TemplateField,
  type TemplateId,
  templateSkeleton,
} from "@relay/shared";
import type { Context } from "hono";
import { isSameOriginPost, type SessionUser } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { CONTACT_ID_PATTERN } from "../core/contacts.ts";
import { prepareListSend } from "../core/list-send.ts";
import { readAccepted } from "../core/messages.ts";
import { dispatchNotification } from "../core/notify.ts";
import { holdSend, logHoldRefusal } from "../core/policy/egress.ts";
import { LIMITS } from "../core/policy/limits.ts";
import {
  getListForOwner,
  LIST_ID_PATTERN,
  listLists,
} from "../core/send-list.ts";
import {
  type BriefOptions,
  checkBriefInput,
  type OptionRefusal,
  type PreparedSend,
  prepareSend,
} from "../core/send-message.ts";
import { listSkillRecipients, type SkillRecipient } from "../core/skill.ts";
import {
  prepareVersion,
  type VersionPrevious,
  versionEligibility,
} from "../core/version.ts";
import { logEvent } from "../log.ts";
import {
  briefRuleSentence,
  holdRefusalText,
  optionRuleSentence,
} from "../read/model-text.ts";
import {
  Alert,
  Button,
  ChoiceField,
  DefinitionList,
  Field,
  TextAreaField,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import { fr, Page, plural, renderPage, renderStatus } from "../ui/page.tsx";
import { keyringFromEnv } from "../vault/vault.ts";
import { redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const PATH = "/briefs/nouveau";
// The largest legal brief, percent-encoded (decision I4): the body fields, the title and the actions
// at four bytes per character, three characters per byte in a urlencoded form, plus the names of the
// fields, the destination, the template and a margin. Anything above is refused before any parsing.
const MAX_CHARACTERS =
  BRIEF_LIMITS.bodyTotal +
  BRIEF_LIMITS.title.max +
  ACTION_LIMITS.items.max * ACTION_LIMITS.item.max;
export const COMPOSER_MAX_BODY_BYTES = MAX_CHARACTERS * 4 * 3 + 4096;
const SUMMARY_ID = "resume-erreurs";
const NAV = { signedIn: true } as const;
const TEXT_ROWS = 8;

const COPY = {
  title: "Écrire un brief",
  versionTitle: "Nouvelle version d'un brief",
  lead: "Avant qu'il parte, vous vérifierez le texte exact sur la page suivante.",
  templates: "Partir d'un modèle",
  chosen: " (choisi)",
  noTemplate: "Sans modèle",
  recipient: "Destinataire",
  template: "Modèle",
  noRecipients: "Vous n'avez pas encore de contact confirmé.",
  emptyAction: "Ajouter un contact",
  actions: "Actions à suivre (facultatif)",
  actionsHelper:
    "Une action par ligne, 10 au plus. Votre contact pourra les cocher.",
  readOnce: "Lecture unique : le texte sera effacé après la première lecture",
  readOnceHelper: "Impossible avec des actions à suivre.",
  submit: "Vérifier avant l'envoi",
  refusedPrefix: "Brief refusé : ",
  noDestination: "choisissez un destinataire ou une liste.",
  tooLarge:
    "Le formulaire dépasse la taille acceptée : raccourcissez le brief ou ses actions.",
  unavailable:
    "ce brief ne peut plus recevoir de nouvelle version (rappelé, refusé, expiré, à lecture unique, ou une version plus récente existe).",
  identical: "cette version est identique à la précédente.",
  tooManyVersions: `ce brief a déjà ${LIMITS.versionsPerChain} versions. Envoyez plutôt un nouveau brief.`,
  duplicate: "Ce brief a déjà été envoyé à ce contact aujourd'hui.",
  duplicateLink: "Voir cet envoi",
  capLink: "Voir les envois en attente",
  failed: "L'envoi est indisponible pour le moment : rien n'a été envoyé.",
  nameNote: "nom choisi par ce contact",
  goField: (label: string) => `Revoir le champ ${label}`,
  goActions: "Revoir les actions à suivre",
  goReadOnce: "Revoir la lecture unique",
  goDestination: "Choisir un destinataire",
  goTemplates: "Choisir un modèle",
} as const;

const BODY_FIELDS = [
  "objective",
  "context",
  "decisions",
  "constraints",
  "openQuestions",
] as const satisfies readonly TemplateField[];

const FIELD_LABELS: Record<keyof Brief, string> = {
  title: "Titre",
  objective: "Objectif",
  context: "Contexte",
  decisions: "Décisions",
  constraints: "Contraintes",
  openQuestions: "Questions ouvertes",
};

// The place of a refusal on the page.
type Target =
  | keyof Brief
  | "actions"
  | "read_once"
  | "destination"
  | "template";

interface Problem {
  lead: string;
  target?: Target;
  fieldError?: string;
  // A link in the summary when the refusal is not about one field.
  link?: { href: string; text: string };
}

// What the form holds: typed values, kept through a refusal.
interface Values {
  brief: Brief;
  actions: string;
  readOnce: boolean;
  destination: string;
  template: TemplateId | null;
}

const EMPTY_BRIEF: Brief = {
  title: "",
  objective: "",
  context: "",
  decisions: "",
  constraints: "",
  openQuestions: "",
};

function emptyValues(template: TemplateId | null = null): Values {
  return {
    brief: template === null ? { ...EMPTY_BRIEF } : templateSkeleton(template),
    actions: "",
    readOnce: false,
    destination: "",
    template,
  };
}

// The destination of a new version: a fact, never a choice.
interface VersionTarget {
  id: string;
  email: string;
}

interface PageProps {
  productName: string;
  contacts: readonly SkillRecipient[];
  lists: readonly { id: string; name: string; members: number }[];
  values: Values;
  version?: VersionTarget;
  problem?: Problem;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function anchorOf(target: Target, props: PageProps): string {
  switch (target) {
    case "actions":
      return "#actions";
    case "read_once":
      return "#read_once";
    case "template":
      return "#modeles";
    case "destination": {
      const first = props.contacts[0]?.contactId ?? props.lists[0]?.id;
      return first === undefined ? "#destinataire" : `#destinataire-${first}`;
    }
    default:
      return `#${target}`;
  }
}

function linkTextOf(target: Target): string {
  switch (target) {
    case "actions":
      return COPY.goActions;
    case "read_once":
      return COPY.goReadOnce;
    case "destination":
      return COPY.goDestination;
    case "template":
      return COPY.goTemplates;
    default:
      return COPY.goField(FIELD_LABELS[target].toLowerCase());
  }
}

function TemplateLinks(props: { chosen: TemplateId | null }) {
  return (
    <section class="flow-section">
      <h2 id="modeles">{COPY.templates}</h2>
      <ul class="scope-list">
        {TEMPLATE_IDS.map((id) => (
          <li>
            <a
              href={`${PATH}?modele=${id}`}
              aria-current={props.chosen === id ? "true" : undefined}
            >
              {BRIEF_TEMPLATES[id].label}
              {props.chosen === id ? fr(COPY.chosen) : ""}
            </a>
          </li>
        ))}
        <li>
          <a href={PATH}>{COPY.noTemplate}</a>
        </li>
      </ul>
    </section>
  );
}

function ComposerPage(props: PageProps) {
  const { problem, values, version } = props;
  const errorOf = (target: Target): string | undefined =>
    problem?.target === target && problem.fieldError !== undefined
      ? fr(problem.fieldError)
      : undefined;
  const spec =
    values.template === null ? null : BRIEF_TEMPLATES[values.template];
  const noDestination =
    version === undefined &&
    props.contacts.length === 0 &&
    props.lists.length === 0;
  const title = version === undefined ? COPY.title : COPY.versionTitle;
  return (
    <Page
      title={title}
      productName={props.productName}
      shell="app"
      nav={NAV}
      activeNav="envoyes"
    >
      <div class="flow-page">
        <h1>{title}</h1>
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
                <a href={anchorOf(problem.target, props)}>
                  {linkTextOf(problem.target)}
                </a>
              </p>
            ) : null}
          </Alert>
        ) : null}
        {noDestination ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(COPY.noRecipients)}</h2>
            <Button variant="secondary" href="/contacts">
              {COPY.emptyAction}
            </Button>
          </section>
        ) : (
          <>
            {version === undefined ? (
              <TemplateLinks chosen={values.template} />
            ) : null}
            <form method="post" action={PATH}>
              {version === undefined ? (
                <ChoiceField
                  type="radio"
                  name="destinataire"
                  legend={COPY.recipient}
                  error={errorOf("destination")}
                  options={[
                    ...props.contacts.map((contact) => ({
                      value: contact.contactId,
                      label: contact.email,
                      helper:
                        contact.name === undefined
                          ? undefined
                          : fr(`${contact.name} (${COPY.nameNote})`),
                      checked: contact.contactId === values.destination,
                    })),
                    ...props.lists.map((list) => ({
                      value: list.id,
                      label: list.name,
                      helper: fr(
                        `${list.members} ${plural(list.members, "membre", "membres")}`,
                      ),
                      checked: list.id === values.destination,
                    })),
                  ]}
                />
              ) : (
                <>
                  <DefinitionList
                    items={[
                      { term: COPY.recipient, detail: version.email },
                      ...(spec === null
                        ? []
                        : [{ term: COPY.template, detail: spec.label }]),
                    ]}
                  />
                  <input type="hidden" name="version_de" value={version.id} />
                </>
              )}
              {values.template === null ? null : (
                <input type="hidden" name="modele" value={values.template} />
              )}
              <Field
                name="title"
                label={FIELD_LABELS.title}
                value={values.brief.title}
                error={errorOf("title")}
                maxlength={BRIEF_LIMITS.title.max * 2}
              />
              {BODY_FIELDS.map((field) => (
                <TextAreaField
                  name={field}
                  label={FIELD_LABELS[field]}
                  value={values.brief[field]}
                  rows={TEXT_ROWS}
                  helper={
                    spec?.fields[field].guidance === undefined
                      ? undefined
                      : fr(spec.fields[field].guidance)
                  }
                  error={errorOf(field)}
                />
              ))}
              <TextAreaField
                name="actions"
                label={COPY.actions}
                value={values.actions}
                rows={TEXT_ROWS}
                helper={fr(COPY.actionsHelper)}
                error={errorOf("actions")}
              />
              {version === undefined ? (
                <ChoiceField
                  type="checkbox"
                  name="read_once"
                  error={errorOf("read_once")}
                  options={[
                    {
                      value: "on",
                      label: fr(COPY.readOnce),
                      helper: fr(COPY.readOnceHelper),
                      checked: values.readOnce,
                    },
                  ]}
                />
              ) : null}
              <div class="actions">
                <Button variant="primary">{COPY.submit}</Button>
              </div>
            </form>
          </>
        )}
      </div>
    </Page>
  );
}

// The destinations the page offers: the caller's contacts, then their lists with a member who could
// receive a brief now (a list nobody could receive is not offered).
async function destinations(
  c: Ctx,
  user: SessionUser,
): Promise<Pick<PageProps, "contacts" | "lists">> {
  const [contacts, lists] = await Promise.all([
    listSkillRecipients(c.env.DB, user.id),
    listLists(c.env.DB, user.id),
  ]);
  return {
    contacts,
    lists: lists
      .filter((list) => list.eligibleCount > 0)
      .map((list) => ({
        id: list.id,
        name: list.name,
        members: list.eligibleCount,
      })),
  };
}

async function renderComposer(
  c: Ctx,
  user: SessionUser,
  init: {
    status?: number;
    values: Values;
    version?: VersionTarget;
    problem?: Problem;
  },
): Promise<Response> {
  return renderPage(
    <ComposerPage
      productName={c.env.PRODUCT_NAME}
      {...(await destinations(c, user))}
      values={init.values}
      version={init.version}
      problem={init.problem}
    />,
    { status: init.status },
  );
}

// The sender's own text of a brief that can still receive a new version (T-10-53): eligible (the
// sender in the WHERE, not read once, open, the latest of its chain), still holding its text, and a
// text that proves its receipt hash. Anything else is null, and the page answers 404.
async function versionSource(
  c: Ctx,
  user: SessionUser,
  previousId: string,
  now: number,
): Promise<{ previous: VersionPrevious; values: Values } | null> {
  const previous = await versionEligibility(c.env.DB, previousId, user.id, now);
  if (previous === null || previous.open_latest !== 1) {
    return null;
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  if (ring === null) {
    return null;
  }
  const opened = await readAccepted(c.env.DB, ring, previous.id);
  if (
    !opened.ok ||
    opened.recomputedSha256 !== previous.content_sha256 ||
    opened.content.kind !== "brief"
  ) {
    return null;
  }
  return {
    previous,
    values: {
      brief: { ...opened.content.brief },
      actions: (opened.content.actions ?? []).join("\n"),
      readOnce: false,
      destination: "",
      template: isTemplateId(previous.template) ? previous.template : null,
    },
  };
}

export async function briefComposerGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, PATH);
  if (user instanceof Response) {
    return user;
  }
  const versionOf = c.req.query("version_de");
  if (versionOf !== undefined) {
    const source = await versionSource(c, user, versionOf, Date.now());
    if (source === null) {
      return renderStatus(404, c.env.PRODUCT_NAME);
    }
    return renderComposer(c, user, {
      values: source.values,
      version: { id: source.previous.id, email: source.previous.email },
    });
  }
  const asked = c.req.query("modele");
  return renderComposer(c, user, {
    values: emptyValues(isTemplateId(asked) ? asked : null),
  });
}

// The body, or null when it is above the bound. The declared length is checked first; the stream is
// then counted as it is read, so a chunked body (no length) or a lying one is cut at the bound and
// never held in memory (T-10-52).
async function readBounded(request: Request): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > COMPOSER_MAX_BODY_BYTES) {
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
    if (total > COMPOSER_MAX_BODY_BYTES) {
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

type SendOutcome = NonNullable<Parameters<typeof logEvent>[0]["sendOutcome"]>;

function logSend(kind: "brief" | "version", outcome: SendOutcome): void {
  logEvent({
    event: "message_send",
    sendKind: kind,
    sendOutcome: outcome,
    surface: "web",
  });
}

function ruleProblem(rule: string, target?: Target): Problem {
  // One sentence, with its full stop whether the table wrote it or not.
  const sentence = rule.endsWith(".") ? rule : `${rule}.`;
  return {
    lead: `${COPY.refusedPrefix}${sentence}`,
    ...(target === undefined
      ? {}
      : { target, fieldError: capitalise(sentence) }),
  };
}

// Where an option refusal is shown: the field the heading is missing in, the actions, the box.
function optionTarget(refusal: OptionRefusal): Target {
  switch (refusal.rule) {
    case "actions":
      return "actions";
    case "template":
      return refusal.field === "template" ? "template" : refusal.field;
    default:
      return "read_once";
  }
}

// Everything the preparations of a brief, a list and a version can refuse, as the composer tells it.
type Refusal =
  | { reason: "invalid"; refusal: BriefRefusal }
  | { reason: "invalid_option"; refusal: OptionRefusal }
  | {
      reason:
        | "conflict"
        | "unknown_recipient"
        | "ambiguous"
        | "too_many"
        | "list_unusable"
        | "version_unavailable"
        | "version_identical"
        | "too_many_versions";
    };

// The lines of the actions field: blank lines are ignored, every other line is one action as typed
// (the shared rule judges it).
function actionLines(text: string): string[] {
  return text.split(/\r\n?|\n/u).filter((line) => line.trim() !== "");
}

function formString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function readValues(form: FormData): Values {
  const asked = formString(form, "modele").trim();
  return {
    brief: {
      title: formString(form, "title"),
      objective: formString(form, "objective"),
      context: formString(form, "context"),
      decisions: formString(form, "decisions"),
      constraints: formString(form, "constraints"),
      openQuestions: formString(form, "openQuestions"),
    },
    actions: formString(form, "actions"),
    readOnce: formString(form, "read_once") !== "",
    destination: formString(form, "destinataire").trim(),
    template: isTemplateId(asked) ? asked : null,
  };
}

export async function briefComposerPost(c: Ctx): Promise<Response> {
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
    logSend("brief", "refused_invalid");
    return renderComposer(c, user, {
      status: 413,
      values: emptyValues(),
      problem: { lead: COPY.tooLarge },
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

  const values = readValues(form);
  const askedTemplate = formString(form, "modele").trim();
  const versionOf = formString(form, "version_de").trim();
  const kind = versionOf === "" ? "brief" : "version";
  const now = Date.now();

  // The version mode: the destination is the recipient of the previous version, never a field. The
  // previous message must be the caller's own versionable brief, else the page is the 404 page.
  let version: VersionTarget | undefined;
  if (versionOf !== "") {
    const previous = await versionEligibility(
      c.env.DB,
      versionOf,
      user.id,
      now,
    );
    if (previous === null) {
      return renderStatus(404, product);
    }
    version =
      previous.open_latest === 1
        ? { id: previous.id, email: previous.email }
        : undefined;
  }

  const options: BriefOptions = {
    // Read once is never a version (G7): the box is not offered, a forged value is not read.
    readOnce: versionOf === "" && values.readOnce,
    // An identifier outside the three reaches the core, which refuses it (checkTemplate).
    template:
      askedTemplate === ""
        ? null
        : ((values.template ?? askedTemplate) as TemplateId),
  };
  const lines = actionLines(values.actions);
  const actions = lines.length === 0 ? undefined : lines;

  const show = (
    status: number,
    problem: Problem,
    shown: VersionTarget | undefined = version,
  ) => renderComposer(c, user, { status, values, version: shown, problem });
  const failed = () => {
    logSend(kind, "failed");
    return show(500, { lead: COPY.failed });
  };
  const noDestination = () => {
    if (LIST_ID_PATTERN.test(values.destination)) {
      logEvent({ event: "list_send", listSendOutcome: "refused_unknown" });
    } else {
      logSend("brief", "refused_unknown");
    }
    return show(422, ruleProblem(COPY.noDestination, "destination"));
  };
  // One sentence on one field, in the words of the tools (the shared tables), never a typed value.
  const refused = (prepared: Refusal): Promise<Response> => {
    switch (prepared.reason) {
      case "invalid":
        logSend(kind, "refused_invalid");
        return show(
          422,
          ruleProblem(
            briefRuleSentence(prepared.refusal),
            prepared.refusal.field === "total"
              ? "objective"
              : prepared.refusal.field,
          ),
        );
      case "invalid_option":
        logSend(kind, "refused_option");
        return show(
          422,
          ruleProblem(
            optionRuleSentence(prepared.refusal, options.template),
            optionTarget(prepared.refusal),
          ),
        );
      case "version_identical":
        logSend(kind, "refused_version_identical");
        return show(422, ruleProblem(COPY.identical, "title"));
      case "too_many_versions":
        logSend(kind, "refused_version_unavailable");
        return show(422, ruleProblem(COPY.tooManyVersions));
      case "version_unavailable":
        // The previous brief closed since the page was shown: the typed text stays, as a brief the
        // person can address again.
        logSend(kind, "refused_version_unavailable");
        return show(422, ruleProblem(COPY.unavailable), undefined);
      case "conflict":
        return failed();
      default:
        // Unknown, ambiguous, too many matches, an unusable list: not a destination of the caller.
        return noDestination();
    }
  };

  let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
  try {
    ring = await keyringFromEnv(c.env);
  } catch {
    return failed();
  }
  const deps = { db: c.env.DB, ring, senderId: user.id };

  // 2. The rules, then the destination, in the order of the tools; then the hold, always.
  let hold: Awaited<ReturnType<typeof holdSend>>;
  let memberCount: number | undefined;
  try {
    if (versionOf !== "") {
      const prepared = await prepareVersion(deps, {
        previousId: versionOf,
        brief: values.brief,
        ...(actions === undefined ? {} : { actions }),
        template: options.template,
      });
      if (!prepared.ok) {
        return refused(prepared);
      }
      if (prepared.prepared.existing) {
        return duplicate(prepared.prepared, kind);
      }
      hold = await holdSend(c.env.DB, ring, prepared.prepared, null, now);
    } else if (CONTACT_ID_PATTERN.test(values.destination)) {
      // A contact of the caller: only a contact id is looked up, never an address or a name.
      const prepared = await prepareSend(deps, {
        to: values.destination,
        brief: values.brief,
        ...(actions === undefined ? {} : { actions }),
        options,
      });
      if (!prepared.ok) {
        return refused(prepared);
      }
      if (prepared.prepared.existing) {
        return duplicate(prepared.prepared, kind);
      }
      hold = await holdSend(c.env.DB, ring, prepared.prepared, null, now);
    } else if (LIST_ID_PATTERN.test(values.destination)) {
      // A list of the caller, found by its id among their own lists.
      const owned = await getListForOwner(
        c.env.DB,
        user.id,
        values.destination,
      );
      if (owned === null) {
        const checked = checkBriefInput(values.brief, actions, options);
        return checked.ok ? noDestination() : refused(checked);
      }
      const prepared = await prepareListSend(deps, {
        listName: owned.name,
        brief: values.brief,
        ...(actions === undefined ? {} : { actions }),
        options,
      });
      if (!prepared.ok) {
        return refused(prepared);
      }
      memberCount = prepared.memberCount;
      hold = await holdSend(c.env.DB, ring, prepared.list, null, now);
    } else {
      // No destination: the rules of the content still come first, like in the tools.
      const checked = checkBriefInput(values.brief, actions, options);
      return checked.ok ? noDestination() : refused(checked);
    }
  } catch {
    // Never echoed: an internal error can carry request data.
    return failed();
  }

  if (hold.kind === "refused") {
    logHoldRefusal(hold);
    return show(409, {
      lead: holdRefusalText(hold),
      link: { href: "/envois-en-attente", text: COPY.capLink },
    });
  }
  // The e-mail that points to the list of held sends, as the tools do: queued after the answer when
  // pending, logged when the throttle suppressed it, nothing for a request that already existed.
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
  if (memberCount !== undefined) {
    logEvent({
      event: "list_send",
      listSendOutcome: "held",
      memberCount,
      surface: "web",
    });
  }
  return redirect(`/confirmer/${hold.pendingId}`, 303);

  // A brief already sent today (same text, same recipient): the same send, nothing new is held.
  function duplicate(prepared: PreparedSend, sendKind: "brief" | "version") {
    logSend(sendKind, "duplicate");
    const existing = prepared.existing;
    return show(409, {
      lead: COPY.duplicate,
      ...(existing === null
        ? {}
        : {
            link: {
              href: `/envois/${existing.messageId}`,
              text: COPY.duplicateLink,
            },
          }),
    });
  }
}
