import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORK_SLICE_MS, createPacer } from '../../src/fhir/pace.js';
import { readTarArchive } from '../../src/fhir/tar.js';
import { gzipSync } from 'node:zlib';
import { tar } from './helpers/tar.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Keep the thread for a while, as parsing a large file does. */
function work(milliseconds) {
  const until = performance.now() + milliseconds;
  while (performance.now() < until) { /* busy */ }
}

describe('createPacer', () => {
  it('returns at once within a slice and ends the task after it', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const pace = createPacer();
    expect(pace()).toBeUndefined();
    now += WORK_SLICE_MS - 1;
    expect(pace()).toBeUndefined();
    now += 1;
    let timerRan = false;
    setTimeout(() => { timerRan = true; }, 0);
    const pause = pace();
    expect(pause).toBeInstanceOf(Promise);
    now += 500; // the page was busy with something else meanwhile
    await pause;
    expect(timerRan).toBe(true);
    // a new slice starts when the work goes on, not when it paused
    expect(pace()).toBeUndefined();
    now += WORK_SLICE_MS;
    await pace();
  });

  it('uses a task of the scheduler where there is one, and a timer when that fails', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const postTask = vi.fn(callback => Promise.resolve().then(callback));
    vi.stubGlobal('scheduler', { postTask });
    const pace = createPacer(5);
    now = 5;
    await pace();
    expect(postTask).toHaveBeenCalledTimes(1);

    vi.stubGlobal('scheduler', { postTask: () => Promise.reject(new Error('synthetic: the task was dropped')) });
    now = 10;
    await pace();
  });
});

describe('reading an archive that is in memory', () => {
  // Uncompressed, so that nothing waits for a decompression stream: every
  // read is answered at once, as Chromium answers it for a compressed one.
  const archive = tar(Array.from({ length: 12 }, (_, index) => ({ name: `package/file-${index}.json`, content: '{}' })));

  it('gives the thread back between entries when the work takes long', async () => {
    const seen = [];
    let timerRanAfter;
    setTimeout(() => { timerRanAfter = seen.length; }, 0);
    await readTarArchive(archive, {
      accept: () => true,
      onFile: (name) => {
        seen.push(name);
        work(WORK_SLICE_MS / 2);
      }
    });
    expect(seen).toHaveLength(12);
    // Without a pause the timer runs only when all twelve files were read.
    expect(timerRanAfter).toBeGreaterThan(0);
    expect(timerRanAfter).toBeLessThan(12);
  });

  it('does not pause for work that is short', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0); // no time passes, however busy the machine is
    let timerRan = false;
    setTimeout(() => { timerRan = true; }, 0);
    let files = 0;
    await readTarArchive(archive.slice(), { accept: () => true, onFile: () => { files += 1; } });
    expect(files).toBe(12);
    expect(timerRan).toBe(false);
  });

  it('stops at a pause when the caller aborts meanwhile', async () => {
    const controller = new AbortController();
    const seen = [];
    setTimeout(() => controller.abort(), 0);
    await expect(readTarArchive(archive, {
      signal: controller.signal,
      accept: () => true,
      onFile: (name) => {
        seen.push(name);
        work(WORK_SLICE_MS / 2);
      }
    })).rejects.toMatchObject({ kind: 'aborted' });
    expect(seen.length).toBeLessThan(12);
  });
});

describe('decompressing an archive that is in memory', () => {
  // Random bytes do not compress: the archive stays larger than one piece.
  const content = new Uint8Array(200_000);
  for (let offset = 0; offset < content.length; offset += 65_536) {
    crypto.getRandomValues(content.subarray(offset, offset + 65_536));
  }
  const archive = new Uint8Array(gzipSync(tar([ { name: 'package/random.bin', content } ])));

  /** A decompression stream that records the size of every chunk it is given. */
  function recordChunks() {
    const sizes = [];
    const Real = globalThis.DecompressionStream;
    vi.stubGlobal('DecompressionStream', class {
      constructor(format) {
        const real = new Real(format);
        const tap = new TransformStream({
          transform(chunk, controller) {
            sizes.push(chunk.length);
            controller.enqueue(chunk);
          }
        });
        tap.readable.pipeTo(real.writable).catch(() => {});
        this.writable = tap.writable;
        this.readable = real.readable;
      }
    });
    return sizes;
  }

  it.each([
    [ 'a byte array', () => archive ],
    [ 'an ArrayBuffer', () => archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) ],
    [ 'a Blob', () => new Blob([ archive ]) ],
    [ 'a stream of one chunk', () => new ReadableStream({ start(controller) { controller.enqueue(archive); controller.close(); } }) ]
  ])('hands %s to the decompression in pieces, not at once', async (_name, source) => {
    expect(archive.length).toBeGreaterThan(3 * 64 * 1024);
    const sizes = recordChunks();
    let read;
    const result = await readTarArchive(source(), { accept: () => true, onFile: (_file, bytes) => { read = bytes.slice(); } });
    expect(result).toEqual({ files: 1, unpackedBytes: content.length });
    expect(read).toEqual(content);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(64 * 1024);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(archive.length);
  });

  it('applies the size guard to what was read, not to what was passed on', async () => {
    recordChunks();
    await expect(readTarArchive(archive, { accept: () => true, onFile: () => {}, maxBytes: archive.length - 1 }))
      .rejects.toMatchObject({ kind: 'too-large' });
  });
});
