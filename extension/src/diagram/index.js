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
 * includes it.
 *
 * @module diagram
 */

import { FhirMappingCopyModule } from '../concept-map/copy-module.js';
import FhirMappingBadgeRenderer from './FhirMappingBadgeRenderer.js';
import FhirMappingCommentVisibility from './FhirMappingCommentVisibility.js';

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

export { BADGES_CHANGED_EVENT, COMMENTS_CHANGED_EVENT } from './events.js';

export {
  GENERATED_COMMENT_TYPE,
  getGeneratedCommentLines,
  isGeneratedComment
} from './generated-comment.js';
