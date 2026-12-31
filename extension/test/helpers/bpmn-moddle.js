import * as bpmnModdle from 'bpmn-moddle';

/**
 * The class `BpmnModdle`. Up to version 9, which the lowest supported bpmn-js
 * uses, bpmn-moddle has it as its default export only, from version 10 on as
 * a named export.
 */
export const BpmnModdle = bpmnModdle.BpmnModdle ?? bpmnModdle.default;
