import {
  findLastMarker,
  generateSpikeCorpus,
  measureText,
  SPIKE_CORPUS_SIZES,
} from "@relay/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type ConsoleCapture,
  captureConsole,
  connectAndGetToken,
  mcpRpc,
} from "./helpers/oauth-flow.ts";

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
});

async function callMeasureText(text: string) {
  const session = await connectAndGetToken();
  const call = await mcpRpc(
    session.accessToken,
    {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "measure_text", arguments: { text } },
    },
    { protocolVersion: "2025-06-18" },
  );
  expect(call.status).toBe(200);
  return {
    text: call.body?.result?.content?.[0]?.text as string,
    structured: call.body?.result?.structuredContent as Record<string, unknown>,
  };
}

function codePointCount(text: string): number {
  return Array.from(text).length;
}

describe("generateSpikeCorpus", () => {
  it.each(SPIKE_CORPUS_SIZES)(
    "builds exactly %i code points, identical on every call, with the expected Markdown mix",
    (size) => {
      const corpus = generateSpikeCorpus(size);
      expect(codePointCount(corpus)).toBe(size);
      expect(generateSpikeCorpus(size)).toBe(corpus);
      expect(corpus).toMatch(/[éèàçôœ]/u);
      expect(corpus).toContain("« ");
      expect(corpus).toMatch(/^## /m);
      expect(corpus).toMatch(/^- /m);
      expect(corpus).toContain("|---|");
      expect(corpus).toContain("```ts");
      expect(corpus).toContain("🚀");
      expect(corpus).toContain("✅");
      const markers = corpus.match(/\[\[jalon \d+\/\d+\]\]/g) ?? [];
      expect(markers).toHaveLength(size / 1000);
      expect(markers[0]).toBe(`[[jalon 1/${size / 1000}]]`);
      expect(findLastMarker(corpus)).toBe(`${size / 1000}/${size / 1000}`);
    },
  );

  it("rejects sizes that are not a multiple of 1 000", () => {
    expect(() => generateSpikeCorpus(1234)).toThrow(RangeError);
  });
});

describe("measureText", () => {
  it("returns code points, UTF-16 length, UTF-8 bytes, lines and a lowercase SHA-256", async () => {
    const m = await measureText("é🚀\nab");
    expect(m).toEqual({
      codePoints: 5,
      utf16Length: 6,
      utf8Bytes: 2 + 4 + 1 + 2,
      lines: 2,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("matches the well-known SHA-256 of the empty string", async () => {
    const m = await measureText("");
    expect(m.sha256).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(m.lines).toBe(1);
  });
});

describe("measure_text tool", () => {
  it("answers IDENTIQUE for the 20 000 reference corpus", async () => {
    const corpus = generateSpikeCorpus(20000);
    const expected = await measureText(corpus);
    const result = await callMeasureText(corpus);
    expect(result.text).toContain("IDENTIQUE au corpus de référence 20 000");
    expect(result.structured.sha256).toBe(expected.sha256);
    expect(result.structured.matchedSize).toBe(20000);
    expect(result.structured.codePoints).toBe(20000);
    expect(result.text).toContain(expected.sha256);
  });

  it("answers DIFFÉRENT and reports the last marker when the corpus is cut to 19 500 code points", async () => {
    const cut = Array.from(generateSpikeCorpus(20000)).slice(0, 19500).join("");
    const result = await callMeasureText(cut);
    expect(result.text).toContain("DIFFÉRENT");
    expect(result.text).not.toContain("IDENTIQUE");
    expect(result.text).toContain("dernier jalon reçu : 20/20");
    expect(result.structured.lastMarker).toBe("20/20");
    expect(result.structured.matchedSize).toBeNull();
    expect(result.structured.codePoints).toBe(19500);
  });

  it("never lets the received text reach the console and logs only the argument size", async () => {
    const result = await callMeasureText("zzz CANARY7F3A91 zzz");
    expect(result.text).not.toContain("CANARY7F3A91");
    expect(JSON.stringify(result.structured)).not.toContain("CANARY7F3A91");
    const logged = capture.text();
    expect(logged).not.toContain("CANARY7F3A91");
    const line = capture.lines.find(
      (entry) =>
        entry.includes('"mcp_request"') && entry.includes('"measure_text"'),
    );
    expect(line).toBeDefined();
    expect(JSON.parse(line as string).argBytes).toBeGreaterThan(0);
  });
});
