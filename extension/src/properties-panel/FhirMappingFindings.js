import { getLoadState } from '../services/catalog-state.js';
import { FHIR_MAPPING_PACKAGES_CHANGED_EVENT } from './error-contract.js';

/**
 * The findings service of bpm-plus-diagnostics. Looked up by name: the package
 * is no dependency, and most editors do not have it.
 */
const DIAGNOSTICS_SERVICE = 'bpmPlusDiagnostics';

/** The source under which the findings of this extension are reported. */
export const FINDINGS_SOURCE = 'fhir-mapping';

/** Failures that can be over at the next attempt, by the `kind` of a `FhirPackageError`. */
const TEMPORARY_KINDS = [ 'network', 'timeout', 'aborted' ];

/**
 * A problem of the package form or of switching a FHIR version.
 *
 * @typedef {object} PackageProblem
 * @property {string} cause - What failed, the same for every attempt; part of the key of the finding.
 * @property {string} message - Translated message, as the form shows it.
 * @property {any} [error] - The error behind it, a `FhirPackageError` as a rule.
 * @property {(catalog: object | undefined) => boolean} [isSolved] - Whether the catalog has what was
 *   missing by now. Asked whenever the packages change; a retry or the application can bring them too.
 */

const nameOf = ({ name, version }) => `${name}@${version}`;

function getSeverity(error) {
  return TEMPORARY_KINDS.includes(error?.kind) || error?.status >= 500 ? 'warning' : 'error';
}

function getDetail(error) {
  return [ error?.url, error?.status && `HTTP ${error.status}` ].filter(Boolean).join(', ');
}

/** A finding as bpm-plus-diagnostics expects it. */
function toFinding({ cause, message, error }, action) {
  const detail = getDetail(error);
  return {
    // Keys are compared across all sources.
    key: `${FINDINGS_SOURCE}:${cause}`,
    severity: getSeverity(error),
    scope: { type: 'application' },
    message,
    ...(detail && { detail }),
    ...(action && { action })
  };
}

/**
 * Reports what is wrong with the FHIR packages to a findings layer, when the
 * editor has one: a problem of the package form, and every package of the
 * catalog that failed to load. Both belong to the application and not to a
 * BPMN element, so the findings do not depend on the selection. Without a
 * findings layer this service does nothing, and the panel shows its errors itself.
 *
 * @param {object} eventBus - The `eventBus` service.
 * @param {object} injector - The injector; `bpmPlusDiagnostics` and `fhirMappingServices` are optional.
 * @param {Function} translate - The `translate` service.
 */
export default function FhirMappingFindings(eventBus, injector, translate) {
  this._injector = injector;
  this._translate = translate;
  /** @type {PackageProblem | undefined} */
  this._problem = undefined;
  /** @type {Set<(problem: PackageProblem | undefined) => void>} */
  this._listeners = new Set();
  /** The packages reported as failed, with their finding: it stays during a retry. */
  this._failed = new Map();
  /** Keys of the findings this editor has reported. */
  this._reported = new Set();
  /** The catalog whose changes are followed. */
  this._followed = undefined;

  // Constants: a new function per report would count as a changed finding.
  this._dismiss = () => { this.setProblem(undefined); };
  this._retry = () => { this._getCatalog()?.retry(); };

  // A catalog of the application may have failed before this editor was created.
  eventBus.on('diagram.init', () => { this._refresh(); });
  eventBus.on(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, () => { this._refresh(); });
  // Several editors can share one list of findings, which then outlives this one.
  eventBus.on('diagram.destroy', () => {
    this._unfollow?.();
    this._problem = undefined;
    this._report([]);
  });
}

FhirMappingFindings.$inject = [ 'eventBus', 'injector', 'translate' ];

/**
 * Whether the editor has a findings layer.
 *
 * @returns {boolean} `true` when findings are shown somewhere.
 */
FhirMappingFindings.prototype.isAvailable = function() {
  return Boolean(this._getDiagnostics());
};

/**
 * The current problem of the package form.
 *
 * @returns {PackageProblem | undefined} The problem.
 */
FhirMappingFindings.prototype.getProblem = function() {
  return this._problem;
};

/**
 * Report the problem of the package form, or withdraw it. A problem that is
 * solved already is not reported: another attempt was faster.
 *
 * @param {PackageProblem | undefined} problem - The problem; `undefined` when there is none any more.
 */
FhirMappingFindings.prototype.setProblem = function(problem) {
  if (problem === this._problem || problem?.isSolved?.(this._getCatalog())) return;
  this._problem = problem;
  this._update();
  for (const listener of [ ...this._listeners ]) listener(problem);
};

/**
 * Follow the problem of the package form. It can be withdrawn elsewhere, for
 * example with the button of the finding.
 *
 * @param {(problem: PackageProblem | undefined) => void} listener - Called after every change.
 * @returns {() => void} Ends the subscription.
 */
FhirMappingFindings.prototype.subscribe = function(listener) {
  this._listeners.add(listener);
  return () => { this._listeners.delete(listener); };
};

FhirMappingFindings.prototype._getDiagnostics = function() {
  return this._injector.get(DIAGNOSTICS_SERVICE, false);
};

FhirMappingFindings.prototype._getCatalog = function() {
  return this._injector.get('fhirMappingServices', false)?.catalog;
};

/** Bring the findings up to date after a change of the packages. */
FhirMappingFindings.prototype._refresh = function() {
  if (!this.isAvailable()) return;
  const catalog = this._getCatalog();
  // An application with services of its own may not fire the event, so the
  // catalog is followed as well, as the panel does.
  if (catalog !== this._followed) {
    this._unfollow?.();
    this._followed = catalog;
    this._unfollow = catalog?.subscribe?.(() => { this._refresh(); });
  }
  if (this._problem?.isSolved?.(catalog)) this.setProblem(undefined);
  else this._update();
};

FhirMappingFindings.prototype._update = function() {
  if (!this.isAvailable()) return;
  const dismiss = { label: this._translate('Dismiss'), onClick: this._dismiss };
  this._report([
    ...(this._problem ? [ toFinding(this._problem, dismiss) ] : []),
    ...this._getFailedPackages()
  ]);
};

/** A finding for every package that failed. While it is loaded again, the last failure stands. */
FhirMappingFindings.prototype._getFailedPackages = function() {
  const translate = this._translate;
  const catalog = this._getCatalog();
  const action = typeof catalog?.retry === 'function'
    ? { label: translate('Retry'), onClick: this._retry }
    : undefined;
  const failed = new Map();
  for (const pkg of getLoadState(catalog).packages) {
    const id = nameOf(pkg);
    if (pkg.status === 'failed') {
      failed.set(id, toFinding({
        cause: `package:${id}`,
        message: translate('Could not load {name}@{version}: {message}', {
          name: pkg.name,
          version: pkg.version,
          message: pkg.error?.message || translate('unknown error')
        }),
        error: pkg.error
      }, action));
    } else if (pkg.status === 'loading' && this._failed.has(id)) {
      failed.set(id, this._failed.get(id));
    }
  }
  this._failed = failed;
  return [ ...failed.values() ];
};

/**
 * Replace what this editor has reported, and nothing that another one did.
 * The same package in two editors that share the list is one finding: who
 * solves it withdraws it for both, until the other one reports again.
 */
FhirMappingFindings.prototype._report = function(findings) {
  const diagnostics = this._getDiagnostics();
  if (!diagnostics) return;
  const own = new Map(findings.map(finding => [ finding.key, finding ]));
  // A finding that stays keeps its place.
  const list = new Map(diagnostics.getBySource(FINDINGS_SOURCE)
    .filter(({ key }) => !this._reported.has(key) || own.has(key))
    .map(finding => [ finding.key, finding ]));
  for (const [ key, finding ] of own) list.set(key, finding);
  this._reported = new Set(own.keys());
  diagnostics.set(FINDINGS_SOURCE, [ ...list.values() ]);
};
