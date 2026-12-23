const {
  childrenOf, describe, getConceptMaps, getGroups, getProperties, getRows, nameOf, namespaceOf, text, valueOf
} = require('../lib/concept-map');
const { CONCEPT_MAP, FHIR_NAMESPACE, SINGLE_PROPERTIES, isUriReference } = require('../lib/vocabulary');

/**
 * The ConceptMap that holds the mappings has the form of FHIR R4, whatever FHIR
 * version it points to, and maps the BPMN element it is stored in. Software that
 * reads FHIR rejects any other form, and this extension would not see what is
 * in the wrong place or, for the properties of a target, there twice.
 */
module.exports = function () {
  function check(node, reporter) {
    const report = message => reporter.report(node.id, message);
    const checkLevel = (parent, level, name, reportedElsewhere = []) =>
      problemsOf(parent, CONCEPT_MAP[level], reportedElsewhere).forEach(problem => report(`${name} ${problem}`));

    getConceptMaps(node).forEach(conceptMap => {
      checkLevel(conceptMap, 'ConceptMap', 'The ConceptMap of the FHIR mappings');

      getGroups(conceptMap).forEach(group => {
        checkLevel(group, 'group', 'A "group" of the FHIR mappings');

        childrenOf(group, 'element').forEach(element => {
          checkLevel(element, 'element', 'An "element" of the FHIR mappings');
          if (valueOf(element, 'code') !== node.$type) {
            report(`An "element" of the FHIR mappings requires the "code" "${node.$type}", the type of this BPMN element`);
          }

          childrenOf(element, 'target').forEach(target => {
            checkLevel(target, 'target', describe(target));
            SINGLE_PROPERTIES.filter(code => getProperties(target, code).length > 1)
              .forEach(code => report(`${describe(target)} must not have the property "${code}" more than once`));
            childrenOf(target, 'dependsOn')
              .forEach(row => checkLevel(row, 'dependsOn', `A "dependsOn" of ${describe(target)}`));
            getRows(target).forEach(({ product, source, isExtension }) => {
              // The rules `element-mapping-requires-path` and `fhir-extension-requires-url` say it in better words.
              const reportedElsewhere = ['property', ...(isExtension ? ['value'] : [])];
              checkLevel(product, 'product', `A "product" of ${describe(target)}`, reportedElsewhere);
              [valueOf(product, 'system'), source].filter(uri => !isUriReference(uri))
                .forEach(uri => report(`A "product" of ${describe(target)} contains "${uri}", which is not a valid URI`));
            });
          });
        });
      });
    });
  }

  return { check };
};

/**
 * @param {object} parent - Element to check.
 * @param {{ elements: string[], repeatable: string[], required: string[] }} level - What FHIR R4 allows in it.
 * @param {string[]} reportedElsewhere - Children whose absence another rule reports.
 * @returns {Set<string>} What is wrong with the children, each problem once.
 */
function problemsOf(parent, { elements, repeatable, required }, reportedElsewhere) {
  const problems = new Set();
  const present = new Set();
  let last = 0;

  childrenOf(parent).forEach(child => {
    const name = nameOf(child);
    const position = elements.indexOf(name);

    if (position < 0 || (namespaceOf(child) || FHIR_NAMESPACE) !== FHIR_NAMESPACE) {
      problems.add(`must not contain "${name}": FHIR R4 has no such element there`);
    } else if (present.has(name) && !repeatable.includes(name)) {
      problems.add(`must not contain "${name}" more than once`);
    } else if (position < last) {
      problems.add(`must have "${name}" before "${elements[last]}"`);
    } else {
      last = position;
    }
    present.add(name);
  });

  required
    .filter(name => !childrenOf(parent, name).some(isStated) && !reportedElsewhere.includes(name))
    .forEach(name => problems.add(`requires "${name}"`));
  return problems;
}

/** FHIR has no empty elements: there is a value, or an extension that says why not. */
function isStated(node) {
  return Boolean(text(node.value)) || childrenOf(node).length > 0;
}
