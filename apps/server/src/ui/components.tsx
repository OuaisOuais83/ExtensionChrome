// Shared hono/jsx components of the design system (UI-SPEC "Shared Components"). Class names
// match public/assets/relay.css. Every string is escaped by hono/jsx; no component ever
// accepts a style prop, because the pages run under a CSP without inline styles.
import {
  type DiffOp,
  type DiffResult,
  type SkillFlag,
  scanSkill,
  splitLines,
} from "@relay/shared";
import type { Child } from "hono/jsx";
import { SKILL_FLAG_LABELS } from "../read/skill-text.ts";
import { fr } from "./typography.ts";

export type IconName =
  | "info"
  | "alert-circle"
  | "check-circle"
  | "check"
  | "external-link"
  | "chevron-down"
  | "mail"
  | "clock"
  | "x"
  | "download"
  | "user"
  | "undo-2"
  | "ban";

// Icon paths are copied by hand from Lucide (https://lucide.dev, ISC licence).
function IconShapes(props: { name: IconName }) {
  switch (props.name) {
    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4" />
          <path d="M12 8h.01" />
        </>
      );
    case "alert-circle":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" x2="12" y1="8" y2="12" />
          <line x1="12" x2="12.01" y1="16" y2="16" />
        </>
      );
    case "check-circle":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </>
      );
    case "check":
      return <path d="M20 6 9 17l-5-5" />;
    case "external-link":
      return (
        <>
          <path d="M15 3h6v6" />
          <path d="M10 14 21 3" />
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        </>
      );
    case "chevron-down":
      return <path d="m6 9 6 6 6-6" />;
    // Phase 3: copied by hand from lucide-static 1.84.0 (ISC); no package installed.
    case "mail":
      return (
        <>
          <path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" />
          <rect x="2" y="4" width="20" height="16" rx="2" />
        </>
      );
    case "clock":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 6v6l4 2" />
        </>
      );
    case "x":
      return (
        <>
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </>
      );
    case "download":
      return (
        <>
          <path d="M12 15V3" />
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <path d="m7 10 5 5 5-5" />
        </>
      );
    case "user":
      return (
        <>
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </>
      );
    // Phase 5: copied by hand from lucide-static 1.84.0 (ISC) after the package metadata and the
    // SHA-256 of icons/undo-2.svg, icons/ban.svg and LICENSE matched the UI-SPEC; no package installed.
    case "undo-2":
      return (
        <>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
        </>
      );
    case "ban":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M4.929 4.929 19.07 19.071" />
        </>
      );
  }
}

// Decorative: always hidden from assistive technology, sized and aligned by the stylesheet.
export function Icon(props: { name: IconName }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <IconShapes name={props.name} />
    </svg>
  );
}

// Flat surface with a hairline border. Never nested in another card.
export function Card(props: { heading?: string; children?: Child }) {
  return (
    <section class="card">
      {props.heading ? <h2>{props.heading}</h2> : null}
      {props.children}
    </section>
  );
}

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "danger"
  | "danger-outline"
  | "link";

export interface ButtonProps {
  variant: ButtonVariant;
  // A link when `href` is given, otherwise a real <button> (default type: submit).
  href?: string;
  type?: "submit" | "button";
  external?: boolean;
  // A link that saves the target as a file (same-origin href only).
  download?: boolean;
  name?: string;
  value?: string;
  formnovalidate?: boolean;
  // A disabled button always has its reason in visible text, referenced by id here.
  disabled?: boolean;
  describedby?: string;
  // The hook of the one page script (a data attribute, never a class): /notifications only.
  dataAction?: "activer";
  icon?: IconName;
  children?: Child;
}

// Label = verb + noun. One primary button per screen is a page-level rule, not enforced here.
export function Button(props: ButtonProps) {
  const className = `btn btn--${props.variant}`;
  if (props.href !== undefined) {
    return props.external ? (
      <a
        class={className}
        href={props.href}
        target="_blank"
        rel="noopener noreferrer"
      >
        {props.icon ? <Icon name={props.icon} /> : null}
        {props.children}
        <Icon name="external-link" />
        <span class="sr-only"> (s'ouvre dans un nouvel onglet)</span>
      </a>
    ) : (
      <a class={className} href={props.href} download={props.download}>
        {props.icon ? <Icon name={props.icon} /> : null}
        {props.children}
      </a>
    );
  }
  return (
    <button
      class={className}
      type={props.type ?? "submit"}
      name={props.name}
      value={props.value}
      formnovalidate={props.formnovalidate}
      disabled={props.disabled}
      aria-describedby={props.describedby}
      data-action={props.dataAction}
    >
      {props.children}
    </button>
  );
}

export interface FieldProps {
  name: string;
  label: string;
  // "code" is the 6-digit sign-in code; "invite-code" the 12-character backup code of an
  // invitation (UI-SPEC « Field — variant invite-code »).
  kind?: "text" | "email" | "code" | "invite-code";
  value?: string;
  // Format example only, never an instruction.
  placeholder?: string;
  helper?: string;
  error?: string;
  autocomplete?: string;
  inputmode?: "text" | "email" | "numeric";
  maxlength?: number;
  minlength?: number;
  pattern?: string;
  required?: boolean;
  autofocus?: boolean;
}

// Visible label always; the helper slot is always rendered so an error never moves the page.
// Paste is never blocked and no script is attached (accessible authentication).
export function Field(props: FieldProps) {
  const kind = props.kind ?? "text";
  const isCode = kind === "code";
  const isInviteCode = kind === "invite-code";
  const message = props.error ?? props.helper;
  const messageId = `${props.name}-${props.error ? "err" : "help"}`;
  return (
    <div class="field">
      <label for={props.name}>{props.label}</label>
      <input
        class={
          isCode
            ? "input input--code"
            : isInviteCode
              ? "input input--invite-code"
              : "input"
        }
        id={props.name}
        name={props.name}
        type={kind === "email" ? "email" : "text"}
        value={props.value}
        placeholder={props.placeholder}
        autocomplete={
          isCode ? "one-time-code" : isInviteCode ? "off" : props.autocomplete
        }
        inputmode={
          isCode
            ? "numeric"
            : isInviteCode
              ? "text"
              : (props.inputmode ?? (kind === "email" ? "email" : undefined))
        }
        pattern={isCode ? "[0-9]{6}" : props.pattern}
        maxlength={isCode ? 6 : isInviteCode ? 16 : props.maxlength}
        minlength={props.minlength}
        autocapitalize={
          kind === "email" ? "none" : isInviteCode ? "characters" : undefined
        }
        spellcheck={
          isCode || isInviteCode || kind === "email" ? false : undefined
        }
        required={props.required}
        autofocus={props.autofocus}
        aria-invalid={props.error ? "true" : undefined}
        aria-describedby={message ? messageId : undefined}
      />
      {props.error ? (
        <p class="field-message field-message--error" id={messageId}>
          <Icon name="alert-circle" />
          <span>{props.error}</span>
        </p>
      ) : (
        <p class="field-message" id={messageId}>
          {props.helper}
        </p>
      )}
    </div>
  );
}

export interface TextAreaFieldProps {
  name: string;
  label: string;
  value?: string;
  helper?: string;
  error?: string;
  // Visible rows (plan 10-11: the six fields of the composer show 8); 16 when absent.
  rows?: number;
}

// A multi-line text field (plan 09-05, UI-SPEC « TextAreaField »): visible label, helper slot always
// rendered so an error never moves the page, monospace, 16 rows, no spell check, no capitals. The
// value is the person's own text, escaped like every text node; paste is never blocked.
export function TextAreaField(props: TextAreaFieldProps) {
  const message = props.error ?? props.helper;
  const messageId = `${props.name}-${props.error ? "err" : "help"}`;
  return (
    <div class="field">
      <label for={props.name}>{props.label}</label>
      <textarea
        class="input input--area"
        id={props.name}
        name={props.name}
        rows={props.rows ?? 16}
        spellcheck={false}
        autocapitalize="off"
        aria-invalid={props.error ? "true" : undefined}
        aria-describedby={message ? messageId : undefined}
      >
        {props.value}
      </textarea>
      {props.error ? (
        <p class="field-message field-message--error" id={messageId}>
          <Icon name="alert-circle" />
          <span>{props.error}</span>
        </p>
      ) : (
        <p class="field-message" id={messageId}>
          {props.helper}
        </p>
      )}
    </div>
  );
}

export interface FileFieldProps {
  name: string;
  label: string;
  helper?: string;
  error?: string;
  // The accept list of the native control; a hint for the file picker, never a check.
  accept?: string;
}

// A native file control (plan 09-05, UI-SPEC « FileField »): the browser's own picker, a visible
// label and the same helper and error slots as Field. A file is never read in the page.
export function FileField(props: FileFieldProps) {
  const message = props.error ?? props.helper;
  const messageId = `${props.name}-${props.error ? "err" : "help"}`;
  return (
    <div class="field">
      <label for={props.name}>{props.label}</label>
      <input
        class="input input--file"
        type="file"
        id={props.name}
        name={props.name}
        accept={props.accept ?? ".md,text/markdown,text/plain"}
        aria-invalid={props.error ? "true" : undefined}
        aria-describedby={message ? messageId : undefined}
      />
      {props.error ? (
        <p class="field-message field-message--error" id={messageId}>
          <Icon name="alert-circle" />
          <span>{props.error}</span>
        </p>
      ) : (
        <p class="field-message" id={messageId}>
          {props.helper}
        </p>
      )}
    </div>
  );
}

export interface ChoiceOption {
  value: string;
  label: string;
  // A 14 px muted sentence under the label, inside the same clickable row.
  helper?: string;
  checked?: boolean;
}

export interface ChoiceFieldProps {
  // "radio" is a group (fieldset and legend, no option preselected unless the caller says so);
  // "checkbox" is one plain row with its own label, no fieldset (UI-SPEC « ChoiceField »).
  type: "radio" | "checkbox";
  name: string;
  // Radio only: the visible legend of the group.
  legend?: string;
  options: readonly ChoiceOption[];
  // The error of the field: between the legend and the first row of a radio group, above the row of
  // a checkbox (plan 09-08). Absent: the markup is unchanged.
  error?: string;
}

function choiceId(name: string, value: string): string {
  return `${name}-${value}`;
}

function ChoiceRow(props: {
  type: "radio" | "checkbox";
  name: string;
  option: ChoiceOption;
  id: string;
  invalid: boolean;
  describedby?: string;
}) {
  const { option } = props;
  return (
    <label class="choice" for={props.id}>
      <input
        id={props.id}
        type={props.type}
        name={props.name}
        value={option.value}
        checked={option.checked}
        aria-invalid={props.invalid ? "true" : undefined}
        aria-describedby={props.invalid ? props.describedby : undefined}
      />
      <span class="choice-text">
        {option.label}
        {option.helper === undefined ? null : <span>{option.helper}</span>}
      </span>
    </label>
  );
}

// Native inputs only, no script: arrows move within a radio group and Space toggles a box. The
// whole row is the click target. The id of the first radio is `{name}-{value}`, the anchor of an
// error summary.
export function ChoiceField(props: ChoiceFieldProps) {
  if (props.type === "checkbox") {
    const [option] = props.options;
    if (option === undefined) {
      return null;
    }
    if (props.error === undefined) {
      return (
        <ChoiceRow
          type="checkbox"
          name={props.name}
          option={option}
          id={props.name}
          invalid={false}
        />
      );
    }
    const checkboxErrorId = `${props.name}-err`;
    return (
      <>
        <p class="field-message field-message--error" id={checkboxErrorId}>
          <Icon name="alert-circle" />
          <span>{props.error}</span>
        </p>
        <ChoiceRow
          type="checkbox"
          name={props.name}
          option={option}
          id={props.name}
          invalid
          describedby={checkboxErrorId}
        />
      </>
    );
  }
  const errorId = `${props.name}-err`;
  return (
    <fieldset class="choices">
      <legend>{props.legend}</legend>
      {props.error ? (
        <p class="field-message field-message--error" id={errorId}>
          <Icon name="alert-circle" />
          <span>{props.error}</span>
        </p>
      ) : null}
      {props.options.map((option) => (
        <ChoiceRow
          type="radio"
          name={props.name}
          option={option}
          id={choiceId(props.name, option.value)}
          invalid={props.error !== undefined}
          describedby={errorId}
        />
      ))}
    </fieldset>
  );
}

export type AlertKind = "info" | "success" | "warn" | "error";

const ALERT_ICON: Record<AlertKind, IconName> = {
  info: "info",
  success: "check-circle",
  warn: "alert-circle",
  error: "alert-circle",
};

// Error interrupts (alert), success and info are polite (status), warn is static text.
// No coloured side stripe: the kind is carried by the icon, the lead word and the fill.
export interface AlertProps {
  kind: AlertKind;
  lead?: string;
  id?: string;
  tabindex?: number;
  autofocus?: boolean;
  children?: Child;
}

export function Alert(props: AlertProps) {
  const role =
    props.kind === "error"
      ? "alert"
      : props.kind === "warn"
        ? undefined
        : "status";
  return (
    <div
      class={`alert alert--${props.kind}`}
      role={role}
      id={props.id}
      tabindex={props.tabindex}
      autofocus={props.autofocus}
    >
      <Icon name={ALERT_ICON[props.kind]} />
      <div class="alert-body">
        {props.lead ? <p class="alert-lead">{props.lead}</p> : null}
        <div class="alert-text">{props.children}</div>
      </div>
    </div>
  );
}

// "Who / where it goes" facts; terms and details are escaped text.
// `figures` sets the details in Display size with tabular digits (the probe counters); the
// modifier is a class on the dl only, so the dt and dd elements stay attribute-free.
export function DefinitionList(props: {
  items: readonly { term: string; detail: Child }[];
  figures?: boolean;
  // `figure`: one compact counter (the send counter of /messages), 20px bold tabular.
  variant?: "figure";
}) {
  const className = props.figures
    ? "facts facts--figures"
    : props.variant === "figure"
      ? "facts facts--figure"
      : "facts";
  return (
    <dl class={className}>
      {props.items.map((item) => (
        <div>
          <dt>{item.term}</dt>
          <dd>{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

// A status is icon + word + colour, never colour alone. Without a variant it is the plain tag of
// phase 2 (a label such as a client kind); the three variants are the phase-3 statuses.
export type TagVariant = "neutral" | "attention" | "ok";

export function Tag(props: {
  variant?: TagVariant;
  icon?: IconName;
  children?: Child;
}) {
  return (
    <span class={props.variant ? `tag tag--${props.variant}` : "tag"}>
      {props.icon ? <Icon name={props.icon} /> : null}
      {props.children}
    </span>
  );
}

// Text written by another person (a display name they chose), shown beside a label that says it
// is not verified. Escaped text only: no markup, no link, never in a heading, tag or button.
// Body size and weight 400 so it can never imitate our emphasis (UI-SPEC D13, D17). Invisible and
// bidi format characters of the name become visible markers (03-10 review: a U+202E in a display
// name reversed the name inside its own box).
export function UntrustedInline(props: { text: string }) {
  return (
    <span class="untrusted untrusted--inline" dir="auto">
      {markInvisible(props.text)}
    </span>
  );
}

// A Unicode format character (Cf: bidi controls, zero-width, tag characters) is invisible and can
// change how the text reads. In the reading box it becomes a visible marker, `[U+202E]` in the
// ASCII form of UI-SPEC D23. The text of the copy field and of the download is never touched.
const FORMAT_CHARACTER = /(\p{Cf})/u;

export function countInvisible(text: string): number {
  let count = 0;
  for (const character of text) {
    if (/^\p{Cf}$/u.test(character)) {
      count += 1;
    }
  }
  return count;
}

export function markInvisible(text: string): Child[] {
  return text.split(FORMAT_CHARACTER).flatMap((part, index): Child[] => {
    if (part === "") {
      return [];
    }
    // split() with one capture group puts the captured characters at the odd positions.
    if (index % 2 === 0) {
      return [part];
    }
    const code = (part.codePointAt(0) ?? 0).toString(16).toUpperCase();
    return [<span class="marker">{`[U+${code.padStart(4, "0")}]`}</span>];
  });
}

// The text of a message written by another person, shown after its acceptance (D13, D17): a
// labelled group, our fixed headings, the escaped text in body size and weight 400. It never
// holds a link, an image, a button or a form: text is escaped, never HTML, never Markdown.
//
// `author` (phase 4, D28): "sender" (default, the phase-3 block) names the person who wrote the
// text and sits in `.untrusted-who`. "self-claude" is the text the user's own Claude wrote after a
// read, shown for confirmation: the label is one run of our fixed wording and no third-party label
// element exists in that variant.
const SELF_CLAUDE_LABEL = "Écrit par votre Claude, contenu non vérifié";

export function UntrustedBlock(
  props: {
    parts: readonly { label: string; text: string }[];
  } & (
    | { author?: "sender"; who: string }
    | { author: "self-claude"; who?: undefined }
  ),
) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: UI-SPEC "Untrusted": a labelled group around text, not a form control set
    <section class="untrusted" role="group" aria-labelledby="untrusted-label">
      {props.author === "self-claude" ? (
        <p id="untrusted-label" class="untrusted-label">
          <Icon name="user" />
          {SELF_CLAUDE_LABEL}
        </p>
      ) : (
        <p id="untrusted-label" class="untrusted-label">
          <Icon name="user" />
          Écrit par{" "}
          <span class="untrusted-who" dir="auto">
            {markInvisible(props.who)}
          </span>
          , contenu non vérifié
        </p>
      )}
      <div class="untrusted-parts">
        {props.parts.map((part) => (
          <div class="untrusted-part">
            <h3 class="untrusted-heading">{part.label}</h3>
            <p class="untrusted-text" dir="auto">
              {markInvisible(part.text)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

const COPIED = "Copié.";
const COPY_FAILED = "Copie impossible. Sélectionnez le texte, puis copiez-le.";

// The copy button of a field or block (plan 08-06, UI-SPEC D127-D129, D132). It is server-rendered
// with the hidden attribute: without the copy script (or without the Clipboard API) it never shows
// and the textual hint stays the way to copy. Every word of it, the success sentence and the
// failure sentence included, is written here and read back by /assets/copier.js from the data
// attributes; the script holds no text. The status line exists empty from the start so that a screen
// reader announces what is written into it. renderPage recognises this markup (data-copier) and
// then, and only then, serves the copy policy and the script.
function CopyButton(props: { targetId: string; what: string }) {
  const statusId = `${props.targetId}-statut`;
  return (
    <div class="copy-control">
      <button
        type="button"
        class="btn btn--secondary"
        data-copier={props.targetId}
        data-copier-statut={statusId}
        data-copier-ok={COPIED}
        data-copier-echec={COPY_FAILED}
        hidden
      >
        <span data-etat="repos">
          Copier<span class="sr-only"> {props.what}</span>
        </span>
        <span data-etat="fait" hidden>
          <Icon name="check" />
          Copié
        </span>
      </button>
      <p class="sr-only" role="status" aria-live="polite" id={statusId} />
    </div>
  );
}

// A read-only text area holding exactly the text to copy. Read-only rather than disabled so that
// it can be focused, selected and copied by keyboard. With `copy` (off by default; the pages
// switch it on in plan 08-07) a copy button follows the hint; without it the markup is unchanged.
export function CopyField(props: {
  id: string;
  label: string;
  value: string;
  hint: string;
  // Visible lines before the user resizes it (vertical only): 12 for a brief, 5 for a share text.
  rows?: number;
  copy?: boolean;
  // What the copy button names for a screen reader (D129); the field label when absent.
  copyWhat?: string;
}) {
  const helpId = `${props.id}-aide`;
  return (
    <div class="field">
      <label for={props.id}>{props.label}</label>
      <textarea
        id={props.id}
        class="copyfield"
        readonly
        rows={props.rows ?? 12}
        spellcheck={false}
        autocomplete="off"
        wrap="soft"
        dir="auto"
        aria-describedby={helpId}
      >
        {props.value}
      </textarea>
      <p class="field-message" id={helpId}>
        {props.hint}
      </p>
      {props.copy ? (
        <CopyButton targetId={props.id} what={props.copyWhat ?? props.label} />
      ) : null}
    </div>
  );
}

// In-page anchors for a long page (WCAG 2.4.1): real links to headings that carry an id.
export function JumpLinks(props: {
  links: readonly { href: string; label: string }[];
}) {
  return (
    <nav class="jump" aria-label="Sur cette page">
      <p>{"Sur cette page\u00a0:"}</p>
      <ul>
        {props.links.map((link) => (
          <li>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// An e-mail address shown at heading size (security text): the local part and « @domain » are two
// boxes that wrap inside only when wider than the line, with a break opportunity before « @ », so
// a narrow screen never breaks the address at a hyphen (review pass 2). Copying gives the same text.
export function EmailAddress(props: { value: string }) {
  const at = props.value.lastIndexOf("@");
  if (at <= 0) return <>{props.value}</>;
  return (
    <>
      <span class="addr-part">{props.value.slice(0, at)}</span>
      <wbr />
      <span class="addr-part">{props.value.slice(at)}</span>
    </>
  );
}

// The second half of a metadata line, « · {text} »: the separator stays with what precedes it, so a
// wrapped line ends on « · » and never starts with one (review pass 3); the tail itself never breaks.
export function MetaTail(props: { children: Child }) {
  return (
    <>
      {" · "}
      <span class="nobr">{props.children}</span>
    </>
  );
}

// One row of a list inside <ul class="rows"> (UI-SPEC "ListRow"): title, optional tag, metadata
// lines, and an action area below the text on mobile, to its right from 40 rem. One row is one
// region; the action's accessible name must carry the row subject (sr-only suffix).
export interface ListRowProps {
  title: string;
  tag?: Child;
  meta?: Child;
  action?: Child;
  // 2 on a page whose rows follow the h1, 3 under a section heading.
  headingLevel?: 2 | 3;
}

export function ListRow(props: ListRowProps) {
  const Heading = props.headingLevel === 3 ? "h3" : "h2";
  return (
    <li class="row card">
      <div class="row-main">
        <Heading class="row-title">{props.title}</Heading>
        {props.tag}
        <div class="row-meta">{props.meta}</div>
      </div>
      <div class="row-action">{props.action}</div>
    </li>
  );
}

export interface StepItem {
  number: number;
  title: string;
  done: boolean;
  body?: Child;
}

// Ordered install steps. The number is real text in the DOM (not a CSS counter); a completed
// step shows the check icon and a visually hidden "done" notice instead.
export function Steps(props: { items: readonly StepItem[] }) {
  return (
    <ol class="steps">
      {props.items.map((item) => (
        <li class={item.done ? "step step--done" : "step"}>
          <span class="step-marker">
            {item.done ? (
              <>
                <Icon name="check" />
                <span class="sr-only">Étape terminée</span>
              </>
            ) : (
              item.number
            )}
          </span>
          <div class="step-main">
            <h3>{item.title}</h3>
            {item.body}
          </div>
        </li>
      ))}
    </ol>
  );
}

const SELECT_HINT =
  "Touchez le texte ou cliquez dessus pour le sélectionner, puis copiez-le.";

// A selectable block: visible label, the text, then the hint. The block is focusable so a
// keyboard user can select it. No terminal chrome. With `copy` (off by default; plan 08-07 switches
// it on) the code element takes `id`, a fixed slug chosen by the page and never user data, and a
// copy button follows the hint; a copy without an id is a programming error. Without `copy` the
// markup is unchanged, id or not.
export function CommandBlock(props: {
  label: string;
  text: string;
  hint?: string;
  id?: string;
  copy?: boolean;
  copyWhat?: string;
}) {
  if (props.copy && !props.id) {
    throw new Error("copy_without_id");
  }
  return (
    <div class="cmd-block">
      <p class="cmd-label">{props.label}</p>
      <code class="cmd" tabindex={0} id={props.copy ? props.id : undefined}>
        {props.text}
      </code>
      <p class="cmd-hint">{props.hint ?? SELECT_HINT}</p>
      {props.copy && props.id ? (
        <CopyButton targetId={props.id} what={props.copyWhat ?? props.label} />
      ) : null}
    </div>
  );
}

// A screenshot slot. Never rendered without a specific alt sentence; the caller decides
// whether the file exists, so an absent capture leaves no empty frame.
export function Figure(props: { src: string; alt: string; caption?: string }) {
  if (props.alt.trim() === "") {
    return null;
  }
  return (
    <figure class="shot">
      <img
        src={props.src}
        width={1280}
        height={800}
        alt={props.alt}
        loading="lazy"
        decoding="async"
      />
      {props.caption ? <figcaption>{props.caption}</figcaption> : null}
    </figure>
  );
}

// Native disclosure: keyboard and screen reader behaviour come from the browser.
export function Details(props: { summary: string; children?: Child }) {
  return (
    <details class="details">
      <summary>
        <span>{props.summary}</span>
        <Icon name="chevron-down" />
      </summary>
      <div class="details-body">{props.children}</div>
    </details>
  );
}

// The raw text of a skill (plan 09-04, UI-SPEC D135): a labelled group in the Untrusted frame with
// an ordered list, one item per line of the canonical text (the final line feed is not a line).
// The text is escaped, never Markdown, never HTML: no link, no image, no heading, no script. An
// invisible character becomes a visible [U+XXXX] marker; a line a flag points at carries the word
// « signalée » so that the flag never relies on colour. The item ids (L1, L2, ...) are the targets
// of the flag links.
export function SkillSource(props: {
  text: string;
  label: string;
  // The flags of the text; computed here when the page did not already.
  flags?: readonly SkillFlag[];
}) {
  const flagged = new Set(
    (props.flags ?? scanSkill(props.text)).map((flag) => flag.line),
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: UI-SPEC "Untrusted": a labelled group around text, not a form control set
    <div role="group" aria-label={props.label} class="untrusted">
      <p class="untrusted-label">
        <Icon name="user" />
        {props.label}
      </p>
      <ol class="skill-source">
        {splitLines(props.text).map((line, index) => (
          <li class="skill-line" id={`L${index + 1}`}>
            {flagged.has(index + 1) ? (
              <>
                <span class="marker">signalée</span>{" "}
              </>
            ) : null}
            {markInvisible(line)}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Lines of context kept around a change in the diff of a new version (D140).
const DIFF_CONTEXT = 2;

type DiffItem =
  | { kind: "add" | "del" | "same"; text: string }
  | { kind: "gap"; count: number };

// The items of the diff list: every change, DIFF_CONTEXT unchanged lines around each of them, and one
// gap item for every other run of unchanged lines (« … n lignes inchangées »).
function foldDiff(ops: readonly DiffOp[]): DiffItem[] {
  const shown = ops.map(() => false);
  ops.forEach((op, index) => {
    if (op.op === "same") {
      return;
    }
    const from = Math.max(0, index - DIFF_CONTEXT);
    const to = Math.min(ops.length - 1, index + DIFF_CONTEXT);
    for (let at = from; at <= to; at += 1) {
      shown[at] = true;
    }
  });
  const items: DiffItem[] = [];
  let hidden = 0;
  ops.forEach((op, index) => {
    if (!shown[index]) {
      hidden += 1;
      return;
    }
    if (hidden > 0) {
      items.push({ kind: "gap", count: hidden });
      hidden = 0;
    }
    items.push({ kind: op.op, text: op.text });
  });
  if (hidden > 0) {
    items.push({ kind: "gap", count: hidden });
  }
  return items;
}

// What a new version of an installed skill changes (plan 09-09, UI-SPEC D140, D150, decision S6): a
// line diff in the Untrusted frame, one list item per line. The sign « + » or « − » is visible and its
// words « ajoutée » or « retirée » are spoken, so the colour only reinforces them. Lines are escaped
// text with the invisible characters marked, never Markdown or HTML. Above the bound of the diff, one
// sentence sends the person to the full text.
export function SkillDiff(props: { result: DiffResult; label: string }) {
  const { result } = props;
  if (!result.ok) {
    return (
      <p>
        {fr(
          "Trop de différences pour un affichage ligne à ligne : relisez le texte complet ci-dessous.",
        )}
      </p>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: UI-SPEC "Untrusted": a labelled group around text, not a form control set
    <div role="group" aria-label={props.label} class="untrusted">
      <p class="untrusted-label">
        <Icon name="user" />
        {props.label}
      </p>
      <ol class="skill-diff">
        {foldDiff(result.ops).map((item) => {
          if (item.kind === "gap") {
            const word =
              item.count === 1 ? "ligne inchangée" : "lignes inchangées";
            return <li class="diff-gap">{`… ${item.count} ${word}`}</li>;
          }
          if (item.kind === "same") {
            return (
              <li>
                <span aria-hidden="true">{"  "}</span>
                {markInvisible(item.text)}
              </li>
            );
          }
          const add = item.kind === "add";
          return (
            <li class={add ? "diff-add" : "diff-del"}>
              <span aria-hidden="true">{add ? "+ " : "\u2212 "}</span>
              {markInvisible(item.text)}
              <span class="sr-only">{add ? " (ajoutée)" : " (retirée)"}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const FLAG_LIST_CAP = 200;

// The flags of a skill (D136): what the heuristic scan found, never a verdict. With none, one
// neutral sentence (no tick, no success tone, no « sûr »). At most 200 are listed.
export function SkillFlags(props: { flags: readonly SkillFlag[] }) {
  const total = props.flags.length;
  const shown = props.flags.slice(0, FLAG_LIST_CAP);
  return (
    <section aria-labelledby="signalements" class="flow-section">
      <h2 id="signalements">{`Signalements (${total})`}</h2>
      {total === 0 ? (
        <p>{fr("Aucun motif connu trouvé. Cette analyse ne garantit rien.")}</p>
      ) : (
        <>
          <p>
            {fr(
              "Cette analyse cherche quelques motifs connus. Elle ne garantit rien : une skill sans signalement peut quand même être dangereuse.",
            )}
          </p>
          <ul class="scope-list">
            {shown.map((flag) => (
              <li>
                <a href={`#L${flag.line}`}>{`Ligne ${flag.line}`}</a>
                {fr(` : ${SKILL_FLAG_LABELS[flag.code]}`)}
              </li>
            ))}
            {total > shown.length ? (
              <li>{`… et ${total - shown.length} autres signalements`}</li>
            ) : null}
          </ul>
        </>
      )}
    </section>
  );
}

// The manifest of a skill (D137): the file, its size, the SHA-256 the server computed over the exact
// bytes and who computed it. `copyId` switches the copy button on (a fixed slug chosen by the page);
// the sender's confirmation page never passes it (phase 8, C13).
export function SkillManifest(props: {
  sizeBytes: number;
  sha256: string;
  productName: string;
  copyId?: string;
}) {
  const size = String(props.sizeBytes).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    "\u00a0",
  );
  return (
    <DefinitionList
      items={[
        { term: "Fichier", detail: "SKILL.md" },
        { term: "Taille", detail: `${size} octets` },
        {
          term: "Empreinte SHA-256",
          detail: (
            <CommandBlock
              label="SHA-256 de SKILL.md"
              text={props.sha256}
              id={props.copyId}
              copy={props.copyId !== undefined}
              copyWhat="l'empreinte"
            />
          ),
        },
        {
          term: "Calculée par",
          detail: fr(
            `${props.productName}, au moment de l'envoi. Elle n'est pas signée par l'expéditeur.`,
          ),
        },
      ]}
    />
  );
}
