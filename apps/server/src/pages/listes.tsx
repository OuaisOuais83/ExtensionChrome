// The pages of the send lists (plan 10-08, BRIEF-02 first half; UI-SPEC D153, D160, P85 to P87;
// decisions F4, F5, G13, G14 of phase 10): /listes (the lists and the create form), /listes/:id (the
// members as checkboxes of the active mutual contacts, the rename form, the way to the deletion),
// /listes/:id/supprimer (the confirmation) and the four POSTs behind them. GET never writes.
//
// Owner only: every read and every write takes the owner from the session and puts it in the
// statement (core/send-list.ts), so another person's list, an unknown id and a malformed id are the
// same 404 page and no page is an oracle on list ids. Every POST checks the same origin first. The
// members of a list can only be chosen among the owner's own active mutual contacts: a forged
// contact id is one sentence, and nothing is changed.
//
// The list name is the owner's own label: shown here as plain escaped text, nowhere else. It is not
// in any title, any log line or any e-mail, and no page of another person ever carries it. No new
// CSS class, token or icon (D153): lists of checkboxes are the existing fieldset.choices.
import type { Context } from "hono";
import { isSameOriginPost, type SessionUser } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { LIMITS } from "../core/policy/limits.ts";
import {
  createList,
  deleteList,
  type EligibleMember,
  getListForOwner,
  LIST_ID_PATTERN,
  type ListMember,
  type ListSummary,
  type ListView,
  listCandidates,
  listLists,
  renameList,
  setMembers,
} from "../core/send-list.ts";
import {
  Alert,
  Button,
  ChoiceField,
  Field,
  ListRow,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import {
  fmtInt,
  fr,
  Page,
  plural,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import { redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const NAV = { signedIn: true } as const;
const SUMMARY_ID = "resume-erreurs";
// A form of these pages is a few hundred bytes; anything larger is no form of ours.
const MAX_BODY_BYTES = 100_000;

const COPY = {
  title: "Listes d'envoi",
  lead: "Une liste regroupe des contacts confirmés. Un brief envoyé à une liste part en un message séparé pour chaque membre : personne ne voit les autres membres ni le nom de la liste.",
  empty: "Aucune liste pour le moment.",
  newLabel: "Nom de la nouvelle liste",
  create: "Créer la liste",
  manage: "Gérer",
  manageList: (name: string) => ` la liste ${name}`,
  counts: (members: number, eligible: number) =>
    `${fmtInt(members)} ${plural(members, "membre", "membres")} · ${fmtInt(eligible)} ${plural(eligible, "recevrait", "recevraient")} un brief aujourd'hui`,
  backToLists: "Revenir aux listes",
  listTitle: "Liste d'envoi",
  members: "Membres",
  nameNote: "nom choisi par ce contact",
  noContact: "Vous n'avez pas encore de contact confirmé.",
  noContactAction: "Ajouter un contact",
  endedLead: "Ne recevront rien (contact terminé ou bloqué) :",
  saveMembers: "Enregistrer les membres",
  renameLabel: "Nom de la liste",
  rename: "Renommer",
  delete: "Supprimer la liste",
  deleteTitle: "Supprimer une liste",
  deleteHeading: (name: string) => `Supprimer la liste « ${name} » ?`,
  deleteBody: "Les messages déjà envoyés ne changent pas.",
  keep: "Garder la liste",
  confirmDelete: "Supprimer",
  gone: {
    heading: "Cette liste n'existe plus",
    body: "Elle a déjà été supprimée, ou elle n'est pas liée à votre compte.",
    action: "Voir mes listes",
  },
  fixName: "Revoir le nom",
  fixMembers: "Revoir les membres",
  flash: {
    creee: "Liste créée.",
    membres: "Membres enregistrés.",
    renommee: "Liste renommée.",
    supprimee: "Liste supprimée.",
  },
  errors: {
    nameRule:
      "Le nom d'une liste tient sur une ligne, entre 1 et 60 caractères.",
    nameTaken: "Vous avez déjà une liste de ce nom.",
    cap: `Vous avez déjà ${LIMITS.listsPerUser} listes. Supprimez-en une pour en créer une autre.`,
    member: "Ce contact ne peut pas être ajouté.",
    memberCap: `Une liste compte au plus ${LIMITS.listMembers} membres.`,
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

function isFlashKey(value: string | undefined): value is FlashKey {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
}

// What a refused form tells: the one sentence, and the field it is about.
interface Problem {
  sentence: string;
  field: "nom" | "membres";
}

function Summary(props: { problem: Problem }) {
  const { problem } = props;
  return (
    <Alert
      kind="error"
      lead={fr(problem.sentence)}
      id={SUMMARY_ID}
      tabindex={-1}
      autofocus
    >
      <p>
        <a href={problem.field === "nom" ? "#nom" : "#membre-0"}>
          {problem.field === "nom" ? COPY.fixName : COPY.fixMembers}
        </a>
      </p>
    </Alert>
  );
}

function Flash(props: { flash?: FlashKey }) {
  return props.flash ? (
    <Alert kind="success">{fr(COPY.flash[props.flash])}</Alert>
  ) : null;
}

function goneResponse(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: NAV,
    activeNav: "contacts",
    copy: COPY.gone,
    actionHref: "/listes",
  });
}

// Where a visitor without a session comes back to: the list page, or the lists when the id is not
// even shaped like one (so that no unvalidated text is carried into the sign-in link). The
// allow-list of the sign-in knows these two paths and no sub-page.
function returnPath(id: string): string {
  return LIST_ID_PATTERN.test(id) ? `/listes/${id}` : "/listes";
}

// ---- /listes ----------------------------------------------------------------------------------

function ListsPage(props: {
  productName: string;
  lists: readonly ListSummary[];
  flash?: FlashKey;
  problem?: Problem;
  typed?: string;
}) {
  const { lists, problem } = props;
  return (
    <Page
      title={fr(COPY.title)}
      productName={props.productName}
      shell="app"
      nav={NAV}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>{fr(COPY.lead)}</p>
        <Flash flash={props.flash} />
        {problem ? <Summary problem={problem} /> : null}
        {lists.length === 0 ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(COPY.empty)}</h2>
          </section>
        ) : (
          <ul class="rows">
            {lists.map((list) => (
              <ListRow
                title={list.name}
                meta={
                  <p>{fr(COPY.counts(list.memberCount, list.eligibleCount))}</p>
                }
                action={
                  <Button variant="secondary" href={`/listes/${list.id}`}>
                    {COPY.manage}
                    <span class="sr-only">{COPY.manageList(list.name)}</span>
                  </Button>
                }
              />
            ))}
          </ul>
        )}
        <form method="post" action="/listes">
          <Field
            name="nom"
            label={COPY.newLabel}
            value={props.typed}
            error={problem ? fr(problem.sentence) : undefined}
          />
          <div class="actions">
            <Button variant="secondary">{COPY.create}</Button>
          </div>
        </form>
      </div>
    </Page>
  );
}

async function renderLists(
  c: Ctx,
  user: SessionUser,
  init: {
    status?: number;
    flash?: FlashKey;
    problem?: Problem;
    typed?: string;
  } = {},
): Promise<Response> {
  const lists = await listLists(c.env.DB, user.id);
  return renderPage(
    <ListsPage
      productName={c.env.PRODUCT_NAME}
      lists={lists}
      flash={init.flash}
      problem={init.problem}
      typed={init.typed}
    />,
    { status: init.status },
  );
}

export async function listesGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/listes");
  if (user instanceof Response) {
    return user;
  }
  const msg = c.req.query("msg");
  return renderLists(c, user, { flash: isFlashKey(msg) ? msg : undefined });
}

// The text of a form field, or "" (a file, an array or a missing field is no name).
function textField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  return typeof value === "string" ? value : "";
}

// The parsed urlencoded form, or null above the bound (declared length, before any parsing).
async function readForm(c: Ctx): Promise<Record<string, unknown> | null> {
  const declared = c.req.header("content-length");
  if (declared !== undefined && Number(declared) > MAX_BODY_BYTES) {
    return null;
  }
  try {
    return await c.req.parseBody();
  } catch {
    return {};
  }
}

const NAME_PROBLEM: Record<"name" | "name_taken" | "cap", string> = {
  name: COPY.errors.nameRule,
  name_taken: COPY.errors.nameTaken,
  cap: COPY.errors.cap,
};

export async function listesPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const user = await requireUser(c, "/listes");
  if (user instanceof Response) {
    return user;
  }
  const form = await readForm(c);
  if (form === null) {
    return renderStatus(400, c.env.PRODUCT_NAME);
  }
  const typed = textField(form, "nom");
  const created = await createList(c.env.DB, user.id, typed, Date.now());
  if (created.ok) {
    return redirect(`/listes/${created.id}?msg=creee`, 303);
  }
  return renderLists(c, user, {
    status: 422,
    typed,
    problem: { sentence: NAME_PROBLEM[created.reason], field: "nom" },
  });
}

// ---- /listes/:id ------------------------------------------------------------------------------

function MemberBoxes(props: {
  candidates: readonly EligibleMember[];
  chosen: ReadonlySet<string>;
}) {
  return (
    <fieldset class="choices">
      <legend>{COPY.members}</legend>
      {props.candidates.map((candidate, index) => (
        <ChoiceField
          type="checkbox"
          name={`membre-${index}`}
          options={[
            {
              value: candidate.contactId,
              label: candidate.email,
              helper:
                candidate.name === undefined
                  ? undefined
                  : fr(`${candidate.name} (${COPY.nameNote})`),
              checked: props.chosen.has(candidate.contactId),
            },
          ]}
        />
      ))}
    </fieldset>
  );
}

function ListPage(props: {
  productName: string;
  list: ListView;
  candidates: readonly EligibleMember[];
  // The ticked boxes: the stored members, or what a refused form had ticked.
  chosen: ReadonlySet<string>;
  flash?: FlashKey;
  problem?: Problem;
  typed?: string;
}) {
  const { list, candidates, problem } = props;
  const ended: ListMember[] = list.members.filter((member) => !member.eligible);
  return (
    <Page
      title={fr(COPY.listTitle)}
      productName={props.productName}
      shell="app"
      nav={NAV}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{list.name}</h1>
        <Flash flash={props.flash} />
        {problem ? <Summary problem={problem} /> : null}
        <section class="flow-section">
          {candidates.length === 0 ? (
            <section class="empty">
              <FigEmpty />
              <h2>{fr(COPY.noContact)}</h2>
              <Button variant="secondary" href="/contacts">
                {COPY.noContactAction}
              </Button>
            </section>
          ) : (
            <form method="post" action={`/listes/${list.id}/membres`}>
              <MemberBoxes candidates={candidates} chosen={props.chosen} />
              <div class="actions">
                <Button variant="primary">{COPY.saveMembers}</Button>
              </div>
            </form>
          )}
          {ended.length === 0 ? null : (
            <>
              <p>{fr(COPY.endedLead)}</p>
              <ul class="scope-list">
                {ended.map((member) => (
                  <li>{member.email}</li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section class="flow-section">
          <form method="post" action={`/listes/${list.id}/renommer`}>
            <Field
              name="nom"
              label={COPY.renameLabel}
              value={props.typed ?? list.name}
              error={
                problem?.field === "nom" ? fr(problem.sentence) : undefined
              }
            />
            <div class="actions">
              <Button variant="secondary">{COPY.rename}</Button>
            </div>
          </form>
        </section>
        <div class="actions actions--pair">
          <Button variant="link" href="/listes">
            {COPY.backToLists}
          </Button>
          <Button variant="link" href={`/listes/${list.id}/supprimer`}>
            {COPY.delete}
          </Button>
        </div>
      </div>
    </Page>
  );
}

async function renderList(
  c: Ctx,
  user: SessionUser,
  id: string,
  init: {
    status?: number;
    flash?: FlashKey;
    problem?: Problem;
    typed?: string;
    ticked?: ReadonlySet<string>;
  } = {},
): Promise<Response> {
  const list = await getListForOwner(c.env.DB, user.id, id);
  if (list === null) {
    return goneResponse(c);
  }
  const candidates = await listCandidates(c.env.DB, user.id);
  const chosen =
    init.ticked ??
    new Set(
      list.members.filter((member) => member.eligible).map((m) => m.contactId),
    );
  return renderPage(
    <ListPage
      productName={c.env.PRODUCT_NAME}
      list={list}
      candidates={candidates}
      chosen={chosen}
      flash={init.flash}
      problem={init.problem}
      typed={init.typed}
    />,
    { status: init.status },
  );
}

export async function listeGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id));
  if (user instanceof Response) {
    return user;
  }
  const msg = c.req.query("msg");
  return renderList(c, user, id, {
    flash: isFlashKey(msg) ? msg : undefined,
  });
}

// The contact ids a members form ticked: the values of its membre-N fields, at most one more than
// a list can hold (the cap sentence is for a form that ticks more; nothing past it is read).
function tickedContacts(form: Record<string, unknown>): string[] {
  const ids: string[] = [];
  for (const [key, value] of Object.entries(form)) {
    if (/^membre-\d{1,3}$/.test(key) && typeof value === "string") {
      ids.push(value);
      if (ids.length > LIMITS.listMembers) {
        break;
      }
    }
  }
  return ids;
}

export async function listeMembresPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id));
  if (user instanceof Response) {
    return user;
  }
  const form = await readForm(c);
  if (form === null) {
    return renderStatus(400, c.env.PRODUCT_NAME);
  }
  const ticked = tickedContacts(form);
  const result = await setMembers(c.env.DB, user.id, id, ticked, Date.now());
  if (result.ok) {
    return redirect(`/listes/${id}?msg=membres`, 303);
  }
  if (result.reason === "not_found") {
    return goneResponse(c);
  }
  return renderList(c, user, id, {
    status: 422,
    ticked: new Set(ticked),
    problem: {
      sentence:
        result.reason === "cap" ? COPY.errors.memberCap : COPY.errors.member,
      field: "membres",
    },
  });
}

export async function listeRenommerPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id));
  if (user instanceof Response) {
    return user;
  }
  const form = await readForm(c);
  if (form === null) {
    return renderStatus(400, c.env.PRODUCT_NAME);
  }
  const typed = textField(form, "nom");
  const result = await renameList(c.env.DB, user.id, id, typed, Date.now());
  if (result.ok) {
    return redirect(`/listes/${id}?msg=renommee`, 303);
  }
  if (result.reason === "not_found") {
    return goneResponse(c);
  }
  return renderList(c, user, id, {
    status: 422,
    typed,
    problem: {
      sentence:
        result.reason === "name_taken"
          ? COPY.errors.nameTaken
          : COPY.errors.nameRule,
      field: "nom",
    },
  });
}

// ---- /listes/:id/supprimer --------------------------------------------------------------------

function DeletePage(props: { productName: string; list: ListView }) {
  const { list } = props;
  return (
    <Page
      title={fr(COPY.deleteTitle)}
      productName={props.productName}
      shell="focus"
    >
      <div class="flow-page">
        <h1>{fr(COPY.deleteHeading(list.name))}</h1>
        <p>{fr(COPY.deleteBody)}</p>
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/listes/${list.id}`}>
            {COPY.keep}
          </Button>
          <form method="post" action={`/listes/${list.id}/supprimer`}>
            <Button variant="primary">{COPY.confirmDelete}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The confirmation, never a write; a list that is not the person's is the 404 page.
export async function listeSupprimerGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id));
  if (user instanceof Response) {
    return user;
  }
  const list = await getListForOwner(c.env.DB, user.id, id);
  if (list === null) {
    return goneResponse(c);
  }
  return renderPage(
    <DeletePage productName={c.env.PRODUCT_NAME} list={list} />,
  );
}

export async function listeSupprimerPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id));
  if (user instanceof Response) {
    return user;
  }
  const result = await deleteList(c.env.DB, user.id, id, Date.now());
  if (!result.ok) {
    return goneResponse(c);
  }
  return redirect("/listes?msg=supprimee", 303);
}
