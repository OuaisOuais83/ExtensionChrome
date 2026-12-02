// An independent ZIP reader for the tests of the stored archive writer (plan 09-02). It shares no
// code with packages/shared/src/stored-zip.ts: its own CRC-32 table, its own layout constants, read
// from PKWARE APPNOTE 6.3.x. It parses end of central directory, then central directory, then every
// local header, and throws on the first inconsistency, so an archive it accepts is structurally
// sound. Erasable TypeScript only (it is also imported by a node --test script).

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;

const TABLE: number[] = [];
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  TABLE.push(c >>> 0);
}

export function referenceCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ReadEntry {
  name: string;
  method: number;
  flags: number;
  versionNeeded: number;
  versionMade: number;
  modTime: number;
  modDate: number;
  crc: number;
  compressedSize: number;
  size: number;
  localOffset: number;
  externalAttributes: number;
  internalAttributes: number;
  extraLength: number;
  commentLength: number;
  localExtraLength: number;
  data: Uint8Array;
}

export interface ReadArchive {
  entries: ReadEntry[];
  centralOffset: number;
  centralSize: number;
  commentLength: number;
}

export function readStoredZip(bytes: Uint8Array): ReadArchive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fail = (reason: string): never => {
    throw new Error(`zip-reader: ${reason}`);
  };
  if (bytes.byteLength < 22) {
    fail("shorter than an end of central directory record");
  }
  const endOffset = bytes.byteLength - 22;
  if (view.getUint32(endOffset, true) !== END_SIGNATURE) {
    fail("no end of central directory record at the last 22 bytes");
  }
  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const total = view.getUint16(endOffset + 10, true);
  const centralSize = view.getUint32(endOffset + 12, true);
  const centralOffset = view.getUint32(endOffset + 16, true);
  const commentLength = view.getUint16(endOffset + 20, true);
  if (diskNumber !== 0 || centralDisk !== 0) {
    fail("multi-disk archive");
  }
  if (entriesOnDisk !== total) {
    fail("entry counts disagree");
  }
  if (centralOffset + centralSize !== endOffset) {
    fail("central directory does not end where the end record starts");
  }
  const decoder = new TextDecoder("ascii", { fatal: true, ignoreBOM: false });
  const entries: ReadEntry[] = [];
  let cursor = centralOffset;
  for (let index = 0; index < total; index += 1) {
    if (view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
      fail(`bad central header signature at entry ${index}`);
    }
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const entryCommentLength = view.getUint16(cursor + 32, true);
    const entry = {
      versionMade: view.getUint16(cursor + 4, true),
      versionNeeded: view.getUint16(cursor + 6, true),
      flags: view.getUint16(cursor + 8, true),
      method: view.getUint16(cursor + 10, true),
      modTime: view.getUint16(cursor + 12, true),
      modDate: view.getUint16(cursor + 14, true),
      crc: view.getUint32(cursor + 16, true),
      compressedSize: view.getUint32(cursor + 20, true),
      size: view.getUint32(cursor + 24, true),
      extraLength,
      commentLength: entryCommentLength,
      internalAttributes: view.getUint16(cursor + 36, true),
      externalAttributes: view.getUint32(cursor + 38, true),
      localOffset: view.getUint32(cursor + 42, true),
      name: decoder.decode(
        bytes.subarray(cursor + 46, cursor + 46 + nameLength),
      ),
    };
    cursor += 46 + nameLength + extraLength + entryCommentLength;

    const local = entry.localOffset;
    if (view.getUint32(local, true) !== LOCAL_SIGNATURE) {
      fail(`bad local header signature for ${entry.name}`);
    }
    const localNameLength = view.getUint16(local + 26, true);
    const localExtraLength = view.getUint16(local + 28, true);
    const localName = decoder.decode(
      bytes.subarray(local + 30, local + 30 + localNameLength),
    );
    if (localName !== entry.name) {
      fail(`local name ${localName} differs from central name ${entry.name}`);
    }
    if (
      view.getUint16(local + 4, true) !== entry.versionNeeded ||
      view.getUint16(local + 6, true) !== entry.flags ||
      view.getUint16(local + 8, true) !== entry.method ||
      view.getUint16(local + 10, true) !== entry.modTime ||
      view.getUint16(local + 12, true) !== entry.modDate
    ) {
      fail(`local version, flags, method or time differ for ${entry.name}`);
    }
    if (
      view.getUint32(local + 14, true) !== entry.crc ||
      view.getUint32(local + 18, true) !== entry.compressedSize ||
      view.getUint32(local + 22, true) !== entry.size
    ) {
      fail(`local crc or sizes differ from central for ${entry.name}`);
    }
    if (entry.method !== 0 || entry.compressedSize !== entry.size) {
      fail(`${entry.name} is not stored`);
    }
    const dataStart = local + 30 + localNameLength + localExtraLength;
    const data = bytes.subarray(dataStart, dataStart + entry.size);
    if (data.byteLength !== entry.size) {
      fail(`data of ${entry.name} runs past the end`);
    }
    if (referenceCrc32(data) !== entry.crc) {
      fail(`crc of ${entry.name} does not match its data`);
    }
    entries.push({ ...entry, localExtraLength, data });
  }
  if (cursor !== endOffset) {
    fail("bytes between the last central header and the end record");
  }
  // Local records are contiguous from offset 0 and end where the central directory starts.
  let expected = 0;
  for (const entry of entries) {
    if (entry.localOffset !== expected) {
      fail(`local header of ${entry.name} is not at ${expected}`);
    }
    expected += 30 + entry.name.length + entry.localExtraLength + entry.size;
  }
  if (expected !== centralOffset) {
    fail("local records do not end at the central directory");
  }
  return { entries, centralOffset, centralSize, commentLength };
}
