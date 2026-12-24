/** Space between the diagram and the edges of the canvas, in pixels. */
const MARGIN = 24;

/**
 * Show the whole diagram beside the palette, or below it where the palette is a
 * bar at the top (narrow screens, see style.css). `canvas.zoom('fit-viewport')`
 * does not know that the palette lies over the canvas: a wide diagram would
 * begin underneath it.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler with an open diagram.
 */
function fitDiagram(modeler) {
  const canvas = modeler.get('canvas');
  const container = canvas.getContainer();
  // The canvas may have another size than when the diagram was opened, and
  // the palette has one or two columns, depending on the height.
  canvas.resized();
  canvas.zoom('fit-viewport');

  const { inner, outer } = canvas.viewbox();
  if (!inner.width || !inner.height) return;

  const area = container.getBoundingClientRect();
  const palette = container.querySelector('.djs-palette')?.getBoundingClientRect();
  const isBar = palette && palette.width > area.width / 2;
  const left = palette && !isBar ? palette.right - area.left : 0;
  const top = isBar ? palette.bottom - area.top : 0;
  const width = outer.width - left - 2 * MARGIN;
  const height = outer.height - top - 2 * MARGIN;
  if (width <= 0 || height <= 0) return;

  const scale = Math.min(width / inner.width, height / inner.height, 1);
  // The middle of the diagram goes to the middle of the free area.
  canvas.viewbox({
    x: inner.x + inner.width / 2 - (left + MARGIN + width / 2) / scale,
    y: inner.y + inner.height / 2 - (top + MARGIN + height / 2) / scale,
    width: outer.width / scale,
    height: outer.height / scale
  });
}

/**
 * Fit the diagram on request, and again whenever the canvas changes its size,
 * for example when a phone is turned. Once the user has zoomed or moved the
 * diagram, a new size only updates the canvas and keeps what the user chose.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler to watch.
 * @returns {() => void} Fits the open diagram; call it after opening one.
 */
export function connectDiagramFit(modeler) {
  const canvas = modeler.get('canvas');
  let fitting = false;
  let fitted = false;

  modeler.get('eventBus').on('canvas.viewbox.changing', () => {
    if (!fitting) fitted = false;
  });

  function fit() {
    fitting = true;
    try {
      fitDiagram(modeler);
      fitted = true;
    } finally {
      fitting = false;
    }
  }

  new ResizeObserver(() => {
    if (fitted) fit();
    else canvas.resized();
  }).observe(canvas.getContainer());

  return fit;
}
