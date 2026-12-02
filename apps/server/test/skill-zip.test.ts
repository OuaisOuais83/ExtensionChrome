// Plan 09-02 (decision S7, threat T-09-07): the stored .zip writer of packages/shared. The archive is
// checked by an independent reader (test/helpers/zip-reader.ts, its own CRC table and layout
// constants) here, and by unzip and python3 in scripts/skill-zip.test.ts. Large byte arrays are
// compared as booleans.
import { crc32, dosDateTime, storedZip } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { readStoredZip, referenceCrc32 } from "./helpers/zip-reader.ts";

const ascii = (text: string) => new TextEncoder().encode(text);
const AT = Date.UTC(2026, 11, 2, 17, 35, 24);

describe("crc32", () => {
  it("matches the catalogue check values", () => {
    expect(crc32(ascii(""))).toBe(0x00000000);
    expect(crc32(ascii("123456789"))).toBe(0xcbf43926);
    expect(crc32(ascii("The quick brown fox jumps over the lazy dog"))).toBe(
      0x414fa339,
    );
  });

  it("returns an unsigned 32-bit value that agrees with the reference reader on arbitrary bytes", () => {
    const bytes = new Uint8Array(5000);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = (index * 131 + 7) & 0xff;
    }
    const value = crc32(bytes);
    expect(Number.isInteger(value) && value >= 0 && value <= 0xffffffff).toBe(
      true,
    );
    expect(value).toBe(referenceCrc32(bytes));
  });
});

describe("dosDateTime", () => {
  it("packs the UTC fields: time (h << 11 | m << 5 | s >> 1), date ((y - 1980) << 9 | mo << 5 | d)", () => {
    expect(dosDateTime(AT)).toEqual({
      time: (17 << 11) | (35 << 5) | (24 >> 1),
      date: ((2026 - 1980) << 9) | (12 << 5) | 2,
    });
  });

  it("floors odd seconds and ignores milliseconds", () => {
    const odd = dosDateTime(Date.UTC(2026, 0, 31, 23, 59, 59, 999));
    expect(odd.time).toBe((23 << 11) | (59 << 5) | 29);
    expect(odd.date).toBe(((2026 - 1980) << 9) | (1 << 5) | 31);
  });

  it("clamps what the DOS format cannot hold: before 1980 and after 2107", () => {
    expect(dosDateTime(0)).toEqual({ time: 0, date: (0 << 9) | (1 << 5) | 1 });
    expect(dosDateTime(Date.UTC(2200, 5, 5, 5, 5, 5))).toEqual({
      time: (23 << 11) | (59 << 5) | 29,
      date: (127 << 9) | (12 << 5) | 31,
    });
  });

  it("depends on the instant only", () => {
    expect(dosDateTime(AT)).toEqual(dosDateTime(AT + 400));
  });
});

describe("storedZip", () => {
  const skill = ascii("---\nname: ton-de-marque\ndescription: x\n---\nCorps\n");

  it("holds exactly the directory then SKILL.md, stored, with the CRC and sizes of the input", () => {
    const archive = readStoredZip(
      storedZip({
        folder: "ton-de-marque",
        fileName: "SKILL.md",
        bytes: skill,
        at: AT,
      }),
    );
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      "ton-de-marque/",
      "ton-de-marque/SKILL.md",
    ]);
    const [directory, file] = archive.entries;
    expect(directory?.method).toBe(0);
    expect(directory?.size).toBe(0);
    expect(directory?.crc).toBe(0);
    expect(directory?.externalAttributes).toBe(0x10);
    expect(file?.method).toBe(0);
    expect(file?.size).toBe(skill.byteLength);
    expect(file?.compressedSize).toBe(skill.byteLength);
    expect(file?.crc).toBe(referenceCrc32(skill));
    expect(file?.externalAttributes).toBe(0);
    expect(file?.data.every((byte, index) => byte === skill[index])).toBe(true);
    expect(file?.data.byteLength).toBe(skill.byteLength);
  });

  it("adds no extra field, no comment, no flag, no ZIP64 and no data descriptor", () => {
    const archive = readStoredZip(
      storedZip({ folder: "a", fileName: "SKILL.md", bytes: skill, at: AT }),
    );
    expect(archive.commentLength).toBe(0);
    for (const entry of archive.entries) {
      expect(entry.extraLength).toBe(0);
      expect(entry.localExtraLength).toBe(0);
      expect(entry.commentLength).toBe(0);
      expect(entry.flags).toBe(0);
      expect(entry.versionNeeded).toBe(20);
      expect(entry.versionMade).toBe(20);
      expect(entry.internalAttributes).toBe(0);
    }
  });

  it("stamps the DOS time of the instant on both entries", () => {
    const archive = readStoredZip(
      storedZip({ folder: "a", fileName: "SKILL.md", bytes: skill, at: AT }),
    );
    const stamp = dosDateTime(AT);
    for (const entry of archive.entries) {
      expect(entry.modTime).toBe(stamp.time);
      expect(entry.modDate).toBe(stamp.date);
    }
  });

  it("produces identical bytes for the same inputs and different bytes for another instant", () => {
    const input = {
      folder: "ton-de-marque",
      fileName: "SKILL.md",
      bytes: skill,
      at: AT,
    };
    const first = storedZip(input);
    const second = storedZip({ ...input });
    expect(
      first.byteLength === second.byteLength &&
        first.every((byte, index) => byte === second[index]),
    ).toBe(true);
    const later = storedZip({ ...input, at: AT + 3 * 60 * 60 * 1000 });
    expect(later.every((byte, index) => byte === first[index])).toBe(false);
  });

  it("has the exact length of 2 local headers, the data, 2 central headers and the end record", () => {
    const folder = "ton-de-marque";
    const archive = storedZip({
      folder,
      fileName: "SKILL.md",
      bytes: skill,
      at: AT,
    });
    const directoryName = folder.length + 1;
    const fileName = folder.length + 1 + "SKILL.md".length;
    expect(archive.byteLength).toBe(
      30 +
        directoryName +
        (30 + fileName + skill.byteLength) +
        (46 + directoryName) +
        (46 + fileName) +
        22,
    );
  });

  it("does not copy the input: the archive owns its bytes", () => {
    const bytes = ascii("abc");
    const archive = storedZip({
      folder: "a",
      fileName: "SKILL.md",
      bytes,
      at: AT,
    });
    bytes[0] = 0x7a;
    expect(readStoredZip(archive).entries[1]?.data[0]).toBe(0x61);
  });

  it("stores a 100 000-byte file and an empty one", () => {
    const big = new Uint8Array(100_000);
    for (let index = 0; index < big.length; index += 1) {
      big[index] = index % 251;
    }
    const bigArchive = readStoredZip(
      storedZip({ folder: "big", fileName: "SKILL.md", bytes: big, at: AT }),
    );
    expect(bigArchive.entries[1]?.size).toBe(100_000);
    expect(bigArchive.entries[1]?.crc).toBe(referenceCrc32(big));
    const emptyArchive = readStoredZip(
      storedZip({
        folder: "empty",
        fileName: "SKILL.md",
        bytes: new Uint8Array(0),
        at: AT,
      }),
    );
    expect(emptyArchive.entries[1]?.size).toBe(0);
    expect(emptyArchive.entries[1]?.crc).toBe(0);
  });

  it("refuses a folder name outside [a-z0-9-]{1,64}", () => {
    const attempt = (folder: string) => () =>
      storedZip({ folder, fileName: "SKILL.md", bytes: skill, at: AT });
    for (const bad of [
      "",
      "A",
      "Ton",
      "a b",
      "a/b",
      "a\\b",
      "..",
      "a.b",
      "a_b",
      "é",
      "a\u0000b",
      "a\n",
      "a".repeat(65),
    ]) {
      expect(attempt(bad)).toThrow();
    }
    expect(attempt("a")).not.toThrow();
    expect(attempt("a".repeat(64))).not.toThrow();
    expect(attempt("0-9-z")).not.toThrow();
  });

  it("refuses a file name that is not plain ASCII without a path separator", () => {
    const attempt = (fileName: string) => () =>
      storedZip({ folder: "a", fileName, bytes: skill, at: AT });
    for (const bad of [
      "",
      "a/b",
      "a\\b",
      "..",
      "é.md",
      "a\u0000",
      "x".repeat(65),
    ]) {
      expect(attempt(bad)).toThrow();
    }
    expect(attempt("SKILL.md")).not.toThrow();
  });

  it("refuses a non-finite instant", () => {
    expect(() =>
      storedZip({
        folder: "a",
        fileName: "SKILL.md",
        bytes: skill,
        at: Number.NaN,
      }),
    ).toThrow();
  });
});
