/**
 * Work that ends when an `AbortSignal` says so: waiting no longer than a
 * caller does, and the error for it.
 *
 * @module fhir/abort
 */

import { FhirPackageError } from './FhirPackageError.js';

/**
 * Settle with `promise`, or reject as soon as `signal` aborts. The promise
 * itself goes on; a late rejection is not reported as unhandled.
 *
 * @template T
 * @param {Promise<T>} promise - What to wait for.
 * @param {AbortSignal | undefined} signal - Ends the waiting.
 * @param {(reason: unknown) => Error} createError - Makes the error for the abort reason.
 * @returns {Promise<T>} The result of `promise`.
 */
export function untilAborted(promise, signal, createError) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(createError(signal.reason));
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * The error for work that a signal ended. This is the one place that tells a
 * timeout (`kind: 'timeout'`) from a cancellation (`kind: 'aborted'`).
 *
 * @param {string} subject - What ended, as the start of a sentence: `The FHIR package request`.
 * @param {unknown} reason - Why it ended: the reason of the signal, or what the aborted call was rejected with.
 * @param {{ packageName?: string, packageVersion?: string, url?: string }} [details] - What the error relates to.
 * @returns {FhirPackageError} The error, with `reason` as its cause.
 */
export function createAbortError(subject, reason, details) {
  const timedOut = isTimeout(reason);
  return new FhirPackageError(`${subject} ${timedOut ? 'timed out' : 'was cancelled'}.`, {
    kind: timedOut ? 'timeout' : 'aborted', ...details, cause: reason
  });
}

/**
 * Whether a signal was aborted by `AbortSignal.timeout()`.
 *
 * @param {unknown} reason - Abort reason.
 * @returns {boolean} `true` for a timeout, `false` for a cancellation.
 */
export function isTimeout(reason) {
  return /** @type {any} */ (reason)?.name === 'TimeoutError';
}
