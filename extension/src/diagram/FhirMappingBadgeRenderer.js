import { is } from 'bpmn-js/lib/util/ModelUtil.js';
import { getMappings } from '../services/MappingHelper.js';
import { selectLongestConnectionSegment } from './comment-placement.js';
import { getMappedVersionNames, isGeneratedComment } from './generated-comment.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BADGE_RADIUS = 12;
const BADGE_TEXT = 'FM';
// Activities draw their type marker (user, service, … task) just inside the
// top-left corner; the badge centre moves outwards so the marker stays visible.
const ACTIVITY_BADGE_OFFSET = -6;
const CONNECTION_BADGE_OFFSET = 14;
const CONNECTION_START_CLEARANCE = BADGE_RADIUS + 4;
const CONNECTION_MARKER_START_CLEARANCE = BADGE_RADIUS + 16;
const CONNECTION_END_CLEARANCE = BADGE_RADIUS + 10;
const CONNECTION_BEND_CLEARANCE = BADGE_RADIUS + 4;
// Above bpmn-js' own renderer (1000), so the badge is added to whatever the
// other renderers draw without replacing them, and distinct from the `MT`
// badge renderer of bpmn-extension-medical-terminology (2000), so the order
// of the two is the same in every diagram.
const BADGE_RENDER_PRIORITY = 1900;

/** bpmn-js EventBus event fired when `FM` badges are shown or hidden. */
export const BADGES_CHANGED_EVENT = 'fhirMapping.badges.changed';

/**
 * Draws a small round `FM` badge on every shape or connection that carries
 * FHIR mappings, and on the comments generated from them.
 *
 * The badge is real SVG inside the element's graphics, so it is part of the
 * SVG export; it is never written to the BPMN XML or to BPMN-DI. Its title
 * gives the number of mappings and, when they are made for more than one FHIR
 * version, the versions.
 *
 * The renderer does not replace any other renderer: it re-fires `render.shape`
 * or `render.connection` to let the others draw the element first and appends
 * the badge afterwards.
 *
 * ## Placement next to the `MT` badge
 *
 * bpmn-extension-medical-terminology draws its `MT` badge (radius 12) centred
 * on the top-right corner of a shape and, on a connection, 14 px *after* the
 * middle of the longest segment. The `FM` badge is centred on the **top-left**
 * corner of a shape (6 px outside of it on activities, so that the task-type
 * marker stays visible) and 14 px *before* the middle of the longest segment
 * of a connection. The two centres are therefore at least a shape width (36 px
 * or more for BPMN shapes) or 28 px apart, more than one badge diameter
 * (24 px), and the badges do not overlap when both extensions are active. On
 * a connection shorter than about 80 px both badges are clamped between the
 * connection ends and can touch. On their own generated comments both
 * extensions anchor the badge at the comment's top-left corner; these are
 * different shapes.
 *
 * @param {object} eventBus - The `eventBus` service.
 * @param {object} elementRegistry - The `elementRegistry` service.
 * @param {object} graphicsFactory - The `graphicsFactory` service.
 * @param {Function} translate - Host `translate(template, replacements)` service.
 * @param {object} [injector] - The injector, used to read `fhirMappingPropertiesConfig`.
 */
export default function FhirMappingBadgeRenderer(
  eventBus,
  elementRegistry,
  graphicsFactory,
  translate,
  injector
) {
  this._eventBus = eventBus;
  this._elementRegistry = elementRegistry;
  this._graphicsFactory = graphicsFactory;
  this._translate = translate;
  this._drawing = false;

  const propertiesConfig = injector?.get('fhirMappingPropertiesConfig', false);
  this._visible = Boolean(propertiesConfig?.showBadges ?? true);

  eventBus.on('render.shape', BADGE_RENDER_PRIORITY, (event, context) => {
    if (this._drawing || !this.canRender(context.element)) {
      return undefined;
    }
    return this.drawShape(context.gfx, context.element, context.attrs);
  });

  eventBus.on('render.connection', BADGE_RENDER_PRIORITY, (event, context) => {
    if (this._drawing || !this.canRender(context.element)) {
      return undefined;
    }
    return this.drawConnection(context.gfx, context.element, context.attrs);
  });
}

FhirMappingBadgeRenderer.$inject = [
  'eventBus',
  'elementRegistry',
  'graphicsFactory',
  'translate',
  'injector'
];

/**
 * @returns {boolean} Whether `FM` badges are currently drawn.
 */
FhirMappingBadgeRenderer.prototype.isVisible = function() {
  return this._visible;
};

/**
 * Show or hide `FM` badges across the diagram and re-render the affected
 * elements. This is view state: the BPMN XML does not change.
 *
 * @param {boolean} visible - Whether badges are drawn.
 */
FhirMappingBadgeRenderer.prototype.setVisible = function(visible) {
  const next = Boolean(visible);
  if (next === this._visible) {
    return;
  }

  this._visible = next;
  this._refreshBadges();
  this._eventBus.fire(BADGES_CHANGED_EVENT, { visible: next });
};

FhirMappingBadgeRenderer.prototype._isBadgeTarget = function(element) {
  if (!element || element.labelTarget) {
    return false;
  }

  const isShape = !element.waypoints && Boolean(element.width);
  const isConnection = Array.isArray(element.waypoints) && element.waypoints.length >= 2;
  if (!isShape && !isConnection) {
    return false;
  }

  return Boolean(
    getMappings(element.businessObject).length || isGeneratedComment(element.businessObject)
  );
};

FhirMappingBadgeRenderer.prototype.canRender = function(element) {
  return this._visible && this._isBadgeTarget(element);
};

FhirMappingBadgeRenderer.prototype._refreshBadges = function() {
  this._elementRegistry.getAll()
    .filter(element => this._isBadgeTarget(element))
    .forEach(element => {
      const gfx = this._elementRegistry.getGraphics(element);
      if (gfx) {
        this._graphicsFactory.update(element.waypoints ? 'connection' : 'shape', element, gfx);
      }
    });
};

FhirMappingBadgeRenderer.prototype._delegateRender = function(eventName, gfx, element, attrs) {
  this._drawing = true;
  try {
    return this._eventBus.fire(eventName, { gfx, element, attrs });
  } finally {
    this._drawing = false;
  }
};

FhirMappingBadgeRenderer.prototype.drawShape = function(gfx, element, attrs) {
  const shape = this._delegateRender('render.shape', gfx, element, attrs);

  // Shapes and generated comments both carry the badge on the top-left corner.
  const mappings = getMappings(isGeneratedComment(element.businessObject)
    ? getCommentTarget(element)?.businessObject
    : element.businessObject);
  if (mappings.length) {
    const offset = is(element, 'bpmn:Activity') ? ACTIVITY_BADGE_OFFSET : 0;
    gfx.appendChild(this._createBadge({ x: offset, y: offset }, mappings));
  }

  return shape;
};

FhirMappingBadgeRenderer.prototype.drawConnection = function(gfx, element, attrs) {
  const connection = this._delegateRender('render.connection', gfx, element, attrs);
  const mappings = getMappings(element.businessObject);
  if (mappings.length) {
    gfx.appendChild(this._createBadge(getConnectionBadgePosition(element), mappings));
  }

  return connection;
};

FhirMappingBadgeRenderer.prototype._createBadge = function(position, mappings) {
  const versions = getMappedVersionNames(mappings);
  const label = versions.length > 1
    ? this._translate('{count} FHIR mapping(s) for {versions}', { count: mappings.length, versions: versions.join(', ') })
    : this._translate('{count} FHIR mapping(s)', { count: mappings.length });

  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('class', 'fm-badge');
  group.setAttribute('role', 'img');
  group.setAttribute('aria-label', label);
  group.setAttribute('transform', `translate(${position.x}, ${position.y})`);

  const title = document.createElementNS(SVG_NS, 'title');
  title.textContent = label;

  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('r', BADGE_RADIUS);
  circle.setAttribute('fill', '#ffffff');
  circle.setAttribute('stroke', '#333333');
  circle.setAttribute('stroke-width', 1.5);

  const textNode = document.createElementNS(SVG_NS, 'text');
  textNode.setAttribute('y', 4);
  textNode.setAttribute('text-anchor', 'middle');
  textNode.setAttribute('font-family', 'Arial, sans-serif');
  textNode.setAttribute('font-size', 11);
  textNode.setAttribute('font-weight', 'bold');
  textNode.setAttribute('fill', '#222222');
  textNode.textContent = BADGE_TEXT;

  group.append(title, circle, textNode);
  return group;
};

function getCommentTarget(annotation) {
  const association = [ ...(annotation.incoming || []), ...(annotation.outgoing || []) ]
    .find(connection => is(connection, 'bpmn:Association'));

  if (!association) {
    return undefined;
  }

  return association.source === annotation ? association.target : association.source;
}

/**
 * Badge centre on a connection: on the longest segment, 14 px before its
 * middle in reading direction (the `MT` badge sits 14 px after it), kept clear
 * of the connection ends, markers and bends.
 */
function getConnectionBadgePosition(element) {
  const waypoints = element.waypoints;
  const selected = selectLongestConnectionSegment(waypoints);
  if (!selected) {
    return { x: roundCoordinate(waypoints[0].x), y: roundCoordinate(waypoints[0].y) };
  }

  const { segment: chosen, segmentCount } = selected;
  const isFirst = chosen.index === 0;
  const isLast = chosen.index === segmentCount - 1;
  const minDistance = isFirst
    ? (hasConnectionStartMarker(element)
      ? CONNECTION_MARKER_START_CLEARANCE
      : CONNECTION_START_CLEARANCE)
    : CONNECTION_BEND_CLEARANCE;
  const maxDistance = chosen.length - (isLast ? CONNECTION_END_CLEARANCE : CONNECTION_BEND_CLEARANCE);

  const isMostlyHorizontal = Math.abs(chosen.dx) >= Math.abs(chosen.dy);
  const signedOffset = isMostlyHorizontal && chosen.dx < 0
    ? CONNECTION_BADGE_OFFSET
    : -CONNECTION_BADGE_OFFSET;
  const preferredDistance = chosen.length / 2 + signedOffset;

  const distance = minDistance <= maxDistance
    ? Math.min(Math.max(preferredDistance, minDistance), maxDistance)
    : Math.min(Math.max((minDistance + maxDistance) / 2, 0), chosen.length);

  const ratio = distance / chosen.length;
  return {
    x: roundCoordinate(chosen.start.x + chosen.dx * ratio),
    y: roundCoordinate(chosen.start.y + chosen.dy * ratio)
  };
}

function hasConnectionStartMarker(element) {
  const bo = element.businessObject;
  const sourceBo = element.source?.businessObject;
  if (!bo || !sourceBo) {
    return false;
  }

  const isConditionalFromActivity = Boolean(bo.conditionExpression)
    && is(sourceBo, 'bpmn:Activity');
  const isDefaultFlow = sourceBo.default === bo
    && (is(sourceBo, 'bpmn:Gateway') || is(sourceBo, 'bpmn:Activity'));

  return isConditionalFromActivity || isDefaultFlow;
}

function roundCoordinate(value) {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}
