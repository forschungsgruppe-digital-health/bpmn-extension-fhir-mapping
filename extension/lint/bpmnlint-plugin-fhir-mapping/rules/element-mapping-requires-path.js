const { describe, getMappings, getRows } = require('../lib/concept-map');
const { isUriReference } = require('../lib/vocabulary');

/**
 * Every element mapping (`product`) needs the path of a FHIR element: without
 * it there is nothing its value could apply to. FHIR stores a path as a URI,
 * which has no spaces, square brackets or bare "%", and here a colon only before
 * the name of a slice; an element with a choice of types has its name without
 * `[x]`.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(({ target }) => {
      getRows(target).forEach(({ property }) => {
        if (!property) {
          reporter.report(node.id, `An element mapping of ${describe(target)} requires a FHIR element path ("property")`);
        } else if (property.includes('[x]')) {
          reporter.report(
            node.id,
            `The element path "${property}" of ${describe(target)} must not contain "[x]"; add ".ofType(<data type>)" to state the type`
          );
        } else if (!isUriReference(property)) {
          reporter.report(
            node.id,
            `The element path "${property}" of ${describe(target)} must not contain spaces, square brackets, "%", or ":" other than before a slice name`
          );
        }
      });
    });
  }

  return { check };
};
