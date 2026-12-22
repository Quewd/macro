/**
 * Tasks and projects show no priority anywhere (Eric 2026-12-19: "High
 * Medium Low We don't need that"). One check per interface surface that used
 * to offer it; the stored values and the API are untouched.
 */

import { searchOperatorCompletions } from '@app/features/next-soup/core/search-operator-completions';
import {
  readSearchOperators,
  readsAsSearchOperator,
} from '@app/features/next-soup/core/search-operators';
import { SOUP_FILTERS } from '@app/features/next-soup/filters/configs';
import {
  TASK_GROUP_OPTIONS,
  withoutRetiredSoupGroup,
} from '@app/features/next-soup/soup-view/group-options';
import { projectMenuGroups } from '@app/features/projects/core/project-menu';
import { PROJECT_PROPERTY_IDS } from '@app/features/projects/queries/project-properties';
import { PROJECT_GROUP_OPTIONS } from '@app/features/projects/views/projects-filter-drawer';
import {
  PROJECT_GRID_COLUMNS,
  PROJECT_TOUCH_GRID_COLUMNS,
} from '@app/features/projects/views/shared/project-row-content';
import { suggestionItem } from '@app/features/routine-suggestions/core/suggestions';
import { availableTemplates } from '@app/features/routines/core/routine-templates';
import { taskTriggerProperty } from '@app/features/routines/core/routine-triggers';
import { TEST_CATALOG } from '@app/features/routines/tests/catalog';
import { DEFAULT_TASK_COMPOSER_PROPERTY_IDS } from '@app/features/task-composer/property-defaults';
import { normalizeSettings } from '@core/component/LexicalMarkdown/plugins/checklist-controls/model';
import { getSortedKeyProperties } from '@entity/extractors-property/property-helpers';
import {
  getDefaultPinnedProperties,
  HIDDEN_PROPERTY_DEFINITION_IDS,
} from '@property/constants';
import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import type { Property } from '@property/types';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TASK_GRID_COLUMNS,
  TASK_GRID_COLUMNS,
} from './components/task-list/task-grid-template';
import { withoutRetiredTaskFacets } from './constants';
import { readTaskSavedView } from './filters/task-saved-view';

const PRIORITY = SYSTEM_PROPERTY_IDS.PRIORITY;

describe('no priority on any task or project screen', () => {
  it('has no Priority column in task or project rows', () => {
    expect(TASK_GRID_COLUMNS.map((column) => column.id)).not.toContain(
      'priority'
    );
    expect(DEFAULT_TASK_GRID_COLUMNS).not.toContain('priority');
    expect(PROJECT_GRID_COLUMNS).not.toContain('priority');
    expect(PROJECT_TOUCH_GRID_COLUMNS).not.toContain('priority');
  });

  it('offers no Priority grouping, and a stored one opens ungrouped', () => {
    expect(TASK_GROUP_OPTIONS.map((option) => option.value)).not.toContain(
      `property:${PRIORITY}`
    );
    expect(withoutRetiredSoupGroup(`property:${PRIORITY}`)).toBeUndefined();
    expect(withoutRetiredSoupGroup('project')).toBe('project');
    expect(PROJECT_GROUP_OPTIONS.map((option) => option.id)).not.toContain(
      'priority'
    );
  });

  it('offers no Priority filter, and drops a stored one', () => {
    expect(
      SOUP_FILTERS.map((filter) => filter.id).filter((id) =>
        id.includes('priority')
      )
    ).toEqual([]);
    expect(SOUP_FILTERS.map((filter) => filter.id)).not.toContain(
      'task-urgent'
    );
    expect(
      withoutRetiredTaskFacets({ priority: ['high'], status: ['done'] })
    ).toEqual({ status: ['done'] });
    expect(
      normalizeSettings({ filters: { priority: ['high'] } }).filters.priority
    ).toEqual([]);
  });

  it('never suggests the priority: search operator', () => {
    const values = {
      people: [],
      tags: [],
      inboxes: [],
      ownInboxes: [],
      channels: [],
    };
    const inserts = (text: string) =>
      searchOperatorCompletions(text, values).map((row) => row.insert);
    expect(inserts('pri')).toEqual([]);
    expect(inserts('type:task priority:')).toEqual([]);
  });

  it('ignores a typed or stored priority: term: no filter, no label, no word', () => {
    const read = readSearchOperators(['type:task', 'priority:high', 'bug']);
    expect(read.groups.map((group) => group.name)).toEqual(['type']);
    expect(read.terms).toEqual(['bug']);
    expect(readsAsSearchOperator('priority:urgent')).toBe(false);
    expect(readSearchOperators(['priority:low']).terms).toEqual([]);
  });

  it('offers no Set priority with AI routine, even from an older scheduler', () => {
    const offered = [true, false].flatMap((decisions) =>
      availableTemplates(TEST_CATALOG, decisions)
    );
    expect(offered.map((template) => template.action)).not.toContain(
      'Set priority with AI'
    );
    expect(offered.map((template) => template.key)).not.toContain('triage');
    expect(
      suggestionItem(
        {
          kind: 'catalog',
          id: 'suggestion-1',
          key: 'triage',
          from: 'for_you',
          surfaces: ['tasks'],
        } as never,
        TEST_CATALOG,
        { codeSteps: true } as never
      )
    ).toBeUndefined();
  });

  it('has no Set priority in a project menu', () => {
    const groups = projectMenuGroups([{ access: 'owner' } as never], {
      splits: true,
      tabs: true,
      share: true,
      status: true,
    });
    expect(groups.flat()).not.toContain('priority');
    expect(groups.flat()).toContain('status');
  });

  it('keeps Priority out of property panels, pickers, pins and composers', () => {
    expect(HIDDEN_PROPERTY_DEFINITION_IDS).toContain(PRIORITY);
    expect(getDefaultPinnedProperties('task')).not.toContain(PRIORITY);
    expect(DEFAULT_TASK_COMPOSER_PROPERTY_IDS).not.toContain(PRIORITY);
    expect(PROJECT_PROPERTY_IDS).not.toContain(PRIORITY);
    const property = (propertyDefinitionId: string) =>
      ({ propertyDefinitionId }) as Property;
    expect(
      getSortedKeyProperties([
        property(PRIORITY),
        property(SYSTEM_PROPERTY_IDS.STATUS),
      ]).map((p) => p.propertyDefinitionId)
    ).toEqual([SYSTEM_PROPERTY_IDS.STATUS]);
  });

  it('reports no skipped Priority setting and offers no Any priority', () => {
    const read = readTaskSavedView({
      kind: 'tasks',
      version: 1,
      layout: 'list',
      groupBy: 'status',
      sort: [{ id: 'updated_at', reversed: false }],
      filters: {
        statusOptionIds: [],
        priorityOptionIds: ['not-a-priority'],
        assignees: [],
        creators: [],
        tags: [],
      },
    });
    expect(read.issues).toEqual([]);
    expect(
      taskTriggerProperty({
        id: 'trigger',
        kind: 'event',
        events: ['task.priority_changed'],
      } as Parameters<typeof taskTriggerProperty>[0])
    ).toBeUndefined();
  });
});
