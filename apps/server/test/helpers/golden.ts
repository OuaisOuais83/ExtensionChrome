// The normaliser of the tool-surface goldens (plan 10-04, orchestrator correction W7), shared by
// tool-surface.test.ts and any suite that compares a tools/list with a golden file, and a dump path
// to regenerate them deliberately.
//
// workerd has no file system, so the dump prints one line per golden on the console:
//   GOLDEN <name> <json>
// and a developer redirects them to the two files with a Node one-liner (the repository keeps no
// script for it, so that a golden is never rewritten by accident):
//
//   UPDATE_GOLDEN=1 pnpm --filter @relay/server exec vitest run test/tool-surface.test.ts \
//     | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{for(const l of s.split('\n')){const m=/GOLDEN (closed|open) (\\[.*\\])$/.exec(l);if(m)require('fs').writeFileSync('test/tool-surface'+(m[1]==='open'?'.invitations':'')+'.golden.json',JSON.stringify(JSON.parse(m[2]),null,2)+'\n')}})"
//   pnpm exec biome format --write apps/server/test/tool-surface*.golden.json
//
// The diff is then read against the UI-SPEC tables (additions only: Claude may cache the list for
// hours) before it is committed. The variable is a Node-side binding (vitest.config.ts): without
// UPDATE_GOLDEN=1 nothing is printed. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";

// The phase-1 spike tools exist only while SPIKE_TOOLS is « on » (plan 04-04): they are not part
// of the production surface and the golden does not describe them.
export const SPIKE_TOOLS = ["markdown_image_probe", "measure_text"];

export interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: {
    title?: string;
    readOnlyHint?: unknown;
    destructiveHint?: unknown;
    openWorldHint?: unknown;
  };
}

// Keys sorted at every level: the comparison is on the text, not on the order the SDK emits.
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, entry]) => [key, sortKeys(entry)]),
    );
  }
  return value;
}

// The product name is configuration, not surface: it is replaced by a placeholder on both sides.
export function normalise(tools: ListedTool[]): unknown[] {
  return tools
    .filter((tool) => !SPIKE_TOOLS.includes(tool.name))
    .map((tool) => {
      const entry: Record<string, unknown> = {
        name: tool.name,
        title: tool.title,
        description: tool.description?.replaceAll(
          env.PRODUCT_NAME,
          "{PRODUCT_NAME}",
        ),
        annotations: tool.annotations,
        inputSchema: tool.inputSchema,
      };
      if (tool.outputSchema !== undefined) {
        entry.outputSchema = tool.outputSchema;
      }
      return sortKeys(entry);
    })
    .sort((a, b) =>
      (a as { name: string }).name < (b as { name: string }).name ? -1 : 1,
    );
}

// Prints the normalised list as `GOLDEN closed ...` (invitations closed, production) or
// `GOLDEN open ...` (invitations open) when the Node side set UPDATE_GOLDEN=1.
export function dumpGolden(variant: "closed" | "open", list: unknown[]): void {
  const flag = (env as unknown as Record<string, string | undefined>)
    .UPDATE_GOLDEN;
  if (flag === "1") {
    // The console guard of the Worker (src/console-guard.ts) drops every console call that is not a
    // log line of the service; the original console.log it saved is the one that reaches the
    // terminal.
    const guard = (globalThis as unknown as Record<symbol, unknown>)[
      Symbol.for("relay.console-guard")
    ] as { original?: { log?: (line: string) => void } } | undefined;
    const print = guard?.original?.log ?? console.log;
    print(`GOLDEN ${variant} ${JSON.stringify(list)}`);
  }
}
