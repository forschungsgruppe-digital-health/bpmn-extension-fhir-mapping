/**
 * Writing XML by hand, for the serialisers of this package.
 *
 * @module core/xml
 */

/**
 * Escape a string for use as an XML attribute value. Line breaks and tabs
 * are written as character references, because XML attribute-value
 * normalisation would otherwise turn them into spaces. Characters that XML 1.0
 * cannot represent are removed.
 *
 * @param {string} value - Raw value.
 * @returns {string} Escaped value.
 * @internal
 */
export function escapeXmlAttribute(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}
