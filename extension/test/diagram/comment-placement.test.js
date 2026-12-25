// The search for the position of a generated comment, with plain objects
// instead of a modeler. FhirMappingDiagram.test.js covers what it avoids.

import { describe, expect, it } from 'vitest';
import {
  getGeneratedCommentAssociationWaypoints,
  placeGeneratedComment
} from '../../src/diagram/comment-placement.js';

const COMMENT = { width: 110, height: 34 };

/** Rows of ten tasks, joined by sequence flows. Counts how often a point of a line is read. */
function createRows(tasks, stepX, stepY) {
  const root = { id: 'Process_1' };
  const reads = { count: 0 };
  const line = (points) => ({
    parent: root,
    waypoints: points.map(({ x, y }) => ({
      get x() {
        reads.count += 1;
        return x;
      },
      y
    }))
  });
  const shapes = Array.from({ length: tasks }, (_, index) => ({
    parent: root, x: 180 + (index % 10) * stepX, y: 80 + Math.floor(index / 10) * stepY, width: 100, height: 80
  }));
  const flows = shapes.slice(1).map((shape, index) => line([
    { x: shapes[index].x + 100, y: shapes[index].y + 40 }, { x: shape.x, y: shape.y + 40 }
  ]));
  return { root, shapes, line, reads, elements: [ root, ...shapes, ...flows ] };
}

/** Give every task a comment, one after the other as "Comments" does; the top-left corners. */
function placeAll({ root, shapes, line, elements }) {
  const elementRegistry = { getAll: () => [ ...elements ] };
  return shapes.map(shape => {
    const { position } = placeGeneratedComment(shape, COMMENT, elementRegistry, { getRootElement: () => root });
    const comment = { parent: root, x: position.x - 55, y: position.y - 17, ...COMMENT };
    elements.push(comment, line(getGeneratedCommentAssociationWaypoints(shape, comment)));
    return [ comment.x, comment.y ];
  });
}

describe('position of generated comments', () => {
  it('takes the nearest free place in the gaps between the tasks', () => {
    // Above the first row and below the second; the last of a row has room to its right.
    expect(placeAll(createRows(20, 160, 160))).toEqual([
      [ 310, 33 ], [ 470, 33 ], [ 630, 33 ], [ 790, 33 ], [ 950, 33 ],
      [ 1110, 33 ], [ 1270, 33 ], [ 1430, 33 ], [ 1590, 33 ], [ 1750, 103 ],
      [ 310, 333 ], [ 470, 333 ], [ 630, 333 ], [ 790, 333 ], [ 950, 333 ],
      [ 1110, 333 ], [ 1270, 193 ], [ 1430, 193 ], [ 1590, 193 ], [ 1750, 263 ]
    ]);
  });

  it('does not compare every line with every position tried', () => {
    const rows = createRows(100, 160, 160);
    placeAll(rows);
    // About 600 when it does, for each comment and element of the diagram.
    expect(rows.reads.count / (rows.shapes.length * rows.elements.length)).toBeLessThan(300);
  });
});
