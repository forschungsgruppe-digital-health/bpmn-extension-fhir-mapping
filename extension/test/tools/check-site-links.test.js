import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkSiteLinks } from '../../../tools/check-site-links.mjs';

const BASE = '/bpmn-extension-fhir-mapping';
const ORIGIN = 'https://forschungsgruppe-digital-health.github.io';
const REPO = 'https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

// The check of the canonical URLs of FHIR resources is tested in conformance-resources.test.js.
describe('checkSiteLinks', () => {
  let directory, site, repo;

  function write(root, files) {
    for (const [ name, content ] of Object.entries(files)) {
      const file = join(root, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'site-links-'));
    [ site, repo ] = [ join(directory, 'site'), join(directory, 'repo') ];
    write(site, {
      'index.html': '<h1 id="top">Start</h1>',
      'guide/index.html': '<h2 id="first-step">First step</h2><h2 id="größe">Größe</h2>',
      'guide/more.html': '<h1 id="more">More</h1>',
      'assets/style.css': 'body {}'
    });
    write(repo, {
      'docs/export.md': '# Export\n\n## The `is()` check\n\n## Notes\n\n## Notes\n\n```md\n## In a code block\n```\n\n### See [the rules](x.md)\n',
      'tools/check.mjs': ''
    });
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  /** Findings for one page with the given links; what is in order gives an empty list. */
  function check(targets, { page = 'guide/index.html', base = BASE } = {}) {
    const links = [].concat(targets).map(target => `<a href="${target}">x</a>`).join('\n');
    write(site, { [page]: `<h2 id="first-step">First step</h2><h2 id="größe">Größe</h2>${links}` });
    const { broken, missingFragments, unprefixed } = checkSiteLinks(site, base, { repoRoot: repo });
    return {
      ...(broken.size && { broken: [ ...broken.keys() ] }),
      ...(missingFragments.size && { missingFragments: [ ...missingFragments.keys() ] }),
      ...(unprefixed.size && { unprefixed: [ ...unprefixed.keys() ] })
    };
  }

  it('needs a built site', () => {
    expect(() => checkSiteLinks(join(directory, 'nothing'))).toThrow('Build it first');
  });

  it('counts the pages, in subdirectories too, and names those with a finding', () => {
    write(site, { 'index.html': '<a href="gone/">a</a><img src="gone.png">', 'guide/more.html': '<a href="../gone/">b</a>' });
    const { pages, broken, base } = checkSiteLinks(site, 'bpmn-extension-fhir-mapping/', { repoRoot: repo });
    expect(pages).toHaveLength(3);
    expect(base).toBe(BASE);
    expect(Object.fromEntries([ ...broken ].map(([ target, on ]) => [ target, [ ...on ] ]))).toEqual({
      [`gone/ -> ${BASE}/gone/`]: [ 'index.html' ],
      [`gone.png -> ${BASE}/gone.png`]: [ 'index.html' ],
      [`../gone/ -> ${BASE}/gone/`]: [ 'guide/more.html' ]
    });
  });

  describe('links inside the site', () => {
    it.each([
      [ 'root-relative', [ BASE, `${BASE}/`, `${BASE}/guide/`, `${BASE}/guide`, `${BASE}/guide/more`, `${BASE}/assets/style.css` ] ],
      [ 'relative to the page', [ '../', './more.html', 'more', '../assets/style.css', '?query=1' ] ],
      [ 'absolute', [ `${ORIGIN}${BASE}/guide/`, `${ORIGIN}${BASE}/guide/#first-step` ] ],
      [ 'to a heading', [ '#first-step', '#gr%C3%B6%C3%9Fe', `${BASE}/#top`, 'more.html#more' ] ]
    ])('accepts links that are %s', (_name, targets) => {
      expect(check(targets)).toEqual({});
    });

    it('reports a page that does not exist, however the link is written', () => {
      expect(check([ `${BASE}/gone/`, 'gone.html', `${ORIGIN}${BASE}/gone/`, '%E0%A4%A' ]).broken).toEqual([
        `${BASE}/gone/ -> ${BASE}/gone/`,
        `gone.html -> ${BASE}/guide/gone.html`,
        `${ORIGIN}${BASE}/gone/ -> ${BASE}/gone/`,
        `%E0%A4%A -> ${BASE}/guide/%E0%A4%A`
      ]);
    });

    it('reports a heading that does not exist, however the link is written', () => {
      expect(check([ '#second-step', `${BASE}/#second-step`, `${ORIGIN}${BASE}/#second-step` ])).toEqual({
        missingFragments: [
          '#second-step -> #second-step',
          `${BASE}/#second-step -> #second-step`,
          `${ORIGIN}${BASE}/#second-step -> #second-step`
        ]
      });
    });

    it('reports a link that leaves the base path, where the published site answers 404', () => {
      expect(check([ '/guide/', '../../guide/', `${ORIGIN}/guide/`, `${BASE}-other/` ])).toEqual({
        unprefixed: [ '/guide/', '../../guide/ -> /guide/', `${ORIGIN}/guide/ -> /guide/`, `${BASE}-other/` ]
      });
    });

    it('checks a site at the root of its host as well', () => {
      expect(check([ '/guide/', '/gone/' ], { base: '/' })).toEqual({ broken: [ '/gone/ -> /gone/' ] });
    });
  });

  describe('links to other places', () => {
    it('does not follow them', () => {
      expect(check([
        'mailto:someone@example.invalid', 'tel:+1', 'data:,x', 'javascript:void 0', '//example.invalid/x',
        'https://example.invalid/gone', `${ORIGIN}/bpmn-extension-medical-terminology/gone/`
      ])).toEqual({});
    });

    it('lets a preview name the release site, but not the other way round', () => {
      const preview = `${BASE}/preview/dev`;
      expect(check(`${ORIGIN}${BASE}/ns/fhir-mapping/v1`, { base: preview })).toEqual({});
      expect(check(`${ORIGIN}${BASE}/ns/fhir-mapping/v1`).broken).toHaveLength(1);
      expect(check(`${BASE}/guide/`, { base: preview })).toEqual({ unprefixed: [ `${BASE}/guide/` ] });
      expect(check(`${ORIGIN}${BASE}/ns/fhir-mapping/v1`, { base: '/another-site' }).unprefixed).toHaveLength(1);
    });
  });

  describe('links into the repository', () => {
    it('accepts files, directories, headings and lines that exist', () => {
      expect(check([
        REPO, `${REPO}/issues/1`, `${REPO}/blob/dev/docs/export.md`, `${REPO}/tree/main/docs`, `${REPO}/edit/dev/docs/export.md`,
        `${REPO}/blob/dev/docs/export.md#the-is-check`, `${REPO}/blob/dev/docs/export.md#notes-1`,
        `${REPO}/blob/dev/docs/export.md#see-the-rules`, `${REPO}/blob/dev/tools/check.mjs#L1-L2`,
        // Another version of the repository is not at hand.
        `${REPO}/blob/v0.1.0/docs/gone.md`
      ])).toEqual({});
    });

    it('reports what does not exist, and a file where a directory is named', () => {
      expect(check([
        `${REPO}/blob/dev/docs/gone.md`, `${REPO}/tree/dev/docs/export.md`, `${REPO}/blob/main/docs`,
        `${REPO}/blob/dev/docs/export.md#in-a-code-block`, `${REPO}/blob/dev/docs/export.md#notes-2`
      ])).toEqual({
        broken: [
          `${REPO}/blob/dev/docs/gone.md -> missing docs/gone.md`,
          `${REPO}/tree/dev/docs/export.md -> wrong target type for docs/export.md`,
          `${REPO}/blob/main/docs -> wrong target type for docs`
        ],
        missingFragments: [
          `${REPO}/blob/dev/docs/export.md#in-a-code-block -> #in-a-code-block`,
          `${REPO}/blob/dev/docs/export.md#notes-2 -> #notes-2`
        ]
      });
    });
  });
});
