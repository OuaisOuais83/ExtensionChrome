// A minimal ZIP writer for the one archive the product serves: a folder holding one file, method 0
// ("stored", no compression), so a recipient can hand a skill to Claude as a .zip without the
// service depending on an archive library (plan 09-02, decision S7; PKWARE APPNOTE 6.3.x, sections
// 4.3.7, 4.3.12, 4.3.16). Two entries in this order: `<folder>/` then `<folder>/<fileName>`.
// Everything is little-endian. No extra field, no comment, no ZIP64, no data descriptor, UTF-8 flag
// off: names are ASCII. The DOS date and time come from the instant given by the caller, so the
// same inputs always give the same bytes. Pure functions, no dependency. Erasable TypeScript only
// (no enum, namespace or parameter property): Node type-stripping runs this file directly from
// scripts/skill-zip.test.ts.

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
// Version 2.0: the lowest that knows directory entries and the stored method.
const VERSION = 20;
const DIRECTORY_ATTRIBUTE = 0x10;

// A folder is a skill name: lowercase letters, digits and hyphens, 1 to 64 characters. A file name
// is plain ASCII without a path separator, so an entry can never climb out of its folder.
const FOLDER_PATTERN = /^[a-z0-9-]{1,64}$/;
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

// CRC-32 of the ZIP format: reflected polynomial 0xEDB88320, initial value and final XOR
// 0xFFFFFFFF. Returned as an unsigned 32-bit integer.
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc =
      (CRC_TABLE[(crc ^ (bytes[index] as number)) & 0xff] as number) ^
      (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// DOS time ((hour << 11) | (minute << 5) | (second >> 1)) and date (((year - 1980) << 9) |
// (month << 5) | day) of a UTC instant in milliseconds. The format holds 1980-01-01 to
// 2107-12-31 only: an instant outside that range is clamped to its nearest end.
export function dosDateTime(at: number): { time: number; date: number } {
  const first = Date.UTC(1980, 0, 1, 0, 0, 0);
  const last = Date.UTC(2107, 11, 31, 23, 59, 58);
  const instant = new Date(Math.min(Math.max(at, first), last));
  return {
    time:
      (instant.getUTCHours() << 11) |
      (instant.getUTCMinutes() << 5) |
      (instant.getUTCSeconds() >> 1),
    date:
      ((instant.getUTCFullYear() - 1980) << 9) |
      ((instant.getUTCMonth() + 1) << 5) |
      instant.getUTCDate(),
  };
}

export interface StoredZipInput {
  // The skill name: [a-z0-9-]{1,64}.
  folder: string;
  // The file inside the folder, SKILL.md for a skill.
  fileName: string;
  // The exact bytes of the file, stored as they are.
  bytes: Uint8Array;
  // The UTC instant (milliseconds) stamped on both entries.
  at: number;
}

export function storedZip(input: StoredZipInput): Uint8Array {
  const { folder, fileName, bytes, at } = input;
  if (!FOLDER_PATTERN.test(folder)) {
    throw new Error("stored-zip: the folder name must match [a-z0-9-]{1,64}");
  }
  if (!FILE_NAME_PATTERN.test(fileName)) {
    throw new Error("stored-zip: the file name is not plain ASCII");
  }
  if (!Number.isFinite(at)) {
    throw new Error("stored-zip: the instant must be a finite number");
  }
  const stamp = dosDateTime(at);
  const encoder = new TextEncoder();
  const entries = [
    {
      name: encoder.encode(`${folder}/`),
      data: new Uint8Array(0),
      attribute: DIRECTORY_ATTRIBUTE,
    },
    {
      name: encoder.encode(`${folder}/${fileName}`),
      data: bytes,
      attribute: 0,
    },
  ];

  let localSize = 0;
  let centralSize = 0;
  for (const entry of entries) {
    localSize += 30 + entry.name.length + entry.data.length;
    centralSize += 46 + entry.name.length;
  }
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);

  let cursor = 0;
  const offsets: number[] = [];
  for (const entry of entries) {
    const crc = crc32(entry.data);
    offsets.push(cursor);
    view.setUint32(cursor, LOCAL_SIGNATURE, true);
    view.setUint16(cursor + 4, VERSION, true);
    view.setUint16(cursor + 6, 0, true); // flags
    view.setUint16(cursor + 8, 0, true); // method: stored
    view.setUint16(cursor + 10, stamp.time, true);
    view.setUint16(cursor + 12, stamp.date, true);
    view.setUint32(cursor + 14, crc, true);
    view.setUint32(cursor + 18, entry.data.length, true);
    view.setUint32(cursor + 22, entry.data.length, true);
    view.setUint16(cursor + 26, entry.name.length, true);
    view.setUint16(cursor + 28, 0, true); // extra length
    out.set(entry.name, cursor + 30);
    out.set(entry.data, cursor + 30 + entry.name.length);
    cursor += 30 + entry.name.length + entry.data.length;
  }

  const centralOffset = cursor;
  entries.forEach((entry, index) => {
    view.setUint32(cursor, CENTRAL_SIGNATURE, true);
    view.setUint16(cursor + 4, VERSION, true); // version made by: MS-DOS
    view.setUint16(cursor + 6, VERSION, true);
    view.setUint16(cursor + 8, 0, true);
    view.setUint16(cursor + 10, 0, true);
    view.setUint16(cursor + 12, stamp.time, true);
    view.setUint16(cursor + 14, stamp.date, true);
    view.setUint32(cursor + 16, crc32(entry.data), true);
    view.setUint32(cursor + 20, entry.data.length, true);
    view.setUint32(cursor + 24, entry.data.length, true);
    view.setUint16(cursor + 28, entry.name.length, true);
    view.setUint16(cursor + 30, 0, true); // extra length
    view.setUint16(cursor + 32, 0, true); // comment length
    view.setUint16(cursor + 34, 0, true); // disk number start
    view.setUint16(cursor + 36, 0, true); // internal attributes
    view.setUint32(cursor + 38, entry.attribute, true);
    view.setUint32(cursor + 42, offsets[index] as number, true);
    out.set(entry.name, cursor + 46);
    cursor += 46 + entry.name.length;
  });

  view.setUint32(cursor, END_SIGNATURE, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, entries.length, true);
  view.setUint16(cursor + 10, entries.length, true);
  view.setUint32(cursor + 12, centralSize, true);
  view.setUint32(cursor + 16, centralOffset, true);
  view.setUint16(cursor + 20, 0, true); // comment length
  return out;
}
