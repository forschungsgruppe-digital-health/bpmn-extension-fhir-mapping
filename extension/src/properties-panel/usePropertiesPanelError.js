import * as propertiesPanel from '@bpmn-io/properties-panel';
import { useErrors } from '@bpmn-io/properties-panel';
import { useEffect, useRef } from '@bpmn-io/properties-panel/preact/hooks';

/**
 * The messages of the panel by entry id: errors, warnings and notes. A message
 * is a text, which is an error, or an object with `severity` and `message`.
 *
 * @typedef {Record<string, string | object | Array<string | object>>} PanelMessages
 */

// Since 3.56.0 the panel keeps more than errors, and takes all messages with
// `propertiesPanel.setDiagnostics`. An older one ignores that event. It has no such
// export either, and some webpack 5 versions stop when the code names a missing export
// directly: so read it from a copy.
const { useAllDiagnostics } = { ...propertiesPanel };

const usePanelMessages = useAllDiagnostics || useErrors;

// The errors that this extension is sending at the moment, by event bus.
const sending = new WeakMap();

/**
 * Publish entry-owned errors through the properties panel error context.
 *
 * The properties panel event replaces the complete list. Preserve the messages
 * contributed by others, restore temporarily displaced host errors, and add the
 * own errors again when somebody else replaced the list without them.
 *
 * @param {Record<string, string | undefined | null>} localErrors - Errors owned
 *   by the calling entry, keyed by entry id; falsy values mean "no error".
 * @param {object} [eventBus] - The bpmn-js `eventBus` service.
 * @returns {Record<string, string>} All panel errors with the local ones applied.
 */
export function usePropertiesPanelErrors(localErrors, eventBus) {
  const panelErrors = useErrors();
  const panelMessages = usePanelMessages();
  const panelMessagesRef = useRef(panelMessages);
  const renderedMessagesRef = useRef(panelMessages);
  const publishedErrorsRef = useRef({});
  const displacedErrorsRef = useRef({});
  const isRejectedRef = useRef(false);
  const normalizedLocalErrors = normalizeErrors(localErrors);
  const localErrorsSignature = JSON.stringify(normalizedLocalErrors);

  // Until the panel has rendered what was published last, its list is the old one:
  // an own error in there would be taken for an error of the host.
  if (renderedMessagesRef.current !== panelMessages) {
    renderedMessagesRef.current = panelMessages;
    panelMessagesRef.current = panelMessages;
  }

  useEffect(() => {
    if (!eventBus?.on || !eventBus?.off) {
      return;
    }

    const handleMessages = (messages) => {
      const errors = getErrors(messages);
      for (const [id, publishedError] of Object.entries(publishedErrorsRef.current)) {
        if (errors[id] === publishedError) {
          continue;
        }

        if (errors[id]) {
          displacedErrorsRef.current[id] = errors[id];
        } else {
          delete displacedErrorsRef.current[id];
        }
      }

      // Somebody answers an own error at once with a list without it. To add it
      // again would go on without end, so wait for a list that is no answer.
      const sent = sending.get(eventBus);
      if (!sent) {
        isRejectedRef.current = false;
      } else if (Object.keys(publishedErrorsRef.current).some(id => sent[id] && !errors[id])) {
        isRejectedRef.current = true;
      }

      panelMessagesRef.current = messages;
    };
    const handleSetErrors = ({ errors }) => handleMessages(errors || {});
    const handleSetDiagnostics = ({ diagnostics }) => handleMessages(diagnostics || {});

    eventBus.on('propertiesPanel.setErrors', handleSetErrors);
    if (useAllDiagnostics) {
      eventBus.on('propertiesPanel.setDiagnostics', handleSetDiagnostics);
    }
    return () => {
      eventBus.off('propertiesPanel.setErrors', handleSetErrors);
      eventBus.off('propertiesPanel.setDiagnostics', handleSetDiagnostics);
    };
  }, [eventBus]);

  useEffect(() => {
    if (!eventBus) {
      return;
    }

    const currentErrors = getErrors(panelMessagesRef.current);
    const publishedErrors = publishedErrorsRef.current;
    const displacedErrors = displacedErrorsRef.current;
    const nextErrors = { ...currentErrors };
    let changed = false;

    for (const [id, publishedError] of Object.entries(publishedErrors)) {
      if (normalizedLocalErrors[id]) {
        continue;
      }

      if (currentErrors[id] === publishedError) {
        if (displacedErrors[id]) {
          nextErrors[id] = displacedErrors[id];
        } else {
          delete nextErrors[id];
        }
        changed = true;
      }

      delete publishedErrors[id];
      delete displacedErrors[id];
    }

    for (const [id, localError] of Object.entries(normalizedLocalErrors)) {
      if (!publishedErrors[id] && currentErrors[id] && currentErrors[id] !== localError) {
        displacedErrors[id] = currentErrors[id];
      }

      // A new error is published in any case, a known one only if none is there.
      const isMissing = publishedErrors[id] === localError
        ? !currentErrors[id] && !isRejectedRef.current
        : currentErrors[id] !== localError;
      publishedErrors[id] = localError;

      if (isMissing) {
        nextErrors[id] = localError;
        changed = true;
      }
    }

    if (changed) {
      publishErrors(eventBus, panelMessagesRef, nextErrors);
    }
  }, [eventBus, localErrorsSignature, panelMessages]);

  useEffect(() => {
    return () => {
      const currentErrors = getErrors(panelMessagesRef.current);
      const publishedErrors = publishedErrorsRef.current;
      const displacedErrors = displacedErrorsRef.current;
      const nextErrors = { ...currentErrors };
      let changed = false;

      for (const [id, publishedError] of Object.entries(publishedErrors)) {
        if (currentErrors[id] !== publishedError) {
          continue;
        }

        if (displacedErrors[id]) {
          nextErrors[id] = displacedErrors[id];
        } else {
          delete nextErrors[id];
        }
        changed = true;
      }

      if (eventBus && changed) {
        publishErrors(eventBus, panelMessagesRef, nextErrors);
      }
    };
  }, [eventBus]);

  const resolvedErrors = { ...panelErrors };

  for (const [id, publishedError] of Object.entries(publishedErrorsRef.current)) {
    if (!normalizedLocalErrors[id] && resolvedErrors[id] === publishedError) {
      delete resolvedErrors[id];
    }
  }

  return {
    ...resolvedErrors,
    ...normalizedLocalErrors
  };
}

function normalizeErrors(errors = {}) {
  return Object.fromEntries(
    Object.entries(errors).filter(([, error]) => Boolean(error))
  );
}

const isError = (message) => ![ 'info', 'warning' ].includes(message.severity);

/**
 * @param {PanelMessages} messages - Messages of the panel.
 * @returns {Record<string, string>} The first error of every entry that has one, as the panel gives it.
 */
function getErrors(messages) {
  return normalizeErrors(Object.fromEntries(Object.entries(messages || {}).map(([ id, value ]) => {
    const error = [ value ].flat().filter(Boolean).find(isError);
    return [ id, typeof error === 'object' ? error.message : error ];
  })));
}

/**
 * @param {PanelMessages} messages - Messages of the panel.
 * @param {Record<string, string>} errors - The error of every entry that is to have one.
 * @returns {PanelMessages} The messages with these errors; warnings and notes stay.
 */
function replaceErrors(messages, errors) {
  const before = getErrors(messages);
  const ids = new Set([ ...Object.keys(messages), ...Object.keys(errors) ]);
  return Object.fromEntries([ ...ids ].map(id => {
    const known = [ messages[id] ].flat().filter(Boolean);
    if (before[id] === errors[id]) return [ id, known ];
    const others = known.filter(message => !isError(message));
    return [ id, errors[id] ? [ { severity: 'error', message: errors[id] }, ...others ] : others ];
  }).filter(([ , entryMessages ]) => entryMessages.length));
}

function publishErrors(eventBus, panelMessagesRef, errors) {
  const messages = useAllDiagnostics ? replaceErrors(panelMessagesRef.current, errors) : errors;
  panelMessagesRef.current = messages;
  sending.set(eventBus, errors);
  try {
    if (useAllDiagnostics) {
      eventBus.fire('propertiesPanel.setDiagnostics', { diagnostics: messages });
    } else {
      eventBus.fire('propertiesPanel.setErrors', { errors });
    }
  } finally {
    sending.delete(eventBus);
  }
}
