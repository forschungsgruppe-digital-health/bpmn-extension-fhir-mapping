// A trial of bpm-plus-diagnostics: findings as markers in the diagram, as
// messages in the properties panel and as a list below the canvas. The
// extension does not know this package and does not need it.

import CanvasModule from '@forschungsgruppe-digital-health/bpm-plus-diagnostics/canvas';
import FindingsListModule from '@forschungsgruppe-digital-health/bpm-plus-diagnostics/findings-list';
import ImportModule from '@forschungsgruppe-digital-health/bpm-plus-diagnostics/import';
import PanelAdapterModule from '@forschungsgruppe-digital-health/bpm-plus-diagnostics/properties-panel';

import '@forschungsgruppe-digital-health/bpm-plus-diagnostics/canvas/canvas.css';
import '@forschungsgruppe-digital-health/bpm-plus-diagnostics/findings-list/findings-list.css';
import '@forschungsgruppe-digital-health/bpm-plus-diagnostics/properties-panel/properties-panel.css';

export const diagnosticsModules = [
  CanvasModule,
  FindingsListModule,
  ImportModule,
  PanelAdapterModule
];

/**
 * The option `bpmPlusDiagnostics` of the modeler. The displays keep their
 * defaults: markers, panel and list are on. The marker sits on the top right
 * corner of a shape and the FM badge on the top left one.
 */
export const DIAGNOSTICS_CONFIG = Object.freeze({
  // The list is empty until something is exported: the canvas gets the space.
  findingsList: { collapsible: true, collapsed: true }
});

/**
 * Show the findings list in `container`. The stylesheet of the page gives the
 * container its height, a lower one while the list is collapsed.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler with the modules of this file.
 * @param {HTMLElement} container - Element below the canvas.
 * @returns {{ expand: () => void }} Opens the list; it never opens by itself.
 */
export function mountFindingsList(modeler, container) {
  const applyHeight = ({ collapsed }) => {
    container.classList.toggle('findings--collapsed', collapsed);
  };
  // The list scrolls inside the canvas only. On a narrow screen the page scrolls as well.
  const showCanvas = (finding, { selected }) => {
    if (selected) modeler.get('canvas').getContainer().scrollIntoView({ block: 'nearest' });
  };
  const list = modeler.get('bpmPlusDiagnosticsFindingsList')
    .mount(container, { onToggle: applyHeight, onActivate: showCanvas });
  applyHeight({ collapsed: list.isCollapsed() });

  return {
    expand() {
      list.setCollapsed(false);
    }
  };
}
