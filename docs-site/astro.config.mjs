// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import starlightTypeDoc, { createStarlightTypeDocPlugin } from 'starlight-typedoc';
import { readFileSync } from 'node:fs';

// Built by scripts/build-api-sidebar.mjs from the @category tags on the entry
// points. starlight-typedoc's own sidebar group is organised by declaration kind
// — classes, functions, interfaces — which says what a symbol is rather than
// what it is for, so the generated one replaces it.
const apiSidebar = JSON.parse(readFileSync(new URL('./src/generated/api-sidebar.json', import.meta.url), 'utf8'));

// The release site is served from the repository path on GitHub Pages. The
// preview of the `dev` branch is built with DOCS_BASE_PATH set to
// `/bpmn-extension-fhir-mapping/preview/dev` and lives below the release site.
const DEFAULT_BASE = '/bpmn-extension-fhir-mapping';
const SITE_BASE = (process.env.DOCS_BASE_PATH || DEFAULT_BASE).replace(/\/$/, '');

/**
 * Prefix root-relative links written in Markdown with the site base.
 *
 * Astro rewrites links it generates, but not the ones you write yourself, so
 * `[schema](/schema/)` in a page would resolve to the domain root and 404 with
 * no build error. Rewriting them here keeps the content base-agnostic: pages
 * are written as if the site were at the root, which is also how they read on
 * GitHub.
 */
function rehypeBaseLinks() {
  return tree => {
    const visit = node => {
      if (node.type === 'element' && node.properties) {
        for (const attribute of ['href', 'src']) {
          const value = node.properties[attribute];
          if (
            typeof value === 'string' &&
            value.startsWith('/') &&
            !value.startsWith('//') &&
            value !== SITE_BASE &&
            !value.startsWith(`${SITE_BASE}/`)
          ) {
            node.properties[attribute] = SITE_BASE + value;
          }
        }
      }
      for (const child of node.children || []) visit(child);
    };
    visit(tree);
  };
}

const REPO = 'https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

// The second reference, of the entry points other than the main one, at
// /api-entry-points/. A reference of its own, because with all entry points in
// one the pages of the main entry point would move from /api/ to /api/index/.
const [starlightTypeDocEntryPoints] = createStarlightTypeDocPlugin();

// What both references share. Keep in step with typedoc.json.
const typeDocOptions = {
  plugin: ['typedoc-plugin-markdown'],
  // Route the index of a reference at its folder rather than at …/readme/.
  entryFileName: 'index.md',
  excludeInternal: true,
  excludePrivate: true,
  exclude: ['**/moddle/fhir-mapping.json'],
  readme: 'none',
  useCodeBlocks: true,
  expandObjects: true,
  parametersFormat: 'table',
  skipErrorChecking: true,
  categorizeByGroup: false
};

export default defineConfig({
  // The site is published under the repository path on GitHub Pages, with the
  // interactive demo mounted alongside it at /demo/. Both values are needed:
  // `site` builds absolute URLs for the sitemap and Open Graph tags, `base`
  // prefixes every internal link and asset.
  site: 'https://forschungsgruppe-digital-health.github.io',
  base: SITE_BASE,
  trailingSlash: 'always',
  markdown: {
    processor: unified({ rehypePlugins: [rehypeBaseLinks] })
  },

  integrations: [
    starlight({
      title: 'BPMN FHIR Mapping',
      favicon: '/favicon.svg',
      description:
        'Annotate BPMN elements with HL7 FHIR resource types and profiles as mapping targets, in the BPMN file itself.',
      lastUpdated: true,
      editLink: { baseUrl: `${REPO}/edit/dev/docs-site/` },
      social: [{ icon: 'github', label: 'GitHub', href: REPO }],
      customCss: ['./src/styles/custom.css'],
      // Banner: the not-for-production notice above every page.
      // Footer: the imprint link of TU Dresden below every page.
      components: {
        Banner: './src/components/Banner.astro',
        Footer: './src/components/Footer.astro'
      },

      plugins: [
        starlightTypeDoc({
          entryPoints: ['../extension/src/index.js'],
          tsconfig: '../tsconfig.docs.json',
          output: 'api',
          typeDoc: {
            ...typeDocOptions,
            // TypeDoc ignores @category on a JSDoc @typedef alias, so the shared data
            // shapes fall through to the default bucket. Name it for what it holds.
            defaultCategory: 'Core types',
            // Keep in step with typedoc.json.
            categoryOrder: [
              'Configuration',
              'Mappings',
              'FHIR catalog',
              'FHIR export',
              'XML schema',
              'Core types',
              '*'
            ],
            // Types of the `…/fhir` entry point: the reference of the other entry points
            // describes them. Keep in step with typedoc.json.
            intentionallyNotExported: [
              'CreateFhirCatalogOptions',
              'FhirPackageCatalog',
              'FhirPackageError',
              'FhirPackageErrorKind',
              'FhirPackageIndex',
              'LoadFhirPackageOptions'
            ]
          }
        }),
        starlightTypeDocEntryPoints({
          // The entry point that defines a type comes before those that pass it on, so
          // that the page of the type is its own. Keep in step with typedoc.entry-points.json.
          entryPoints: [
            '../extension/src/fhir/index.js',
            '../extension/src/fhir/node.js',
            '../extension/src/export/index.js',
            '../extension/src/diagram/index.js',
            '../extension/src/properties-panel/index.js',
            '../extension/src/modeler/index.js',
            '../extension/src/vite/plugin.js',
            '../extension/src/i18n/index.js'
          ],
          tsconfig: '../tsconfig.docs.json',
          output: 'api-entry-points',
          typeDoc: {
            ...typeDocOptions,
            name: 'API reference of the other entry points',
            // Members a class inherits from `Error` are those of the runtime, not of this package.
            excludeExternals: true,
            defaultCategory: 'Types',
            categoryOrder: ['*', 'Types'],
            // The default export of `…/vite` is the function of the same module: one page, not two.
            excludeReferences: true,
            // Types of the main entry point: its reference describes them. The last two are
            // the declaration-file twins of types this reference describes from the JSDoc.
            // Keep in step with typedoc.entry-points.json.
            intentionallyNotExported: [
              'DiagramElement',
              'FhirCatalog',
              'FhirCatalogEntry',
              'FhirCatalogFacets',
              'FhirCatalogKind',
              'FhirCatalogLoadState',
              'FhirCatalogLoading',
              'FhirCatalogLookupOptions',
              'FhirCatalogMatch',
              'FhirCatalogQuery',
              'FhirExtensionData',
              'FhirMappingConfig',
              'FhirMappingConfigOverrides',
              'FhirMappingData',
              'FhirPackageCache',
              'FhirPackageRef',
              'FhirReleaseFacts',
              'FhirTypeFacts',
              'ModdleElement',
              '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/src/fhir/index.d.ts:FhirPackageIndex',
              '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/src/fhir/index.d.ts:FhirPackageIndexReference'
            ]
          }
        })
      ],

      sidebar: [
        { label: 'Start', items: [
          { label: 'Is this package for me?', link: '/' },
          { label: 'Map a diagram', link: '/map-a-diagram/' },
          { label: 'Getting started', link: '/getting-started/' },
          { label: 'With medical terminology', link: '/compatibility/' },
          { label: 'With Camunda Modeler', link: '/camunda-modeler/' },
          { label: 'Supported environments', link: '/supported-environments/' }
        ] },
        { label: 'Configuration & use', items: [
          { label: 'Default configuration', link: '/configuration/defaults/' },
          { label: 'Configuration options', link: '/configuration/' },
          { label: 'FHIR packages', link: '/fhir-packages/' },
          { label: 'FHIR catalog', link: '/fhir-catalog/' },
          { label: 'Network and privacy', link: '/privacy/' },
          { label: 'Properties panel', link: '/properties-panel/' },
          { label: 'Translations', link: '/translations/' },
          { label: 'Diagram: badge and comments', link: '/diagram/' },
          { label: 'FHIR export', link: '/export/' }
        ] },
        { label: 'Format & reference', items: [
          { label: 'XML format', link: '/schema/' },
          { label: 'Namespace v1', link: '/ns/fhir-mapping/v1/' },
          { label: 'FHIR extensions of the export', collapsed: true, items: [
            { autogenerate: { directory: 'StructureDefinition' } },
            { autogenerate: { directory: 'CodeSystem' } }
          ] },
          { label: 'Version matrix', link: '/version-matrix/' }
        ] },
        ...apiSidebar,
        { label: 'Project & background', collapsed: true, items: [
          { label: 'Research summary', link: '/research/' },
          { label: 'Licensing', link: '/licensing/' },
          { label: 'Contributing', link: '/contributing/' }
        ] }
      ]
    })
  ]
});
