const { describe, getMappings, getRows } = require('../lib/concept-map');
const { isUriReference } = require('../lib/vocabulary');

/**
 * Every element mapping (`product`) needs the path of a FHIR element: without
 * it there is nothing its value could apply to. FHIR stores a path as a URI,
 * which has no spaces, square brackets or bare "%", and here a colon only before
 * the name of a slice; an element with a choice of types has its name without
 * `[x]`. A path that ends with a dot, such as `Observation.`, names no element.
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
        } else if (property.replace(/\.ofType\([\w.]+\)$/, '').endsWith('.')) {
          reporter.report(
            node.id,
            `The element path "${property}" of ${describe(target)} must not end with a dot: it names no element`
          );
        }
      });
    });
  }

  return { check };
};
