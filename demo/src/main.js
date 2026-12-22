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

// The extension under test, wired the way a consumer wires it: the moddle
// descriptor makes bpmn-js read and write `fm:` data, and
// `createFhirMappingModule()` adds the "FHIR mapping" properties-panel group,
// the `FM` badges and the generated comments. The catalog is a small in-memory
// stand-in until the package-backed FHIR catalog lands.
import fhirMappingModdle from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle';
import { createFhirMappingModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
import { demoCatalog } from './demo-catalog.js';
import diagramXML from '../../examples/valid/lab-order.bpmn?raw';

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    createFhirMappingModule({
      catalog: demoCatalog,
      config: { kinds: [ 'resource', 'profile', 'extension' ] }
    })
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
