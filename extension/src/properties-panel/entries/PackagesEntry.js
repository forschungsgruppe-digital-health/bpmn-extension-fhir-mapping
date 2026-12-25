import { Fragment, h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { useService } from 'bpmn-js-properties-panel';
import { DEFAULT_MAPPING_CONFIG } from '../../config/mapping-config.js';
import { getFhirVersionName } from '../../diagram/generated-comment.js';
import { isPackageName } from '../../fhir/package-reference.js';
import { isSameFhirRelease } from '../../fhir/versions.js';
import { getActiveFhirVersions, getAvailableKinds, getLoadState, listPackages } from '../../services/catalog-state.js';
import {
  FHIR_MAPPING_ERROR_EVENT,
  FHIR_MAPPING_PACKAGES_CHANGED_EVENT,
  FHIR_MAPPING_PACKAGES_ENTRY_ID,
  FHIR_MAPPING_PACKAGE_LOADED_EVENT
} from '../error-contract.js';
import { useCatalogState } from '../useCatalogState.js';
import { usePackageProblem } from '../usePackageProblem.js';
import { useShowEntry } from '../useShowEntry.js';
import { CatalogLoadProblem } from './CatalogLoadProblem.js';
import { FhirVersionChips } from './FhirVersionChips.js';
import { PropertiesPanelErrorEntry } from './PropertiesPanelErrorEntry.js';

/**
 * A package as the list shows it.
 *
 * @typedef {object} PackageItem
 * @property {string} name - Package name.
 * @property {string} version - Loaded version, or the configured one.
 * @property {string} [fhirVersion] - FHIR version of the package.
 * @property {number} [entries] - Number of definitions it contributes.
 * @property {string} [license] - Licence the package declares; empty when it declares none.
 * @property {'waiting'|'loading'|'loaded'|'failed'} status - Load status.
 */

/**
 * The packages to list: what the catalog holds, then what it is still loading,
 * could not load or has not requested.
 *
 * @param {object} catalog - FHIR catalog.
 * @param {import('../../core/types.js').FhirCatalogLoadState} loadState - Its load state.
 * @returns {PackageItem[]} The packages.
 */
export function listPackageItems(catalog, loadState) {
  return [
    ...listPackages(catalog).map(pkg => ({ ...pkg, status: /** @type {const} */ ('loaded') })),
    ...loadState.packages.filter(pkg => pkg.status !== 'loaded')
  ];
}

/**
 * What to say about the licence of a loaded package. The text of the package is
 * shown as it is and never interpreted: it is untrusted, and only its publisher
 * can say what it permits.
 *
 * @param {{ license?: unknown }} pkg - The package.
 * @param {(template: string, replacements?: object) => string} translate - Translate function.
 * @returns {string} The note; empty when the catalog does not say what the package declares.
 */
export function describeLicense(pkg, translate) {
  if (typeof pkg.license !== 'string') return '';
  const license = pkg.license.trim();
  return license ? translate('licence: {license}', { license }) : translate('no licence declared');
}

/** Whether a version is the one asked for: exactly, by a wildcard such as `5.4.x`, or as the newest one. */
function matchesVersion(version, wanted) {
  if (wanted === 'latest' || version === wanted) return true;
  const prefix = wanted.replace(/(^|\.)[xX*](\.[xX*])*$/, '$1');
  return prefix !== wanted && version.startsWith(prefix);
}

/**
 * Tell later whether a package that could not be loaded has arrived in another way.
 *
 * @param {{ name: string, version: string }} wanted - What the user asked for.
 * @param {object} catalog - The catalog before the attempt. What it holds then does not count:
 *   the user may have asked for a newer version of it.
 * @returns {(catalog: object | undefined) => boolean} The question, for the catalog as it is then.
 */
export function createArrivalCheck(wanted, catalog) {
  const held = new Set(listPackages(catalog).map(pkg => `${pkg.name}@${pkg.version}`));
  return current => listPackages(current).some(pkg => pkg.name === wanted.name
    && matchesVersion(pkg.version, wanted.version) && !held.has(`${pkg.name}@${pkg.version}`));
}

/**
 * Shows the FHIR versions and packages of the catalog: which versions are
 * active — the user can switch them — and for every package whether it is
 * loaded, with the number of definitions found in it. Packages that failed can
 * be tried again. When the catalog can load packages (`catalog.loadPackage`), a
 * small form loads another package by name and, optionally, version.
 *
 * What goes wrong here belongs to no BPMN element: see `usePackageProblem()`.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id.
 */
export function PackagesEntry(props) {
  const { element, id = FHIR_MAPPING_PACKAGES_ENTRY_ID } = props;
  const translate = useService('translate');
  const eventBus = useService('eventBus', false);
  const services = useService('fhirMappingServices', false);
  const findings = useService('fhirMappingFindings', false);
  const catalog = services?.catalog;
  const config = services?.config || DEFAULT_MAPPING_CONFIG;
  const { loadState } = useCatalogState(catalog, eventBus);

  const [ name, setName ] = useState('');
  const [ version, setVersion ] = useState('');
  const [ busy, setBusy ] = useState(false);
  const [ status, setStatus ] = useState('');
  const rootRef = useRef(null);
  // Screen readers hear about the end of loading only when there was a beginning.
  const wasLoading = useRef(false);
  useEffect(() => {
    if (loadState.status === 'loading') wasLoading.current = true;
  }, [ loadState ]);

  const { message: error, panelError, setProblem } = usePackageProblem(id, findings, eventBus);
  useShowEntry(id, { rootRef, focus: [ '.fm-packages__load input', 'button' ] });

  const active = getActiveFhirVersions(catalog, config);
  const isActive = fhirVersion => active.some(other => isSameFhirRelease(other, fhirVersion));
  const packages = listPackageItems(catalog, loadState);
  const canSwitch = typeof catalog?.setFhirVersions === 'function' && loadState.versions.length > 0;

  function reportError(operation, problem) {
    eventBus?.fire(FHIR_MAPPING_ERROR_EVENT, { element, error: problem.error, operation });
    setProblem(problem);
  }

  async function toggleVersion(fhirVersion) {
    // What is active now, not when this was rendered: clicks can follow quickly.
    const current = getActiveFhirVersions(catalog, config);
    const next = current.includes(fhirVersion)
      ? current.filter(other => other !== fhirVersion)
      : [ ...current, fhirVersion ];
    if (!next.length) return;
    setProblem();
    try {
      await catalog.setFhirVersions(next);
    } catch (switchError) {
      const stuck = String(getActiveFhirVersions(catalog));
      reportError('setFhirVersions', {
        cause: 'fhir-version',
        message: translate('Could not switch the FHIR version: {message}', {
          message: switchError?.message || translate('unknown error')
        }),
        error: switchError,
        isSolved: now => String(getActiveFhirVersions(now)) !== stuck
      });
    }
  }

  function describeLoaded(loaded) {
    if (!Number.isSafeInteger(loaded.entries)) return translate('Loaded {name}@{version}.', loaded);
    if (!loaded.entries) {
      return translate('Loaded {name}@{version}, but it has no definitions of the configured kinds ({kinds}).', {
        ...loaded, kinds: getAvailableKinds(catalog, config).join(', ')
      });
    }
    const message = translate('Loaded {name}@{version}: {count} definition(s).', { ...loaded, count: loaded.entries });
    return !loaded.fhirVersion || getActiveFhirVersions(catalog, config).some(other => isSameFhirRelease(other, loaded.fhirVersion))
      ? message
      : `${message} ${translate('Switch on {version} to use them.', { version: getFhirVersionName(loaded.fhirVersion) })}`;
  }

  async function handleLoad(event) {
    event?.preventDefault?.();
    if (busy) return;
    // Without a version the catalog resolves the newest stable release.
    const reference = { name: name.trim(), version: version.trim() || 'latest' };
    setStatus('');

    if (!isPackageName(reference.name)) {
      setProblem({
        cause: 'package-name',
        message: translate('Enter a package name, for example hl7.fhir.us.core. The version is optional; without one the newest release is loaded.')
      });
      return;
    }

    const isSolved = createArrivalCheck(reference, catalog);
    let destroyed = false;
    const onDestroy = () => { destroyed = true; };
    eventBus?.on('diagram.destroy', onDestroy);
    setBusy(true);
    setProblem();
    try {
      // A catalog may report what it loaded: the resolved version, the FHIR
      // version and the number of entries for the configured kinds.
      const result = /** @type {any} */ (await catalog.loadPackage(reference));
      if (destroyed) return;
      const loaded = { ...reference, ...result };
      setName('');
      setVersion('');
      setStatus(describeLoaded(loaded));
      const pkg = { name: loaded.name, version: loaded.version };
      // A catalog without subscribe() does not report the change itself. The payload is about the
      // catalog in use: the host may have replaced the one that loaded the package.
      eventBus?.fire(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, {
        fhirVersions: (services?.config || DEFAULT_MAPPING_CONFIG).fhirVersions,
        loadState: getLoadState(services?.catalog),
        package: pkg // deprecated: was the only payload before FHIR_MAPPING_PACKAGE_LOADED_EVENT
      });
      eventBus?.fire(FHIR_MAPPING_PACKAGE_LOADED_EVENT, { package: pkg });
    } catch (loadError) {
      if (destroyed) return;
      reportError('loadPackage', {
        cause: `package:${reference.name}@${reference.version}`,
        message: translate('Could not load {name}@{version}: {message}', {
          ...reference,
          message: loadError?.message || translate('unknown error')
        }),
        error: loadError,
        isSolved
      });
    } finally {
      eventBus?.off('diagram.destroy', onDestroy);
      setBusy(false);
    }
  }

  function getLoadText() {
    if (loadState.status === 'loading') return translate('Loading FHIR packages…');
    return loadState.status === 'ready' && wasLoading.current ? translate('FHIR packages loaded.') : '';
  }

  function renderPackage(pkg) {
    const inactive = pkg.fhirVersion && !isActive(pkg.fhirVersion);
    const licence = pkg.status === 'loaded' ? describeLicense(pkg, translate) : '';
    const note = {
      waiting: translate('not loaded'),
      loading: translate('loading…'),
      failed: translate('failed'),
      loaded: Number.isSafeInteger(pkg.entries) ? translate('{count} definition(s)', { count: pkg.entries }) : ''
    }[pkg.status];
    return h('li', { key: `${pkg.name}@${pkg.version}`, class: `fm-packages__item fm-packages__item--${pkg.status}` },
      h('code', null, `${pkg.name}@${pkg.version}`),
      pkg.fhirVersion && h('span', { class: 'fm-tag' }, getFhirVersionName(pkg.fhirVersion)),
      h('span', { class: 'fm-packages__note' },
        [ note, inactive && translate('version not active') ].filter(Boolean).join(', ')
      ),
      licence && h('span', { class: 'fm-packages__licence' }, licence)
    );
  }

  function renderVersions() {
    const label = translate('FHIR versions');
    if (canSwitch) {
      return h(FhirVersionChips, {
        id: `${id}-versions-label`,
        label,
        versions: loadState.versions.map(({ fhirVersion, active: on }) => ({
          fhirVersion,
          on,
          title: on && active.length > 1 && fhirVersion === active[0]
            ? translate('FHIR {version}, the default for new mappings', { version: fhirVersion })
            : translate('FHIR {version}', { version: fhirVersion })
        })),
        onToggle: toggleVersion
      });
    }
    return h('div', { class: 'fm-filter-row fm-versions' },
      h('span', { class: 'fm-filter-row__label' }, label),
      h('div', { class: 'fm-chips' }, active.map(fhirVersion =>
        h('span', { class: 'fm-tag', title: translate('FHIR {version}', { version: fhirVersion }) },
          getFhirVersionName(fhirVersion)
        )
      ))
    );
  }

  return h('div', { class: 'fm-packages fhir-mapping', 'data-entry-id': id, ref: rootRef },
    renderVersions(),
    !catalog && h('div', { class: 'fm-hint' },
      translate('No FHIR catalog is configured; mappings cannot be searched.')
    ),
    catalog && h(Fragment, null,
      h('div', { class: 'fm-section__title', id: `${id}-list-label` }, translate('FHIR packages')),
      packages.length > 0
        ? h('ul', { class: 'fm-packages__list', 'aria-labelledby': `${id}-list-label` }, packages.map(renderPackage))
        : h('div', { class: 'fm-hint' }, translate('No FHIR package is loaded.')),
      h('div', { class: 'fm-hint fm-packages__status', role: 'status', 'aria-live': 'polite' }, getLoadText()),
      h(CatalogLoadProblem, {
        catalog,
        loadState,
        onRecovered: () => rootRef.current?.querySelector('.fm-versions button')?.focus(),
        translate
      })
    ),
    typeof catalog?.loadPackage === 'function' && h(Fragment, null,
      h('form', {
        class: 'fm-packages__load',
        onSubmit: handleLoad,
        'aria-label': translate('Load FHIR package')
      },
        h('div', { class: 'fm-field' },
          h('label', { class: 'bio-properties-panel-label', for: `${id}-name` }, translate('Package name')),
          h('input', {
            id: `${id}-name`,
            class: 'bio-properties-panel-input',
            type: 'text',
            autocomplete: 'off',
            spellcheck: false,
            placeholder: 'hl7.fhir.us.core',
            value: name,
            readOnly: busy,
            onInput: (event) => setName(event.target.value)
          })
        ),
        h('div', { class: 'fm-field' },
          h('label', { class: 'bio-properties-panel-label', for: `${id}-version` }, translate('Package version')),
          h('input', {
            id: `${id}-version`,
            class: 'bio-properties-panel-input',
            type: 'text',
            autocomplete: 'off',
            spellcheck: false,
            placeholder: translate('latest'),
            value: version,
            readOnly: busy,
            onInput: (event) => setVersion(event.target.value)
          })
        ),
        // Disabled controls lose the focus, so while loading they only refuse.
        h('button', {
          type: 'submit',
          class: 'fm-button',
          'aria-disabled': busy ? 'true' : undefined,
          'aria-busy': busy ? 'true' : undefined
        }, busy ? translate('Loading…') : translate('Load package'))
      ),
      h('div', { class: 'fm-hint fm-packages__result', role: 'status', 'aria-live': 'polite' }, status)
    ),
    // The message of the form comes before one that somebody else has for this entry.
    h(PropertiesPanelErrorEntry, { id, localError: error, suppressError: error && panelError })
  );
}
