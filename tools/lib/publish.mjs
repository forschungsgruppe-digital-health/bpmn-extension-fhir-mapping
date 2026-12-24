// Where a release goes, and whether it can get there.
//
// A release can go to two registries, each turned on by a repository variable
// (docs/publishing.md):
//   - npmjs.com: NPM_PUBLISH is "true" (publish) or "stage" (stage the
//     version; a maintainer approves it on npmjs.com with 2FA);
//   - GitHub Packages: GH_PACKAGES_PUBLISH is "true".
// Unset or "false" turns a registry off; any other value is an error, so a
// typo cannot turn publishing off without a word. The values are compared as
// they are, as the `if:` of the release workflow's jobs compare them: " true"
// is an error here, not "true" here and "off" there.
//
// The packages of a release are the main package (the one Release Please
// releases: the root, or a workspace such as extension/) and every published
// (not private) lint-plugin workspace (tools/lib/lint-plugins.mjs). Each goes to
// every registry that is on, except that GitHub Packages accepts only names in
// the scope of the repository owner (@<owner>/..., lowercase). The main package
// must carry that scope when GitHub Packages is on; a lint plugin without it
// goes to npmjs.com only (its rule ids stay "<key>/<rule>"), which is an error
// when npmjs.com is off, because the plugin would then reach no registry.
//
// The release workflow publishes from github.com only: GitHub Packages at
// https://npm.pkg.github.com, npm provenance and trusted publishing all need
// it, so a GitHub Enterprise Server or GHE.com host is an error.
//
// Everything here is a pure function of the manifests and the settings, so
// the gate (validate.yml) and the release workflow's pack job decide the same.
// tools/check-publish.mjs is the command line around it.

export const REGISTRIES = {
  npm: { label: 'npmjs.com' },
  'github-packages': { label: 'GitHub Packages' }
};

const GITHUB = 'https://github.com';

// Lifecycle scripts npm runs around `npm pack` and `npm publish`. The release
// packs with --ignore-scripts and runs no script where it publishes, so a
// build in one of them would be skipped without a word.
const PACK_SCRIPTS = ['prepare', 'prepack', 'postpack', 'prepublish', 'prepublishOnly', 'publish', 'postpublish'];

const pick = (map, key) => (Object.hasOwn(map, key) ? map[key] : undefined);

// SemVer 2.0.0 (https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string).
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

// A dist-tag taken from a prerelease: letters and hyphens only, so it can
// never be read as a version or a range (npm refuses such a tag: "v1", "1").
const TAG = /^[a-z][a-z-]*$/i;

/**
 * The registries a release goes to, from the two repository variables.
 * @param {{ npm?: string, githubPackages?: string }} values the raw values
 *   of NPM_PUBLISH and GH_PACKAGES_PUBLISH ('' or undefined when unset)
 * @returns {{ npm: 'off'|'publish'|'stage', githubPackages: boolean, errors: string[] }}
 */
export function readSettings({ npm = '', githubPackages = '' } = {}) {
  const errors = [];
  const n = String(npm);
  const g = String(githubPackages);
  const npmMode = pick({ '': 'off', false: 'off', true: 'publish', stage: 'stage' }, n);
  if (!npmMode) {
    errors.push(`NPM_PUBLISH is "${n}", but it must be "true" (publish to npmjs.com), "stage" (stage on ` +
      'npmjs.com for an approval with 2FA), "false" or unset (npmjs.com off)');
  }
  const ghMode = pick({ '': false, false: false, true: true }, g);
  if (ghMode === undefined) {
    errors.push(`GH_PACKAGES_PUBLISH is "${g}", but it must be "true" (publish to GitHub Packages), ` +
      '"false" or unset (GitHub Packages off)');
  }
  return { npm: npmMode ?? 'off', githubPackages: ghMode ?? false, errors };
}

/**
 * The dist-tag a version is published with: "latest" for a stable version,
 * the first identifier of its prerelease for any other ("rc" for 1.0.0-rc.1).
 * A prerelease must never take "latest": npm would then install it by default.
 * npm also refuses to publish a prerelease without an explicit tag.
 * @param {string} version
 * @returns {{ tag?: string, error?: string }}
 */
export function distTag(version) {
  const m = SEMVER.exec(String(version ?? ''));
  if (!m) return { error: `version "${version}" is not a SemVer 2.0.0 version` };
  if (m[5] !== undefined) {
    return { error: `version "${version}" has build metadata ("+${m[5]}"); npm drops it, so two releases ` +
      'could get the same version' };
  }
  if (m[4] === undefined) return { tag: 'latest' };
  const id = m[4].split('.')[0];
  if (!TAG.test(id) || /^(latest|x)$/i.test(id)) {
    return { error: `version "${version}" is a prerelease whose first identifier "${id}" cannot be its ` +
      'dist-tag; start the prerelease with a word of letters, e.g. 1.0.0-rc.1, 1.0.0-beta.2' };
  }
  return { tag: id };
}

/** "git+https://github.com/o/r.git" -> "https://github.com/o/r" */
export function normalizeRepositoryUrl(url) {
  return String(url ?? '').trim().replace(/^git\+/, '').replace(/\/+$/, '').replace(/\.git$/, '');
}

/**
 * Decide where each package of a release goes and what stops it.
 * @param {object} input
 * @param {{ label: string, manifest: object, dir: string }[]} input.packages
 *   the main package first, then the published lint plugins
 * @param {{ npm: string, githubPackages: boolean, errors?: string[] }} input.settings from readSettings()
 * @param {string} [input.repository] "owner/repo" the release runs in
 *   (GITHUB_REPOSITORY); without it the repository checks are skipped
 * @param {boolean} [input.isPrivate] whether that repository is private
 * @param {string} [input.serverUrl] GITHUB_SERVER_URL
 * @returns {{ errors: string[], notices: string[], tag?: string, scope?: string,
 *   packages: { label: string, dir: string, name: string, version: string, registries: string[] }[] }}
 */
export function publishPlan({ packages, settings, repository, isPrivate = false, serverUrl = GITHUB }) {
  const errors = [...(settings.errors || [])];
  const notices = [];
  const on = settings.npm !== 'off' || settings.githubPackages;
  if (!on) return { errors, notices, packages: [] };

  const [main] = packages;
  const version = main?.manifest.version;
  const { tag, error } = distTag(version);
  if (error) errors.push(`${main.label}: ${error}`);

  const owner = repository?.split('/')[0];
  const scope = owner ? `@${owner.toLowerCase()}/` : undefined;
  if (!repository) {
    notices.push('no repository given (GITHUB_REPOSITORY or --repository), so repository.url and the scope ' +
      'of GitHub Packages are not checked');
  }
  const server = String(serverUrl).replace(/\/+$/, '');
  if (server !== GITHUB) {
    errors.push(`this repository is on ${server}, but the release workflow publishes from ${GITHUB} only: ` +
      'GitHub Packages (https://npm.pkg.github.com), npm provenance and trusted publishing need it');
  }
  const expectedUrl = repository ? `${GITHUB}/${repository}` : undefined;

  if (settings.npm === 'stage' && settings.githubPackages) {
    notices.push('NPM_PUBLISH is "stage", but GitHub Packages does not wait for the approval on npmjs.com: the ' +
      'release goes there at once (public, if the package is). Give the environment github-packages required ' +
      'reviewers to review it there too (docs/publishing.md#4-set-up-github-packages)');
  }
  if (settings.npm !== 'off' && isPrivate) {
    errors.push(`${repository ?? 'the repository'} is private, and npm provenance accepts only a public source ` +
      'repository: make it public or turn npmjs.com off (NPM_PUBLISH)');
  }

  const planned = [];
  for (const { label, dir, manifest } of packages) {
    const name = manifest.name || '';
    const registries = [];
    if (name !== name.toLowerCase()) {
      errors.push(`${label}: name "${name}" has capital letters, which neither registry accepts for a new package`);
    }
    if (manifest.version !== version) {
      errors.push(`${label}: version ${manifest.version} differs from ${version} of ${main.label}; one ` +
        'release publishes one version (npm run versions)');
    }
    if (expectedUrl) {
      const url = manifest.repository?.url ?? (typeof manifest.repository === 'string' ? manifest.repository : '');
      if (normalizeRepositoryUrl(url) !== expectedUrl) {
        errors.push(`${label}: repository.url is "${url}", but both registries link a package by it and npm ` +
          `provenance accepts only this repository: git+${expectedUrl}.git (case-sensitive)`);
      }
    }
    if (manifest.private) {
      errors.push(`${label}: "private": true, so neither registry accepts it; remove it, or turn publishing off`);
    }
    const scripts = manifest.scripts || {};
    const skipped = PACK_SCRIPTS.filter((s) => Object.hasOwn(scripts, s));
    if (skipped.length) {
      errors.push(`${label}: script ${skipped.map((s) => `"${s}"`).join(', ')} would not run: the release packs ` +
        'with --ignore-scripts and runs no script where it publishes, so the tarball would hold the files as ' +
        'committed. Commit what the script builds and remove it (a git-hook installer such as husky belongs ' +
        'in a script you run yourself)');
    }
    // publishConfig is npm configuration for the publish, and each key the
    // command line does not set applies: a registry would send the package
    // past the one the job chose, a tag would apply to a stable version (the
    // jobs pass --tag only for a prerelease), provenance would fail on GitHub
    // Packages. The jobs set all of these themselves; "access": "public"
    // alone agrees with them.
    const config = manifest.publishConfig || {};
    const overrides = Object.keys(config).filter((k) => !(k === 'access' && config[k] === 'public'));
    if (overrides.length) {
      errors.push(`${label}: publishConfig sets ${overrides.map((k) => `"${k}"`).join(', ')}, which would ` +
        'override what the publish jobs set (registry, dist-tag, access, provenance); remove it (the ' +
        'repository variables choose the registries, the version its dist-tag)');
    }
    if (settings.npm !== 'off') registries.push('npm');
    if (settings.githubPackages) {
      // Without the repository the owner is unknown: any scope passes then.
      if (scope ? name.startsWith(scope) : name.startsWith('@')) {
        registries.push('github-packages');
      } else if (label === main.label) {
        errors.push(`${label}: GitHub Packages accepts only packages in the scope of the repository owner, ` +
          `but the name is "${name}"; name it ${scope ?? '@<owner>/'}${name.replace(/^@[^/]+\//, '')} ` +
          '(docs/publishing.md#1-choose-the-names)');
      } else if (settings.npm !== 'off') {
        notices.push(`${label}: "${name}" is not in the scope ${scope ?? '@<owner>/'}, so it goes to npmjs.com ` +
          'only; GitHub Packages accepts only scoped packages');
      } else {
        errors.push(`${label}: "${name}" is not in the scope ${scope ?? '@<owner>/'}, so GitHub Packages ` +
          'refuses it, and npmjs.com is off: it would reach no registry. Scope it or turn on NPM_PUBLISH');
      }
    }
    planned.push({ label, dir, name, version: manifest.version, registries });
  }
  return { errors, notices, tag, scope, packages: planned };
}

/**
 * Whether a release tag is the one of a version: `v<version>`, or
 * `<component>-v<version>` as Release Please writes it with a component.
 *
 * @param {string} tag
 * @param {string} version
 * @returns {boolean}
 */
export function tagFitsVersion(tag, version) {
  if (typeof tag !== 'string' || typeof version !== 'string' || version === '') return false;
  return tag === `v${version}` || tag.endsWith(`-v${version}`);
}
