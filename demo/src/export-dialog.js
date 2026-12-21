// The export preview: the warnings of the export and the generated XML, with
// download and copy. A native <dialog>, so focus handling and Escape come
// from the browser.

const dialog = document.querySelector('#export-dialog');
const title = document.querySelector('#export-title');
const summary = document.querySelector('#export-summary');
const warningList = document.querySelector('#export-warnings');
const noWarnings = document.querySelector('#export-no-warnings');
const warningsTitle = document.querySelector('#export-warnings-title');
const preview = document.querySelector('#export-preview');
const copyButton = document.querySelector('#export-copy');

let current = null;

document.querySelector('#export-close').addEventListener('click', () => dialog.close());
document.querySelector('#export-download').addEventListener('click', () => {
  if (current) current.download(current.xml, current.fileName);
});
copyButton.addEventListener('click', async () => {
  if (!current) return;
  try {
    await navigator.clipboard.writeText(current.xml);
    copyButton.textContent = 'Copied';
  } catch {
    copyButton.textContent = 'Copy failed';
  }
  setTimeout(() => { copyButton.textContent = 'Copy'; }, 1500);
});

/**
 * Show an export result.
 *
 * @param {object} result - What to show.
 * @param {string} result.title - Dialog title.
 * @param {string} result.summary - One sentence about the output.
 * @param {string} result.xml - The generated FHIR XML.
 * @param {Array<{ code: string, elementId?: string, message: string }>} result.warnings - Export warnings.
 * @param {string} result.fileName - File name for the download.
 * @param {(content: string, name: string) => void} result.download - Download function.
 * @param {(elementId: string) => boolean} [result.onSelectElement] - Selects a BPMN element in the diagram.
 */
export function showExport(result) {
  current = result;
  title.textContent = result.title;
  summary.textContent = result.summary;
  preview.textContent = result.xml;

  warningsTitle.textContent = `Warnings (${result.warnings.length})`;
  noWarnings.hidden = result.warnings.length > 0;
  warningList.replaceChildren(...result.warnings.map(warning => {
    const item = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = warning.code;
    item.append(code);
    if (warning.elementId) {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'link';
      element.textContent = warning.elementId;
      element.title = 'Select this element in the diagram';
      element.addEventListener('click', () => {
        if (result.onSelectElement?.(warning.elementId)) dialog.close();
      });
      item.append(' ', element);
    }
    item.append(` — ${warning.message}`);
    return item;
  }));

  if (!dialog.open) dialog.showModal();
  preview.scrollTop = 0;
}
