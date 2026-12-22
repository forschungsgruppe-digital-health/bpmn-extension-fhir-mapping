// jsdom implements neither CSS.escape nor SVG layout, both used by diagram-js.
// Import this module before creating a bpmn-js modeler in a jsdom test.

globalThis.CSS ??= { escape: (value) => String(value) };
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

export const FM_NS = 'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1';
export const MT_NS = 'https://forschungsgruppe-digital-health.github.io/bpmn-extension-medical-terminology/ns/terminology/v1';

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
