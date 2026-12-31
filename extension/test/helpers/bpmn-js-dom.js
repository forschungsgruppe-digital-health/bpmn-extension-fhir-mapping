import { afterAll } from 'vitest';

// jsdom implements neither CSS.escape nor SVG layout, both used by diagram-js.
// Import this module before creating a bpmn-js modeler in a jsdom test.

globalThis.CSS ??= { escape: (value) => String(value) };
// The properties panel works without this one, but older releases read the name
// without a check whether it is defined.
globalThis.IntersectionObserver ??= undefined;
// Nothing has a size in jsdom, so there is nothing to report.
globalThis.ResizeObserver ??= class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
SVGElement.prototype.getBBox ??= function() {
  return {
    x: 0,
    y: 0,
    width: Array.from(this.textContent || '').length * 6.2,
    height: 14
  };
};
SVGElement.prototype.getComputedTextLength ??= function() {
  return Array.from(this.textContent || '').length * 6.2;
};
// diagram-js measures text with a 2D canvas context, which jsdom lacks.
HTMLCanvasElement.prototype.getContext = () => ({
  font: '',
  measureText: (text) => ({
    width: Array.from(text).length * 6.2,
    fontBoundingBoxAscent: 11,
    fontBoundingBoxDescent: 3
  })
});
SVGSVGElement.prototype.createSVGMatrix ??= () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
SVGSVGElement.prototype.createSVGTransform ??= () => ({
  setMatrix() {}, setTranslate() {}, setScale() {}, setRotate() {},
  matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
});
globalThis.SVGMatrix ??= class SVGMatrix {};
if (!('transform' in SVGElement.prototype)) {
  Object.defineProperty(SVGElement.prototype, 'transform', {
    get() {
      return { baseVal: { consolidate: () => null, numberOfItems: 0, appendItem() {}, clear() {} } };
    }
  });
}

// The properties panel runs its effects up to 35 ms after it was rendered, also
// when the test is over. They must not meet an environment without a DOM.
afterAll(async () => {
  for (const delay of [50, 10]) await new Promise(resolve => { setTimeout(resolve, delay); });
});

export const MT_NS = 'https://forschungsgruppe-digital-health.github.io/bpmn-extension-medical-terminology/ns/terminology/v1';

/**
 * Stored mappings as the FHIR XML of a BPMN file.
 *
 * @param {string} targets - The `target` elements, one per mapping.
 * @param {string} [bpmnType] - Type of the BPMN element.
 */
export const conceptMapXml = (targets, bpmnType = 'bpmn:Task') => `
  <ConceptMap xmlns="http://hl7.org/fhir">
    <status value="draft" />
    <group>
      <source value="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types" />
      <target value="http://hl7.org/fhir/resource-types" />
      <targetVersion value="4.0.1" />
      <element><code value="${bpmnType}" />${targets}</element>
    </group>
  </ConceptMap>`;

/** Synthetic diagram: start event, two tasks, end event, three sequence flows. */
export const PROCESS_DIAGRAM = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Defs" targetNamespace="https://example.invalid/bpmn">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:startEvent id="S" />
    <bpmn:task id="A" name="Synthetic task A" />
    <bpmn:task id="B" name="Synthetic task B" />
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="A" />
    <bpmn:sequenceFlow id="F2" sourceRef="A" targetRef="B" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="P">
    <bpmndi:BPMNShape id="S_di" bpmnElement="S"><dc:Bounds x="20" y="122" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="100" y="100" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="400" y="100" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="56" y="140"/><di:waypoint x="100" y="140"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="200" y="140"/><di:waypoint x="400" y="140"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
