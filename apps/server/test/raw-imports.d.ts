// Test-only: the source text of a module, to assert that a page carries no literal value that a
// constant owns (plan 04-10).
declare module "*?raw" {
  const source: string;
  export default source;
}

// Test-only: Vite's import.meta.glob, to read every source file of a directory as text (plan 11-06,
// the policy-blind proof). The tests do not load vite/client types, so the one signature used is
// declared here.
interface ImportMeta {
  glob(
    pattern: string | string[],
    options: { query: string; import: string; eager: true },
  ): Record<string, string>;
}
