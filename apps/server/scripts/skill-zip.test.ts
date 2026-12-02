// Plan 09-02 (decision S7, threat T-09-07): the stored .zip of a skill is accepted by two
// independent programs, not only by the reader of the vitest helpers. The archive is written to a
// temporary directory, then checked by `unzip -t`, by `python3 -I -m zipfile -t`, and `unzip -p`
// must return the exact SKILL.md bytes. Commands run through execFileSync, never through a shell.
//
// Run by Node 22 type stripping: node --test scripts/skill-zip.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { storedZip } from "../../../packages/shared/src/stored-zip.ts";
import { readStoredZip } from "../test/helpers/zip-reader.ts";

const directory = mkdtempSync(path.join(tmpdir(), "skill-zip-"));
after(() => {
  rmSync(directory, { recursive: true, force: true });
});

// A skill with multi-byte characters, CRLF-free LF text and a final newline, like a canonical text.
const SKILL = new TextEncoder().encode(
  [
    "---",
    "name: ton-de-marque",
    "description: Règles de ton, éléments « verbatim » et emoji 🙂.",
    "---",
    "",
    "# Ton de marque",
    "",
    "Toujours vouvoyer.",
    "",
  ].join("\n"),
);

function writeArchive(name: string, bytes: Uint8Array): string {
  const file = path.join(directory, name);
  writeFileSync(file, bytes);
  return file;
}

describe("the stored archive of a skill, read by independent tools", () => {
  const archive = storedZip({
    folder: "ton-de-marque",
    fileName: "SKILL.md",
    bytes: SKILL,
    at: Date.UTC(2026, 11, 2, 17, 35, 24),
  });

  it("is accepted by the independent reader of the vitest helpers", () => {
    const read = readStoredZip(archive);
    assert.deepEqual(
      read.entries.map((entry) => entry.name),
      ["ton-de-marque/", "ton-de-marque/SKILL.md"],
    );
  });

  it("passes unzip -t", () => {
    const file = writeArchive("unzip.zip", archive);
    const output = execFileSync("unzip", ["-t", file], { encoding: "utf8" });
    assert.match(output, /No errors detected/);
    assert.match(output, /testing: ton-de-marque\/ +OK/);
    assert.match(output, /testing: ton-de-marque\/SKILL\.md +OK/);
  });

  it("passes python3 -I -m zipfile -t", () => {
    const file = writeArchive("python.zip", archive);
    const output = execFileSync(
      "python3",
      ["-I", "-m", "zipfile", "-t", file],
      {
        encoding: "utf8",
      },
    );
    assert.match(output, /Done testing/);
  });

  it("lists the two entries to python3 and extracts the same bytes", () => {
    const file = writeArchive("list.zip", archive);
    const script = [
      "import sys, zipfile",
      "z = zipfile.ZipFile(sys.argv[1])",
      "names = [i.filename for i in z.infolist()]",
      "assert names == ['ton-de-marque/', 'ton-de-marque/SKILL.md'], names",
      "assert all(i.compress_type == 0 for i in z.infolist())",
      "sys.stdout.buffer.write(z.read('ton-de-marque/SKILL.md'))",
    ].join("\n");
    const output = execFileSync("python3", ["-I", "-c", script, file]);
    assert.equal(Buffer.compare(output, Buffer.from(SKILL)), 0);
  });

  it("gives back the exact SKILL.md bytes with unzip -p", () => {
    const file = writeArchive("pipe.zip", archive);
    const output = execFileSync("unzip", [
      "-p",
      file,
      "ton-de-marque/SKILL.md",
    ]);
    assert.equal(output.byteLength, SKILL.byteLength);
    assert.equal(Buffer.compare(output, Buffer.from(SKILL)), 0);
  });

  it("extracts a folder holding the file", () => {
    const file = writeArchive("extract.zip", archive);
    const target = mkdtempSync(path.join(directory, "out-"));
    execFileSync("unzip", ["-q", file, "-d", target]);
    const listing = execFileSync("find", [target, "-type", "f"], {
      encoding: "utf8",
    }).trim();
    assert.equal(listing, path.join(target, "ton-de-marque", "SKILL.md"));
  });

  it("is accepted for a 100 000-byte skill and for an empty file", () => {
    const big = new Uint8Array(100_000);
    for (let index = 0; index < big.length; index += 1) {
      big[index] = (index * 7 + 3) & 0xff;
    }
    for (const [name, bytes] of [
      ["big.zip", big],
      ["empty.zip", new Uint8Array(0)],
    ] as const) {
      const file = writeArchive(
        name,
        storedZip({ folder: "grande", fileName: "SKILL.md", bytes, at: 0 }),
      );
      execFileSync("unzip", ["-t", file]);
      execFileSync("python3", ["-I", "-m", "zipfile", "-t", file]);
      const output = execFileSync("unzip", ["-p", file, "grande/SKILL.md"]);
      assert.equal(Buffer.compare(output, Buffer.from(bytes)), 0);
    }
  });
});
