import { TaskTimerCount } from '@app/features/time-tracking/task-timer-count';
import {
  Entity,
  formatTimestamp,
  isProjectContainedEntity,
  MultiSelectCheckbox,
  OwnerLabel,
  ProjectBreadCrumb,
  type TaskEntityWithProperties,
  UnreadIndicator,
} from '@entity';
import { SharedBadgeSmall } from '@entity/components/Badges';
import type { LayoutProps } from '@entity/composed/list-entity/shared';
import {
  buildStartDateDefaultProperty,
  soupPropertyToProperty,
} from '@entity/extractors-property';
import { EntityReferenceProperties } from '@entity/extractors-property/entity-reference-properties';
import { TaskPropertyControl } from '@entity/extractors-property/task-property-control';
import {
  getTaskDueDate,
  getTaskStartDate,
  getTaskStatusOptionId,
  isTaskClosed,
} from '@entity/utils/task-properties';
import { ListPropertyValue } from '@property/component/ListPropertyValue';
import { Modals } from '@property/component/modal';
import { PROPERTY_OPTION_IDS } from '@property/constants';
import {
  PropertiesProvider,
  type PropertySaveHandler,
} from '@property/context/PropertiesContext';
import { startDueEditorFor } from '@property/editors/popover/start-due-editor-for';
import { useStartDateEnabled } from '@property/hooks/useStartDateEnabled';
import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import { EntityRowTags } from '@property/tags';
import type { Property, PropertyApiValues } from '@property/types';
import { isDateProperty } from '@property/utils';
import { formatStartDueCompact, startDueOf } from '@property/utils/start-due';
import { useBulkSaveEntityPropertiesMutation } from '@queries/properties/entity';
import { EntityType } from '@service-properties/generated/schemas/entityType';
import type { SoupProperty } from '@service-storage/generated/schemas/soupProperty';
import { ComposerSurface } from '@ui';
import { cn } from '@ui/utils/classname';
import { type Accessor, createMemo, Show, Suspense } from 'solid-js';
import {
  type QuewCardStatusKind,
  quewCardDeadline,
  quewCardProgress,
  quewCardStatus,
} from '../../core/quew-card';
import {
  type DateBucketBoundaries,
  taskDueDateUrgency,
} from '../../core/task-due-date';
import { QuewCardCountdown, QuewTimeBar } from './QuewCardParts';
import {
  TASK_DUE_DATE_COLUMN,
  TASK_GRID_COLUMNS,
  TASK_PROJECT_COLUMN,
  type TaskGridColumn,
} from './task-grid-template';
import './quew-card.css';

const STATUS_KINDS: Record<string, QuewCardStatusKind> = {
  [PROPERTY_OPTION_IDS.STATUS.NOT_STARTED]: 'not_started',
  [PROPERTY_OPTION_IDS.STATUS.IN_PROGRESS]: 'in_progress',
  [PROPERTY_OPTION_IDS.STATUS.IN_REVIEW]: 'in_review',
  [PROPERTY_OPTION_IDS.STATUS.COMPLETED]: 'completed',
  [PROPERTY_OPTION_IDS.STATUS.CANCELED]: 'canceled',
};

const TASK_ASSIGNEES_COLUMN = TASK_GRID_COLUMNS.find(
  (column) => column.id === 'assignees'
) as Extract<TaskGridColumn, { id: 'assignees' }>;

const EPOCH = new Date(0).toISOString();

/**
 * Build a placeholder Property for a column when the entity doesn't yet have
 * the property attached. Lets the editor open and create the property on save.
 */
function buildStubProperty(col: TaskGridColumn): Property {
  const stubSoup: SoupProperty = {
    id: `pending:${col.defId}`,
    definition: {
      id: col.defId,
      display_name: col.label,
      data_type: col.dataType,
      is_metadata: false,
      is_multi_select: col.isMultiSelect,
      is_system: true,
      owner: { scope: 'system' },
      specific_entity_type: col.specificEntityType,
      created_at: EPOCH,
      updated_at: EPOCH,
    },
  };
  return soupPropertyToProperty(stubSoup);
}

type QuewCardLayoutProps = Omit<LayoutProps, 'entity'> & {
  entity: TaskEntityWithProperties;
  onFilterByTag?: (optionId: string) => void;
  onFilterByAssignee?: (userId: string) => void;
  calendar: Accessor<DateBucketBoundaries>;
  /** The list's shared clock, in milliseconds. */
  now: Accessor<number>;
  referencePropertyIds?: readonly string[];
  showAssignees?: boolean;
};

/** A task row drawn as the Quewd task card; the same controls as the grid row. */
export function QuewCardLayout(props: QuewCardLayoutProps) {
  const entity = () => props.entity;

  const propertyMap = createMemo(() => {
    const map = new Map<string, Property>();
    for (const sp of entity().properties ?? []) {
      try {
        const property = soupPropertyToProperty(sp);
        map.set(property.propertyDefinitionId, property);
      } catch (error) {
        console.warn('Skipping property with unsupported type', error);
      }
    }
    return map;
  });

  const properties = createMemo(() => Array.from(propertyMap().values()));

  // The card's status line, countdown and time bar: display only, worked out
  // from the status, dates and created time the row already holds.
  const statusKind = (): QuewCardStatusKind | undefined => {
    if (props.entity.subType?.is_completed === true) return 'completed';
    const optionId = getTaskStatusOptionId(props.entity);
    return optionId === undefined ? undefined : STATUS_KINDS[optionId];
  };
  // Handed over for review or closed: the card stops counting to the due date.
  const clockStopped = () =>
    isTaskClosed(props.entity) || statusKind() === 'in_review';
  const clockLabel = () => {
    if (statusKind() === 'completed') return 'Complete';
    if (statusKind() === 'canceled') return 'Canceled';
    return undefined;
  };
  const timeZone = () => props.calendar().timeZone;
  const dueHasTime = () => {
    const due = propertyMap().get(TASK_DUE_DATE_COLUMN.defId);
    return due !== undefined && isDateProperty(due) && due.hasTime === true;
  };
  const deadline = createMemo(() =>
    quewCardDeadline(getTaskDueDate(props.entity), dueHasTime(), timeZone())
  );
  const status = createMemo(() =>
    quewCardStatus({
      status: statusKind(),
      due: deadline(),
      now: props.now(),
      timeZone: timeZone(),
      wholeDay: !dueHasTime(),
    })
  );
  const progress = createMemo(() =>
    quewCardProgress({
      status: statusKind(),
      start: getTaskStartDate(props.entity) ?? props.entity.createdAt,
      due: deadline(),
      now: props.now(),
    })
  );

  const saveMutation = useBulkSaveEntityPropertiesMutation();

  const saveOne = (property: Property, apiValues: PropertyApiValues) =>
    saveMutation.mutateAsync({
      properties: [
        {
          entityId: props.entity.id,
          entityType: EntityType.TASK,
          property,
          apiValues,
        },
      ],
    });

  const saveHandler: PropertySaveHandler = {
    saveProperty: (property, value) => saveOne(property, value),
    saveDate: (property, date) =>
      saveOne(property, { valueType: 'DATE', value: date }),
  };

  // With start dates the due date cell reads as the range and opens the Due
  // date's own picker.
  const startDateEnabled = useStartDateEnabled();
  const startProperty = () => {
    const property =
      propertyMap().get(SYSTEM_PROPERTY_IDS.START_DATE) ??
      buildStartDateDefaultProperty();
    return isDateProperty(property) ? property : undefined;
  };
  const dueDatesText = () => {
    if (!startDateEnabled()) return undefined;
    return formatStartDueCompact(
      startDueOf(startProperty(), propertyMap().get(TASK_DUE_DATE_COLUMN.defId))
    );
  };
  const dueDatesEditor = startDueEditorFor({
    field: 'due',
    enabled: startDateEnabled,
    other: startProperty,
    saveOther: (property, value) => saveOne(property, value),
  });

  const updatedTitle = () => {
    const updated = props.entity.sortTs ?? props.entity.updatedAt;
    return updated ? `Updated ${formatTimestamp(updated)}` : undefined;
  };
  const dueDateClass = () => {
    const due = propertyMap().get(TASK_DUE_DATE_COLUMN.defId);
    const urgency = taskDueDateUrgency(
      getTaskDueDate(props.entity),
      isTaskClosed(props.entity),
      props.calendar(),
      startDateEnabled() && due && isDateProperty(due) && due.hasTime
        ? { now: Date.now() }
        : undefined
    );
    return cn({
      'text-failure': urgency === 'danger',
      'text-warning light-mode:text-[color-mix(in_srgb,var(--color-warning)_60%,var(--color-ink))]':
        urgency === 'warning',
      'text-ink-muted': !urgency,
    });
  };

  return (
    <PropertiesProvider
      entityId={props.entity.id}
      entityType={EntityType.TASK}
      canEdit={true}
      properties={properties}
      onRefresh={() => {}}
      onPropertyAdded={() => {}}
      onPropertyDeleted={() => {}}
      saveHandler={saveHandler}
    >
      {/* The Quewd task card: who, where it stands, the countdown and the
              time bar. Every control the row had is still here. It is drawn
              on the sidebar promo card's surface (ComposerSurface card). */}
      <ComposerSurface
        as="div"
        card
        class="quew-card"
        data-tone={progress().tone}
        data-canceled={statusKind() === 'canceled' ? 'true' : undefined}
      >
        <Show when={!props.hideCheckbox}>
          <Entity.Slot class="quew-card-indicator group">
            <div class="absolute inset-0 grid place-items-center not-touch:group-hover:opacity-0">
              <UnreadIndicator active={props.unread} />
            </div>
            {/* Touch has no hover: an unchecked box stays out of the way, so a
                tap on the unread dot opens the Quew instead of selecting it. */}
            <div
              class={cn(
                'absolute inset-0 grid place-items-center opacity-0 group-hover:opacity-100',
                props.checked
                  ? 'opacity-100'
                  : 'touch:pointer-events-none touch:hidden'
              )}
            >
              <MultiSelectCheckbox
                checked={props.checked}
                onChecked={props.onChecked}
              />
            </div>
          </Entity.Slot>
        </Show>

        <Entity.Slot placement="person" class="quew-card-person ph-no-capture">
          <Show
            when={props.showAssignees !== false}
            fallback={
              <OwnerLabel ownerId={props.entity.ownerId} viewerLabel="Me" />
            }
          >
            <ListPropertyValue
              entityId={props.entity.id}
              property={
                propertyMap().get(TASK_ASSIGNEES_COLUMN.defId) ??
                buildStubProperty(TASK_ASSIGNEES_COLUMN)
              }
              onFilterByUser={props.onFilterByAssignee}
            />
          </Show>
          <EntityRowTags
            entityId={props.entity.id}
            entityType={EntityType.TASK}
            properties={entity().properties}
            onFilterByTag={props.onFilterByTag}
          />
        </Entity.Slot>

        {/* The due date is the only date on the card face; the last update
            (the list's Updated column) is in the due date's hover card. */}
        <Entity.Slot placement="due" class="quew-card-due ph-no-capture">
          <ListPropertyValue
            entityId={props.entity.id}
            class={dueDateClass()}
            valueText={dueDatesText()}
            editor={dueDatesEditor}
            hoverNote={updatedTitle()}
            property={
              propertyMap().get(TASK_DUE_DATE_COLUMN.defId) ??
              buildStubProperty(TASK_DUE_DATE_COLUMN)
            }
          />
        </Entity.Slot>

        <Entity.Slot placement="stat" class="quew-card-stat ph-no-capture">
          <strong class="quew-card-status">{status()}</strong>
          <span class="quew-card-subline">
            <TaskPropertyControl entity={props.entity} property="status" />
            <span class="quew-card-title">
              <Entity.Title entity={props.entity} />
            </span>
            <TaskTimerCount taskId={props.entity.id} />
            <Show when={props.isShared}>
              <span class="shrink-0">
                <SharedBadgeSmall ownerId={props.entity.ownerId} />
              </span>
            </Show>
            <span class="quew-card-subline-muted" aria-hidden="true">
              {'•'}
            </span>
            <span class="quew-card-subline-rest">
              <TaskPropertyControl entity={props.entity} property="priority" />
              <Show when={props.showProject === true}>
                <ListPropertyValue
                  entityId={props.entity.id}
                  property={
                    propertyMap().get(TASK_PROJECT_COLUMN.defId) ??
                    buildStubProperty(TASK_PROJECT_COLUMN)
                  }
                />
              </Show>
              <Show
                when={isProjectContainedEntity(props.entity) && props.entity}
              >
                {(entity) => (
                  <span class="ph-no-capture text-ink text-xs shrink-0">
                    <ProjectBreadCrumb
                      entity={entity()}
                      onClick={props.onProjectClick}
                      collapsed={false}
                    />
                  </span>
                )}
              </Show>
              <Show when={props.referencePropertyIds}>
                {(ids) => (
                  <EntityReferenceProperties
                    entity={props.entity}
                    propertyIds={ids()}
                    compact={false}
                  />
                )}
              </Show>
              <span class="task-creator-cell flex items-center">
                <OwnerLabel
                  ownerId={props.entity.ownerId}
                  viewerLabel="Me"
                  iconOnly
                />
              </span>
            </span>
          </span>
        </Entity.Slot>

        <Entity.Slot placement="timer" class="quew-card-timer">
          <div class="quew-card-clock">
            <QuewCardCountdown
              due={deadline()}
              now={props.now()}
              closed={clockStopped()}
              closedLabel={clockLabel()}
            />
          </div>
        </Entity.Slot>

        <Entity.Slot placement="bar" class="quew-card-bar">
          <QuewTimeBar progress={progress()} />
        </Entity.Slot>
      </ComposerSurface>
      <Suspense>
        <Modals />
      </Suspense>
    </PropertiesProvider>
  );
}
