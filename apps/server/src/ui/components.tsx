// Shared hono/jsx components of the design system (UI-SPEC "Shared Components"). Class names
// match public/assets/relay.css. Every string is escaped by hono/jsx; no component ever
// accepts a style prop, because the pages run under a CSP without inline styles.
import type { Child } from "hono/jsx";

export type IconName =
  | "info"
  | "alert-circle"
  | "check-circle"
  | "check"
  | "external-link"
  | "chevron-down";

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
