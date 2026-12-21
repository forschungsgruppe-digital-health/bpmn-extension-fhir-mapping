/**
 * The `html` template tag of the properties-panel components.
 *
 * `htm` is bound to the Preact copy that `@bpmn-io/properties-panel` ships,
 * the same copy the panel renders with and the hooks come from. `htm/preact`
 * would bind to a bare `preact` import instead: a second resolution path
 * that a host need not have, and a second Preact copy when it has.
 *
 * @module properties-panel/html
 */

import htm from 'htm';
import { h } from '@bpmn-io/properties-panel/preact';

/**
 * Tagged template that creates Preact virtual DOM nodes.
 *
 * @type {(strings: TemplateStringsArray, ...values: unknown[]) => unknown}
 * @internal
 */
export const html = htm.bind(h);
