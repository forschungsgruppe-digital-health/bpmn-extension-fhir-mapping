// The FHIR versions and packages of the demo page: the buttons that switch
// versions on and off, the version the export writes, and how far the packages
// are. The properties panel has the same buttons; both follow the catalog.

import { getFhirReleaseLabel } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';
import {
  FHIR_MAPPING_PACKAGE_LOADED_EVENT,
  FHIR_MAPPING_PACKAGES_CHANGED_EVENT
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';

/**
 * How the page shows a FHIR version.
 *
 * @param {string} version - Full FHIR version.
 * @returns {string} For example `R4 (4.0.1)`.
 */
export function describeVersion(version) {
  const release = getFhirReleaseLabel(version);
  return release ? `${release} (${version})` : version;
}

/**
 * Connect the controls of the page to the service `fhirMappingServices`.
 *
 * @param {object} options - The parts to connect.
 * @param {object} options.services - The service `fhirMappingServices` of the modeler.
 * @param {object} options.eventBus - The `eventBus` of the modeler.
 * @param {(message: string, options?: { error?: boolean }) => void} options.setStatus - Shows a message.
 * @returns {{ getExportVersion: () => string, activate: (versions: string[]) => Promise<void> }} The
 *   version chosen for the export, and a function that switches versions on in addition to the active ones.
 */
export function connectFhirVersions({ services, eventBus, setStatus }) {
  const buttons = document.querySelector('#fhir-versions');
  const exportSelect = document.querySelector('#export-version');
  const loading = document.querySelector('#packages');
  const progress = document.querySelector('#packages-progress');
  const text = document.querySelector('#packages-text');
  const retry = document.querySelector('#packages-retry');
  let wasLoading = false;
  let retrying = false;

  async function setVersions(versions) {
    try {
      await services.setFhirVersions(versions);
    } catch (error) {
      console.error('Failed to switch the FHIR versions', error);
      setStatus(`Could not switch the FHIR versions: ${error.message}`, { error: true });
    }
  }

  function toggle(version) {
    const active = services.config.fhirVersions;
    const next = active.includes(version) ? active.filter(other => other !== version) : [ ...active, version ];
    if (next.length) return setVersions(next);
  }

  function showVersions({ versions }) {
    const active = services.config.fhirVersions;
    for (const { fhirVersion, release } of versions) {
      let button = buttons.querySelector(`[data-version="${fhirVersion}"]`);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.dataset.version = fhirVersion;
        button.textContent = release || fhirVersion;
        button.addEventListener('click', () => toggle(fhirVersion));
        buttons.append(button);
      }
      const on = active.includes(fhirVersion);
      button.setAttribute('aria-pressed', String(on));
      button.toggleAttribute('data-default', on && active.length > 1 && active[0] === fhirVersion);
      // One version stays on.
      if (on && active.length === 1) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      button.title = `FHIR ${fhirVersion}${on && active[0] === fhirVersion ? ', the default for new mappings' : ''}`;
    }

    const chosen = exportSelect.value;
    exportSelect.replaceChildren(...active.map(version => new Option(describeVersion(version), version)));
    exportSelect.value = active.includes(chosen) ? chosen : active[0];
  }

  function showPackages({ status, packages }) {
    const name = pkg => `${pkg.name} ${pkg.version}`;
    const pending = packages.filter(pkg => pkg.status === 'loading');
    const failed = packages.filter(pkg => pkg.status === 'failed');
    const hadFocus = document.activeElement === retry;
    loading.hidden = status === 'ready';
    loading.classList.toggle('packages--failed', status === 'failed');
    progress.hidden = status !== 'loading';
    // The button stays while it is at work: hidden, it would lose the keyboard focus.
    retry.hidden = status === 'loading' && !retrying;
    retry.textContent = retrying ? 'Loading…' : 'Retry';
    if (retrying) retry.setAttribute('aria-disabled', 'true');
    else retry.removeAttribute('aria-disabled');
    if (loading.hidden && hadFocus) buttons.querySelector('button')?.focus();

    if (status === 'loading') {
      // The browser does not report the size of what is under way, so the bar counts packages.
      if (packages.length > pending.length) {
        progress.max = packages.length;
        progress.value = packages.length - pending.length;
      } else {
        progress.removeAttribute('value');
      }
      text.textContent = `Loading ${pending.map(name).join(', ')}. The diagram can be edited meanwhile.`;
    } else if (status === 'failed') {
      text.textContent = failed.map(pkg => `Could not load ${name(pkg)}: ${pkg.error?.message || 'unknown error'}`).join(' ');
    } else {
      text.textContent = 'The FHIR packages are not loaded yet.';
    }

    if (status === 'ready' && wasLoading) {
      const active = services.config.fhirVersions;
      const loaded = services.catalog.listPackages().filter(pkg => active.includes(pkg.fhirVersion));
      setStatus(`FHIR packages ready: ${loaded.map(pkg => `${name(pkg)} (${pkg.entries} definitions)`).join(', ')}.`);
    }
    wasLoading = status === 'loading';
  }

  function show(state) {
    showVersions(state);
    showPackages(state);
  }

  retry.addEventListener('click', async () => {
    if (retrying) return;
    retrying = true;
    await services.catalog.retry();
    retrying = false;
    showPackages(services.catalog.getLoadState());
  });
  eventBus.on(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, ({ loadState }) => show(loadState));
  // The form in the properties panel loaded a package.
  eventBus.on(FHIR_MAPPING_PACKAGE_LOADED_EVENT, event => {
    setStatus(`Loaded the FHIR package ${event.package.name} ${event.package.version}.`);
  });
  show(services.catalog.getLoadState());

  return {
    getExportVersion: () => exportSelect.value,
    async activate(versions) {
      const active = services.config.fhirVersions;
      const missing = versions.filter(version => !active.includes(version));
      if (missing.length) await setVersions([ ...active, ...missing ]);
    }
  };
}
