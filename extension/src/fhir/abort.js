/**
 * Waiting for a promise no longer than a caller does.
 *
 * @module fhir/abort
 */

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
 * Whether a signal was aborted by `AbortSignal.timeout()`.
 *
 * @param {unknown} reason - Abort reason.
 * @returns {boolean} `true` for a timeout, `false` for a cancellation.
 */
export function isTimeout(reason) {
  return /** @type {any} */ (reason)?.name === 'TimeoutError';
}
