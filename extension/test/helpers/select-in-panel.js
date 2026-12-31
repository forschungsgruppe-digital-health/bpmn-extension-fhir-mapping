/**
 * Selects a diagram element once the properties panel follows the selection.
 *
 * bpmn-js-properties-panel before 5.65.4 listens for the selection only some
 * milliseconds after the import: the panel misses an element that a test
 * selects before, and goes on showing the process. A user is never that fast.
 * The panel reports every element it takes over with
 * `propertiesPanel.updated`, so this selects again until it has.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler
 * @param {string} id - Id of the diagram element.
 */
export async function selectInPanel(modeler, id) {
  const element = modeler.get('elementRegistry').get(id);
  const eventBus = modeler.get('eventBus');
  let shown;
  const note = (event) => { shown = event.element; };
  eventBus.on('propertiesPanel.updated', note);
  try {
    for (const end = Date.now() + 5_000; ;) {
      modeler.get('selection').select(element);
      if (shown === element) return;
      if (Date.now() > end) throw new Error(`the properties panel does not follow the selection of ${id}`);
      await new Promise(resolve => { setTimeout(resolve, 10); });
    }
  } finally {
    eventBus.off('propertiesPanel.updated', note);
  }
}
