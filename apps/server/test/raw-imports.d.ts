// Test-only: the source text of a module, to assert that a page carries no literal value that a
// constant owns (plan 04-10).
declare module "*?raw" {
  const source: string;
  export default source;
}
