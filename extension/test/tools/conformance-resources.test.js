import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkSiteLinks } from '../../../tools/check-site-links.mjs';
import {
  buildConformanceResources, buildFiles, findStaleFiles, readBpmnElementTypes
} from '../../../tools/generate-conformance-resources.mjs';
import { BPMN_ELEMENT_TYPE_SYSTEM, EXPORT_EXTENSION_URLS } from '../../src/export/index.js';

const BASE = '/bpmn-extension-fhir-mapping';

describe('published FHIR conformance resources', () => {
  it('define every URL the export writes, and no other', () => {
    expect(buildConformanceResources().map(resource => resource.url))
      .toEqual([ ...Object.values(EXPORT_EXTENSION_URLS), BPMN_ELEMENT_TYPE_SYSTEM ]);
  });

  it('are served at their canonical URL', () => {
    for (const { url, resourceType, id } of buildConformanceResources()) {
      expect(url).toBe(`https://forschungsgruppe-digital-health.github.io${BASE}/${resourceType}/${id}`);
    }
  });

  it('are up to date in docs-site', () => {
    expect(findStaleFiles()).toEqual([]);
  });

  it('list the concrete BPMN element types', () => {
    const types = readBpmnElementTypes({
      types: [
        { name: 'BaseElement', isAbstract: true },
        { name: 'Activity', isAbstract: true, superClass: [ 'BaseElement' ] },
        { name: 'Task', superClass: [ 'Activity' ] },
        { name: 'Extension' }
      ]
    });
    expect(types).toEqual([ 'Task' ]);

    const codes = buildConformanceResources().at(-1).concept.map(concept => concept.code);
    expect(codes).toEqual(expect.arrayContaining([ 'bpmn:UserTask', 'bpmn:Lane', 'bpmn:DataObjectReference', 'bpmn:Process' ]));
    expect(codes).not.toContain('bpmn:FlowNode');
  });
});

describe('link check of canonical URLs', () => {
  let directory;
  let site;
  let repo;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'site-links-'));
    site = join(directory, 'site');
    repo = join(directory, 'repo');
    mkdirSync(site);
    for (const [ path, content ] of buildFiles()) {
      if (!path.startsWith('docs-site/public/')) continue;
      const file = join(repo, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    cpSync(join(repo, 'docs-site/public'), site, { recursive: true });
    for (const { resourceType, id } of buildConformanceResources()) {
      mkdirSync(join(site, resourceType, id));
      writeFileSync(join(site, resourceType, id, 'index.html'), '<h1>Page</h1>');
    }
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  const brokenUrls = base => [ ...checkSiteLinks(site, base, { repoRoot: repo }).broken.keys() ];

  it('passes when page, JSON and XML are served, below any base path', () => {
    expect(brokenUrls(BASE)).toEqual([]);
    expect(brokenUrls(`${BASE}/preview/dev`)).toEqual([]);
    expect(checkSiteLinks(site, BASE, { repoRoot: repo }).canonicalUrls).toBe(5);
  });

  it('reports a missing page and a missing file', () => {
    rmSync(join(site, 'StructureDefinition/bpmn-element-id'), { recursive: true });
    rmSync(join(site, 'CodeSystem/bpmn-element-types.xml'));
    expect(brokenUrls(BASE)).toEqual([
      `${EXPORT_EXTENSION_URLS.elementId} -> missing StructureDefinition/bpmn-element-id/index.html`,
      `${BPMN_ELEMENT_TYPE_SYSTEM} -> missing CodeSystem/bpmn-element-types.xml`
    ]);
  });

  it('compares the spelling, also on a file system that ignores case', () => {
    renameSync(join(site, 'CodeSystem'), join(site, 'codesystem-'));
    renameSync(join(site, 'codesystem-'), join(site, 'codesystem'));
    expect(brokenUrls(BASE)).toHaveLength(3);
  });

  it('has nothing to check in a checkout without such resources', () => {
    rmSync(join(repo, 'docs-site'), { recursive: true });
    expect(checkSiteLinks(site, BASE, { repoRoot: repo })).toMatchObject({ canonicalUrls: 0 });
  });
});
