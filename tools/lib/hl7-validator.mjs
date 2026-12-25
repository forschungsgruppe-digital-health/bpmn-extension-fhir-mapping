/**
 * What `tools/validate-fhir-hl7.mjs` knows about the HL7 FHIR validator: the
 * release it runs, how it calls it, how it reads the result and which findings
 * are accepted. No file access and no process here, so the tests can use it.
 */

/**
 * The release of the validator. The file is 200 MB of code that this tool
 * runs, so it is pinned: `sha256` is the digest GitHub states for the asset of
 * the release, and a file with another digest is never run. To update, change
 * the three values together and read what the new release reports.
 */
export const VALIDATOR = Object.freeze({
  version: '7.0.10',
  url: 'https://github.com/hapifhir/org.hl7.fhir.core/releases/download/7.0.10/validator_cli.jar',
  sha256: 'ffbde7e60e6a949a0bc6f73461732f06f47fad96e2df13bd95094c83e5143e37',
  bytes: 205987178
});

/** The FHIR version the validator is started with, by release. */
export const FHIR_VERSIONS = Object.freeze({ r4: '4.0.1', r4b: '4.3.0', r5: '5.0.0' });

/**
 * Errors of the validator that are known and accepted, each with the reason.
 * An entry matches an issue with this message id and exactly this text. In a
 * run over the repository's own files an entry that matches nothing fails the
 * check, so the list cannot outlive its reasons.
 */
export const ACCEPTED_FINDINGS = Object.freeze([
  Object.freeze({
    messageId: 'Type_Specific_Checks_DT_URL_Resolve',
    text: "No definition could be found for URL value 'http://hl7.org/fhir/conceptmap-properties#relationshipRefinement'",
    reason: 'the URI names a property of the code system conceptmap-properties of FHIR R5; a ConceptMap is written '
      + 'in the form of R4 (ADR-0009), and the validator for R4 does not have this code system'
  }),
  Object.freeze({
    messageId: 'Type_Specific_Checks_DT_URL_Resolve',
    text: "No definition could be found for URL value 'http://hl7.org/fhir/fhir-types'",
    reason: 'the code system of the resource types since FHIR R5, the target of a mapping for R5; a ConceptMap is '
      + 'written in the form of R4 (ADR-0009), and the validator for R4 does not have this code system'
  })
]);

const FAILING = new Set([ 'fatal', 'error' ]);
const FILE = 'http://hl7.org/fhir/StructureDefinition/operationoutcome-file';
const MESSAGE_ID = 'http://hl7.org/fhir/StructureDefinition/operationoutcome-message-id';
const LINE = 'http://hl7.org/fhir/StructureDefinition/operationoutcome-issue-line';

const extensionOf = (element, url) => (element?.extension ?? []).find(extension => extension.url === url);

/**
 * The arguments for `java`. Without a terminology server (`-tx n/a`): the
 * result must not depend on tx.fhir.org, and codes of code systems that are in
 * no package cannot be checked then. `user.home` is where the validator keeps
 * its package cache (`.fhir/packages`).
 *
 * @param {object} options
 * @param {string} options.jar - Path of `validator_cli.jar`.
 * @param {string} options.home - Directory for the package cache of the validator.
 * @param {string} options.release - `r4`, `r4b` or `r5`.
 * @param {string[]} options.files - The files to validate.
 * @param {string[]} options.definitions - Resources the files refer to (`-ig`).
 * @param {string} options.output - File for the result (JSON).
 * @returns {string[]}
 */
export function validatorArguments({ jar, home, release, files, definitions, output }) {
  return [
    `-Duser.home=${home}`,
    '-jar', jar,
    ...files,
    '-version', FHIR_VERSIONS[release],
    '-tx', 'n/a',
    ...definitions.flatMap(definition => [ '-ig', definition ]),
    '-output', output
  ];
}

/**
 * The result of the validator by file. It writes one `OperationOutcome` for
 * one file and a `Bundle` of them for several, each with the file it is about.
 *
 * @param {unknown} result - The parsed output file.
 * @returns {Map<string, { severity: string, messageId: string | undefined, text: string, line: number | undefined, expression: string | undefined }[]>}
 */
export function readOutcomes(result) {
  const outcomes = result?.resourceType === 'Bundle'
    ? (result.entry ?? []).map(entry => entry.resource)
    : [ result ];
  const byFile = new Map();
  for (const outcome of outcomes) {
    const file = extensionOf(outcome, FILE)?.valueString;
    if (outcome?.resourceType !== 'OperationOutcome' || !file) {
      throw new Error('the output of the validator is not an OperationOutcome with the file it is about');
    }
    byFile.set(file, (outcome.issue ?? []).map(issue => ({
      severity: issue.severity,
      messageId: extensionOf(issue, MESSAGE_ID)?.valueCode,
      text: issue.details?.text ?? issue.diagnostics ?? '',
      line: extensionOf(issue, LINE)?.valueInteger,
      expression: issue.expression?.[0]
    })));
  }
  return byFile;
}

/**
 * Sorts the issues of one file: errors fail it, unless an accepted finding
 * names them; warnings and notes are counted.
 *
 * @param {ReturnType<typeof readOutcomes> extends Map<string, infer Issues> ? Issues : never} issues
 * @param {readonly { messageId: string, text: string, reason: string }[]} [accepted]
 */
export function judge(issues, accepted = ACCEPTED_FINDINGS) {
  const result = { errors: [], accepted: [], warnings: [], notes: 0 };
  for (const issue of issues) {
    if (FAILING.has(issue.severity)) {
      const finding = accepted.find(entry => entry.messageId === issue.messageId && entry.text === issue.text);
      if (finding) result.accepted.push({ issue, finding });
      else result.errors.push(issue);
    } else if (issue.severity === 'warning') {
      result.warnings.push(issue);
    } else if (issue.severity === 'information') {
      result.notes += 1;
    } else {
      // A severity FHIR does not define: never read as "no error".
      result.errors.push(issue);
    }
  }
  return result;
}
