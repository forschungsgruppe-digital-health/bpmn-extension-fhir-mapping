/**
 * Sharing the thread while a long piece of work runs: in a browser, the
 * thread that scans a package is the one that draws the editor.
 *
 * @module fhir/pace
 */

/**
 * How long work may go on before the thread is given back, in milliseconds.
 * A browser counts a task of more than 50 ms as a long one; a slice of this
 * length leaves room for one more step of the work, which is not interrupted.
 */
export const WORK_SLICE_MS = 16;

/**
 * End the current task and go on in a new one, behind the tasks that wait
 * already: timers of the page get their turn, too. `scheduler.yield()` would
 * continue before them.
 */
function nextTask() {
  return new Promise(resolve => {
    // A task of the scheduler is not slowed down as nested timers are (4 ms
    // each in a browser); where there is no scheduler, a timer has to do.
    const scheduler = /** @type {any} */ (globalThis).scheduler;
    if (typeof scheduler?.postTask === 'function') scheduler.postTask(resolve).catch(resolve);
    else setTimeout(resolve, 0);
  });
}

/**
 * Make a function to call between the steps of a long piece of work. It ends
 * the current task once the work has gone on for a slice, so that input and
 * drawing get their turn; before that it returns at once.
 *
 * Work that waits for the network gives the thread back with every chunk that
 * arrives. Work on data that is already in memory never waits, and without
 * this it would be one task from the first byte to the last.
 *
 * @param {number} [slice] - Length of a slice in milliseconds.
 * @returns {() => Promise<void> | undefined} Call and await it between two steps.
 */
export function createPacer(slice = WORK_SLICE_MS) {
  let started = performance.now();
  return () => {
    if (performance.now() - started < slice) return undefined;
    return nextTask().then(() => {
      started = performance.now();
    });
  };
}
