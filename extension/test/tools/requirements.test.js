// Guard for docs/requirements.md: the catalogue links every requirement to the
// issue that tracks it, and a table at its end lists the issues that were
// created for derived requirements. The two have to agree. Read as text,
// offline: whether an issue exists on GitHub is not checked here.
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

/** The rows of the table under a heading, without its two header lines. */
function tableUnder(heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  if (start < 0) return null;
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? undefined : end).split('\n').filter(line => line.startsWith('|')).slice(2).map(cells);
}

describe('docs/requirements.md', () => {
  it('has the catalogue: every row with origin, issue and state', () => {
    expect(requirements.size).toBeGreaterThan(60);
    for (const [ id, row ] of requirements) {
      expect([ 'given', 'derived' ], id).toContain(row.origin);
      expect(row.issue === '—' || issuesIn(row.issue).length > 0, `${id}: the issue column is "${row.issue}"`).toBe(true);
      expect(row.state, id).toMatch(/^(available|partial|planned|proposed)\b/);
    }
  });

  it('names for every issue of a derived requirement the requirements, and they name the issue', () => {
    const derived = tableUnder('Issues for derived requirements');
    expect(derived, 'the section "Issues for derived requirements"').not.toBeNull();
    expect(derived.length).toBeGreaterThan(10);
    for (const [ issueCell, title, ids, prio ] of derived) {
      const [ issue ] = issuesIn(issueCell);
      expect(issue, `an issue number in "${issueCell}"`).toBeGreaterThan(0);
      expect(title).not.toBe('');
      for (const id of ids.split(',').map(part => part.trim()).filter(part => /^[A-Z]+-\d+$/.test(part))) {
        expect(requirements.has(id), `${id}, named for #${issue}, is in the catalogue`).toBe(true);
        expect(issuesIn(requirements.get(id).issue), `the issue column of ${id}`).toContain(issue);
        // One priority in the document: that of the requirement. The label of the issue is on GitHub.
        expect(prio, `the priority of #${issue}, which is that of ${id}`).toBe(requirements.get(id).prio);
      }
      expect(prio, `the priority of #${issue}`).toMatch(/^P[0-2]$/);
    }
    expect(new Set(derived.map(row => row[0])).size, 'each issue once').toBe(derived.length);
  });

  it('says which priority the table of the issues has', () => {
    const start = text.indexOf('\n## Issues for derived requirements\n');
    const section = text.slice(start, text.indexOf('\n| Issue |', start)).replace(/\s+/g, ' ');
    expect(section).toContain('**Prio** in this table is the priority of the requirement');
    expect(section).toMatch(/`priority:` label of the issue on GitHub .* can differ/);
  });

  it('does not speak of issues that are still to be created', () => {
    expect(text).not.toMatch(/Proposed new issues|none of them has been created/i);
  });
});
