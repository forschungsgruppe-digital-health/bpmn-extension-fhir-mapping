/** Space between the diagram and the edges of the canvas, in pixels. */
const MARGIN = 24;

/**
 * Show the whole diagram beside the palette. `canvas.zoom('fit-viewport')`
 * does not know that the palette lies over the canvas: a wide diagram would
 * begin underneath it.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler with an open diagram.
 */
export function fitDiagram(modeler) {
  const canvas = modeler.get('canvas');
  const container = canvas.getContainer();
  // The canvas may have another size than when the diagram was opened, and
  // the palette has one or two columns, depending on the height.
  canvas.resized();
  canvas.zoom('fit-viewport');

  const { inner, outer } = canvas.viewbox();
  if (!inner.width || !inner.height) return;

  const palette = container.querySelector('.djs-palette');
  const covered = palette
    ? palette.getBoundingClientRect().right - container.getBoundingClientRect().left
    : 0;
  const width = outer.width - covered - 2 * MARGIN;
  const height = outer.height - 2 * MARGIN;
  if (width <= 0 || height <= 0) return;

  const scale = Math.min(width / inner.width, height / inner.height, 1);
  // The middle of the diagram goes to the middle of the free area.
  const middle = covered + MARGIN + width / 2;
  canvas.viewbox({
    x: inner.x + inner.width / 2 - middle / scale,
    y: inner.y + inner.height / 2 - outer.height / 2 / scale,
    width: outer.width / scale,
    height: outer.height / scale
  });
}
