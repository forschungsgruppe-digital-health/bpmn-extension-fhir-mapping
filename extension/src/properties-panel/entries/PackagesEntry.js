import { html } from 'htm/preact';
import { useEffect, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { useService } from 'bpmn-js-properties-panel';
import { DEFAULT_MAPPING_CONFIG } from '../../config/mapping-config.js';
import { getFhirReleaseLabel } from '../../diagram/generated-comment.js';
import {
  FHIR_MAPPING_ERROR_EVENT,
  FHIR_MAPPING_PACKAGES_CHANGED_EVENT,
  FHIR_MAPPING_PACKAGES_ENTRY_ID
} from '../error-contract.js';
import { usePropertiesPanelErrors } from '../usePropertiesPanelError.js';
import { PropertiesPanelErrorEntry } from './PropertiesPanelErrorEntry.js';

const PACKAGE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * List the packages of a catalog; tolerant of catalogs that fail.
 *
 * @param {object} [catalog] - FHIR catalog.
 * @returns {Array<{ name: string, version: string, fhirVersion?: string }>} Loaded packages.
 */
export function listCatalogPackages(catalog) {
  if (typeof catalog?.listPackages !== 'function') return [];
  try {
    const packages = catalog.listPackages();
    return Array.isArray(packages) ? packages.filter(pkg => pkg && typeof pkg.name === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Shows the active FHIR version and the FHIR packages the catalog was built
 * from. When the catalog can load packages (`catalog.loadPackage`), a small
 * form loads another package by name and version.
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
  const catalog = services?.catalog;
  const config = services?.config || DEFAULT_MAPPING_CONFIG;

  const [ name, setName ] = useState('');
  const [ version, setVersion ] = useState('');
  const [ busy, setBusy ] = useState(false);
  const [ error, setError ] = useState('');
  const [ status, setStatus ] = useState('');
  const [ , setRefresh ] = useState(0);

  useEffect(() => {
    if (!eventBus) return undefined;
    const refresh = () => setRefresh(value => value + 1);
    eventBus.on(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, refresh);
    return () => eventBus.off(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, refresh);
  }, [ eventBus ]);

  usePropertiesPanelErrors({ [id]: error }, eventBus);

  const packages = listCatalogPackages(catalog);
  const canLoad = typeof catalog?.loadPackage === 'function';
  const release = getFhirReleaseLabel(config.fhirVersion);

  async function handleLoad(event) {
    event?.preventDefault?.();
    const packageName = name.trim();
    const packageVersion = version.trim();
    setStatus('');

    if (!PACKAGE_NAME_PATTERN.test(packageName) || !packageVersion) {
      setError(translate('Enter a package name and a version, for example hl7.fhir.r4.core and 4.0.1.'));
      return;
    }

    setBusy(true);
    setError('');
    try {
      await catalog.loadPackage({ name: packageName, version: packageVersion });
      setName('');
      setVersion('');
      setStatus(translate('Loaded {name}@{version}.', { name: packageName, version: packageVersion }));
      eventBus?.fire(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, {
        package: { name: packageName, version: packageVersion }
      });
    } catch (loadError) {
      eventBus?.fire(FHIR_MAPPING_ERROR_EVENT, { element, error: loadError, operation: 'loadPackage' });
      setError(translate('Could not load {name}@{version}: {message}', {
        name: packageName,
        version: packageVersion,
        message: loadError?.message || translate('unknown error')
      }));
    } finally {
      setBusy(false);
    }
  }

  return html`
    <div class="fm-packages fhir-mapping" data-entry-id=${id}>
      <div class="fm-packages__version">
        <span class="bio-properties-panel-label">${translate('FHIR version')}</span>
        <span class="fm-chip fm-chip--static">${release === config.fhirVersion
          ? config.fhirVersion
          : `${release} (${config.fhirVersion})`}</span>
      </div>
      ${!catalog && html`
        <div class="fm-hint">${translate('No FHIR catalog is configured; mappings cannot be searched.')}</div>
      `}
      ${catalog && html`
        <div class="bio-properties-panel-label" id=${`${id}-list-label`}>${translate('FHIR packages')}</div>
        ${packages.length > 0 ? html`
          <ul class="fm-packages__list" aria-labelledby=${`${id}-list-label`}>
            ${packages.map(pkg => html`
              <li class="fm-packages__item">
                <code>${pkg.name}@${pkg.version}</code>
                ${pkg.fhirVersion && html`
                  <span class="fm-chip fm-chip--static">${getFhirReleaseLabel(pkg.fhirVersion)}</span>
                `}
              </li>
            `)}
          </ul>
        ` : html`<div class="fm-hint">${translate('No FHIR package is loaded.')}</div>`}
      `}
      ${canLoad && html`
        <form class="fm-packages__load" onSubmit=${handleLoad} aria-label=${translate('Load FHIR package')}>
          <div class="fm-field">
            <label class="bio-properties-panel-label" for=${`${id}-name`}>${translate('Package name')}</label>
            <input
              id=${`${id}-name`}
              class="bio-properties-panel-input"
              type="text"
              autocomplete="off"
              spellcheck=${false}
              placeholder="hl7.fhir.us.core"
              value=${name}
              disabled=${busy}
              onInput=${(event) => setName(event.target.value)}
            />
          </div>
          <div class="fm-field">
            <label class="bio-properties-panel-label" for=${`${id}-version`}>${translate('Package version')}</label>
            <input
              id=${`${id}-version`}
              class="bio-properties-panel-input"
              type="text"
              autocomplete="off"
              spellcheck=${false}
              placeholder="1.0.0"
              value=${version}
              disabled=${busy}
              onInput=${(event) => setVersion(event.target.value)}
            />
          </div>
          <button type="submit" class="fm-button" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
            ${busy ? translate('Loading…') : translate('Load package')}
          </button>
        </form>
        <div class="fm-hint" role="status" aria-live="polite">${status}</div>
      `}
      <${PropertiesPanelErrorEntry} id=${id} localError=${error} />
    </div>
  `;
}
