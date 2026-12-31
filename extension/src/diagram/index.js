/**
 * Diagram entry point (`…/diagram`).
 *
 * The bpmn-js module that makes FHIR mappings visible in the diagram: a round
 * `FM` badge on every annotated element and, on demand, generated
 * `bpmn:TextAnnotation` / `bpmn:Association` comments that summarise the
 * mappings so that they can be printed. Generated comments are marked with
 * `fm:GeneratedComment` and are removed completely when comments are hidden.
 *
 * The module works without the properties panel; `createFhirMappingModule()`
 * includes it. `createFhirMappingDiagramModule()` gives it options.
 *
 * @module diagram
 */

import { FhirMappingCopyModule } from '../concept-map/copy-module.js';
import FhirMappingBadgeRenderer from './FhirMappingBadgeRenderer.js';
import FhirMappingCommentVisibility from './FhirMappingCommentVisibility.js';
import { checkDiagramOptions } from './config.js';

/** @typedef {import('./config.js').FhirMappingDiagramOptions} FhirMappingDiagramOptions */

/**
 * The two services of the diagram module, `fhirMappingBadgeRenderer` and `fhirMappingCommentVisibility`.
 *
 * @typedef {import('../types.d.ts').FhirMappingVisibilityService} FhirMappingVisibilityService
 */

/**
 * @typedef {object} FhirMappingDiagramModuleDefinition - bpmn-js module for `FM` badges and generated comments.
 * @property {object[]} __depends__ - Modules it needs: the one that keeps mappings on copy and paste.
 * @property {string[]} __init__ - Services initialized when the modeler starts.
 * @property {[string, Function]} fhirMappingBadgeRenderer - Badge renderer (`isVisible()`, `setVisible(boolean)`); changes the view only.
 * @property {[string, Function]} fhirMappingCommentVisibility - Generated-comment switch (`isVisible()`, `setVisible(boolean)`); edits the diagram.
 */

/**
 * bpmn-js module that draws `FM` badges and manages the generated BPMN
 * comments. Services: `fhirMappingBadgeRenderer` and
 * `fhirMappingCommentVisibility`.
 *
 * @type {FhirMappingDiagramModuleDefinition}
 * @category Diagram
 */
const FhirMappingDiagramModule = {
  __depends__: [ FhirMappingCopyModule ],
  __init__: [ 'fhirMappingBadgeRenderer', 'fhirMappingCommentVisibility' ],
  fhirMappingBadgeRenderer: [ 'type', FhirMappingBadgeRenderer ],
  fhirMappingCommentVisibility: [ 'type', FhirMappingCommentVisibility ]
};

export default FhirMappingDiagramModule;

/**
 * The diagram module with options: what a diagram shows when it is opened. The
 * two services switch it later.
 *
 * @param {FhirMappingDiagramOptions} [options] - What the diagram shows at first.
 * @param {boolean} [options.showBadges=true] - Draw `FM` badges initially.
 * @param {boolean} [options.showComments=false] - Generate BPMN comments after
 *   import when the diagram has none.
 * @returns {{ __depends__: object[], fhirMappingDiagramConfig: [string, FhirMappingDiagramOptions] }}
 *   A bpmn-js module for `additionalModules`.
 * @throws {TypeError} When an option is malformed.
 * @example
 * ```js
 * import { createFhirMappingDiagramModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram';
 *
 * createFhirMappingDiagramModule({ showBadges: false });
 * ```
 * @category Diagram
 */
export function createFhirMappingDiagramModule(options = {}) {
  return {
    __depends__: [ FhirMappingDiagramModule ],
    fhirMappingDiagramConfig: [ 'value', checkDiagramOptions(options) ]
  };
}

export { BADGES_CHANGED_EVENT, COMMENTS_CHANGED_EVENT } from './events.js';

export {
  GENERATED_COMMENT_TYPE,
  getGeneratedCommentLines,
  isGeneratedComment
} from './generated-comment.js';
