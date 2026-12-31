import { describe, expect, it } from 'vitest';
import { exportFhir, exportFhirXml } from '../../src/export/index.js';
import { bpmn, catalog, codes, mappings, parse, processXml } from './helpers.js';

const LOINC = 'http://loinc.org';

/** A process with one task that carries the mapping. */
const task = mapping => bpmn(processXml(`<bpmn:task id="Task_1">${mappings(mapping)}</bpmn:task>`));

describe('element mapping for a slice', () => {
  it('is exported like the one for the element: with code system, code and a path of element names', async () => {
    const definitions = await parse(task({
      id: 'm1', resourceType: 'Observation', role: 'output',
      elements: [
        { path: 'Observation.component.code', value: `${LOINC}|8462-4` },
        { path: 'Observation.component:systolic.code', value: `${LOINC}|8480-6` }
      ]
    }));
    const { resources, warnings } = await exportFhir(definitions, { catalog });
    const [ output ] = resources.find(resource => resource.resourceType === 'PlanDefinition').action[0].output;

    expect(output.codeFilter).toEqual([
      { path: 'component.code', code: [ { system: LOINC, code: '8462-4' } ] },
      { path: 'component.code', code: [ { system: LOINC, code: '8480-6' } ] }
    ]);
    expect(warnings).toEqual([ {
      code: 'slice-not-exported',
      elementId: 'Task_1',
      message: expect.stringMatching(/Observation\.component:systolic\.code.*"systolic".*"component\.code"/)
    } ]);

    const { xml } = await exportFhirXml(definitions, { catalog });
    expect(xml).not.toContain('systolic');
    expect(xml).toContain('<code value="8480-6"/>');
  });

  it('leaves the slice out of a path without a value and of the path of a dynamicValue', async () => {
    const requirement = await exportFhir(await parse(task({
      id: 'm1', resourceType: 'Observation', role: 'output',
      elements: [ { path: 'Observation.component:systolic' } ]
    })), { catalog });
    const plan = requirement.resources.find(resource => resource.resourceType === 'PlanDefinition');
    expect(plan.action[0].output[0].mustSupport).toEqual([ 'component' ]);
    expect(codes(requirement.warnings)).toEqual([ 'slice-not-exported' ]);

    const request = await exportFhir(await parse(task({
      id: 'm2', resourceType: 'ServiceRequest', role: 'output',
      elements: [ { path: 'ServiceRequest.note:first.text', value: 'Synthetic note' } ]
    })), { catalog });
    const definition = request.resources.find(resource => resource.resourceType === 'ActivityDefinition');
    expect(definition.dynamicValue).toEqual([
      { path: 'note.text', expression: { language: 'text/fhirpath', expression: "'Synthetic note'" } }
    ]);
    expect(codes(request.warnings)).toEqual([ 'slice-not-exported' ]);
  });
});
