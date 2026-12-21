import './style.css';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';

import BpmnModeler from 'bpmn-js/lib/Modeler';
import {
  BpmnPropertiesPanelModule,
  BpmnPropertiesProviderModule
} from 'bpmn-js-properties-panel';

// The extension under test, wired the way a consumer wires it. For now only the
// moddle descriptor carries behaviour in the modeler: `fm:` data in a diagram is
// parsed into typed objects and written back unchanged. The properties-panel
// and diagram modules are placeholders until those features land.
import fhirMappingModdle from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle';
import FhirMappingPropertiesPanelModule from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';
import FhirMappingDiagramModule from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
import diagramXML from '../../examples/valid/lab-order.bpmn?raw';

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    FhirMappingPropertiesPanelModule,
    FhirMappingDiagramModule
  ],
  moddleExtensions: {
    fm: fhirMappingModdle
  }
});

async function openDiagram(xml) {
  try {
    await modeler.importXML(xml);
    modeler.get('canvas').zoom('fit-viewport');
  } catch (err) {
    console.error('failed to import diagram', err);
  }
}

document.querySelector('#load-example').addEventListener('click', () => {
  openDiagram(diagramXML);
});

document.querySelector('#download').addEventListener('click', async () => {
  try {
    const { xml } = await modeler.saveXML({ format: true });
    const blob = new Blob([xml], { type: 'application/xml' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'diagram.bpmn';
    link.click();
    URL.revokeObjectURL(link.href);
  } catch (err) {
    console.error('failed to export diagram', err);
  }
});

openDiagram(diagramXML);
