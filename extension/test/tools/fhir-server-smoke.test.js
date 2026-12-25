import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  asTransaction, bundleResources, compareResources, conceptMapCodes, contentLines, readResource
} from '../../../tools/lib/fhir-server.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const tool = fileURLToPath(new URL('../../../tools/fhir-server-smoke.mjs', import.meta.url));
const golden = name => readFileSync(`${root}examples/export/${name}`, 'utf8');

describe('FHIR XML for a server', () => {
  const bundle = golden('referral-pathway.xml');
  const conceptMap = golden('referral-pathway.conceptmap.xml');

  it('takes the resources out of a Bundle, each as a document of its own', () => {
    const resources = bundleResources(bundle);
    expect(resources.map(resource => `${resource.type}/${resource.id}`)).toEqual([
      'PlanDefinition/Process-Referral',
      'ActivityDefinition/Process-Referral-Task-Refer-fm-map-5',
      'ActivityDefinition/Process-Referral-Task-Schedule-fm-map-6',
      'ActivityDefinition/Process-Referral-Task-Notify-fm-map-9'
    ]);
    expect(resources[0].url).toBe('https://example.invalid/bpmn/referral-pathway/PlanDefinition/Process-Referral');
    expect(resources[0].xml).toMatch(/^<PlanDefinition xmlns="http:\/\/hl7\.org\/fhir">/);
    expect(resources[0].xml).toMatch(/<\/PlanDefinition>$/);
  });

  it('reads type, id and url of a resource, and refuses what is not FHIR', () => {
    expect(readResource(conceptMap)).toMatchObject({
      type: 'ConceptMap',
      id: 'Definitions-referral-pathway-fhir-mapping',
      url: 'https://example.invalid/bpmn/referral-pathway/ConceptMap/Definitions-referral-pathway-fhir-mapping'
    });
    expect(() => readResource('<Bundle xmlns="http://example.org/other"/>')).toThrow(/not a FHIR resource/);
  });

  // `group.target` is the target system: the code is that of `element.target`.
  it('finds the codes to search a ConceptMap by', () => {
    expect(conceptMapCodes(conceptMap)).toEqual({ source: 'bpmn:UserTask', target: 'Questionnaire' });
    expect(conceptMapCodes('<ConceptMap xmlns="http://hl7.org/fhir"><status value="draft"/></ConceptMap>'))
      .toEqual({ source: undefined, target: undefined });
  });

  it('turns a collection into a transaction with a PUT for every entry and changes nothing else', () => {
    const transaction = asTransaction(bundle);
    expect(transaction).toContain('<type value="transaction"/>');
    expect(transaction).not.toContain('<type value="collection"/>');
    const requests = [ ...transaction.matchAll(/<\/resource><request><method value="PUT"\/><url value="([^"]+)"\/><\/request>/g) ];
    expect(requests.map(match => match[1])).toEqual(bundleResources(bundle).map(resource => `${resource.type}/${resource.id}`));
    // The codeable concept `type` of the PlanDefinition is not the type of the Bundle.
    expect(transaction.replace(/<request>.*?<\/request>/g, '').replace('"transaction"', '"collection"')).toBe(bundle);
    expect(bundleResources(transaction).map(resource => resource.xml)).toEqual(bundleResources(bundle).map(resource => resource.xml));
  });

  it('keeps a prefix of the FHIR namespace in what it adds', () => {
    const prefixed = '<f:Bundle xmlns:f="http://hl7.org/fhir"><f:type value="collection"/><f:entry><f:resource>'
      + '<f:Basic><f:id value="b1"/></f:Basic></f:resource></f:entry></f:Bundle>';
    expect(asTransaction(prefixed)).toContain(
      '<f:type value="transaction"/><f:entry><f:resource><f:Basic><f:id value="b1"/></f:Basic></f:resource>'
      + '<f:request><f:method value="PUT"/><f:url value="Basic/b1"/></f:request></f:entry>'
    );
    expect(() => asTransaction(prefixed.replace('<f:id value="b1"/>', ''))).toThrow(/no resource with an id/);
  });
});

describe('what a server gave back', () => {
  const sent = '<Basic xmlns="http://hl7.org/fhir"><id value="b1"/>'
    + '<extension url="https://example.invalid/a"><valueString value="x &amp; y"/></extension>'
    + '<extension url="https://example.invalid/b"><valueCode value="z"/></extension><code><text value="one"/></code></Basic>';

  it('is the same resource with another layout, other prefixes and a meta of the server', () => {
    const received = `<?xml version="1.0"?>
<f:Basic xmlns:f="http://hl7.org/fhir">
  <f:id value="b1"/>
  <f:meta><f:versionId value="3"/><f:lastUpdated value="2026-01-01T00:00:00Z"/></f:meta>
  <f:extension url="https://example.invalid/a"><f:valueString value="x &#38; y"/></f:extension>
  <f:extension url="https://example.invalid/b"><f:valueCode value="z"></f:valueCode></f:extension>
  <f:code><f:text value="one"/></f:code>
</f:Basic>`;
    expect(compareResources(sent, received)).toEqual({ lost: [], added: [] });
  });

  it('differs by a dropped extension, a changed value, another order and an added element', () => {
    const dropped = sent.replace(/<extension url="https:\/\/example\.invalid\/b">.*?<\/extension>/, '');
    expect(compareResources(sent, dropped).lost).toEqual([
      'Basic.extension[2] @url="https://example.invalid/b"',
      'Basic.extension[2].valueCode[1] @value="z"'
    ]);

    const changed = compareResources(sent, sent.replace('value="one"', 'value="two"'));
    expect(changed).toEqual({ lost: [ 'Basic.code[1].text[1] @value="one"' ], added: [ 'Basic.code[1].text[1] @value="two"' ] });

    const swapped = sent.replace(/(<extension url="https:\/\/example\.invalid\/a">.*?<\/extension>)(<extension.*?<\/extension>)/, '$2$1');
    expect(compareResources(sent, swapped).lost).toHaveLength(4);

    const narrative = sent.replace('<code>', '<language value="en"/><code>');
    expect(compareResources(sent, narrative)).toEqual({ lost: [], added: [ 'Basic.language[1] @value="en"' ] });
  });

  it('compares every element of a golden file that states something', () => {
    const [ plan ] = bundleResources(golden('lab-order.xml'));
    const lines = contentLines(plan.xml);
    expect(lines.length).toBeGreaterThan(50);
    expect(lines).toContain('PlanDefinition.id[1] @value="Process-LabOrder"');
    expect(lines.some(line => /\.extension\[\d+\] @url="http:\/\/hl7\.org\/fhir\/5\.0\/StructureDefinition\//.test(line))).toBe(true);
  });
});

// A stand-in for a FHIR server, in this process: it stores what is PUT and
// gives it back, with a meta of its own. `behaviour` makes it lose something.
describe('fhir-server-smoke against a server', () => {
  let server;
  let base;
  let store;
  let behaviour;
  let requests;

  const outcome = text => `<OperationOutcome xmlns="http://hl7.org/fhir"><issue><severity value="error"/><diagnostics value="${text}"/></issue></OperationOutcome>`;

  beforeEach(async () => {
    store = new Map();
    behaviour = { fhirVersion: '4.0.1', onRead: xml => xml, refuse: () => false, searchable: () => true };
    requests = [];
    server = createServer((request, response) => {
      const chunks = [];
      request.on('data', chunk => chunks.push(chunk));
      request.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const url = new URL(request.url, 'http://localhost');
        const path = url.pathname.replace(/^\/fhir\/?/, '');
        requests.push(`${request.method} ${path}${url.search ? '?…' : ''}`);
        const send = (status, xml) => response.writeHead(status, { 'Content-Type': 'application/fhir+xml' }).end(xml);
        const put = (name, xml) => store.set(name, xml.replace(/(<id value="[^"]*"\/>)/, '$1<meta><versionId value="1"/></meta>'));

        if (path === 'metadata') {
          return send(200, `<CapabilityStatement xmlns="http://hl7.org/fhir"><software><name value="Stand-in"/><version value="1.0"/></software><fhirVersion value="${behaviour.fhirVersion}"/></CapabilityStatement>`);
        }
        if (request.method === 'POST' && path === '') {
          if (!body.includes('<type value="transaction"/>')) return send(400, outcome('cannot process a Bundle of the type collection'));
          for (const resource of bundleResources(body)) put(`${resource.type}/${resource.id}`, resource.xml);
          return send(200, '<Bundle xmlns="http://hl7.org/fhir"><type value="transaction-response"/></Bundle>');
        }
        if (request.method === 'PUT') {
          if (behaviour.refuse(path)) return send(422, outcome(`refused ${path}`));
          put(path, body);
          return send(201, body);
        }
        if (url.search) {
          const [ [ parameter, value ] ] = [ ...url.searchParams ];
          const found = [ ...store ]
            .filter(([ name, xml ]) => name.startsWith(`${path}/`) && xml.includes(`value="${value}"`) && behaviour.searchable(parameter))
            .map(([ , xml ]) => `<entry><resource>${xml.replace(' xmlns="http://hl7.org/fhir"', '')}</resource></entry>`);
          return send(200, `<Bundle xmlns="http://hl7.org/fhir"><type value="searchset"/>${found.join('')}</Bundle>`);
        }
        return store.has(path) ? send(200, behaviour.onRead(store.get(path))) : send(404, outcome('not found'));
      });
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${server.address().port}/fhir`;
  });
  afterEach(() => new Promise(done => server.close(done)));

  /** Run the tool; the server answers meanwhile, so the process must not block this one. */
  const run = (...args) => new Promise(done => {
    execFile(process.execPath, [ tool, ...args ], { cwd: root, encoding: 'utf8' }, (error, stdout, stderr) => {
      done({ status: error ? error.code : 0, stdout, stderr });
    });
  });

  it('stores the golden files of the version of the server one by one, reads them back and finds them', async () => {
    const result = await run(base);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain(`${base} is Stand-in 1.0 for FHIR 4.0.1`);
    expect(result.stdout).toContain('examples/export/lab-order.xml (Bundle)');
    expect(result.stdout).not.toContain('examples/export/r5/');
    // The collection is refused at the base URL; that is reported and is no problem.
    expect(result.stdout).toContain('· sent as it is to the base URL: HTTP 400 — cannot process a Bundle of the type collection');
    expect(result.stdout).toContain('✓ PlanDefinition/Process-LabOrder: read back unchanged');
    expect(result.stdout).toContain('✓ ConceptMap/Definitions-referral-pathway-fhir-mapping: found by source-code=bpmn:UserTask');
    expect(result.stdout).toContain('✓ ConceptMap/Definitions-referral-pathway-fhir-mapping: found by target-code=Questionnaire');
    expect(result.stdout).toMatch(/OK — 9 resource\(s\) stored/);
    expect(store.has('ActivityDefinition/Process-LabOrder-Task-OrderTest-fm-map-1')).toBe(true);
    expect(requests).not.toContain('DELETE');
  });

  it('takes the golden files of R5 for a server of R5, without the ConceptMap in the form of R4', async () => {
    behaviour.fhirVersion = '5.0.0';
    const result = await run(base);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('examples/export/r5/lab-order.xml (Bundle)');
    expect(result.stdout).not.toContain('ConceptMap');
  });

  it('stores a Bundle in one request with --transaction', async () => {
    const result = await run(base, '--transaction', 'examples/export/referral-pathway.xml');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('✓ stored as a transaction with 4 entries: HTTP 200');
    expect(requests.filter(line => line.startsWith('PUT'))).toEqual([]);
    expect(store.size).toBe(4);
  });

  it('fails when a resource comes back without something that was sent', async () => {
    behaviour.onRead = xml => xml.replace(/<targetVersion value="[^"]*"\/>/g, '');
    const result = await run(base, 'examples/export/referral-pathway.conceptmap.xml');
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/✖ ConceptMap\/Definitions-referral-pathway-fhir-mapping: came back changed, \d+ element\(s\) lost or changed, 0 added/);
    expect(result.stdout).toContain('- ConceptMap.group[1].targetVersion[1] @value="4.0.1"');
    expect(result.stdout).toMatch(/1 problem\(s\); 1 resource\(s\) were stored/);
  });

  it('fails when a resource is refused or not found by search', async () => {
    behaviour.refuse = path => path.startsWith('ActivityDefinition/');
    behaviour.searchable = parameter => parameter !== 'url';
    const result = await run(base, 'examples/export/lab-order.xml');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('✖ ActivityDefinition/Process-LabOrder-Task-OrderTest-fm-map-1: refused, HTTP 422 — refused ActivityDefinition/');
    expect(result.stdout).toMatch(/✖ PlanDefinition\/Process-LabOrder: not found by url=/);
  });

  it('cannot run without a base URL, against a server that does not answer or of a version without golden files', async () => {
    const none = await run();
    expect(none.status).toBe(2);
    expect(none.stderr).toContain('give the base URL of the FHIR server');
    expect(none.stderr).toContain('The server is written to');

    const file = await run('examples/export/lab-order.xml');
    expect(file.status).toBe(2);

    behaviour.fhirVersion = '3.0.2';
    const stu3 = await run(base);
    expect(stu3.status).toBe(2);
    expect(stu3.stderr).toContain('no golden files for FHIR 3.0.2');
    expect(store.size).toBe(0);

    await new Promise(done => server.close(done));
    const closed = await run(base);
    expect(closed.status).toBe(2);
    expect(closed.stderr).toMatch(/GET .*\/metadata failed/);
    await new Promise(done => server.listen(0, '127.0.0.1', done));
  });
});
