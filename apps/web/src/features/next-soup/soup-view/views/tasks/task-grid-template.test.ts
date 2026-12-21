import { expect, it } from 'vitest';
import {
  TASK_GRID_COLUMNS,
  TASK_GRID_TEMPLATE_AREAS_WIDE,
  TASK_GRID_TEMPLATE_AREAS_WIDE_NO_INDICATOR,
  TASK_GRID_TEMPLATE_COLUMNS_WIDE,
  TASK_GRID_TEMPLATE_COLUMNS_WIDE_NO_INDICATOR,
} from './task-grid-template';

/** Track sizes in a grid-template-columns value, keeping var(...) whole. */
function tracks(template: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of template) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ' ' && depth === 0) {
      if (current) out.push(current);
      current = '';
    } else current += ch;
  }
  if (current) out.push(current);
  return out;
}
const areas = (template: string) => template.replace(/"/g, '').split(' ');

// Eric 12-20, "no High/Medium/Low": the soup task list has no Priority column.
it('has no Priority column', () => {
  const ids = TASK_GRID_COLUMNS.map((column) => column.id);
  expect(ids).not.toContain('priority');
  expect(ids).toEqual(['status', 'assignees']);
  expect(TASK_GRID_TEMPLATE_COLUMNS_WIDE).not.toContain('priority');
  expect(TASK_GRID_TEMPLATE_AREAS_WIDE).not.toContain('priority');
});

it('keeps one track per area, so header and rows line up', () => {
  for (const [columns, names] of [
    [TASK_GRID_TEMPLATE_COLUMNS_WIDE, TASK_GRID_TEMPLATE_AREAS_WIDE],
    [
      TASK_GRID_TEMPLATE_COLUMNS_WIDE_NO_INDICATOR,
      TASK_GRID_TEMPLATE_AREAS_WIDE_NO_INDICATOR,
    ],
  ] as const) {
    expect(tracks(columns)).toHaveLength(areas(names).length);
  }
  expect(areas(TASK_GRID_TEMPLATE_AREAS_WIDE)).toEqual([
    'indicator',
    'content',
    'status',
    'assignees',
    'createdBy',
    'timestamp',
  ]);
});
