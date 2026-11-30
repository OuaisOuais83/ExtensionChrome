// Console guard (SEC-01, log half). Libraries print to the console on their own (Hono's default
// error handler, the OAuth library's CIMD and error warnings, the MCP SDK, Better Auth), and a
// `throw new Error(<content>)` anywhere would be printed too. This module is the FIRST import of
// the Worker entry, so it is evaluated before every library: it replaces the console methods,
// and only a single-string console.log made inside emitAllowed() (logEvent) passes. Any other
// call leaves a fixed {"event":"console_suppressed","consoleLevel":...} line and its arguments
// are never read.
//
// It imports nothing from the project (no cycle with log.ts) and never writes back through
// console.* other than the saved original console.log, so it cannot recurse.
//
// The state lives on globalThis so the Worker and the test file share one guard whatever module
// instance each of them loaded.

const METHODS = [
  "log",
  "info",
  "warn",
  "error",
  "debug",
  "trace",
  "dir",
  "table",
] as const;

type Method = (typeof METHODS)[number];

interface GuardState {
  installed: boolean;
  emitting: boolean;
  sink: ((line: string) => void) | null;
  original: Record<Method, (...args: unknown[]) => void>;
}

const KEY = Symbol.for("relay.console-guard");

function state(): GuardState {
  const holder = globalThis as unknown as Record<symbol, GuardState>;
  let current = holder[KEY];
  if (!current) {
    const original = {} as GuardState["original"];
    for (const method of METHODS) {
      original[method] = (console[method] as (...args: unknown[]) => void).bind(
        console,
      );
    }
    current = { installed: false, emitting: false, sink: null, original };
    holder[KEY] = current;
  }
  return current;
}

function write(guard: GuardState, line: string): void {
  if (guard.sink) {
    guard.sink(line);
  } else {
    guard.original.log(line);
  }
}

export function installConsoleGuard(): void {
  const guard = state();
  if (guard.installed) {
    return;
  }
  guard.installed = true;
  for (const method of METHODS) {
    const suppressed = JSON.stringify({
      event: "console_suppressed",
      consoleLevel: method,
    });
    console[method] = (...args: unknown[]): void => {
      if (
        guard.emitting &&
        method === "log" &&
        args.length === 1 &&
        typeof args[0] === "string"
      ) {
        write(guard, args[0]);
        return;
      }
      // The arguments are deliberately not read.
      write(guard, suppressed);
    };
  }
}

// The only way to pass the guard: run the write (a single console.log of one string) inside it.
export function emitAllowed(write: () => void): void {
  const guard = state();
  const previous = guard.emitting;
  guard.emitting = true;
  try {
    write();
  } finally {
    guard.emitting = previous;
  }
}

// Test seam: lines that would reach the platform go to `sink`; null restores the original log.
export function setConsoleSink(sink: ((line: string) => void) | null): void {
  state().sink = sink;
}

installConsoleGuard();
