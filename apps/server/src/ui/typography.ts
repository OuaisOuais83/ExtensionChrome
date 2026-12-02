// French typography for new strings, in a module of its own so that a shared component can use it
// without importing page.tsx (which imports the components): a no-break space (U+00A0, never U+202F
// which the font lacks) before : ; ! ? » and after «. Not applied to the locked Phase 1 strings
// (UI-SPEC D11). page.tsx re-exports it, so every page keeps importing it from there.
export function fr(text: string): string {
  return text.replace(/ (?=[:;!?»])/g, " ").replace(/(?<=«) /g, " ");
}
