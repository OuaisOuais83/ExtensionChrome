// The class set of /assets/relay.css that phase 3 left, shared by the interface tests of every
// later phase: a phase that adds or drops a class fails the test and must say so on purpose.
// The sorted class selectors of /assets/relay.css when plan 04-01 ran. Phase 4 adds no CSS class
// (UI-SPEC « Component deltas »): this test fails if any later plan adds or drops one.
export const PHASE3_CSS_CLASSES = [
  "account-email",
  "account-line",
  "account-name",
  "actions",
  "actions--pair",
  "alert",
  "alert--error",
  "alert--info",
  "alert--success",
  "alert--warn",
  "alert-body",
  "alert-lead",
  "alert-text",
  "btn",
  "btn--danger",
  "btn--danger-outline",
  "btn--link",
  "btn--primary",
  "btn--secondary",
  "caption",
  "card",
  "cmd",
  "cmd-block",
  "cmd-hint",
  "cmd-label",
  "consent",
  "consequences",
  "copyfield",
  "details",
  "details-body",
  "devices",
  "devices-head",
  "divider",
  "empty",
  "facts",
  "facts--figure",
  "facts--figures",
  "field",
  "field-message",
  "field-message--error",
  "flow-page",
  "flow-page--narrow",
  "flow-section",
  "form-page",
  "icon",
  "input",
  "input--code",
  "install",
  "install-head",
  "jump",
  "marker",
  "match",
  "nav",
  "prose",
  "row",
  "row-action",
  "row-main",
  "row-meta",
  "row-title",
  "rows",
  "scope-list",
  "shot",
  "site-footer",
  "site-header",
  "skip-link",
  "sr-only",
  "status",
  "step",
  "step--done",
  "step-main",
  "step-marker",
  "steps",
  "tabular",
  "tag",
  "tag--attention",
  "tag--neutral",
  "tag--ok",
  "untrusted",
  "untrusted--inline",
  "untrusted-heading",
  "untrusted-label",
  "untrusted-part",
  "untrusted-parts",
  "untrusted-text",
  "untrusted-who",
  "verify",
  "wordmark",
  "wrap",
];

// Phase 6 adds one class per plan decision (UI-SPEC « CSS class names added »): .input--invite-code
// with plan 06-05; plan 06-06 adds .choices, .choice and .choice-text. Every interface test
// compares the stylesheet with this list, so a class nobody declared fails all of them at once.
export const PHASE6_CSS_CLASSES = [
  ...PHASE3_CSS_CLASSES,
  "input--invite-code",
  "choices",
  "choice",
  "choice-text",
].sort();

// Phase 7 (identity and landing) adds its classes here, on purpose (UI-SPEC D113, decision B15): every
// plan of the phase that adds a class to /assets/relay.css appends it to this list in the same commit.
// A class added to the stylesheet without being declared here, or dropped, fails every interface test.
export const PHASE7_CSS_CLASSES: readonly string[] = [
  // Review pass 2: the two halves of an address that breaks before « @ » (EmailAddress).
  "addr-part",
  // Review pass 2, fix 4: the Ft2 row of the public site footer (logo and short sentence).
  "footer-brand",
  // Review fix 8: a hyphenated word that must not break at its hyphen (Geist has no U+2011).
  "nobr",
  // 07-09: the legal notice of the apex (main element of /mentions-legales).
  "legal",
  // 07-08: the pillars, the three steps and the security promises of the landing.
  "closing",
  "faq",
  "how-num",
  "how-step",
  "how-steps",
  "pillar",
  "pillars",
  "trust",
  "trust-list",
  // 07-07: the product in situation (framed mock, chat) and its arrival steps.
  "chat",
  "chat-msg",
  "chat-msg--user",
  "chat-tool",
  "demo",
  "demo-caption",
  "demo-panel",
  "demo-stage",
  "demo-step",
  // 07-07: the landing shell and hero (header, wide wrap, sections).
  "hero",
  "hero-actions",
  "hero-lead",
  "hero-note",
  "hero-title",
  "landing",
  "section",
  "section-head",
  "site-header--landing",
  "wrap--wide",
  // 07-06: the isometric line figures and the empty-tray glyph of the empty states.
  "empty-figure",
  "fig",
  "fig-accent",
  "fig-faint",
  "fig-line",
  // 07-04: the hop-h mark of the wordmark (three shapes drawn from tokens).
  "brand-ink",
  "brand-mark",
  "brand-stroke",
  "brand-tile",
  // 07-04: the quiet nav pill, the separator before sign-out and the footer links row.
  "footer-links",
  "nav-cta",
  "nav-sep",
  // 07-03: the theme form of the app footer (and, from 07-02, the landing footer).
  "theme-option",
  "theme-switch",
  "theme-switch-label",
];

// Phase 8 (reply and copy) adds its classes here, on purpose (UI-SPEC « CSS classes added »): plan
// 08-04 declares the thread list; plan 08-06 appends copy-control. A class added to the stylesheet
// without being declared here, or dropped, fails every interface test.
export const PHASE8_CSS_CLASSES: readonly string[] = [
  // 08-04: the thread of a message (a plain ordered list), its lines and the message the page is about.
  "thread",
  "thread-item",
  "thread-current",
  // 08-06: the wrapper of a copy button and its status line.
  "copy-control",
];

// Phase 9 (skills) adds its classes here, on purpose (UI-SPEC D150): plan 09-04 declares the source of
// a skill (an ordered list of its lines); the diff and field classes come with their plans. A class
// added to the stylesheet without being declared here, or dropped, fails every interface test.
export const PHASE9_CSS_CLASSES: readonly string[] = [
  // 09-04: the raw text of a skill as an ordered list, one item per line.
  "skill-source",
  "skill-line",
  // 09-05: the text area and the file field of the deposit page.
  "input--area",
  "input--file",
  // 09-09: the line diff of a new version of an installed skill (D140, D150).
  "skill-diff",
  "diff-add",
  "diff-del",
  "diff-gap",
];

// The one definition of the stylesheet class set (single definition since 07-01): the as-built set of
// phases 2 to 6 plus what phases 7, 8 and 9 declare. Every interface and guard test compares the stylesheet
// with this constant and with nothing else.
export const CURRENT_CSS_CLASSES: readonly string[] = [
  ...new Set([
    ...PHASE6_CSS_CLASSES,
    ...PHASE7_CSS_CLASSES,
    ...PHASE8_CSS_CLASSES,
    ...PHASE9_CSS_CLASSES,
  ]),
].sort();

// Class selectors of a stylesheet: comments, strings and url(...) removed first (a font file
// name is not a class), then every `.identifier`.
export function classSetOf(css: string): string[] {
  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/url\([^)]*\)/g, "")
    .replace(/"[^"]*"|'[^']*'/g, "");
  const classes = new Set<string>();
  for (const match of stripped.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)) {
    if (match[1]) {
      classes.add(match[1]);
    }
  }
  return [...classes].sort();
}
