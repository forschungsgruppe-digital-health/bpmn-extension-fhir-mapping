// Opening a BPMN file without losing the open diagram when that fails.

import { getLabel, isLabelExternal } from 'bpmn-js/lib/util/LabelUtil';
import { isAny } from 'bpmn-js/lib/util/ModelUtil';

/**
 * Whether the layout gives the name of an element a place without a size (an
 * empty `dc:Bounds`). bpmn-js then searches for a line break without end, which
 * freezes the page. It ignores a label of an element that has its name inside.
 *
 * @param {object} drawn - The `bpmndi:BPMNShape` or `bpmndi:BPMNEdge`.
 * @returns {boolean} `true` when bpmn-js cannot draw the name.
 */
function hasNameWithoutSize({ bpmnElement, bounds, label }) {
  if (!bpmnElement || !getLabel({ businessObject: bpmnElement })) return false;
  const place = isLabelExternal(bpmnElement) ? label?.bounds : bounds;
  return Boolean(place) && !(Number.isFinite(place.width) && Number.isFinite(place.height));
}

/**
 * Why bpmn-js cannot draw a file, if that is so. It draws the first
 * `bpmndi:BPMNDiagram`, and needs its plane and a process or collaboration.
 * What it can correct or leave out is no reason: the import warnings say it.
 *
 * @param {object} moddle - The service `moddle` of the modeler.
 * @param {string} xml - Content of the file.
 * @returns {Promise<string | undefined>} The reason; nothing when the file can
 *   be drawn, or when it cannot be read at all: `importXML()` reports that.
 */
async function findLayoutProblem(moddle, xml) {
  let definitions;
  try {
    ({ rootElement: definitions } = await moddle.fromXML(xml, 'bpmn:Definitions'));
  } catch {
    return undefined;
  }
  const { diagrams = [], rootElements = [] } = definitions;
  const plane = diagrams[0]?.plane;
  if (!plane) return 'the file has no diagram layout (bpmndi:BPMNDiagram)';
  // For a plane that names no element, bpmn-js takes the first one of these.
  if (!plane.bpmnElement && !rootElements.some(element => isAny(element, [ 'bpmn:Process', 'bpmn:Collaboration' ]))) {
    return 'the file has no process or collaboration';
  }
  const broken = diagrams.flatMap(diagram => diagram.plane?.planeElement || []).find(hasNameWithoutSize);
  if (broken) return `the diagram layout of the file has no size for the name of ${broken.bpmnElement.id}`;
  return undefined;
}

/**
 * Import a BPMN file. When it cannot be shown, the open diagram stays.
 *
 * `importXML()` leaves the open diagram alone when the XML is broken, but it
 * removes it before it draws the new one. So a file without a usable layout is
 * refused first; that keeps the undo steps as well. When the drawing itself
 * fails, the open diagram is imported again as it was, without its undo steps.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler.
 * @param {string} xml - Content of the file.
 * @returns {Promise<{ warnings: Array<{ message: string }> }>} The import warnings.
 * @throws {Error} When the file cannot be shown; the message says why.
 */
export async function importOrKeepDiagram(modeler, xml) {
  const canvas = modeler.get('canvas');
  const selection = modeler.get('selection');
  // What bpmn-js does when an import fails. The findings list shows the error.
  const report = error => modeler.get('eventBus').fire('import.done', { error, warnings: error.warnings || [] });

  const problem = await findLayoutProblem(modeler.get('moddle'), xml);
  const definitions = modeler.getDefinitions();
  const { xml: open } = definitions ? await modeler.saveXML().catch(() => ({})) : {};
  const viewbox = canvas.viewbox();
  const selected = [ ...selection.get() ];
  try {
    if (!problem) return await modeler.importXML(xml);
    const refused = new Error(problem);
    report(refused);
    throw refused;
  } catch (error) {
    if (open && modeler.getDefinitions() !== definitions) {
      await modeler.importXML(open);
      canvas.viewbox(viewbox);
      report(error);
    } else if (selected.length) {
      // The properties panel turned to the process, as after every import.
      selection.select(null);
      selection.select(selected);
    }
    throw error;
  }
}
