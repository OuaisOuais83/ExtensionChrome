import { SELF } from "cloudflare:test";
import {
  findLastMarker,
  generateSpikeCorpus,
  measureText,
  SPIKE_CORPUS_SIZES,
} from "@relay/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import expected from "../../../fixtures/spike/expected.json";
import {
  BASE,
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

describe("GET /spike/corpus/:size", () => {
  it("serves the 20 000 corpus as text/plain whose body measures to the same SHA-256 and starts at jalon 1/20", async () => {
    const response = await SELF.fetch(`${BASE}/spike/corpus/20000`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=86400");
    const body = await response.text();
    expect(body.startsWith("[[jalon 1/20]]\n")).toBe(true);
    expect(body).toBe(generateSpikeCorpus(20000));
    expect((await measureText(body)).sha256).toBe(
      (await measureText(generateSpikeCorpus(20000))).sha256,
    );
  });

  it("serves the other two reference sizes", async () => {
    for (const size of [5000, 50000]) {
      const response = await SELF.fetch(`${BASE}/spike/corpus/${size}`);
      expect(response.status).toBe(200);
      expect(Array.from(await response.text())).toHaveLength(size);
    }
  });

  it("answers 404 for any other size", async () => {
    for (const size of ["12345", "0", "abc", "20000.5", "020000"]) {
      const response = await SELF.fetch(`${BASE}/spike/corpus/${size}`);
      expect(response.status).toBe(404);
      await response.text();
    }
  });
});

describe("fixtures/spike/expected.json", () => {
  it.each(SPIKE_CORPUS_SIZES)(
    "matches the measurements computed inside workerd for the %i corpus",
    async (size) => {
      expect(await measureText(generateSpikeCorpus(size))).toEqual(
        expected[String(size) as keyof typeof expected],
      );
    },
  );

  it("equals the sha256 that measure_text reports for the 20 000 corpus", async () => {
    const result = await callMeasureText(generateSpikeCorpus(20000));
    expect(result.structured.sha256).toBe(expected["20000"].sha256);
  });

  it("equals the sha256 of the bytes served at /spike/corpus/20000", async () => {
    const response = await SELF.fetch(`${BASE}/spike/corpus/20000`);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new Uint8Array(await response.arrayBuffer()),
    );
    const hex = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    expect(hex).toBe(expected["20000"].sha256);
  });
});
