/**
 * Building tar archives for the tests, in plain JavaScript: it runs in Node.js
 * and in a browser (`test/browser/`).
 */

const encoder = new TextEncoder();
const BLOCK = 512;

function octal(value, length) {
  return value.toString(8).padStart(length - 1, '0') + '\0';
}

function header({ name, size, type = '0', prefix = '', ustar = true }) {
  const block = new Uint8Array(BLOCK);
  const put = (text, offset) => block.set(encoder.encode(text), offset);
  put(name, 0);
  put(octal(0o644, 8), 100);
  put(octal(0, 8), 108);
  put(octal(0, 8), 116);
  put(octal(size, 12), 124);
  put(octal(0, 12), 136);
  put('        ', 148);
  put(type, 156);
  if (ustar) {
    put('ustar\0', 257);
    put('00', 263);
    put(prefix, 345);
  }
  let sum = 0;
  for (const byte of block) sum += byte;
  put(octal(sum, 7) + ' ', 148);
  return block;
}

function padded(bytes) {
  const out = new Uint8Array(Math.ceil(bytes.length / BLOCK) * BLOCK);
  out.set(bytes);
  return out;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Build an uncompressed tar archive.
 *
 * @param {Array<{ name: string, content?: string | Uint8Array, type?: string, prefix?: string,
 *   pax?: boolean, longName?: boolean, ustar?: boolean }>} entries
 */
export function tar(entries, { end = true } = {}) {
  const parts = [];
  for (const entry of entries) {
    const content = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content || new Uint8Array(0);
    let { name } = entry;
    if (entry.pax) {
      const record = ` path=${name}\n`;
      let length = record.length + 1;
      length = String(length + String(length).length - 1).length === String(length).length
        ? length + String(length).length - 1
        : length + String(length).length;
      const body = encoder.encode(`${length}${record}`);
      parts.push(header({ name: 'PaxHeader', size: body.length, type: 'x' }), padded(body));
      name = 'truncated-name';
    } else if (entry.longName) {
      const body = encoder.encode(`${name}\0`);
      parts.push(header({ name: '././@LongLink', size: body.length, type: 'L' }), padded(body));
      name = 'truncated-name';
    }
    parts.push(header({ name, size: content.length, type: entry.type, prefix: entry.prefix, ustar: entry.ustar }));
    parts.push(padded(content));
  }
  if (end) parts.push(new Uint8Array(BLOCK * 2));
  return concat(parts);
}
