import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCEPTED_FINDINGS, FHIR_VERSIONS, VALIDATOR, judge, readOutcomes, validatorArguments
} from '../../../tools/lib/hl7-validator.mjs';
import { readExample } from '../helpers/moddle.js';

const tool = fileURLToPath(new URL('../../../tools/validate-fhir-hl7.mjs', import.meta.url));
const FILE = 'http://hl7.org/fhir/StructureDefinition/operationoutcome-file';
const MESSAGE_ID = 'http://hl7.org/fhir/StructureDefinition/operationoutcome-message-id';

/** An OperationOutcome as the validator writes it for one file. */
const outcome = (file, ...issues) => ({
  resourceType: 'OperationOutcome',
  extension: [ { url: FILE, valueString: file } ],
  issue: issues.map(([ severity, text, messageId ]) => ({
    severity,
    details: { text },
    expression: [ 'ConceptMap.status' ],
    extension: messageId ? [ { url: MESSAGE_ID, valueCode: messageId } ] : []
  }))
});

// The workflow is read as text, offline, as the other guards of the workflows do.
describe('HL7 validator in CI', () => {
  const workflow = readFileSync(fileURLToPath(new URL('../../../.github/workflows/validate.yml', import.meta.url)), 'utf8');
  const job = workflow.slice(workflow.indexOf('\n  conformance:\n'), workflow.indexOf('\n  validate:\n'));
  const steps = job.split(/\n(?= {6}- name: )/);
  const step = steps.find(part => part.includes('node tools/validate-fhir-hl7.mjs')) ?? '';
  const path = /path: ~\/\.cache\/bpmn-extension-fhir-mapping\/hl7-validator\n/;

  // "BPMN conformance & conventions" is a check the ruleset on main requires.
  it('runs in the conformance job, also after a failed gate', () => {
    expect(step).not.toBe('');
    expect(step).toMatch(/^ {8}if: \$\{\{ !cancelled\(\) && steps\.install\.outcome == 'success' \}\}$/m);
  });

  it('restores the validator and its packages before the run, keyed by the pinned release', () => {
    const restore = steps.find(part => part.includes('actions/cache/restore@') && path.test(part)) ?? '';
    // The directory the tool uses when HL7_VALIDATOR_CACHE is not set.
    expect(restore).toMatch(path);
    expect(restore).toContain("key: hl7-validator-${{ hashFiles('tools/lib/hl7-validator.mjs') }}");
    expect(job.indexOf(restore)).toBeLessThan(job.indexOf(step));
  });

  // A cache is not replaced under its key: one without the packages of a
  // release would make every later run depend on the package registry.
  it('keeps them in the cache only after a complete run', () => {
    const save = steps.find(part => part.includes('actions/cache/save@') && path.test(part)) ?? '';
    expect(save).toMatch(path);
    expect(save).toMatch(/if: .*steps\.hl7\.outputs\.validated == 'complete'/);
    expect(job.indexOf(step)).toBeLessThan(job.indexOf(save));
    expect(step).toMatch(/^ {8}id: hl7$/m);
    expect(step).toMatch(/if \[ "\$status" -eq 0 \]; then\n\s+echo "validated=complete" >> "\$GITHUB_OUTPUT"\n\s+fi/);
  });

  it('fails for every result but "no error" and "could not be downloaded"', () => {
    expect(step).toMatch(/"\$status" -eq 3/);
    expect(step).toContain('::warning::');
    expect(step).toMatch(/exit "\$status"/);
    expect(step).not.toMatch(/continue-on-error|\|\| true/);
  });
});

describe('the pinned HL7 validator', () => {
  it('is one release, named by version, address and digest', () => {
    expect(VALIDATOR.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(VALIDATOR.url).toBe(
      `https://github.com/hapifhir/org.hl7.fhir.core/releases/download/${VALIDATOR.version}/validator_cli.jar`
    );
    expect(VALIDATOR.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(VALIDATOR.bytes).toBeGreaterThan(1e8);
  });

  it('is started for one FHIR version, without a terminology server, with a package cache of its own', () => {
    const args = validatorArguments({
      jar: '/cache/v.jar', home: '/cache/home', release: 'r4b', files: [ 'a.xml', 'b.xml' ], definitions: [ 'cs.json' ], output: 'out.json'
    });
    expect(args).toEqual([
      '-Duser.home=/cache/home', '-jar', '/cache/v.jar', 'a.xml', 'b.xml',
      '-version', '4.3.0', '-tx', 'n/a', '-ig', 'cs.json', '-output', 'out.json'
    ]);
    expect(FHIR_VERSIONS).toEqual({ r4: '4.0.1', r4b: '4.3.0', r5: '5.0.0' });
  });
});

describe('the result of the HL7 validator', () => {
  it('is read by file, from one OperationOutcome or a Bundle of them', () => {
    const one = readOutcomes(outcome('a.xml', [ 'warning', 'no narrative', 'dom-6' ]));
    expect([ ...one.keys() ]).toEqual([ 'a.xml' ]);
    expect(one.get('a.xml')).toEqual([
      { severity: 'warning', messageId: 'dom-6', text: 'no narrative', line: undefined, expression: 'ConceptMap.status' }
    ]);

    const several = readOutcomes({
      resourceType: 'Bundle',
      entry: [ { resource: outcome('a.xml') }, { resource: outcome('b.xml', [ 'error', 'wrong' ]) } ]
    });
    expect([ ...several.keys() ]).toEqual([ 'a.xml', 'b.xml' ]);
    expect(several.get('a.xml')).toEqual([]);
    expect(several.get('b.xml')[0]).toMatchObject({ severity: 'error', text: 'wrong', messageId: undefined });
  });

  it('is refused when it is anything else', () => {
    expect(() => readOutcomes({ resourceType: 'Parameters' })).toThrow(/not an OperationOutcome/);
    expect(() => readOutcomes({ resourceType: 'OperationOutcome', issue: [] })).toThrow(/the file it is about/);
    expect(() => readOutcomes(undefined)).toThrow();
  });

  const issuesOf = (...issues) => readOutcomes(outcome('a.xml', ...issues)).get('a.xml');

  it('fails a file for an error or a fatal issue, and for a severity it does not know', () => {
    const result = judge(issuesOf(
      [ 'error', 'wrong code' ], [ 'fatal', 'not XML' ], [ 'severe', 'what is this' ],
      [ 'warning', 'no narrative' ], [ 'information', 'not checked' ]
    ), []);
    expect(result.errors.map(issue => issue.text)).toEqual([ 'wrong code', 'not XML', 'what is this' ]);
    expect(result.warnings.map(issue => issue.text)).toEqual([ 'no narrative' ]);
    expect(result.notes).toBe(1);
  });

  it('accepts only the error an accepted finding names: same message id, same text', () => {
    const [ finding ] = ACCEPTED_FINDINGS;
    const result = judge(issuesOf(
      [ 'error', finding.text, finding.messageId ],
      [ 'error', finding.text.replace('relationshipRefinement', 'other'), finding.messageId ],
      [ 'error', finding.text, 'Another_Message' ]
    ));
    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0].finding).toBe(finding);
    expect(result.errors).toHaveLength(2);
  });

  it('accepts nothing without a reason', () => {
    expect(ACCEPTED_FINDINGS.length).toBeGreaterThan(0);
    for (const finding of ACCEPTED_FINDINGS) {
      expect(finding.messageId).not.toBe('');
      expect(finding.text.length).toBeGreaterThan(20);
      expect(finding.reason.length).toBeGreaterThan(40);
    }
  });
});

// Without the validator: what the tool does before it would start it. `java`
// is a stand-in that records whether anything but `-version` was asked of it.
describe.skipIf(process.platform === 'win32')('HL7 validator check, before the validator runs', () => {
  let dir;
  let env;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-hl7-'));
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin/java'), `#!/bin/sh\n[ "$1" = "-version" ] && exit 0\ntouch "${join(dir, 'ran')}"\nexit 0\n`);
    chmodSync(join(dir, 'bin/java'), 0o755);
    writeFileSync(join(dir, 'good.bpmn'), readExample('minimal-valid.bpmn'));
    writeFileSync(join(dir, 'no-network.mjs'), `globalThis.fetch = async () => { throw new Error('synthetic: no network'); };\n`);
    env = { ...process.env, PATH: join(dir, 'bin'), HL7_VALIDATOR_CACHE: join(dir, 'cache') };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (args, options = {}) => spawnSync(process.execPath, [ ...args, 'good.bpmn' ], { cwd: dir, encoding: 'utf8', env, ...options });

  it('never runs a validator file with another digest than the pinned one', () => {
    mkdirSync(join(dir, 'cache'));
    writeFileSync(join(dir, 'cache', `validator_cli-${VALIDATOR.version}.jar`), 'not the release');
    const result = run([ tool, '--offline' ]);
    expect(result.stderr).toMatch(/has the SHA-256 [0-9a-f]{64}, not the pinned/);
    expect(result.status).toBe(2);
    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });

  // CI treats the two apart: without the validator nothing was checked, which
  // is not the fault of the change; everything else has to be looked at.
  it('exits with 3 when the validator cannot be downloaded, and with 2 when it may not be', () => {
    const unreachable = run([ '--import', './no-network.mjs', tool ]);
    expect(unreachable.stderr).toContain('download failed (synthetic: no network)');
    expect(unreachable.stderr).toContain('not validated: FHIR R4');
    expect(unreachable.status).toBe(3);

    const offline = run([ tool, '--offline' ]);
    expect(offline.stderr).toContain('--offline is set');
    expect(offline.status).toBe(2);
    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });

  it('throws a download away that is not the pinned release', () => {
    writeFileSync(join(dir, 'other-file.mjs'), `globalThis.fetch = async () => new Response('another file');\n`);
    const result = run([ '--import', './other-file.mjs', tool ]);
    expect(result.stderr).toMatch(/download failed \(SHA-256 [0-9a-f]{64} instead of the pinned/);
    expect(result.status).toBe(3);
    expect(existsSync(join(dir, 'cache', `validator_cli-${VALIDATOR.version}.jar`))).toBe(false);
    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });

  it('cannot run without Java, with an unknown release or with a cache in the repository', () => {
    const noJava = run([ tool ], { env: { ...env, PATH: join(dir, 'nothing') } });
    expect(noJava.stderr).toContain('java not found');
    expect(noJava.status).toBe(2);

    const release = run([ tool, '--release', 'r6' ]);
    expect(release.stderr).toContain('unknown release "r6"');
    expect(release.status).toBe(2);

    const inside = run([ tool ], { env: { ...env, HL7_VALIDATOR_CACHE: fileURLToPath(new URL('../../../.cache-test', import.meta.url)) } });
    expect(inside.stderr).toContain('is inside the repository');
    expect(inside.status).toBe(2);
  });
});
