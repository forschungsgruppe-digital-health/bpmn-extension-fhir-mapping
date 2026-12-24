import EventBus from 'diagram-js/lib/core/EventBus.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FhirPackageError } from '../../src/fhir/index.js';
import FhirMappingFindings, { FINDINGS_SOURCE } from '../../src/properties-panel/FhirMappingFindings.js';
import { createFindingsStub } from '../helpers/findings-stub.js';
import { translate } from '../helpers/properties-panel-mocks.js';

const CORE = { name: 'hl7.fhir.r4.core', version: '4.0.1' };
const offline = new FhirPackageError('The registry could not be reached.', {
  kind: 'network', url: 'https://registry.example/hl7.fhir.r4.core/4.0.1'
});

let diagnostics;
let catalog;

/** An editor with the service, or without a findings layer. */
function createEditor({ withDiagnostics = true } = {}) {
  const eventBus = new EventBus();
  const services = {
    fhirMappingServices: { catalog },
    ...(withDiagnostics && { bpmPlusDiagnostics: diagnostics })
  };
  const findings = new FhirMappingFindings(eventBus, { get: name => services[name] ?? null }, translate);
  return { eventBus, findings, services };
}

/** What the catalog says about its packages, and that it changed. */
function changePackages(eventBus, packages, loaded = []) {
  catalog.packages = packages;
  catalog.loaded = loaded;
  return eventBus.fire('fhirMapping.packages.changed', {});
}

const reported = () => diagnostics.getBySource(FINDINGS_SOURCE);

beforeEach(() => {
  diagnostics = createFindingsStub();
  catalog = {
    packages: [],
    loaded: [],
    getLoadState: () => ({ status: 'ready', versions: [], packages: catalog.packages }),
    listPackages: () => catalog.loaded,
    retry: vi.fn(async () => {})
  };
});

describe('packages that failed to load', () => {
  it('are findings of the application, with a button that tries again', () => {
    const { eventBus } = createEditor();
    changePackages(eventBus, [ { ...CORE, status: 'failed', error: offline } ]);

    expect(reported()).toEqual([ {
      source: 'fhir-mapping',
      key: 'fhir-mapping:package:hl7.fhir.r4.core@4.0.1',
      severity: 'warning',
      scope: { type: 'application' },
      message: 'Could not load hl7.fhir.r4.core@4.0.1: The registry could not be reached.',
      detail: 'https://registry.example/hl7.fhir.r4.core/4.0.1',
      action: { label: 'Retry', onClick: expect.any(Function) }
    } ]);
    expect(reported()[0].action.onClick()).toBeUndefined();
    expect(catalog.retry).toHaveBeenCalledOnce();
  });

  it('stay while they are loaded again, and go away when they are there or not needed any more', () => {
    const { eventBus } = createEditor();
    changePackages(eventBus, [ { ...CORE, status: 'loading' } ]);
    expect(reported()).toEqual([]);

    changePackages(eventBus, [ { ...CORE, status: 'failed', error: offline } ]);
    const [ failure ] = reported();
    changePackages(eventBus, [ { ...CORE, status: 'loading' } ]);
    expect(reported()).toEqual([ failure ]);
    // the same function, or every report would count as a change
    expect(reported()[0].action.onClick).toBe(failure.action.onClick);

    changePackages(eventBus, [ { ...CORE, status: 'loaded' } ]);
    expect(reported()).toEqual([]);
    changePackages(eventBus, [ { ...CORE, status: 'loading' } ]);
    expect(reported()).toEqual([]);

    changePackages(eventBus, [ { ...CORE, status: 'failed', error: offline } ]);
    changePackages(eventBus, []);
    expect(reported()).toEqual([]);
  });

  it('are reported by an editor that is created later', () => {
    catalog.packages = [ { ...CORE, status: 'failed', error: offline } ];
    const { eventBus } = createEditor();
    eventBus.fire('diagram.init');
    expect(reported()).toHaveLength(1);
  });

  it.each([
    [ 'warning', { kind: 'timeout' } ],
    [ 'warning', { kind: 'http', status: 503 } ],
    [ 'error', { kind: 'http', status: 401 } ],
    [ 'error', { kind: 'not-found', status: 404 } ],
    [ 'error', { kind: 'format' } ]
  ])('are of the severity %s for %o', (severity, details) => {
    const { eventBus } = createEditor();
    changePackages(eventBus, [ { ...CORE, status: 'failed', error: new FhirPackageError('Failed.', details) } ]);
    expect(reported()[0].severity).toBe(severity);
    expect(reported()[0].detail).toBe(details.status && `HTTP ${details.status}`);
  });

  it('need neither a reason nor a catalog that can try again', () => {
    delete catalog.retry;
    const { eventBus } = createEditor();
    changePackages(eventBus, [ { ...CORE, status: 'failed' } ]);
    expect(reported()).toEqual([ {
      source: 'fhir-mapping',
      key: 'fhir-mapping:package:hl7.fhir.r4.core@4.0.1',
      severity: 'error',
      scope: { type: 'application' },
      message: 'Could not load hl7.fhir.r4.core@4.0.1: unknown error'
    } ]);
  });
});

describe('a problem of the package form', () => {
  const missing = { name: 'synthetic.missing.ig', version: '9.9.9' };
  const problem = {
    cause: 'package:synthetic.missing.ig@9.9.9',
    message: 'Could not load synthetic.missing.ig@9.9.9: Not found',
    error: new FhirPackageError('Not found', { kind: 'not-found', status: 404 }),
    isSolved: current => current.loaded.includes(missing)
  };

  it('is a finding that the user can dismiss', () => {
    const { findings } = createEditor();
    const listener = vi.fn();
    const unsubscribe = findings.subscribe(listener);
    findings.setProblem(problem);
    expect(reported()).toMatchObject([ {
      key: 'fhir-mapping:package:synthetic.missing.ig@9.9.9',
      severity: 'error',
      scope: { type: 'application' },
      message: problem.message,
      action: { label: 'Dismiss' }
    } ]);
    expect(listener).toHaveBeenLastCalledWith(problem);

    reported()[0].action.onClick();
    expect(reported()).toEqual([]);
    expect(findings.getProblem()).toBeUndefined();
    expect(listener).toHaveBeenLastCalledWith(undefined);

    unsubscribe();
    findings.setProblem(problem);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('is over when the package comes in another way', () => {
    const { eventBus, findings } = createEditor();
    findings.setProblem(problem);
    changePackages(eventBus, [], [ CORE ]);
    expect(reported()).toHaveLength(1);
    changePackages(eventBus, [], [ missing ]);
    expect(reported()).toEqual([]);
    expect(findings.getProblem()).toBeUndefined();
  });

  it('is not reported when another attempt was faster', () => {
    catalog.loaded = [ missing ];
    const { findings } = createEditor();
    findings.setProblem(problem);
    expect(reported()).toEqual([]);
    expect(findings.getProblem()).toBeUndefined();
  });

  it('is one finding together with the same package of the catalog', () => {
    const { eventBus, findings } = createEditor();
    findings.setProblem(problem);
    changePackages(eventBus, [ { ...missing, status: 'failed', error: offline } ]);
    expect(reported()).toHaveLength(1);
    expect(reported()[0].action.label).toBe('Retry');
  });
});

describe('the catalog of an application with services of its own', () => {
  const failed = [ { ...CORE, status: 'failed', error: offline } ];

  /** A catalog that tells its subscribers, while nobody fires the event of the bus. */
  function followable() {
    const listeners = new Set();
    const own = {
      ...catalog,
      packages: [],
      getLoadState: () => ({ status: 'ready', versions: [], packages: own.packages }),
      subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      change(packages) { own.packages = packages; listeners.forEach(listener => listener()); },
      listeners
    };
    return own;
  }

  it('is followed until the editor is gone', () => {
    catalog = followable();
    const { eventBus } = createEditor();
    eventBus.fire('diagram.init');
    catalog.change(failed);
    expect(reported()).toHaveLength(1);
    catalog.change([ { ...CORE, status: 'loaded' } ]);
    expect(reported()).toEqual([]);

    eventBus.fire('diagram.destroy');
    expect(catalog.listeners.size).toBe(0);
  });

  it('can be replaced', () => {
    const first = catalog = followable();
    const { eventBus, services } = createEditor();
    eventBus.fire('diagram.init');
    first.change(failed);
    const second = services.fhirMappingServices.catalog = followable();
    eventBus.fire('fhirMapping.packages.changed', {});
    expect(reported()).toEqual([]);
    expect(first.listeners.size).toBe(0);
    second.change(failed);
    expect(reported()).toHaveLength(1);
  });

  it('is left alone without a findings layer', () => {
    catalog = followable();
    createEditor({ withDiagnostics: false }).eventBus.fire('diagram.init');
    expect(catalog.listeners.size).toBe(0);
  });
});

describe('the findings of other editors and sources', () => {
  it('stay when several editors share one list', () => {
    const first = createEditor();
    const second = createEditor();
    first.findings.setProblem({ cause: 'fhir-version', message: 'First' });
    second.findings.setProblem({ cause: 'package-name', message: 'Second' });
    expect(reported().map(({ message }) => message)).toEqual([ 'First', 'Second' ]);

    // Each finding keeps its place, whoever reports next.
    first.eventBus.fire('fhirMapping.packages.changed', {});
    expect(reported().map(({ message }) => message)).toEqual([ 'First', 'Second' ]);

    second.findings.setProblem(undefined);
    expect(reported().map(({ message }) => message)).toEqual([ 'First' ]);
    first.eventBus.fire('diagram.destroy');
    expect(reported()).toEqual([]);
  });
});

it('does not stop the events it listens to', () => {
  const { eventBus } = createEditor();
  const listener = vi.fn();
  eventBus.on([ 'diagram.init', 'fhirMapping.packages.changed', 'diagram.destroy' ], 1, () => { listener(); });
  eventBus.fire('diagram.init');
  changePackages(eventBus, []);
  eventBus.fire('diagram.destroy');
  expect(listener).toHaveBeenCalledTimes(3);
});

describe('without a findings layer', () => {
  it('nothing is reported and nothing fails', () => {
    const { eventBus, findings } = createEditor({ withDiagnostics: false });
    expect(findings.isAvailable()).toBe(false);
    eventBus.fire('diagram.init');
    changePackages(eventBus, [ { ...CORE, status: 'failed', error: offline } ]);
    eventBus.fire('diagram.destroy');
    expect(reported()).toEqual([]);
  });
});
