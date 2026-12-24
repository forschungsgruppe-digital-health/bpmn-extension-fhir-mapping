/**
 * Dependency-free reader for gzip-compressed tar archives (`.tgz`), built on
 * the web `DecompressionStream`. It runs in browsers and in Node.js 22 and
 * never writes to disk: entries are offered to a callback as byte arrays.
 *
 * @module fhir/tar
 */

import { FhirPackageError } from './FhirPackageError.js';
import { createPacer } from './pace.js';

const BLOCK = 512;
const MAX_META_BYTES = 1024 * 1024;
const decoder = new TextDecoder();

/**
 * @typedef {ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | Blob | Response} ArchiveSource
 */

/**
 * @typedef {object} TarReadOptions
 * @property {(name: string, size: number) => boolean} accept - Decides whether a file is read; other files are skipped without buffering.
 * @property {(name: string, bytes: Uint8Array) => void} onFile - Receives each accepted file.
 * @property {number} [maxBytes] - Maximum number of archive bytes (compressed) to read.
 * @property {number} [maxUnpackedBytes] - Maximum total size of the files in the archive.
 * @property {number} [maxFileBytes] - Maximum size of one accepted file.
 * @property {AbortSignal} [signal] - Cancels reading.
 */

function fail(kind, message, cause) {
  return new FhirPackageError(message, { kind, cause });
}

/**
 * The bytes of an archive source as a stream.
 *
 * @param {ArchiveSource} source - The archive.
 * @returns {ReadableStream<Uint8Array>} Its bytes.
 */
export function toByteStream(source) {
  if (source && typeof (/** @type {any} */ (source).getReader) === 'function') {
    return /** @type {ReadableStream<Uint8Array>} */ (source);
  }
  const body = /** @type {any} */ (source)?.body;
  if (body && typeof body.getReader === 'function') return body;
  if (source && typeof (/** @type {any} */ (source).stream) === 'function') {
    return /** @type {Blob} */ (source).stream();
  }
  let bytes;
  if (source instanceof Uint8Array) bytes = source;
  else if (source instanceof ArrayBuffer) bytes = new Uint8Array(source);
  else if (ArrayBuffer.isView(source)) bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  else throw fail('argument', 'A FHIR package archive must be a stream, a Response, a Blob or a byte array.');
  return new ReadableStream({
    start(controller) {
      if (bytes.length) controller.enqueue(bytes);
      controller.close();
    }
  });
}

/** The most archive bytes handed to the decompression at once. */
const PIECE_BYTES = 64 * 1024;

function concat(a, b) {
  const joined = new Uint8Array(a.length + b.length);
  joined.set(a, 0);
  joined.set(b, a.length);
  return joined;
}

/**
 * Open the archive: enforce the download size guard, detect gzip by its magic
 * bytes (a server may already have decoded `Content-Encoding: gzip`) and
 * return a reader of tar bytes.
 */
async function openArchive(source, { maxBytes, signal }) {
  const raw = toByteStream(source).getReader();
  const state = { /** @type {unknown} */ error: undefined };
  let received = 0;

  const guard = value => {
    received += value.length;
    if (maxBytes > 0 && received > maxBytes) {
      state.error = fail('too-large', `The FHIR package archive exceeds the limit of ${maxBytes} bytes.`);
      throw state.error;
    }
  };

  const onAbort = () => {
    state.error ||= signal?.reason?.name === 'TimeoutError'
      ? fail('timeout', 'Reading the FHIR package timed out.', signal.reason)
      : fail('aborted', 'Reading the FHIR package was cancelled.', signal?.reason);
    raw.cancel(state.error).catch(() => {});
  };
  if (signal?.aborted) onAbort();
  signal?.addEventListener('abort', onAbort, { once: true });

  let head = new Uint8Array(0);
  try {
    while (head.length < 2) {
      if (state.error) throw state.error;
      const { done, value } = await raw.read();
      if (done) break;
      guard(value);
      head = head.length ? concat(head, value) : value;
    }
  } catch (error) {
    signal?.removeEventListener('abort', onAbort);
    raw.cancel(error).catch(() => {});
    throw state.error || fail('network', 'The FHIR package archive could not be read.', error);
  }
  if (state.error) {
    signal?.removeEventListener('abort', onAbort);
    throw state.error;
  }

  const gzip = head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b;
  // What was read and not passed on yet. It is passed on in pieces: an archive
  // that is in memory arrives as one chunk, and a decompression stream
  // inflates a chunk in one go, all of it in one task and all of it in memory.
  let pending = head;
  const guarded = new ReadableStream({
    async pull(controller) {
      try {
        if (state.error) throw state.error;
        while (!pending.length) {
          const { done, value } = await raw.read();
          if (state.error) throw state.error;
          if (done) return controller.close();
          guard(value);
          pending = value;
        }
        controller.enqueue(pending.subarray(0, PIECE_BYTES));
        pending = pending.subarray(PIECE_BYTES);
      } catch (error) {
        state.error ||= fail('network', 'The FHIR package archive could not be read.', error);
        raw.cancel(state.error).catch(() => {});
        controller.error(state.error);
      }
    },
    cancel(reason) {
      return raw.cancel(reason);
    }
  });

  let stream = guarded;
  if (gzip) {
    if (typeof DecompressionStream !== 'function') {
      signal?.removeEventListener('abort', onAbort);
      raw.cancel().catch(() => {});
      throw fail('unsupported', 'This runtime has no DecompressionStream; FHIR packages cannot be unpacked.');
    }
    stream = guarded.pipeThrough(new DecompressionStream('gzip'));
  }
  return {
    reader: stream.getReader(),
    state,
    release: () => signal?.removeEventListener('abort', onAbort)
  };
}

/** Sequential reader over the chunks of a byte stream. */
class ByteReader {
  constructor(reader, state) {
    this.reader = reader;
    this.state = state;
    this.chunk = new Uint8Array(0);
    this.offset = 0;
  }

  async fill() {
    let result;
    try {
      result = await this.reader.read();
    } catch (error) {
      throw this.state.error || fail('format', 'The FHIR package archive is not valid gzip data.', error);
    }
    if (this.state.error) throw this.state.error;
    if (result.done) return false;
    this.chunk = result.value;
    this.offset = 0;
    return true;
  }

  /** Read exactly `length` bytes; `null` at a clean end of the stream. */
  async read(length) {
    if (this.chunk.length - this.offset >= length) {
      const view = this.chunk.subarray(this.offset, this.offset + length);
      this.offset += length;
      return view;
    }
    const out = new Uint8Array(length);
    let filled = 0;
    while (filled < length) {
      if (this.offset >= this.chunk.length && !(await this.fill())) {
        if (filled === 0) return null;
        throw fail('format', 'The FHIR package archive is truncated.');
      }
      const take = Math.min(length - filled, this.chunk.length - this.offset);
      out.set(this.chunk.subarray(this.offset, this.offset + take), filled);
      this.offset += take;
      filled += take;
    }
    return out;
  }

  async skip(length) {
    let left = length;
    while (left > 0) {
      if (this.offset >= this.chunk.length && !(await this.fill())) {
        throw fail('format', 'The FHIR package archive is truncated.');
      }
      const take = Math.min(left, this.chunk.length - this.offset);
      this.offset += take;
      left -= take;
    }
  }
}

function text(block, start, length) {
  let end = start;
  while (end < start + length && block[end] !== 0) end += 1;
  return decoder.decode(block.subarray(start, end));
}

function parseSize(block) {
  if (block[124] & 0x80) { // GNU base-256 encoding for large files
    let value = 0;
    for (let index = 125; index < 136; index += 1) value = value * 256 + block[index];
    return value;
  }
  const value = parseInt(text(block, 124, 12).trim() || '0', 8);
  return Number.isFinite(value) && value >= 0 ? value : NaN;
}

function hasValidChecksum(block) {
  const stored = parseInt(text(block, 148, 8).trim(), 8);
  if (!Number.isFinite(stored)) return false;
  let sum = 0;
  for (let index = 0; index < BLOCK; index += 1) {
    sum += index >= 148 && index < 156 ? 32 : block[index];
  }
  return sum === stored;
}

function parsePax(bytes) {
  const record = {};
  let position = 0;
  while (position < bytes.length) {
    let space = position;
    while (space < bytes.length && bytes[space] !== 32) space += 1;
    const length = parseInt(decoder.decode(bytes.subarray(position, space)), 10);
    if (!Number.isFinite(length) || length <= 0) break;
    const line = decoder.decode(bytes.subarray(space + 1, position + length - 1));
    const equals = line.indexOf('=');
    if (equals > 0) record[line.slice(0, equals)] = line.slice(equals + 1);
    position += length;
  }
  return record;
}

/**
 * Read a tar archive, gzip-compressed or not, and hand the accepted files to
 * `onFile`. Understands ustar prefixes, pax extended headers and GNU long
 * names. Nothing is written anywhere and no entry is interpreted as a path on
 * disk.
 *
 * @param {ArchiveSource} source - The archive.
 * @param {TarReadOptions} options - Callbacks and size guards.
 * @returns {Promise<{ files: number, unpackedBytes: number }>} Number of entries seen and their total size.
 * @throws {FhirPackageError} `format`, `too-large`, `aborted`, `unsupported` or `network`.
 */
export async function readTarArchive(source, options) {
  const {
    accept,
    onFile,
    maxBytes = 0,
    maxUnpackedBytes = 0,
    maxFileBytes = 0,
    signal
  } = options;
  const { reader, state, release } = await openArchive(source, { maxBytes, signal });
  const bytes = new ByteReader(reader, state);
  // An archive that is in memory is read without ever waiting; the thread is
  // given back between two entries, so that reading it is not one long task.
  const pace = createPacer();
  let files = 0;
  let unpackedBytes = 0;
  // Metadata entries count towards the size guard, not towards the result.
  let metadataBytes = 0;
  let pendingName;
  let pendingSize;

  try {
    for (;;) {
      await pace();
      if (state.error) throw state.error;
      const header = await bytes.read(BLOCK);
      if (!header) {
        if (files === 0) throw fail('format', 'The FHIR package archive is empty.');
        break;
      }
      if (header.every(byte => byte === 0)) break; // end-of-archive marker
      if (!hasValidChecksum(header)) {
        throw fail('format', 'The FHIR package archive is not a tar archive.');
      }

      let size = parseSize(header);
      if (Number.isNaN(size)) throw fail('format', 'The FHIR package archive has a damaged entry header.');
      const type = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
      const padded = Math.ceil(size / BLOCK) * BLOCK;

      if (type === 'x' || type === 'L' || type === 'g') {
        if (size > MAX_META_BYTES) throw fail('format', 'The FHIR package archive has an oversized metadata entry.');
        metadataBytes += padded;
        if (maxUnpackedBytes > 0 && unpackedBytes + metadataBytes > maxUnpackedBytes) {
          throw fail('too-large', `The unpacked FHIR package exceeds the limit of ${maxUnpackedBytes} bytes.`);
        }
        const data = await bytes.read(padded);
        if (!data) throw fail('format', 'The FHIR package archive is truncated.');
        if (type === 'x') {
          const pax = parsePax(data.subarray(0, size));
          if (pax.path) pendingName = pax.path;
          if (pax.size !== undefined) {
            // only a plain decimal number; a negative size would lower the unpacked total
            const paxSize = /^\d+$/.test(pax.size) ? Number(pax.size) : NaN;
            if (!Number.isSafeInteger(paxSize)) {
              throw fail('format', 'The FHIR package archive has a damaged entry header.');
            }
            pendingSize = paxSize;
          }
        } else if (type === 'L') {
          pendingName = text(data, 0, size);
        }
        continue;
      }

      let name = text(header, 0, 100);
      if (text(header, 257, 5) === 'ustar') {
        const prefix = text(header, 345, 155);
        if (prefix) name = `${prefix}/${name}`;
      }
      if (pendingName !== undefined) name = pendingName;
      if (pendingSize !== undefined) size = pendingSize;
      pendingName = undefined;
      pendingSize = undefined;
      name = name.replace(/^(?:\.\/)+/, '');

      const paddedSize = Math.ceil(size / BLOCK) * BLOCK;
      files += 1;
      unpackedBytes += size;
      if (maxUnpackedBytes > 0 && unpackedBytes + metadataBytes > maxUnpackedBytes) {
        throw fail('too-large', `The unpacked FHIR package exceeds the limit of ${maxUnpackedBytes} bytes.`);
      }

      if ((type === '0' || type === '7') && accept(name, size)) {
        if (maxFileBytes > 0 && size > maxFileBytes) {
          throw fail('too-large', `The file "${name}" in the FHIR package exceeds the limit of ${maxFileBytes} bytes.`);
        }
        const data = await bytes.read(paddedSize);
        if (!data && size > 0) throw fail('format', 'The FHIR package archive is truncated.');
        onFile(name, data ? data.subarray(0, size) : new Uint8Array(0));
      } else {
        await bytes.skip(paddedSize);
      }
    }
    return { files, unpackedBytes };
  } finally {
    release();
    reader.cancel().catch(() => {});
  }
}
