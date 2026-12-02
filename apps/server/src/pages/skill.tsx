// The pages of an installed skill (plan 09-06, SKILL-01, UI-SPEC D139, D149, P77, P78; decisions S7,
// S9, S19, S20). Owner only: the sender, a stranger, an unknown id and a malformed id are one and the
// same 404 page, so no page is an oracle. GET never writes. The page shows the install in its state
// (installed, withdrawn by the sender, marked removed, replaced) from the columns of the row, then,
// while the copy exists, the counted import guide, the manifest and the source in a closed Details.
//
// The archive is built by the server from the opened and re-hashed installed copy, never from an
// uploaded file and never from the message (which expires after 30 days): the bytes of its one file
// are exactly the reviewed text, and its two entries are stamped from the install instant, so two
// downloads are byte-identical.
import { storedZip, validateSkill } from "@relay/shared";
import type { Context } from "hono";
import { isSameOriginPost, readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  getInstall,
  INSTALL_LIST_SIZE,
  type InstallRow,
  type ListedInstall,
  listInstalls,
  markRemoved,
  openInstalledCopy,
} from "../core/skill-install.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  ChoiceField,
  DefinitionList,
  Details,
  type IconName,
  ListRow,
  MetaTail,
  SkillManifest,
  SkillSource,
  type StepItem,
  Steps,
  Tag,
  type TagVariant,
  UntrustedInline,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import {
  fmtDay,
  fr,
  type NavState,
  Page,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import { keyringFromEnv } from "../vault/vault.ts";
import { Moment, redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const SIGNED_IN: NavState = { signedIn: true };

// The guide is one constant list: the heading counts it, the page renders it (D149).
const GUIDE_STEPS: readonly string[] = [
  "Téléchargez le fichier .zip de la skill.",
  "Sur un ordinateur, ouvrez claude.ai, puis Personnaliser, puis Skills.",
  "Cliquez sur « + », puis « Créer une skill », puis « Importer une skill ».",
  "Choisissez le fichier .zip téléchargé.",
  "Activez la skill sur sa ligne.",
];

const COPY = {
  heading: "Skill installée",
  nameLabel: "Nom",
  nameErased: "nom effacé",
  sentBy: "Envoyée par",
  sentByErased: "un compte supprimé",
  installedOn: "Installée le",
  guideHeading: (count: number) =>
    `Importer la skill dans Claude, en ${count} étapes`,
  download: "Télécharger la skill (.zip)",
  phone:
    "Sur un téléphone : ouvrez cette page sur un ordinateur pour importer la skill.",
  refusedSummary: "Si l'import est refusé",
  refusedBody:
    "Vérifiez que « Exécution de code et création de fichiers » est activé dans Paramètres, puis Fonctionnalités. Dans une organisation Team ou Enterprise, ce réglage dépend de son propriétaire.",
  claudeCode:
    "Dans Claude Code connecté au même compte claude.ai, la skill arrive d'elle-même.",
  holdHeading: "Tant qu'elle est installée",
  holdBody: (product: string) =>
    `Chaque envoi ${product} depuis votre Claude (brief, réponse, skill) vous est demandé en confirmation sur le web. C'est ce qui empêche une skill de faire partir un message sans vous.`,
  removeHeading: "Vous l'avez retirée de votre Claude ?",
  removeCheckbox: "J'ai supprimé ou désactivé cette skill dans Claude",
  removeButton: "Marquer comme retirée de mon Claude",
  removeError:
    "Cochez la case pour confirmer que vous l'avez retirée de Claude.",
  removeSummaryLead: "La skill n'est pas marquée retirée.",
  removeSummaryLink: "Aller à la case à cocher",
  removeHelper: (product: string) =>
    `${product} ne peut pas le vérifier. Après ce clic, vos envois ne demanderont plus de confirmation à cause de cette skill, et ${product} efface sa copie.`,
  textHeading: "Empreinte et texte",
  sourceSummary: "Revoir le texte de la skill",
  sourceLabel: (email: string) =>
    `Texte brut de SKILL.md, écrit par ${email}, non vérifié`,
  withdrawn: {
    lead: (email: string, date: string) => `Retirée par ${email} le ${date}.`,
    body: (product: string) =>
      `Désactivez-la dans Claude : Personnaliser > Skills, puis le bouton de sa ligne. ${product} ne peut pas retirer une skill de votre Claude : elle y reste tant que vous ne la désactivez pas.`,
  },
  removed: (product: string, date: string) =>
    `Marquée retirée de votre Claude le ${date}. ${product} n'en garde plus de copie.`,
  replaced: (date: string) => `Remplacée par la version installée le ${date}.`,
  replacedLink: "Voir la nouvelle version",
  back: "Retour aux messages",
  flash: {
    installee: {
      kind: "success",
      text: "Skill installée. Importez-la maintenant dans Claude.",
    },
    retiree: { kind: "success", text: "Skill marquée retirée." },
  },
  notFound: {
    heading: "Cette skill est introuvable",
    body: "Elle n'existe pas, ou elle n'est pas installée sur ce compte. Si vous avez plusieurs comptes, connectez-vous avec l'adresse qui a installé la skill.",
    action: "Retour aux messages",
  },
  corrupted: {
    heading: "Cette skill ne peut pas être affichée",
    body: "Sa copie ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché. Demandez à l'expéditeur de vous la renvoyer.",
    action: "Retour aux messages",
  },
} as const;

// The list of the received skills (plan 09-07, UI-SPEC D141, P71).
const LIST_COPY = {
  title: "Vos skills reçues",
  lead: (product: string) =>
    `Les skills que vous avez installées depuis ${product}. Une skill installée reste dans votre Claude jusqu'à ce que vous la désactiviez.`,
  hold: "Une skill reçue est installée : chaque envoi depuis votre Claude passe par une confirmation sur le web.",
  nameLabel: "Nom :",
  nameErased: "nom effacé",
  nameUnreadable: "nom indisponible",
  installedOn: "installée le",
  view: "Voir",
  viewHint: (email: string, day: string) =>
    ` la skill de ${email} installée le ${day}`,
  limit: (count: number) =>
    `Les ${count} skills les plus récentes sont affichées.`,
  emptyHeading: "Aucune skill reçue.",
  emptyBody:
    "Quand vous installez une skill envoyée par un contact, elle apparaît ici.",
  emptyAction: "Envoyer une skill",
  timezone: "Heures de Paris.",
} as const;

const REMOVE_SUMMARY_ID = "erreur-retiree";

type FlashKey = keyof typeof COPY.flash;

function flashOf(c: Ctx): FlashKey | undefined {
  const value = c.req.query("msg");
  return value !== undefined && Object.hasOwn(COPY.flash, value)
    ? (value as FlashKey)
    : undefined;
}

type InstallState = "installed" | "withdrawn" | "removed" | "replaced";

// The state is read from the columns of the row alone. A marked-removed or replaced install no longer
// holds anything; a withdrawn one still holds the person's copy and the hold (S9, S11).
function stateOf(
  install: Pick<InstallRow, "removedAt" | "replacedAt" | "withdrawnAt">,
): InstallState {
  if (install.removedAt !== null) {
    return "removed";
  }
  if (install.replacedAt !== null) {
    return "replaced";
  }
  if (install.withdrawnAt !== null) {
    return "withdrawn";
  }
  return "installed";
}

// The status words of the recipient (D141) and the look of their tag. A withdrawn install is
// warned about, not closed: the skill may still be in the person's Claude (S11).
const STATE_TAGS: Record<
  InstallState,
  { variant: TagVariant; icon: IconName; label: string }
> = {
  installed: { variant: "ok", icon: "check", label: "Installée" },
  withdrawn: {
    variant: "attention",
    icon: "alert-circle",
    label: "Retirée par l'expéditeur",
  },
  removed: { variant: "neutral", icon: "x", label: "Marquée retirée" },
  replaced: { variant: "neutral", icon: "undo-2", label: "Remplacée" },
};

// One page for an unknown id, another person's install and a malformed id: no oracle.
function notFound(c: Ctx, signedIn: boolean): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: signedIn ? SIGNED_IN : { signedIn: false },
    copy: { ...COPY.notFound, actionHref: "/messages" },
  });
}

function corrupted(c: Ctx): Promise<Response> {
  return renderStatus(500, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    copy: { ...COPY.corrupted, actionHref: "/messages" },
  });
}

function guideItems(install: InstallRow): StepItem[] {
  return GUIDE_STEPS.map((title, index) => ({
    number: index + 1,
    title,
    done: false,
    body:
      index === 0 ? (
        <div class="actions">
          <Button
            variant="primary"
            href={`/skills/${install.id}/telecharger`}
            download
            icon="download"
          >
            {COPY.download}
          </Button>
        </div>
      ) : undefined,
  }));
}

function SkillPage(props: {
  productName: string;
  install: InstallRow;
  state: InstallState;
  // The opened copy: the validated name and the exact text; null once the copy is gone.
  copy: { name: string; text: string } | null;
  // The install that replaced this one, when it can be told (state replaced).
  successorId: string | null;
  flash: FlashKey | undefined;
  // The checkbox of « marquer comme retirée » was not ticked (plan 09-08, P79): the page is shown again
  // with the error on the field and a summary above the heading.
  removeError?: boolean;
}) {
  const { productName, install, state, copy } = props;
  const sender = install.senderEmail ?? COPY.sentByErased;
  const flash = props.flash === undefined ? null : COPY.flash[props.flash];
  return (
    <Page
      title={COPY.heading}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
    >
      <div class="flow-page">
        <h1>{COPY.heading}</h1>
        {props.removeError ? (
          <Alert
            kind="error"
            lead={fr(COPY.removeSummaryLead)}
            id={REMOVE_SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            <p>
              <a href="#retiree">{COPY.removeSummaryLink}</a>
            </p>
          </Alert>
        ) : null}
        {flash === null ? null : (
          <Alert kind={flash.kind}>{fr(flash.text)}</Alert>
        )}
        <DefinitionList
          items={[
            {
              term: COPY.nameLabel,
              detail:
                copy === null ? (
                  COPY.nameErased
                ) : (
                  <UntrustedInline text={copy.name} />
                ),
            },
            { term: COPY.sentBy, detail: sender },
            { term: COPY.installedOn, detail: fmtDay(install.installedAt) },
          ]}
        />
        {state === "withdrawn" ? (
          <Alert
            kind="warn"
            lead={fr(
              COPY.withdrawn.lead(
                sender,
                fmtDay(install.withdrawnAt ?? install.installedAt),
              ),
            )}
          >
            {fr(COPY.withdrawn.body(productName))}
          </Alert>
        ) : null}
        {state === "removed" ? (
          <Alert kind="info">
            {fr(
              COPY.removed(
                productName,
                fmtDay(install.removedAt ?? install.installedAt),
              ),
            )}
          </Alert>
        ) : null}
        {state === "replaced" ? (
          <Alert kind="info">
            {fr(
              COPY.replaced(fmtDay(install.replacedAt ?? install.installedAt)),
            )}
            {props.successorId === null ? null : (
              <>
                {" "}
                <a href={`/skills/${props.successorId}`}>{COPY.replacedLink}</a>
              </>
            )}
          </Alert>
        ) : null}
        {state === "installed" ? (
          <section class="flow-section">
            <h2>{COPY.guideHeading(GUIDE_STEPS.length)}</h2>
            <Steps items={guideItems(install)} />
            <p>{fr(COPY.phone)}</p>
            <Details summary={COPY.refusedSummary}>
              <p>{fr(COPY.refusedBody)}</p>
            </Details>
            <p>{fr(COPY.claudeCode)}</p>
          </section>
        ) : null}
        {state === "installed" || state === "withdrawn" ? (
          <>
            <section class="flow-section">
              <h2>{COPY.holdHeading}</h2>
              <p>{fr(COPY.holdBody(productName))}</p>
            </section>
            <section class="flow-section">
              <h2>{COPY.removeHeading}</h2>
              <form method="post" action={`/skills/${install.id}/retiree`}>
                <ChoiceField
                  type="checkbox"
                  name="retiree"
                  options={[{ value: "oui", label: COPY.removeCheckbox }]}
                  error={props.removeError ? COPY.removeError : undefined}
                />
                <div class="actions">
                  <Button variant="secondary">{COPY.removeButton}</Button>
                </div>
              </form>
              <p>{fr(COPY.removeHelper(productName))}</p>
            </section>
          </>
        ) : null}
        {copy !== null && (state === "installed" || state === "withdrawn") ? (
          <section class="flow-section">
            <h2>{COPY.textHeading}</h2>
            <SkillManifest
              sizeBytes={install.sizeBytes}
              sha256={install.contentSha256}
              productName={productName}
              copyId="empreinte-skill"
            />
            <Details summary={COPY.sourceSummary}>
              <SkillSource text={copy.text} label={COPY.sourceLabel(sender)} />
            </Details>
          </section>
        ) : null}
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// The install that took the place of a replaced one: the same sender's install made at the very
// instant of the replacement (the replacement and the new install share one batch and one clock).
async function successorOf(
  db: D1Database,
  install: InstallRow,
): Promise<string | null> {
  if (install.replacedAt === null || install.senderId === null) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT "id" FROM skill_install
        WHERE user_id = ?1 AND sender_id = ?2 AND installed_at = ?3 AND "id" <> ?4
        LIMIT 1`,
    )
    .bind(install.userId, install.senderId, install.replacedAt, install.id)
    .first<{ id: string }>();
  return row?.id ?? null;
}

// The page of one install, from its row: the installed copy is opened and proven intact first (nothing
// of it is shown otherwise), then the state, the guide and the forms. Shared by the GET and by the
// POST that shows the page again with an error.
async function renderInstall(
  c: Ctx,
  install: InstallRow,
  options: { flash?: FlashKey; removeError?: boolean; status?: 422 } = {},
): Promise<Response> {
  const state = stateOf(install);
  let copy: { name: string; text: string } | null = null;
  if (install.ciphertext !== null) {
    const ring = await keyringFromEnv(c.env).catch(() => null);
    const opened =
      ring === null ? null : await openInstalledCopy(ring, install);
    const checked = opened?.ok ? validateSkill(opened.text) : null;
    // Nothing from the copy is shown when it cannot be proven intact.
    if (
      opened === null ||
      !opened.ok ||
      checked === null ||
      !checked.ok ||
      checked.skill.text !== opened.text
    ) {
      return corrupted(c);
    }
    copy = { name: checked.skill.name, text: checked.skill.text };
  }
  return renderPage(
    <SkillPage
      productName={c.env.PRODUCT_NAME}
      install={install}
      state={state}
      copy={copy}
      successorId={
        state === "replaced" ? await successorOf(c.env.DB, install) : null
      }
      flash={options.flash}
      removeError={options.removeError}
    />,
    options.status === undefined ? undefined : { status: options.status },
  );
}

export async function skillGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const path = `/skills/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return /^sk_[A-Za-z0-9_-]{22}$/.test(id) ? user : notFound(c, false);
  }
  const install = await getInstall(c.env.DB, id, user.id);
  if (install === null) {
    return notFound(c, true);
  }
  return renderInstall(c, install, { flash: flashOf(c) });
}

// The value of the checkbox of the form of the page: exactly « oui », nothing else counts.
async function removalConfirmed(c: Ctx): Promise<boolean> {
  try {
    const body = await c.req.parseBody();
    return body.retiree === "oui";
  } catch {
    return false;
  }
}

// « Marquer comme retirée de mon Claude » (UI-SPEC P79, decision S12, threats T-09-39 and T-09-40): a
// same-origin POST behind the session, the only thing that lifts the hold of an install that was not
// replaced. The checkbox is checked here, on the server. A stranger, the sender, an unknown and a
// malformed id are one and the same 404 page. A repeat lands on the same page and changes nothing; a
// stale post on a replaced install lands on the page that says it was replaced (the hold of that
// install ended with the replacement), never on a server error.
export async function skillRemovedPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const path = `/skills/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    return /^sk_[A-Za-z0-9_-]{22}$/.test(id) ? user : notFound(c, false);
  }
  const install = await getInstall(c.env.DB, id, user.id);
  if (install === null) {
    return notFound(c, true);
  }
  // The form only exists while the install holds the sends: a closed one has no checkbox to tick, and
  // a post on it answers like a repeat, never a field error.
  const open =
    stateOf(install) === "installed" || stateOf(install) === "withdrawn";
  if (open && !(await removalConfirmed(c))) {
    return renderInstall(c, install, { removeError: true, status: 422 });
  }
  const outcome = await markRemoved(c.env.DB, id, user.id, Date.now());
  if (outcome === "removed") {
    logEvent({ event: "skill_removed" });
    return redirect(`${path}?msg=retiree`, 303);
  }
  if (outcome === "already_removed") {
    return redirect(`${path}?msg=retiree`, 303);
  }
  // Replaced meanwhile: the page shows the replaced state. Not found: a row that vanished.
  return outcome === "replaced" ? redirect(path, 303) : notFound(c, true);
}

type ZipOutcome = NonNullable<
  Parameters<typeof logEvent>[0]["skillZipOutcome"]
>;

function logZip(outcome: ZipOutcome): void {
  logEvent({ event: "skill_zip", skillZipOutcome: outcome });
}

async function sessionUser(c: Ctx) {
  try {
    return await readSession(c.env, c.req.raw);
  } catch {
    return null;
  }
}

// The archive of an installed skill (UI-SPEC P78): a stored .zip holding <name>/ and
// <name>/SKILL.md, built from the opened, re-hashed installed copy. An attachment no browser may
// interpret (nosniff, a policy that allows nothing, no cache, no referrer). Every refusal is the 404
// page of a browser and carries nothing of the skill: another person's install, an unknown id, a
// removed, replaced or withdrawn install, and a copy that no longer exists are all the same answer.
export async function skillZipGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await sessionUser(c);
  if (user === null) {
    logZip("refused");
    return notFound(c, false);
  }
  const install = await getInstall(c.env.DB, id, user.id);
  if (
    install === null ||
    stateOf(install) !== "installed" ||
    install.ciphertext === null
  ) {
    logZip("refused");
    return notFound(c, true);
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  const opened = ring === null ? null : await openInstalledCopy(ring, install);
  const checked = opened?.ok ? validateSkill(opened.text) : null;
  if (
    opened === null ||
    !opened.ok ||
    checked === null ||
    !checked.ok ||
    checked.skill.text !== opened.text
  ) {
    logZip("refused");
    return corrupted(c);
  }
  // The stamp comes from the install instant only (I2): the same bytes at every download.
  const archive = storedZip({
    folder: checked.skill.name,
    fileName: "SKILL.md",
    bytes: new TextEncoder().encode(opened.text),
    at: install.installedAt,
  });
  logZip("served");
  return new Response(archive, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${checked.skill.name}.zip"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
}

function InstallListRow(props: { row: ListedInstall }) {
  const { row } = props;
  const sender = row.senderEmail ?? COPY.sentByErased;
  const tag = STATE_TAGS[stateOf(row)];
  return (
    <ListRow
      headingLevel={2}
      title={sender}
      tag={
        <Tag variant={tag.variant} icon={tag.icon}>
          {tag.label}
        </Tag>
      }
      meta={
        <p>
          {LIST_COPY.nameLabel}{" "}
          {row.name === null ? (
            row.nameState === "erased" ? (
              LIST_COPY.nameErased
            ) : (
              LIST_COPY.nameUnreadable
            )
          ) : (
            <UntrustedInline text={row.name} />
          )}
          <MetaTail>
            {LIST_COPY.installedOn} <Moment at={row.installedAt} />
          </MetaTail>
        </p>
      }
      action={
        <Button variant="secondary" href={`/skills/${row.id}`}>
          {LIST_COPY.view}
          <span class="sr-only">
            {LIST_COPY.viewHint(sender, fmtDay(row.installedAt))}
          </span>
        </Button>
      }
    />
  );
}

function SkillsListPage(props: {
  productName: string;
  rows: readonly ListedInstall[];
  total: number;
  activeCount: number;
}) {
  const { productName, rows } = props;
  return (
    <Page
      title={LIST_COPY.title}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
    >
      <div class="flow-page">
        <h1>{LIST_COPY.title}</h1>
        <p>{fr(LIST_COPY.lead(productName))}</p>
        {props.activeCount === 0 ? null : (
          <Alert kind="info">{fr(LIST_COPY.hold)}</Alert>
        )}
        {rows.length === 0 ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(LIST_COPY.emptyHeading)}</h2>
            <p>{fr(LIST_COPY.emptyBody)}</p>
            <Button variant="secondary" href="/skills/envoyer">
              {LIST_COPY.emptyAction}
            </Button>
          </section>
        ) : (
          <>
            <ul class="rows">
              {rows.map((row) => (
                <InstallListRow row={row} />
              ))}
            </ul>
            {props.total > rows.length ? (
              <p class="caption">{fr(LIST_COPY.limit(INSTALL_LIST_SIZE))}</p>
            ) : null}
            <p class="caption">{LIST_COPY.timezone}</p>
          </>
        )}
      </div>
    </Page>
  );
}

// The skills the person installed, active and past (plan 09-07, P71). GET writes nothing. Only the
// viewer's installs are read; the name of each is opened from its sealed copy and shown as untrusted
// inline text, never anywhere else (no description, no text, no sender name).
export async function skillsGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/skills");
  if (user instanceof Response) {
    return user;
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  const listing = await listInstalls(c.env.DB, ring, user.id);
  return renderPage(
    <SkillsListPage
      productName={c.env.PRODUCT_NAME}
      rows={listing.rows}
      total={listing.total}
      activeCount={listing.activeCount}
    />,
  );
}
