import { describe, expect, it } from 'vitest';
import { readTarArchive } from '../../src/fhir/tar.js';
import { chunkedStream, tar, tgz } from './helpers/packages.js';

const decoder = new TextDecoder();

async function collect(source, options = {}) {
  const files = {};
  const result = await readTarArchive(source, {
    accept: () => true,
    onFile: (name, bytes) => {
      files[name] = decoder.decode(bytes);
    },
    ...options
  });
  return { files, result };
}

describe('readTarArchive', () => {
  const entries = [
    { name: 'package/package.json', content: '{"name":"synthetic"}' },
    { name: 'package/empty.json', content: '' },
    { name: 'package/big.json', content: 'x'.repeat(1500) }
  ];

  it('reads a gzip-compressed archive', async () => {
    const { files, result } = await collect(tgz(entries));
    expect(files).toEqual({
      'package/package.json': '{"name":"synthetic"}',
      'package/empty.json': '',
      'package/big.json': 'x'.repeat(1500)
    });
    expect(result).toEqual({ files: 3, unpackedBytes: 1520 });
  });

  it('reads an archive a server has already decompressed', async () => {
    const { files } = await collect(tar(entries));
    expect(Object.keys(files)).toHaveLength(3);
  });

  it.each([1, 7, 511, 513])('is independent of the chunking (%i-byte chunks)', async size => {
    const { files } = await collect(chunkedStream(tgz(entries), size));
    expect(files['package/big.json']).toHaveLength(1500);
    expect(files['package/package.json']).toBe('{"name":"synthetic"}');
  });

  it('accepts a Response, a Blob and an ArrayBuffer', async () => {
    const bytes = tgz(entries);
    for (const source of [new Response(bytes), new Blob([bytes]), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)]) {
      const { files } = await collect(source);
      expect(Object.keys(files)).toHaveLength(3);
    }
  });

  it('skips files that are not accepted without handing them over', async () => {
    const { files, result } = await collect(tgz(entries), { accept: name => name.endsWith('package.json') });
    expect(Object.keys(files)).toEqual(['package/package.json']);
    expect(result.files).toBe(3);
  });

  it('honours ustar prefixes, pax paths, GNU long names and a leading "./"', async () => {
    const long = `package/${'n'.repeat(140)}.json`;
    const { files } = await collect(tgz([
      { name: 'a.json', prefix: 'package', content: '1' },
      { name: long, pax: true, content: '2' },
      { name: `${long}x`, longName: true, content: '3' },
      { name: './package/dot.json', content: '4' },
      { name: 'package/old.json', content: '5', ustar: false }
    ]));
    expect(files).toEqual({
      'package/a.json': '1',
      [long]: '2',
      [`${long}x`]: '3',
      'package/dot.json': '4',
      'package/old.json': '5'
    });
  });

  it('ignores directories and other non-file entries', async () => {
    const { files } = await collect(tgz([
      { name: 'package/', type: '5' },
      { name: 'package/link', type: '2' },
      { name: 'package/a.json', content: '1' }
    ]));
    expect(files).toEqual({ 'package/a.json': '1' });
  });

  it('rejects data that is not a tar archive', async () => {
    await expect(collect(new TextEncoder().encode('<html>'.repeat(200)))).rejects.toMatchObject({
      name: 'FhirPackageError', kind: 'format'
    });
    await expect(collect(new Uint8Array(0))).rejects.toMatchObject({ kind: 'format' });
  });

  it('rejects damaged gzip data and truncated archives', async () => {
    const bytes = tgz(entries);
    const damaged = bytes.slice();
    damaged.fill(0xff, 12, 40);
    await expect(collect(damaged)).rejects.toMatchObject({ kind: 'format' });
    await expect(collect(tar(entries, { end: false }).slice(0, 700))).rejects.toMatchObject({
      kind: 'format', message: expect.stringContaining('truncated')
    });
  });

  it('enforces the archive, unpacked and per-file size guards', async () => {
    const bytes = tgz(entries);
    await expect(collect(chunkedStream(bytes, 16), { maxBytes: 32 })).rejects.toMatchObject({ kind: 'too-large' });
    await expect(collect(bytes, { maxUnpackedBytes: 1000 })).rejects.toMatchObject({ kind: 'too-large' });
    await expect(collect(bytes, { maxFileBytes: 1000 })).rejects.toMatchObject({
      kind: 'too-large', message: expect.stringContaining('package/big.json')
    });
    // A skipped file may exceed the per-file limit.
    const { files } = await collect(bytes, { maxFileBytes: 1000, accept: name => !name.includes('big') });
    expect(Object.keys(files)).toHaveLength(2);
  });

  it('stops when the signal is aborted, before or during reading', async () => {
    const bytes = tgz(entries);
    await expect(collect(bytes, { signal: AbortSignal.abort() })).rejects.toMatchObject({ kind: 'aborted' });
    await expect(collect(bytes, { signal: AbortSignal.abort(new DOMException('synthetic timeout', 'TimeoutError')) }))
      .rejects.toMatchObject({ kind: 'timeout', message: 'Reading the FHIR package timed out.' });

    const controller = new AbortController();
    const reading = collect(chunkedStream(bytes, 8), {
      signal: controller.signal,
      onFile: () => controller.abort()
    });
    await expect(reading).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('rejects an unsupported source', async () => {
    await expect(collect('package.tgz')).rejects.toMatchObject({ kind: 'argument' });
  });
});

describe('readTarArchive – review regressions', () => {
  const MIB = 1024 * 1024;
  const big = name => ({ name, content: new Uint8Array(3 * MIB) });

  it('rejects a pax size that is not a non-negative integer', async () => {
    for (const size of ['-100000000', '1e3', '12.5', '0x10', 'abc', '99999999999999999999']) {
      const archive = tar([
        { name: 'PaxHeader', type: 'x', content: paxRecord('size', size) },
        big('package/a.json'),
        big('package/b.json')
      ]);
      await expect(readTarArchive(archive, { accept: () => false, onFile() {}, maxUnpackedBytes: MIB }), size)
        .rejects.toMatchObject({ kind: 'format' });
    }
  });

  it('counts metadata entries towards the unpacked size guard', async () => {
    const meta = Array.from({ length: 8 }, () => ({ name: 'pax_global_header', type: 'g', content: new Uint8Array(MIB - 1024) }));
    const archive = tar([...meta, { name: 'package/a.json', content: 'x'.repeat(60) }]);
    const options = { accept: () => false, onFile() {} };
    await expect(readTarArchive(archive, { ...options, maxUnpackedBytes: MIB })).rejects.toMatchObject({ kind: 'too-large' });
    await expect(readTarArchive(tgz([...meta, { name: 'package/a.json', content: 'x' }]), { ...options, maxUnpackedBytes: MIB }))
      .rejects.toMatchObject({ kind: 'too-large' });
    // the result still counts the files only
    await expect(readTarArchive(archive, { ...options, maxUnpackedBytes: 16 * MIB })).resolves.toEqual({ files: 1, unpackedBytes: 60 });
  });
});

function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  let length = body.length + 1;
  while (String(length).length + body.length !== length) length = String(length).length + body.length;
  return `${length}${body}`;
}
