/**
 * German texts of the user interface. The keys are the English texts the
 * extension hands to the bpmn-js `translate` service; `{name}` marks a value
 * that is filled in. A test keeps the keys in step with the sources.
 *
 * FHIR terms that German-speaking implementers use in English (Mapping,
 * Extension, Request, Event, Definition) stay as they are.
 *
 * @module i18n/de
 */

/**
 * German texts of the user interface, by English text.
 *
 * @type {Readonly<Record<string, string>>}
 * @category Translations
 */
export default Object.freeze({
  // Group, switches and badge
  'FHIR mapping': 'FHIR-Mapping',
  'Show FHIR mappings as BPMN comments': 'FHIR-Mappings als BPMN-Kommentare anzeigen',
  'Show FM badges': 'FM-Badges anzeigen',
  '{count} FHIR mapping(s)': '{count} FHIR-Mapping(s)',
  '{count} FHIR mapping(s) for {versions}': '{count} FHIR-Mapping(s) für {versions}',

  // List of mappings
  'FHIR mappings': 'FHIR-Mappings',
  'FHIR mappings of the process': 'FHIR-Mappings des Prozesses',
  'No FHIR mapping yet.': 'Noch kein FHIR-Mapping.',
  '+ Add mapping': '+ Mapping hinzufügen',
  'No FHIR catalog is configured; mappings cannot be searched.':
    'Es ist kein FHIR-Katalog konfiguriert; Mappings können nicht gesucht werden.',
  'Edit': 'Bearbeiten',
  'Close': 'Schließen',
  'Remove': 'Entfernen',
  'Cancel': 'Abbrechen',
  'Edit mapping {name}': 'Mapping {name} bearbeiten',
  'Close mapping {name}': 'Mapping {name} schließen',
  'Remove mapping {name}': 'Mapping {name} entfernen',
  'Profile': 'Profil',
  '{count} extension(s)': '{count} Extension(s)',
  '{count} element mapping(s)': '{count} Element-Mapping(s)',
  'Package not loaded': 'Paket nicht geladen',
  'FHIR version not loaded': 'FHIR-Version nicht geladen',
  'The package {package} is not loaded. The mapping stays as it is and can be edited.':
    'Das Paket {package} ist nicht geladen. Das Mapping bleibt unverändert und kann bearbeitet werden.',
  'No package for FHIR {version} is loaded. The mapping stays as it is and can be edited.':
    'Für FHIR {version} ist kein Paket geladen. Das Mapping bleibt unverändert und kann bearbeitet werden.',
  'An element mapping refers to a missing terminology annotation':
    'Ein Element-Mapping verweist auf eine fehlende Terminologie-Annotation',
  'Warning: an element mapping refers to a missing terminology annotation':
    'Warnung: Ein Element-Mapping verweist auf eine fehlende Terminologie-Annotation',
  'The mapping could not be changed.': 'Das Mapping konnte nicht geändert werden.',
  'An extension belongs to a mapping. Open the mapping it applies to with "Edit", then select the extension.':
    'Eine Extension gehört zu einem Mapping. Öffnen Sie das betreffende Mapping mit „Bearbeiten“ und wählen Sie dann die Extension aus.',
  'This extension is already part of the mapping.': 'Diese Extension gehört bereits zum Mapping.',
  'Map for': 'Mappen für',
  'Map a result for FHIR {version}, where it is defined':
    'Ein Ergebnis für FHIR {version} mappen, sofern es dort definiert ist',
  'Search FHIR resources and profiles': 'FHIR-Ressourcen und -Profile suchen',

  // Editor of a mapping
  'Label': 'Bezeichnung',
  'Role': 'Rolle',
  'input': 'Eingabe',
  'output': 'Ausgabe',
  '– not set –': '– nicht gesetzt –',
  '{role} (unknown role)': '{role} (unbekannte Rolle)',
  'Profile (canonical URL)': 'Profil (kanonische URL)',
  'FHIR version': 'FHIR-Version',
  '(not loaded)': '(nicht geladen)',
  'Package': 'Paket',
  'FHIR extensions': 'FHIR-Extensions',
  'Remove extension {name}': 'Extension {name} entfernen',
  '+ Add extension from catalog': '+ Extension aus dem Katalog hinzufügen',
  'Search FHIR extensions': 'FHIR-Extensions suchen',
  'Extension URL': 'URL der Extension',
  'Add extension': 'Extension hinzufügen',
  'Enter the canonical URL of the extension.': 'Geben Sie die kanonische URL der Extension ein.',
  'Element mappings': 'Element-Mappings',
  'annotation': 'Annotation',
  'Annotation "{id}" was not found on this element.': 'Die Annotation „{id}“ wurde an diesem Element nicht gefunden.',
  'This path names no element of {type}.': 'Dieser Pfad nennt kein Element von {type}.',
  'Remove element mapping {path}': 'Element-Mapping {path} entfernen',
  '+ Add element mapping': '+ Element-Mapping hinzufügen',
  'Add element mapping': 'Element-Mapping hinzufügen',
  'Element path': 'Elementpfad',
  'Type.element': 'Typ.element',
  'Enter a FHIR element path, for example {example}.': 'Geben Sie einen FHIR-Elementpfad ein, zum Beispiel {example}.',
  'Bound to': 'Gebunden an',
  'Fixed value': 'Fester Wert',
  'Terminology annotation': 'Terminologie-Annotation',
  'Select a terminology annotation.': 'Wählen Sie eine Terminologie-Annotation aus.',
  'Value': 'Wert',
  'Enter a value.': 'Geben Sie einen Wert ein.',
  'system|code': 'System|Code',
  'Value type': 'Datentyp des Werts',

  // Search and filters
  'Name, title, type or URL': 'Name, Titel, Typ oder URL',
  'Search results': 'Suchergebnisse',
  'Searching…': 'Suche läuft …',
  '{count} result(s)': '{count} Ergebnis(se)',
  'Showing {count} of {total} results': '{count} von {total} Ergebnissen werden angezeigt',
  'No matching FHIR definitions found.': 'Keine passenden FHIR-Definitionen gefunden.',
  'No matching FHIR definitions found in the loaded packages.':
    'In den geladenen Paketen wurden keine passenden FHIR-Definitionen gefunden.',
  'FHIR packages are still loading…': 'FHIR-Pakete werden noch geladen …',
  'The FHIR catalog search failed: {message}': 'Die Suche im FHIR-Katalog ist fehlgeschlagen: {message}',
  'Is mapped for {version} ({package})': 'Ist für {version} gemappt ({package})',
  'Filter': 'Filter',
  'All': 'Alle',
  'No grouping': 'Keine Gruppierung',
  'More filters': 'Weitere Filter',
  'More filters ({count} set)': 'Weitere Filter ({count} gesetzt)',
  'Clear filters': 'Filter zurücksetzen',
  'Not stated': 'Nicht angegeben',
  'Kind': 'Art',
  'Resource': 'Ressource',
  'Extension': 'Extension',
  'Workflow pattern': 'Workflow-Muster',
  'Category': 'Kategorie',
  'Resource type': 'Ressourcentyp',
  'Maturity': 'Reifegrad',
  'FMM {level}': 'FMM {level}',
  'Standards status': 'Standardstatus',

  // FHIR versions and packages
  'FHIR versions': 'FHIR-Versionen',
  'FHIR {version}': 'FHIR {version}',
  'FHIR {version}, the default for new mappings': 'FHIR {version}, die Vorgabe für neue Mappings',
  'Could not switch the FHIR version: {message}': 'Die FHIR-Version konnte nicht umgeschaltet werden: {message}',
  'FHIR packages': 'FHIR-Pakete',
  'No FHIR package is loaded.': 'Es ist kein FHIR-Paket geladen.',
  'The FHIR packages are not loaded yet.': 'Die FHIR-Pakete sind noch nicht geladen.',
  'Load FHIR packages': 'FHIR-Pakete laden',
  'Loading FHIR packages…': 'FHIR-Pakete werden geladen …',
  'FHIR packages loaded.': 'FHIR-Pakete geladen.',
  'Loading…': 'Wird geladen …',
  'Retry': 'Erneut versuchen',
  'Dismiss': 'Schließen',
  'not loaded': 'nicht geladen',
  'loading…': 'wird geladen …',
  'failed': 'fehlgeschlagen',
  '{count} definition(s)': '{count} Definition(en)',
  'version not active': 'Version nicht aktiv',
  'licence: {license}': 'Lizenz: {license}',
  'no licence declared': 'keine Lizenz angegeben',
  'Load FHIR package': 'FHIR-Paket laden',
  'Package name': 'Paketname',
  'Package version': 'Paketversion',
  'latest': 'neueste',
  'Load package': 'Paket laden',
  'Enter a package name, for example hl7.fhir.us.core. The version is optional; without one the newest release is loaded.':
    'Geben Sie einen Paketnamen ein, zum Beispiel hl7.fhir.us.core. Die Version ist optional; ohne Angabe wird die neueste Version geladen.',
  'Loaded {name}@{version}.': '{name}@{version} geladen.',
  'Loaded {name}@{version}: {count} definition(s).': '{name}@{version} geladen: {count} Definition(en).',
  'Loaded {name}@{version}, but it has no definitions of the configured kinds ({kinds}).':
    '{name}@{version} geladen, das Paket enthält jedoch keine Definitionen der konfigurierten Arten ({kinds}).',
  'Switch on {version} to use them.': 'Schalten Sie {version} ein, um sie zu verwenden.',
  'Could not load {name}@{version}: {message}': '{name}@{version} konnte nicht geladen werden: {message}',
  'unknown error': 'unbekannter Fehler'
});
