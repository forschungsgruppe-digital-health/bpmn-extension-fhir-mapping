const { describe, getMappings, getRows } = require('../lib/concept-map');
const { getAnnotationIds } = require('../lib/terminology');

/**
 * An element mapping can take its value from a terminology annotation of
 * bpmn-extension-medical-terminology: the extension `elementSource` on the
 * value holds `#` and the id of an `mt:annotation` of the same BPMN element.
 * When that annotation was removed or renamed, the reference points at
 * nothing: the properties panel marks it, and the FHIR export leaves the value
 * out with a warning. This rule finds it in a file nobody has open.
 *
 * Only the annotations of the element that holds the mapping count. A source
 * that does not start with `#` is no reference to an annotation.
 */
module.exports = function () {
  function check(node, reporter) {
    const mappings = getMappings(node);
    if (!mappings.length) {
      return;
    }
    const ids = getAnnotationIds(node);

    mappings.forEach(({ target }) => {
      getRows(target).forEach(({ property, source }) => {
        const id = source.startsWith('#') ? source.slice(1).trim() : '';
        if (id && !ids.includes(id)) {
          reporter.report(
            node.id,
            `The element mapping "${property}" of ${describe(target)} refers to the terminology annotation "${id}", which this element does not have`
          );
        }
      });
    });
  }

  return { check };
};
