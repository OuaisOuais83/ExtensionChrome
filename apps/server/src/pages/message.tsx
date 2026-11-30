// The message page (UI-SPEC P15, minimal form of the plan 03-01 tracer; 03-08 completes it).
// Recipient only: the sender, a stranger and an unknown id are the same 404 page, so the page
// is no oracle (D12). Before the decision it shows metadata only and no text (O2). GET never
// writes: link scanners and previews fetch it. The decision is a same-origin POST, then a
// redirect back to the page, which shows the canonical Markdown of the accepted message.
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import type { Context } from "hono";
import { z } from "zod";
import { isSameOriginPost, readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  Button,
  Card,
  CommandBlock,
  DefinitionList,
} from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { type KeyWrap, keyringFromEnv, open } from "../vault/vault.ts";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const MESSAGE_ID = /^msg_[A-Za-z0-9_-]{22}$/;
const PARIS = "Europe/Paris";

// One title for every variant: nothing written by the sender ever reaches <title> (D13).
const PAGE_TITLE = "Message reçu";

const COPY = {
  decisionHeading: "Vous avez reçu un message",
  sentBy: "Message envoyé par",
  verifiedBy: "Adresse vérifiée par {PRODUCT_NAME}",
  receivedOn: "Reçu le",
  size: "Taille",
  readableUntil: "Lisible jusqu'au",
  noPreview: "Le texte du message ne s'affiche pas avant votre décision.",
  accept: "Accepter ce message",
  refuse: "Refuser ce message",
  readingHeading: "Message reçu",
  from: "De",
  copyLabel: "Texte complet, au format Markdown",
  hashLabel: "Empreinte SHA-256",
  refusedHeading: "Message refusé",
  refusedBody:
    "Vous avez refusé ce message. Il reste fermé : il ne peut plus être accepté.",
  refusedOn: "Refusé le",
} as const;

const DATE_TIME = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: PARIS,
});
const DATE = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeZone: PARIS,
});

function Moment(props: { at: number; withTime?: boolean }) {
  const date = new Date(props.at);
  return (
    <time datetime={date.toISOString()}>
      {(props.withTime ? DATE_TIME : DATE).format(date)}
    </time>
  );
}

function characters(count: number): string {
  return `${count} ${count === 1 ? "caractère" : "caractères"}`;
}

interface MessageRow {
  id: string;
  state: string;
  content_sha256: string;
  size_chars: number;
  size_bytes: number;
  canon_v: number;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  refused_at: number | null;
  sender_email: string;
}

// The recipient is part of the WHERE: the sender and a stranger match no row (T-03-02).
async function loadMessage(
  db: D1Database,
  id: string,
  recipientId: string,
): Promise<MessageRow | null> {
  return db
    .prepare(
      `SELECT m."id", m.state, m.content_sha256, m.size_chars, m.size_bytes, m.canon_v,
              m.created_at, m.expires_at, m.accepted_at, m.refused_at, u."email" AS sender_email
         FROM message m JOIN "user" u ON u."id" = m.sender_id
        WHERE m."id" = ?1 AND m.recipient_id = ?2`,
    )
    .bind(id, recipientId)
    .first<MessageRow>();
}

const SealedBriefSchema = z.strictObject({
  v: z.literal(CANON_VERSION),
  title: z.string(),
  objective: z.string(),
  context: z.string(),
  decisions: z.string(),
  constraints: z.string(),
  openQuestions: z.string(),
});

function toBytes(value: unknown): Uint8Array {
  return new Uint8Array(value as ArrayBuffer | number[]);
}

// Opens the message and proves the stored hash before anything is rendered. Any failure is
// null: the caller shows an error page that carries nothing from the message.
async function readCanonical(
  env: Env,
  row: MessageRow,
): Promise<string | null> {
  try {
    const stored = await env.DB.prepare(
      "SELECT ciphertext FROM message WHERE id = ?1 AND ciphertext IS NOT NULL",
    )
      .bind(row.id)
      .first<{ ciphertext: unknown }>();
    const keys = await env.DB.prepare(
      "SELECT kind, key_ref, wrapped FROM message_key WHERE message_id = ?1 AND kind = 'kms'",
    )
      .bind(row.id)
      .all<{ kind: string; key_ref: string; wrapped: unknown }>();
    if (!stored) {
      return null;
    }
    const wraps: KeyWrap[] = keys.results.map((key) => ({
      kind: "kms",
      keyRef: key.key_ref,
      wrapped: toBytes(key.wrapped),
    }));
    const ring = await keyringFromEnv(env);
    const clear = await open(ring, row.id, toBytes(stored.ciphertext), wraps);
    const brief: Brief = SealedBriefSchema.parse(JSON.parse(clear));
    const canonical = canonicalBriefMarkdown(brief);
    const digest = await briefDigest(canonical);
    return digest.sha256 === row.content_sha256 ? canonical : null;
  } catch {
    return null;
  }
}

function DecisionPage(props: {
  productName: string;
  row: MessageRow;
  action: string;
}) {
  const { productName, row, action } = props;
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.decisionHeading}</h1>
        <Card>
          <p>{COPY.sentBy}</p>
          <p class="account-email">{row.sender_email}</p>
          <p>{fr(COPY.verifiedBy.replace("{PRODUCT_NAME}", productName))}</p>
          <DefinitionList
            items={[
              {
                term: COPY.receivedOn,
                detail: <Moment at={row.created_at} withTime />,
              },
              { term: COPY.size, detail: characters(row.size_chars) },
              {
                term: COPY.readableUntil,
                detail: <Moment at={row.expires_at} />,
              },
            ]}
          />
        </Card>
        <p>{COPY.noPreview}</p>
        <div class="actions">
          <form method="post" action={`${action}/accepter`}>
            <Button variant="primary">{COPY.accept}</Button>
          </form>
          <form method="post" action={`${action}/refuser`}>
            <Button variant="secondary">{COPY.refuse}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

function ReadingPage(props: {
  productName: string;
  row: MessageRow;
  canonical: string;
}) {
  const { productName, row, canonical } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
    >
      <div class="form-page">
        <h1>{COPY.readingHeading}</h1>
        <DefinitionList
          items={[
            { term: COPY.from, detail: row.sender_email },
            {
              term: COPY.receivedOn,
              detail: <Moment at={row.created_at} withTime />,
            },
          ]}
        />
        <div class="field">
          <label for="copie">{COPY.copyLabel}</label>
          <textarea
            id="copie"
            readonly
            rows={12}
            spellcheck={false}
            dir="auto"
            class="input"
          >
            {canonical}
          </textarea>
        </div>
        <CommandBlock label={COPY.hashLabel} text={row.content_sha256} />
      </div>
    </Page>
  );
}

function RefusedPage(props: { productName: string; row: MessageRow }) {
  const { productName, row } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
    >
      <div class="form-page">
        <h1>{COPY.refusedHeading}</h1>
        <p>{fr(COPY.refusedBody)}</p>
        <DefinitionList
          items={[
            { term: COPY.from, detail: row.sender_email },
            {
              term: COPY.receivedOn,
              detail: <Moment at={row.created_at} withTime />,
            },
            ...(row.refused_at === null
              ? []
              : [
                  {
                    term: COPY.refusedOn,
                    detail: <Moment at={row.refused_at} withTime />,
                  },
                ]),
          ]}
        />
      </div>
    </Page>
  );
}

// The same page for an unknown id, a stranger, the sender, an expired message and a malformed
// id: one answer, no oracle.
async function notFound(c: Ctx, signedIn: boolean): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, { nav: { signedIn } });
}

async function signedInUser(c: Ctx) {
  try {
    return await readSession(c.env, c.req.raw);
  } catch {
    return null;
  }
}

function signInRedirect(c: Ctx, id: string): Response {
  return c.redirect(
    `/connexion?next=${encodeURIComponent(`/messages/${id}`)}`,
    302,
  );
}

export async function messageGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, (await signedInUser(c)) !== null);
  }
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return signInRedirect(c, id);
  }
  const row = await loadMessage(c.env.DB, id, user.id);
  if (!row || row.expires_at <= Date.now()) {
    return notFound(c, true);
  }
  const productName = c.env.PRODUCT_NAME;
  if (row.state === "delivered") {
    return renderPage(
      <DecisionPage
        productName={productName}
        row={row}
        action={`/messages/${id}`}
      />,
    );
  }
  if (row.state === "accepted" || row.state === "read") {
    const canonical = await readCanonical(c.env, row);
    if (canonical === null) {
      // Nothing from the message is shown when it cannot be proven intact.
      return renderStatus(500, productName, { nav: { signedIn: true } });
    }
    return renderPage(
      <ReadingPage productName={productName} row={row} canonical={canonical} />,
    );
  }
  if (row.state === "refused") {
    return renderPage(<RefusedPage productName={productName} row={row} />);
  }
  return notFound(c, true);
}

async function decide(c: Ctx, decision: "accepted" | "refused") {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, (await signedInUser(c)) !== null);
  }
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return signInRedirect(c, id);
  }
  const now = Date.now();
  // One conditional UPDATE: the recipient, the state and the validity are all in the WHERE, so
  // a double submit, a stranger and an expired message change nothing. The answer is the same
  // redirect whatever the number of changed rows.
  if (decision === "accepted") {
    await c.env.DB.prepare(
      `UPDATE message SET state = 'accepted', accepted_at = ?1, accepted_via = 'web'
        WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND expires_at > ?1`,
    )
      .bind(now, id, user.id)
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE message SET state = 'refused', refused_at = ?1
        WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND expires_at > ?1`,
    )
      .bind(now, id, user.id)
      .run();
  }
  return c.redirect(`/messages/${id}`, 303);
}

export function messageAcceptPost(c: Ctx): Promise<Response> {
  return decide(c, "accepted");
}

export function messageRefusePost(c: Ctx): Promise<Response> {
  return decide(c, "refused");
}
