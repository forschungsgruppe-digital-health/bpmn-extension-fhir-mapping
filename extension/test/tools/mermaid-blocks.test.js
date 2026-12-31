// @vitest-environment jsdom
//
// Guard for the Mermaid diagrams in the Markdown files.
//
// GitHub and the documentation site render a ```mermaid block in the browser.
// A block with a syntax error shows an error box in place of the diagram, and
// no other check reads these blocks. This test parses each of them with
// Mermaid. It checks the syntax only, not the layout.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import mermaid from 'mermaid';
import { describe, expect, it } from 'vitest';

// jsdom replaces `URL`, so the path is not built from `import.meta.url`.
const repoRoot = resolve(import.meta.dirname, '../../..');
const MARKDOWN = /\.mdx?$/;
const SKIPPED_DIRECTORIES = new Set([ 'node_modules', '.git', 'dist', '_site', 'coverage', '.astro' ]);

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : walk(path);
    return entry.isFile() && MARKDOWN.test(entry.name) ? [ relative(repoRoot, path) ] : [];
  });
}

/** The Markdown files of the repository: tracked or new, not ignored. Without git, all that are found. */
function markdownFiles() {
  try {
    const listed = execFileSync('git', [ 'ls-files', '-z', '--cached', '--others', '--exclude-standard' ], {
      cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: [ 'ignore', 'pipe', 'ignore' ]
    });
    return [ ...new Set(listed.split('\0').filter(path => MARKDOWN.test(path))) ].sort();
  } catch {
    return walk(repoRoot).sort();
  }
}

/** Every ```mermaid block of a text as { line, code }; `line` is the line of the opening fence. */
export function mermaidBlocks(text) {
  const blocks = [];
  let open = null;
  text.split(/\r?\n/).forEach((line, index) => {
    if (open) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === open.fence[0] && close[1].length >= open.fence.length) {
        blocks.push({ line: open.line, code: open.lines.join('\n') });
        open = null;
      } else {
        open.lines.push(line.slice(Math.min(open.indent, line.search(/\S|$/))));
      }
      return;
    }
    const start = /^(\s*)(`{3,}|~{3,})\s*mermaid\b[^`]*$/.exec(line);
    if (start) open = { fence: start[2], indent: start[1].length, line: index + 1, lines: [] };
  });
  // A block that is never closed runs to the end of the file, as Markdown reads it.
  if (open) blocks.push({ line: open.line, code: open.lines.join('\n') });
  return blocks;
}

/** The message of the syntax error of a diagram, or `null`. */
async function syntaxError(code) {
  try {
    await mermaid.parse(code);
    return null;
  } catch (error) {
    return String(error?.message ?? error).split('\n')[0];
  }
}

function readable(path) {
  try {
    return readFileSync(join(repoRoot, path), 'utf8');
  } catch {
    // listed by git, deleted in the working tree
    return '';
  }
}

describe('Mermaid blocks of the Markdown files', () => {
  it('are found: fenced with backticks or tildes, indented, not closed', () => {
    const text = [
      '# Page', '', '```mermaid', 'graph LR', '    A --> B', '```', '',
      '```js', 'const mermaid = 1;', '```', '',
      '- item', '', '  ~~~mermaid', '  sequenceDiagram', '      A->>B: x', '  ~~~', '',
      '````mermaid', 'graph TB', '```', 'X --> Y'
    ].join('\n');
    expect(mermaidBlocks(text)).toEqual([
      { line: 3, code: 'graph LR\n    A --> B' },
      { line: 14, code: 'sequenceDiagram\n    A->>B: x' },
      { line: 19, code: 'graph TB\n```\nX --> Y' }
    ]);
  });

  it('are rejected when the syntax is wrong', async () => {
    // A semicolon ends a statement, so the rest of this note is not a statement.
    const broken = 'sequenceDiagram\n    participant A\n    Note over A: first; second part';
    expect(await syntaxError(broken)).toMatch(/line 3/);
    expect(await syntaxError('sequenceDiagram\n    participant A\n    Note over A: first, second part')).toBeNull();
    expect(await syntaxError('graph LR\n    A --> B')).toBeNull();
    expect(await syntaxError('no diagram')).not.toBeNull();
  });

  it('parse, each of them', async () => {
    const files = markdownFiles();
    expect(files).toContain('docs/arc42/06_runtime_view.md');

    const problems = [];
    let count = 0;
    for (const path of files) {
      for (const { line, code } of mermaidBlocks(readable(path))) {
        count += 1;
        const error = await syntaxError(code);
        if (error) problems.push(`${path}:${line}: ${error}`);
      }
    }
    // The architecture alone has several diagrams: fewer means the search is broken.
    expect(count).toBeGreaterThan(5);
    expect(problems).toEqual([]);
  });
});
