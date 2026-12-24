#!/usr/bin/env node
/**
 * Link checker for the assembled documentation site.
 *
 * Checks root-relative and page-relative links exactly as a browser resolves
 * them under the GitHub Pages base path. It also verifies fragments against
 * ids in the target HTML document, and that the canonical URLs of the FHIR
 * resources in `docs-site/public/` are served: the page at the URL itself, the
 * JSON and the XML beside it.
 *
 * Usage:
 *   node tools/check-site-links.mjs [directory] [--base /prefix] [--repo-root dir]
 *
 * `--repo-root` names the checkout that links into the repository on GitHub
 * (`…/blob/dev/…`) are checked against, and whose FHIR resources the site has
 * to serve; it defaults to this repository. It is set when the tree of another
 * branch is checked (see build-site-tree.sh).
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';

const defaultRepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SITE_ORIGIN = 'https://forschungsgruppe-digital-health.github.io';
const DEFAULT_REPO_URL =
  'https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
const CHECKED_REPO_REFS = new Set(['main', 'dev', 'HEAD']);
/** Where the release site lives. A preview tree is served from a path below it. */
const RELEASE_BASE = '/bpmn-extension-fhir-mapping';
/** Other project sites on the same origin that pages may link to; not checked here. */
const SIBLING_SITE_BASES = ['/bpmn-extension-medical-terminology'];
/** Directories of `docs-site/public/` with FHIR resources that are published at their canonical URL. */
const CONFORMANCE_RESOURCES = ['StructureDefinition', 'CodeSystem'];

function isUnder(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * A same-origin absolute URL that is deliberately outside the tree being
 * checked: a sibling project's site, or — when a preview tree is checked — the
 * release site, which canonical URLs such as the namespace URI always name.
 */
function isKnownForeignSitePath(pathname, base) {
  if (SIBLING_SITE_BASES.some(sibling => isUnder(pathname, sibling))) return true;
  return base !== RELEASE_BASE && isUnder(base, RELEASE_BASE) && isUnder(pathname, RELEASE_BASE);
}

function htmlFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...htmlFiles(path));
    else if (entry.name.endsWith('.html')) found.push(path);
  }
  return found;
}

function normalizeBase(base) {
  const normalized = `/${base.replace(/^\/+|\/+$/g, '')}`;
  return normalized === '/' ? '' : normalized;
}

function pageRoute(root, page, base) {
  const file = relative(root, page).split('\\').join('/');
  const route = file.endsWith('index.html')
    ? file.slice(0, -'index.html'.length)
    : file;
  return `${base}/${route}`.replace(/\/{2,}/g, '/');
}

function targetFile(root, pathname, base) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const sitePath = decoded.slice(base.length).replace(/^\//, '');
  const localPath = resolve(root, sitePath);
  const rootPath = resolve(root);
  if (localPath !== rootPath && !localPath.startsWith(`${rootPath}/`)) return null;

  const candidates = [
    localPath,
    join(localPath, 'index.html'),
    `${localPath.replace(/\/$/, '')}.html`
  ];
  return candidates.find(candidate => existsSync(candidate) && statSync(candidate).isFile()) || null;
}

/** Whether `path` is a file below `root` in exactly this spelling; GitHub Pages is case-sensitive, macOS is not. */
function isServed(root, path) {
  let directory = root;
  for (const name of path.split('/')) {
    if (!existsSync(directory) || !statSync(directory).isDirectory() || !readdirSync(directory).includes(name)) return false;
    directory = join(directory, name);
  }
  return statSync(directory).isFile();
}

/**
 * Canonical URLs of published FHIR resources that the site does not answer.
 *
 * The URLs name the release site. In the tree of a preview the same files lie
 * below the base of the preview, so the path is compared without its base.
 */
function checkCanonicalUrls(root, repoRoot, siteOrigin, broken) {
  let checked = 0;
  for (const type of CONFORMANCE_RESOURCES) {
    const directory = join(repoRoot, 'docs-site', 'public', type);
    if (!existsSync(directory)) continue;
    for (const file of readdirSync(directory).filter(name => name.endsWith('.json'))) {
      const source = `docs-site/public/${type}/${file}`;
      const { url } = JSON.parse(readFileSync(join(directory, file), 'utf8'));
      const prefix = `${siteOrigin}${RELEASE_BASE}/`;
      checked += 1;
      if (typeof url !== 'string' || !url.startsWith(prefix)) {
        record(broken, `${url} -> not a URL of this site`, source);
        continue;
      }
      const path = url.slice(prefix.length);
      for (const target of [`${path}/index.html`, `${path}.json`, `${path}.xml`]) {
        if (!isServed(root, target)) record(broken, `${url} -> missing ${target}`, source);
      }
    }
  }
  return checked;
}

function record(map, key, page) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(page);
}

function markdownSlugs(markdown) {
  const counts = new Map();
  const slugs = new Set();
  let inFence = false;

  for (const line of markdown.split('\n')) {
    if (/^(?:```|~~~)/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (!match) continue;

    const baseSlug = match[1]
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s+/g, '-');

    if (!baseSlug) continue;
    const seen = counts.get(baseSlug) || 0;
    counts.set(baseSlug, seen + 1);
    slugs.add(seen === 0 ? baseSlug : `${baseSlug}-${seen}`);
  }

  return slugs;
}

function checkRepoTarget(url, repoUrl, repoRoot, pageName, broken, missingFragments) {
  const prefix = `${repoUrl.replace(/\/$/, '')}/`;
  if (!url.href.startsWith(prefix)) return false;

  const rest = url.pathname.slice(new URL(prefix).pathname.length);
  const match = rest.match(/^(blob|tree|edit)\/([^/]+)\/(.+)$/);
  if (!match) return true;

  const [, kind, ref, encodedPath] = match;
  if (!CHECKED_REPO_REFS.has(ref)) return true;

  let repoPath;
  try {
    repoPath = decodeURIComponent(encodedPath);
  } catch {
    record(broken, url.href, pageName);
    return true;
  }

  const rootPath = resolve(repoRoot);
  const target = resolve(rootPath, repoPath);
  if (target !== rootPath && !target.startsWith(`${rootPath}/`)) {
    record(broken, url.href, pageName);
    return true;
  }

  if (!existsSync(target)) {
    record(broken, `${url.href} -> missing ${repoPath}`, pageName);
    return true;
  }

  const stats = statSync(target);
  if (kind === 'tree' ? !stats.isDirectory() : !stats.isFile()) {
    record(broken, `${url.href} -> wrong target type for ${repoPath}`, pageName);
    return true;
  }

  if (kind === 'blob' && repoPath.endsWith('.md') && url.hash) {
    let fragment;
    try {
      fragment = decodeURIComponent(url.hash.slice(1));
    } catch {
      record(broken, url.href, pageName);
      return true;
    }

    if (fragment && !/^L\d+(?:-L?\d+)?$/.test(fragment)) {
      const slugs = markdownSlugs(readFileSync(target, 'utf8'));
      if (!slugs.has(fragment.toLowerCase())) {
        record(missingFragments, `${url.href} -> #${fragment}`, pageName);
      }
    }
  }

  return true;
}

/**
 * @param {string} root
 * @param {string} configuredBase
 * @param {{ siteOrigin?: string, repoUrl?: string, repoRoot?: string }} [options]
 */
export function checkSiteLinks(
  root = '_site',
  configuredBase = '/bpmn-extension-fhir-mapping',
  options = {}
) {
  if (!existsSync(root)) throw new Error(`No built site at ${root}. Build it first.`);

  const base = normalizeBase(configuredBase);
  const siteOrigin = (options.siteOrigin ?? DEFAULT_SITE_ORIGIN).replace(/\/$/, '');
  const repoUrl = (options.repoUrl ?? DEFAULT_REPO_URL).replace(/\/$/, '');
  const repoRoot = options.repoRoot ?? defaultRepoRoot;
  const pages = htmlFiles(root);
  const broken = new Map();
  const unprefixed = new Map();
  const missingFragments = new Map();

  for (const page of pages) {
    const pageName = relative(root, page);
    const route = pageRoute(root, page, base);
    const html = readFileSync(page, 'utf8');

    for (const [, rawTarget] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(?:mailto:|tel:|data:|javascript:|\/\/)/i.test(rawTarget)) continue;

      if (/^https?:/i.test(rawTarget)) {
        let externalUrl;
        try {
          externalUrl = new URL(rawTarget);
        } catch {
          record(broken, rawTarget, pageName);
          continue;
        }

        if (checkRepoTarget(externalUrl, repoUrl, repoRoot, pageName, broken, missingFragments)) {
          continue;
        }

        if (externalUrl.origin !== siteOrigin) {
          continue;
        }

        if (externalUrl.pathname !== base && !externalUrl.pathname.startsWith(`${base}/`)) {
          if (!isKnownForeignSitePath(externalUrl.pathname, base)) {
            record(unprefixed, `${rawTarget} -> ${externalUrl.pathname}`, pageName);
          }
          continue;
        }

        const resolvedSiteTarget = targetFile(root, externalUrl.pathname, base);
        if (!resolvedSiteTarget) {
          record(broken, `${rawTarget} -> ${externalUrl.pathname}`, pageName);
          continue;
        }

        if (externalUrl.hash && resolvedSiteTarget.endsWith('.html')) {
          let fragment;
          try {
            fragment = decodeURIComponent(externalUrl.hash.slice(1));
          } catch {
            record(broken, rawTarget, pageName);
            continue;
          }
          const targetHtml = readFileSync(resolvedSiteTarget, 'utf8');
          const ids = new Set([...targetHtml.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
          if (!ids.has(fragment)) {
            record(missingFragments, `${rawTarget} -> #${fragment}`, pageName);
          }
        }
        continue;
      }

      if (
        rawTarget.startsWith('/') &&
        rawTarget !== base &&
        !rawTarget.startsWith(`${base}/`)
      ) {
        record(unprefixed, rawTarget, pageName);
        continue;
      }

      let url;
      try {
        url = new URL(rawTarget, `https://site.invalid${route}`);
      } catch {
        record(broken, rawTarget, pageName);
        continue;
      }

      if (url.origin !== 'https://site.invalid') continue;
      if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) {
        record(unprefixed, `${rawTarget} -> ${url.pathname}`, pageName);
        continue;
      }

      const resolved = targetFile(root, url.pathname, base);
      if (!resolved) {
        record(broken, `${rawTarget} -> ${url.pathname}`, pageName);
        continue;
      }

      if (url.hash && resolved.endsWith('.html')) {
        let fragment;
        try {
          fragment = decodeURIComponent(url.hash.slice(1));
        } catch {
          record(broken, rawTarget, pageName);
          continue;
        }
        const targetHtml = readFileSync(resolved, 'utf8');
        const ids = new Set([...targetHtml.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
        if (!ids.has(fragment)) {
          record(missingFragments, `${rawTarget} -> #${fragment}`, pageName);
        }
      }
    }
  }

  const canonicalUrls = checkCanonicalUrls(root, repoRoot, siteOrigin, broken);

  return { pages, broken, unprefixed, missingFragments, base, canonicalUrls };
}

function report(label, findings, hint) {
  if (findings.size === 0) return 0;
  console.error(`\n${label}: ${findings.size}`);
  for (const [target, pagesUsing] of [...findings].slice(0, 40)) {
    console.error(`  ${target}`);
    console.error(`    in ${[...pagesUsing].slice(0, 3).join(', ')}`);
  }
  if (hint) console.error(`\n  ${hint}`);
  return findings.size;
}

function cli() {
  const args = process.argv.slice(2);
  let root = '_site';
  let base = '/bpmn-extension-fhir-mapping';
  let repoRoot;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--base') {
      base = args[index + 1];
      index += 1;
    } else if (args[index] === '--repo-root') {
      repoRoot = args[index + 1];
      index += 1;
    } else {
      root = args[index];
    }
  }

  let result;
  try {
    result = checkSiteLinks(root, base, repoRoot ? { repoRoot } : {});
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }

  const failures =
    report('Links to pages or files that do not exist', result.broken) +
    report('Links to headings that do not exist', result.missingFragments) +
    report(
      'Links escaping or missing the site base',
      result.unprefixed,
      `These resolve outside ${result.base || '/'} and will 404 on GitHub Pages.`
    );

  if (failures > 0) {
    console.error(`\nLink check failed across ${result.pages.length} pages.`);
    process.exit(1);
  }

  console.log(
    `Link check passed: ${result.pages.length} pages, ` +
    'no broken paths, fragments, or unprefixed internal links; ' +
    `${result.canonicalUrls} canonical URLs of FHIR resources are served.`
  );
}

if (isMain(import.meta.url)) {
  cli();
}
