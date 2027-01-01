// Whether the open diagram has changes that no saved file has.

const QUESTION = 'The open diagram has changes that are not saved. Open another diagram and lose them?';

/**
 * Remember changes of the diagram until it is saved or another one is opened.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler.
 * @param {(question: string) => boolean} [ask] - Asks the user; `true` gives the changes up.
 * @returns {{ exist: () => boolean, mayReplace: () => boolean, reset: () => void }} `mayReplace`
 *   asks only when there are changes. Call `reset` after opening and after saving.
 */
export function trackUnsavedChanges(modeler, ask = question => window.confirm(question)) {
  let changed = false;

  // The undo history does not tell it: it is empty after a failed import that
  // put the open diagram back. The braces matter: a listener that returns a
  // value stops the event.
  modeler.get('eventBus').on('commandStack.changed', () => { changed = true; });

  return {
    exist: () => changed,
    mayReplace: () => !changed || ask(QUESTION),
    reset() { changed = false; }
  };
}
