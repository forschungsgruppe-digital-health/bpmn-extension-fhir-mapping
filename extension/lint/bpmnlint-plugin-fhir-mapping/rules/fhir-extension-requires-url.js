const { describe, getMappings, getProperties, getRows, text } = require('../lib/concept-map');

/**
 * A FHIR extension a mapping uses needs its URL: the canonical URL of the
 * StructureDefinition is its identity, so a mapping lists it once. The package
 * it comes from is a property of the mapping that begins with this URL.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(({ target }) => {
      const urls = getRows(target).filter(({ isExtension }) => isExtension).map(({ value }) => value);
      const packages = getProperties(target, 'extension-package').map(value => text(value && value.value));
      const report = problem => reporter.report(node.id, problem);

      urls.filter(url => !url)
        .forEach(() => report(`A FHIR extension of ${describe(target)} requires a URL ("value")`));
      urls.filter(url => /\s/.test(url))
        .forEach(url => report(`The URL "${url}" of a FHIR extension of ${describe(target)} must not contain spaces`));
      getRepeated(urls.filter(Boolean))
        .forEach(url => report(`${describe(target)} must not list the FHIR extension "${url}" more than once`));

      packages.filter(entry => !/^\S+ \S+$/.test(entry) || !urls.includes(entry.split(' ')[0])).forEach(entry => report(
        `The property "extension-package" of ${describe(target)} requires the URL of one of its FHIR extensions, a space and a package, not "${entry}"`
      ));
      getRepeated(packages.map(entry => entry.split(' ')[0]).filter(url => urls.includes(url)))
        .forEach(url => report(`${describe(target)} must not state the package of the FHIR extension "${url}" more than once`));
    });
  }

  return { check };
};

/** @returns {string[]} The texts that occur more than once, each once. */
function getRepeated(texts) {
  return [...new Set(texts.filter((entry, index) => texts.indexOf(entry) !== index))];
}
