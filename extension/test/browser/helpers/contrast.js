// Contrast of what a browser has drawn, after WCAG 2.2: the relative luminance
// of two colours and their ratio (1 to 21).
//
// Colours are read from the computed style. A background can be transparent
// or translucent, and an element can be faded with `opacity`; what is seen is
// the layers painted over each other down to the first opaque one, or to the
// white of the page.

const WHITE = [ 255, 255, 255, 1 ];
let probe;

/** A CSS colour as `[ red, green, blue, alpha ]`, whatever notation the browser reports it in. */
export function parseColor(text) {
  probe ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000';
  probe.fillStyle = text;
  probe.fillRect(0, 0, 1, 1);
  const [ red, green, blue, alpha ] = probe.getImageData(0, 0, 1, 1).data;
  // The canvas holds the colour multiplied with nothing: read it back as painted on transparent.
  return [ red, green, blue, alpha / 255 ];
}

/** Paint `top` over the opaque colour `bottom`. */
export function over(top, bottom) {
  const alpha = top[3];
  return [ 0, 1, 2 ].map(channel => top[channel] * alpha + bottom[channel] * (1 - alpha)).concat(1);
}

/** Relative luminance of an opaque colour. */
export function luminance([ red, green, blue ]) {
  const [ r, g, b ] = [ red, green, blue ].map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of two opaque colours. */
export function contrast(a, b) {
  const [ lighter, darker ] = [ luminance(a), luminance(b) ].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The ancestors of an element, itself first. SVG and HTML alike. */
function lineage(element) {
  const chain = [];
  for (let node = element; node instanceof Element; node = node.parentElement) chain.push(node);
  return chain;
}

/**
 * The colour behind the content of an element: the backgrounds of the element
 * and its ancestors, painted over each other on a white page. `opacity` fades
 * the background of the element that has it and of everything inside.
 */
export function backgroundOf(element) {
  const layers = [];
  let opacity = 1;
  const chain = lineage(element);
  // From the element outwards an opacity applies to the layers passed already.
  for (const node of chain) {
    const style = getComputedStyle(node);
    const color = parseColor(style.backgroundColor);
    layers.push({ color, node });
    const own = Number(style.opacity);
    if (own < 1) {
      for (const layer of layers) layer.color = [ ...layer.color.slice(0, 3), layer.color[3] * own ];
      opacity *= own;
    }
  }
  return { color: layers.reduceRight((below, layer) => over(layer.color, below), WHITE), opacity };
}

/** The product of the opacities of an element and its ancestors. */
export function opacityOf(element) {
  return lineage(element).reduce((product, node) => product * Number(getComputedStyle(node).opacity), 1);
}

/** Contrast of a colour of an element (a CSS colour text) with what is behind the element. */
export function contrastOn(element, colorText, behind = backgroundOf(element.parentElement || element).color) {
  const color = parseColor(colorText);
  const seen = over([ ...color.slice(0, 3), color[3] * opacityOf(element) ], behind);
  return contrast(seen, behind);
}

/** Whether a field is empty and shows its placeholder. */
export const showsPlaceholder = (element) => element.matches('input, textarea') && !element.value && Boolean(element.placeholder);

/** Contrast of the text of an element, or of its placeholder, with the background it stands on. */
export function textContrast(element) {
  const behind = backgroundOf(element).color;
  const placeholder = showsPlaceholder(element) && getComputedStyle(element, '::placeholder');
  const color = parseColor((placeholder || getComputedStyle(element)).color);
  const opacity = opacityOf(element) * (placeholder ? Number(placeholder.opacity) : 1);
  return contrast(over([ ...color.slice(0, 3), color[3] * opacity ], behind), behind);
}

/** Elements inside `root` that show text of their own and are drawn. */
export function textElements(root) {
  return [ ...root.querySelectorAll('*') ].filter(element => {
    const own = [ ...element.childNodes ].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    const field = element.matches('input, select, textarea') && (element.value || element.placeholder);
    if (!own && !field) return false;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && style.visibility === 'visible' && style.display !== 'none';
  });
}
