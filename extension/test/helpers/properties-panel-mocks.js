import { h } from 'preact';
import { useRef } from 'preact/hooks';

/**
 * Mock implementations for the properties-panel libraries, shared by the UI
 * tests. Usage (the factories must be referenced from `vi.mock` calls of the
 * test file, which vitest hoists):
 *
 *   const serviceState = vi.hoisted(() => ({ current: {} }));
 *   vi.mock('bpmn-js-properties-panel', () => mockUseService(serviceState));
 *   vi.mock('@bpmn-io/properties-panel/preact/hooks', () => import('preact/hooks'));
 *   vi.mock('@bpmn-io/properties-panel', () => mockPropertiesPanel(serviceState));
 */

export function mockUseService(serviceState) {
  return {
    useService(name, strict = true) {
      if (name in serviceState.current) {
        return serviceState.current[name];
      }
      if (strict === false) {
        return undefined;
      }
      throw new Error(`Missing mocked service: ${name}`);
    }
  };
}

export function mockPropertiesPanel(serviceState) {
  return {
    ToggleSwitchEntry(props) {
      return h('div', {
        class: 'bio-properties-panel-entry bio-properties-panel-toggle-switch-entry',
        'data-entry-id': props.id,
        'data-inline': String(props.inline)
      }, [
        h('label', {
          class: 'bio-properties-panel-label',
          htmlFor: `bio-properties-panel-${props.id}`
        }, props.label),
        h('input', {
          id: `bio-properties-panel-${props.id}`,
          type: 'checkbox',
          checked: props.getValue(props.element),
          onChange: (event) => props.setValue(event.target.checked)
        })
      ]);
    },
    useError(id) {
      return serviceState.current.panelErrors?.[id];
    },
    useErrors() {
      return serviceState.current.panelErrors || {};
    },
    // Tested with the real panel in FhirMappingModule.integration.test.js.
    useShowEntryEvent() {
      return useRef();
    }
  };
}

export function translate(template, replacements = {}) {
  return template.replace(/{([^}]+)}/g, (_, key) => replacements[key] ?? `{${key}}`);
}
