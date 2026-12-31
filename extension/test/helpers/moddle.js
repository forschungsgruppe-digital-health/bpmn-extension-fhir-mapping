import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import FhirMappingModdleDescriptor from '../../src/moddle/fhir-mapping.json';
import medicalTerminologyModdle from '../fixtures/medical-terminology.moddle.json';
import { BpmnModdle } from './bpmn-moddle.js';
import { createCommandStack } from './command-stack.js';

export const FM_NS = FhirMappingModdleDescriptor.uri;
export const MT_NS = medicalTerminologyModdle.uri;

/** A moddle that knows `fm:` only, or `fm:` and `mt:`. */
export function createModdle({ withTerminology = false } = {}) {
  return new BpmnModdle(
    withTerminology ? { fm: FhirMappingModdleDescriptor, mt: medicalTerminologyModdle } : { fm: FhirMappingModdleDescriptor }
  );
}

/** A detached task wrapped as a diagram element, with a real command stack. */
export function setup(options) {
  const moddle = createModdle(options);
  const bo = moddle.create('bpmn:Task', { id: 'Task_Synthetic' });
  const element = { id: bo.id, businessObject: bo };
  const stack = createCommandStack();
  return { ...stack, moddle, bo, element, ctx: { moddle, modeling: stack.modeling } };
}

const examples = join(dirname(fileURLToPath(import.meta.url)), '../../../examples/valid');

export function readExample(name) {
  return readFileSync(join(examples, name), 'utf8');
}

/** Find an element by id anywhere below a parsed `bpmn:Definitions`. */
export function findById(root, id) {
  const visited = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object' || visited.has(node)) return undefined;
    visited.add(node);
    if (node.id === id && typeof node.$type === 'string' && node.$type.startsWith('bpmn:')) return node;
    for (const [key, value] of Object.entries(node)) {
      if (key === '$parent') continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child === 'object' && typeof child.$type === 'string') {
          const found = walk(child);
          if (found) return found;
        }
      }
    }
    return undefined;
  }
  return walk(root);
}
