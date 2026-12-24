/**
 * Synthetic FHIR packages for the tests. Nothing here is real specification
 * or implementation-guide content; names and URLs use `example.org`.
 */
import { gzipSync } from 'node:zlib';

const encoder = new TextEncoder();
const BLOCK = 512;

function octal(value, length) {
  return value.toString(8).padStart(length - 1, '0') + '\0';
}

function header({ name, size, type = '0', prefix = '', ustar = true }) {
  const block = new Uint8Array(BLOCK);
  const put = (text, offset) => block.set(encoder.encode(text), offset);
  put(name, 0);
  put(octal(0o644, 8), 100);
  put(octal(0, 8), 108);
  put(octal(0, 8), 116);
  put(octal(size, 12), 124);
  put(octal(0, 12), 136);
  put('        ', 148);
  put(type, 156);
  if (ustar) {
    put('ustar\0', 257);
    put('00', 263);
    put(prefix, 345);
  }
  let sum = 0;
  for (const byte of block) sum += byte;
  put(octal(sum, 7) + ' ', 148);
  return block;
}

function padded(bytes) {
  const out = new Uint8Array(Math.ceil(bytes.length / BLOCK) * BLOCK);
  out.set(bytes);
  return out;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Build an uncompressed tar archive.
 *
 * @param {Array<{ name: string, content?: string | Uint8Array, type?: string, prefix?: string,
 *   pax?: boolean, longName?: boolean, ustar?: boolean }>} entries
 */
export function tar(entries, { end = true } = {}) {
  const parts = [];
  for (const entry of entries) {
    const content = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content || new Uint8Array(0);
    let { name } = entry;
    if (entry.pax) {
      const record = ` path=${name}\n`;
      let length = record.length + 1;
      length = String(length + String(length).length - 1).length === String(length).length
        ? length + String(length).length - 1
        : length + String(length).length;
      const body = encoder.encode(`${length}${record}`);
      parts.push(header({ name: 'PaxHeader', size: body.length, type: 'x' }), padded(body));
      name = 'truncated-name';
    } else if (entry.longName) {
      const body = encoder.encode(`${name}\0`);
      parts.push(header({ name: '././@LongLink', size: body.length, type: 'L' }), padded(body));
      name = 'truncated-name';
    }
    parts.push(header({ name, size: content.length, type: entry.type, prefix: entry.prefix, ustar: entry.ustar }));
    parts.push(padded(content));
  }
  if (end) parts.push(new Uint8Array(BLOCK * 2));
  return concat(parts);
}

/** Build a gzip-compressed tar archive (`.tgz`). */
export function tgz(entries, options) {
  return new Uint8Array(gzipSync(tar(entries, options)));
}

const SD = 'http://example.org/fhir/StructureDefinition';
const CORE = 'http://hl7.org/fhir/StructureDefinition';

/** A synthetic StructureDefinition with a snapshot that must not survive summarising. */
export function structureDefinition(overrides = {}) {
  const type = overrides.type || 'Observation';
  const id = overrides.id || 'synthetic-profile';
  const { workflow, category, fmm, standardsStatus, ...rest } = overrides;
  const extension = [];
  if (category) extension.push({ url: `${CORE}/structuredefinition-category`, valueString: category });
  if (fmm !== undefined) extension.push({ url: `${CORE}/structuredefinition-fmm`, valueInteger: fmm });
  if (standardsStatus) extension.push({ url: `${CORE}/structuredefinition-standards-status`, valueCode: standardsStatus });
  return {
    resourceType: 'StructureDefinition',
    id,
    url: `${SD}/${id}`,
    name: 'SyntheticProfile',
    status: 'active',
    fhirVersion: '4.0.1',
    kind: 'resource',
    abstract: false,
    type,
    baseDefinition: `${CORE}/${type}`,
    derivation: 'constraint',
    ...(extension.length ? { extension } : {}),
    snapshot: {
      element: [
        {
          id: type,
          path: type,
          mapping: workflow ? [{ identity: 'workflow', map: workflow }, { identity: 'rim', map: 'n/a' }] : []
        },
        { id: `${type}.id`, path: `${type}.id` }
      ]
    },
    differential: { element: [{ id: type, path: type }] },
    ...rest
  };
}

/** A synthetic resource type definition (`derivation = specialization`). */
export function resourceDefinition(type, overrides = {}) {
  return structureDefinition({
    id: type,
    url: `${CORE}/${type}`,
    name: type,
    type,
    baseDefinition: `${CORE}/DomainResource`,
    derivation: 'specialization',
    description: `Synthetic resource type ${type}.`,
    ...overrides
  });
}

/** A synthetic extension definition. */
export function extensionDefinition(id, contexts = ['Observation'], overrides = {}) {
  return structureDefinition({
    id,
    url: `${SD}/${id}`,
    name: id.replace(/[^A-Za-z0-9]/g, ''),
    kind: 'complex-type',
    type: 'Extension',
    baseDefinition: `${CORE}/Extension`,
    context: contexts.map(expression => ({ type: 'element', expression })),
    ...overrides
  });
}

export const SYNTHETIC_IG = Object.freeze({
  name: 'example.synthetic.ig',
  version: '1.2.3',
  fhirVersions: ['4.0.1'],
  type: 'IG',
  title: 'Synthetic Implementation Guide',
  canonical: 'http://example.org/fhir',
  dependencies: { 'hl7.fhir.r4.core': '4.0.1' }
});

/** Resources of the synthetic implementation guide: two profiles, two extensions and noise. */
export function syntheticIgResources() {
  return [
    structureDefinition({
      id: 'synthetic-lab-observation',
      name: 'SyntheticLabObservation',
      title: 'Synthetic Laboratory Observation',
      description: 'A synthetic profile on Observation for tests.',
      workflow: 'Event'
    }),
    structureDefinition({
      id: 'synthetic-order',
      name: 'SyntheticOrder',
      type: 'ServiceRequest',
      title: 'Synthetic Order'
    }),
    extensionDefinition('synthetic-priority', ['ServiceRequest', 'ServiceRequest.code'], {
      title: 'Synthetic Priority',
      description: 'A synthetic extension.'
    }),
    extensionDefinition('synthetic-anywhere', ['Element']),
    // Noise that must be ignored:
    structureDefinition({ id: 'synthetic-quantity', name: 'SyntheticQuantity', kind: 'complex-type', type: 'Quantity' }),
    structureDefinition({ id: 'synthetic-model', name: 'SyntheticModel', kind: 'logical', type: 'http://example.org/fhir/SyntheticModel', derivation: 'specialization' }),
    { resourceType: 'ValueSet', id: 'synthetic-codes', url: 'http://example.org/fhir/ValueSet/synthetic-codes', name: 'SyntheticCodes', type: 'x', kind: 'resource' },
    { resourceType: 'SearchParameter', id: 'synthetic-sp', url: 'http://example.org/fhir/SearchParameter/synthetic-sp', name: 'sp', type: 'token' }
  ];
}

/** File entries of a FHIR package tarball. */
export function packageEntries(manifest, resources, { index = { 'index-version': 2, files: [] }, extra = [] } = {}) {
  const entries = [];
  if (manifest) entries.push({ name: 'package/package.json', content: JSON.stringify(manifest) });
  if (index) entries.push({ name: 'package/.index.json', content: JSON.stringify(index) });
  for (const resource of resources) {
    entries.push({
      name: `package/${resource.resourceType}-${resource.id}.json`,
      content: JSON.stringify(resource)
    });
  }
  return [...entries, ...extra];
}

/** The synthetic implementation guide as a `.tgz`. */
export function syntheticIgTarball(options) {
  return tgz(packageEntries(SYNTHETIC_IG, syntheticIgResources(), options));
}

/** A byte stream that delivers `bytes` in chunks of `size`. */
export function chunkedStream(bytes, size) {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset + size));
      offset += size;
    }
  });
}

/**
 * Whether a URL asks a registry for the version listing of a package and not
 * for a package: versions start with a digit in these tests, names do not.
 */
export function isListingUrl(url) {
  return !/^\d/.test(String(url).split('/').pop());
}

/**
 * A fake registry: `routes` maps URLs to a body (bytes or JSON-serialisable
 * object), a status number, or a function. Records the requested URLs in
 * `calls`, and in `downloads` those of them that ask for a package. A version
 * listing without a route is unknown (404): the registry states no checksum.
 */
export function fakeRegistry(routes) {
  const calls = [];
  const downloads = [];
  const fetch = async (url, init = {}) => {
    calls.push(String(url));
    if (!isListingUrl(url)) downloads.push(String(url));
    if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    let route = routes[String(url)];
    if (typeof route === 'function') route = await route(url, init);
    if (route === undefined) return new Response('', { status: 404 });
    if (typeof route === 'number') return new Response('', { status: route });
    if (route instanceof Uint8Array) return new Response(route, { status: 200 });
    return new Response(JSON.stringify(route), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls, downloads };
}

/** A synthetic type definition with the given elements; paths are relative to the type. */
export function typeDefinition(type, elements, overrides = {}) {
  return resourceDefinition(type, {
    snapshot: {
      element: [
        { id: type, path: type, max: '*', ...(overrides.workflow && { mapping: [{ identity: 'workflow', map: overrides.workflow }] }) },
        ...elements.map(element => ({ max: '1', ...element, id: `${type}.${element.path}`, path: `${type}.${element.path}` }))
      ]
    },
    ...overrides
  });
}

/** A synthetic ValueSet. */
export function valueSet(id, compose) {
  return { resourceType: 'ValueSet', id, url: `http://example.org/fhir/ValueSet/${id}`, version: '1.0.0', status: 'active', compose };
}

/** A synthetic, complete CodeSystem; concepts are codes or concept objects. */
export function codeSystem(id, concepts) {
  return {
    resourceType: 'CodeSystem',
    id,
    url: `http://example.org/fhir/CodeSystem/${id}`,
    status: 'active',
    content: 'complete',
    concept: concepts.map(concept => (typeof concept === 'string' ? { code: concept } : concept))
  };
}
