// The list of held sends (UI-SPEC P19, D26; plan 04-09): the route that Claude did not write. A
// row carries the recipient's verified e-mail and counts, never a name, a title or any text of the
// payload (D13): the text is read only on the confirmation page, in its box. No primary button
// here: the decision is made on the page of the item.
import type { Context } from "hono";
import type { AuthorizeBindings } from "../authorize.tsx";
import { listOpenPendings } from "../core/policy/egress.ts";
import { Alert, Button, ListRow, MetaTail, Tag } from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import { fmtInt, fr, Page, plural, renderPage } from "../ui/page.tsx";
import { keyringFromEnv } from "../vault/vault.ts";
import { Moment, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  title: "Envois en attente",
  lead: "Votre Claude a demandé ces envois après avoir lu un message reçu. Aucun ne part sans votre confirmation.",
  tag: "À confirmer",
  // A held reply (plan 08-03, UI-SPEC D120, D126): a plain tag after the status tag.
  replyTag: "Réponse",
  // A held skill (plan 09-04, UI-SPEC D134): the same plain tag.
  skillTag: "Skill",
  // A held new version of a brief (plan 10-06, UI-SPEC D166): the same plain tag, with its number.
  versionTag: (n: number) => `Version ${n}`,
  // A held send to a send list (plan 10-09, UI-SPEC D166): the same plain tag, and the title is the
  // count of members (never the list name, never an address).
  listTag: "Liste",
  listTitle: (n: number) =>
    `Liste (${fmtInt(n)} ${plural(n, "membre", "membres")})`,
  listFor: (n: number) =>
    `vers une liste de ${fmtInt(n)} ${plural(n, "membre", "membres")}`,
  preparedOn: "Préparé le",
  validUntil: "Valable jusqu'au",
  action: "Examiner l'envoi",
  // A held invitation (plan 06-09): the title is the address typed by the person's Claude.
  invitationMeta: "Invitation : cette adresse n'est pas dans vos contacts.",
  invitationUnreadable: "Adresse non affichable",
  timezone: "Heures de Paris.",
  emptyHeading: "Aucun envoi en attente.",
  emptyBody:
    "Quand votre Claude demande un envoi après avoir lu un message reçu, il apparaît ici, et il ne part qu'avec votre confirmation.",
  emptyAction: "Aller aux messages",
  flash: {
    envoye: {
      kind: "success",
      text: "Envoi confirmé. Le message est parti ; votre contact doit maintenant l'accepter avant de pouvoir le lire.",
    },
    annule: {
      kind: "info",
      text: "Envoi annulé. Rien n'est parti.",
    },
    "deja-traite": {
      kind: "info",
      text: "Cet envoi avait déjà été traité depuis un autre onglet ou un autre appareil.",
    },
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

// Only the three values of the confirmation page count: anything else shows nothing, and the
// value itself is never echoed.
function isFlashKey(value: string | undefined): value is FlashKey {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
}

// The plain tag after the status tag: the kind of a held request that is not a plain brief.
function kindTag(row: {
  kind: "contact" | "invitation" | "reply" | "skill" | "version" | "list";
  versionNo?: number;
}): string | null {
  if (row.kind === "list") {
    return COPY.listTag;
  }
  if (row.kind === "skill") {
    return COPY.skillTag;
  }
  if (row.kind === "reply") {
    return COPY.replyTag;
  }
  if (row.kind === "version") {
    return COPY.versionTag(row.versionNo ?? 2);
  }
  return null;
}

// The title of a row: the verified e-mail of a contact request, the count of members of a list, the
// typed address of a held invitation.
function rowTitle(row: {
  kind: string;
  recipientEmail: string | null;
  memberCount?: number;
}): string {
  if (row.kind === "list") {
    return COPY.listTitle(row.memberCount ?? 0);
  }
  return row.recipientEmail ?? COPY.invitationUnreadable;
}

function rowFor(row: {
  kind: string;
  recipientEmail: string | null;
  memberCount?: number;
}): string {
  return row.kind === "list"
    ? COPY.listFor(row.memberCount ?? 0)
    : `vers ${rowTitle(row)}`;
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

export async function envoisEnAttenteGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/envois-en-attente");
  if (user instanceof Response) {
    return user;
  }
  const rows = await listOpenPendings(
    c.env.DB,
    user.id,
    Date.now(),
    await keyringFromEnv(c.env).catch(() => null),
  );
  const msg = c.req.query("msg");
  const flash = isFlashKey(msg) ? COPY.flash[msg] : undefined;
  return renderPage(
    <Page
      title={COPY.title}
      productName={c.env.PRODUCT_NAME}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="envois"
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>{fr(COPY.lead)}</p>
        {flash ? <Alert kind={flash.kind}>{fr(flash.text)}</Alert> : null}
        {rows.length === 0 ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(COPY.emptyHeading)}</h2>
            <p>{fr(COPY.emptyBody)}</p>
            <Button variant="link" href="/messages">
              {COPY.emptyAction}
            </Button>
          </section>
        ) : (
          <>
            <ul class="rows">
              {rows.map((row) => (
                <ListRow
                  headingLevel={2}
                  title={rowTitle(row)}
                  tag={
                    kindTag(row) !== null ? (
                      <div>
                        <Tag variant="attention" icon="mail">
                          {COPY.tag}
                        </Tag>{" "}
                        <Tag>{kindTag(row)}</Tag>
                      </div>
                    ) : (
                      <Tag variant="attention" icon="mail">
                        {COPY.tag}
                      </Tag>
                    )
                  }
                  meta={
                    <>
                      <p>
                        {COPY.preparedOn} <Moment at={row.createdAt} withTime />
                        <MetaTail>{characters(row.sizeChars)}</MetaTail>
                      </p>
                      {row.kind === "invitation" ? (
                        <p>{fr(COPY.invitationMeta)}</p>
                      ) : null}
                      <p>
                        {fr(COPY.validUntil)}{" "}
                        <Moment at={row.expiresAt} withTime />
                      </p>
                    </>
                  }
                  action={
                    <Button variant="secondary" href={`/confirmer/${row.id}`}>
                      {COPY.action}
                      <span class="sr-only"> {rowFor(row)}</span>
                    </Button>
                  }
                />
              ))}
            </ul>
            <p class="caption">{COPY.timezone}</p>
          </>
        )}
      </div>
    </Page>,
  );
}
