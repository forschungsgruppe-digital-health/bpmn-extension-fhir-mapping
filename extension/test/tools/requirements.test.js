// Guard for docs/requirements.md: every requirement of the catalogue has an
// origin, the issue that tracks it and a state. Read as text, offline: whether
// an issue exists on GitHub is not checked here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const text = readFileSync(fileURLToPath(new URL('../../../docs/requirements.md', import.meta.url)), 'utf8');
const cells = line => line.split('|').slice(1, -1).map(cell => cell.trim());
const issuesIn = cell => [ ...cell.matchAll(/#(\d+)/g) ].map(match => Number(match[1]));

/** The requirements by id: `| MOD-01 | … | origin | prio | rationale | issue | state |`. */
const requirements = new Map(text.split('\n')
  .filter(line => /^\| [A-Z]+-\d+ \|/.test(line))
  .map(cells)
  .map(row => [ row[0], { origin: row[2], prio: row[3], issue: row[5], state: row[6] } ]));

describe('docs/requirements.md', () => {
  it('has the catalogue: every row with origin, issue and state', () => {
    expect(requirements.size).toBeGreaterThan(60);
    for (const [ id, row ] of requirements) {
      expect([ 'given', 'derived' ], id).toContain(row.origin);
      expect(row.issue === '—' || issuesIn(row.issue).length > 0, `${id}: the issue column is "${row.issue}"`).toBe(true);
      expect(row.state, id).toMatch(/^(available|partial|planned)\b/);
    }
  });

  it('does not speak of issues that are still to be created', () => {
    expect(text).not.toMatch(/Proposed new issues|none of them has been created/i);
  });
});
