/**
 * Integrity of a downloaded package archive: the checksum a registry states
 * for a package version, and reading an archive only when its bytes match it.
 *
 * A checksum belongs to the registry it comes from. The registries serve
 * different files for the same package version, so a checksum is compared
 * only with the archive of the registry that states it.
 *
 * @module fhir/integrity
 */

import { isTimeout } from './abort.js';
import { FhirPackageError } from './FhirPackageError.js';
import { toByteStream } from './tar.js';

/**
 * A checksum as a registry states it.
 *
 * @typedef {object} PublishedChecksum
 * @property {string} algorithm - Name of the hash for `crypto.subtle.digest`, for example `SHA-512`.
 * @property {string} label - The name as registries write it, for example `sha512`.
 * @property {Uint8Array} digest - The expected hash.
 */

/** Hashes of a subresource-integrity value, strongest first, with their length in bytes. */
const INTEGRITY_HASHES = [
  { label: 'sha512', algorithm: 'SHA-512', length: 64 },
  { label: 'sha384', algorithm: 'SHA-384', length: 48 },
  { label: 'sha256', algorithm: 'SHA-256', length: 32 },
  { label: 'sha1', algorithm: 'SHA-1', length: 20 }
];

function fromBase64(text) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return undefined;
  try {
    return Uint8Array.from(atob(text), character => character.charCodeAt(0));
  } catch {
    return undefined;
  }
}

function fromHex(text) {
  const bytes = new Uint8Array(text.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(text.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/** Whether this runtime can hash: `crypto.subtle` exists in secure contexts only. */
export function canVerifyChecksum() {
  return typeof globalThis.crypto?.subtle?.digest === 'function';
}

/**
 * The checksum in the `dist` object of an npm-style version entry: the
 * strongest hash of `integrity` (`sha512-…`, as `packages2.fhir.org` states
 * it), otherwise `shasum` (SHA-1 in hexadecimal, as every registry states it).
 * A value that is not a hash of the expected length counts as not stated.
 *
 * @param {unknown} dist - `versions[version].dist` of a registry's listing.
 * @returns {PublishedChecksum | undefined} The checksum, or `undefined` when the registry states none.
 */
export function getPublishedChecksum(dist) {
  const { integrity, shasum } = /** @type {any} */ (dist) || {};
  if (typeof integrity === 'string') {
    const stated = new Map();
    for (const token of integrity.trim().split(/\s+/)) {
      const [, label, value] = /^([a-z0-9]+)-([^?]+)/.exec(token) || [];
      if (label && !stated.has(label)) stated.set(label, value);
    }
    for (const { label, algorithm, length } of INTEGRITY_HASHES) {
      const digest = stated.has(label) ? fromBase64(stated.get(label)) : undefined;
      if (digest?.length === length) return { algorithm, label, digest };
    }
  }
  if (typeof shasum === 'string' && /^[0-9a-fA-F]{40}$/.test(shasum)) {
    return { algorithm: 'SHA-1', label: 'sha1', digest: fromHex(shasum) };
  }
  return undefined;
}

function fail(kind, message, cause) {
  return new FhirPackageError(message, { kind, cause });
}

/**
 * Read an archive completely and compare it with a checksum, before anything
 * of it is unpacked. The archive is held in memory for that, up to `maxBytes`.
 *
 * @param {import('./tar.js').ArchiveSource} source - The archive as downloaded.
 * @param {PublishedChecksum} expected - The checksum the registry states.
 * @param {object} [options] - Options.
 * @param {number} [options.maxBytes] - Maximum number of archive bytes to read; `0` for no limit.
 * @param {AbortSignal} [options.signal] - Cancels reading.
 * @returns {Promise<ReadableStream<Uint8Array>>} The verified archive, in the chunks it arrived in.
 * @throws {FhirPackageError} `integrity` when the bytes do not match; `too-large`, `aborted`, `timeout` or `network`.
 */
export async function readVerifiedArchive(source, expected, { maxBytes = 0, signal } = {}) {
  const reader = toByteStream(source).getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let received = 0;
  /** @type {unknown} */
  let stopped;
  const onAbort = () => {
    stopped ||= isTimeout(signal?.reason)
      ? fail('timeout', 'Reading the FHIR package timed out.', signal?.reason)
      : fail('aborted', 'Reading the FHIR package was cancelled.', signal?.reason);
    reader.cancel(stopped).catch(() => {});
  };
  if (signal?.aborted) onAbort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      if (stopped) throw stopped;
      const { done, value } = await reader.read();
      if (stopped) throw stopped;
      if (done) break;
      received += value.length;
      if (maxBytes > 0 && received > maxBytes) {
        stopped = fail('too-large', `The FHIR package archive exceeds the limit of ${maxBytes} bytes.`);
        throw stopped;
      }
      chunks.push(value);
    }
  } catch (error) {
    reader.cancel(error).catch(() => {});
    throw stopped || fail('network', 'The FHIR package archive could not be read.', error);
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const actual = new Uint8Array(await globalThis.crypto.subtle.digest(expected.algorithm, bytes));
  if (actual.length !== expected.digest.length || actual.some((byte, index) => byte !== expected.digest[index])) {
    throw fail('integrity', `The downloaded archive (${received} bytes) does not match the ${expected.label} checksum the registry states for it.`);
  }

  let next = 0;
  return new ReadableStream({
    pull(controller) {
      if (next < chunks.length) controller.enqueue(chunks[next]);
      next += 1;
      if (next >= chunks.length) controller.close();
    }
  });
}
