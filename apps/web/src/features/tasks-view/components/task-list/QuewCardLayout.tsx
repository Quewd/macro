import { orderTaskClock } from '@app/features/orders/core/orders-model';
import { useTaskOrder } from '@app/features/orders/queries/orders';
import { TaskTimerCount } from '@app/features/time-tracking/task-timer-count';
import { UserIcon } from '@core/component/UserIcon';
import { useUserId } from '@core/context/user';
import {
  Entity,
  formatTimestamp,
  MultiSelectCheckbox,
  OwnerLabel,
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
import {
  getTaskAssigneeIds,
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
import { getEntityValues } from '@property/utils/typeGuards';
import { useBulkSaveEntityPropertiesMutation } from '@queries/properties/entity';
import { EntityType } from '@service-properties/generated/schemas/entityType';
import type { SoupProperty } from '@service-storage/generated/schemas/soupProperty';
import { ComposerSurface } from '@ui';
import { cn } from '@ui/utils/classname';
import {
  type Accessor,
  createMemo,
  createSignal,
  Show,
  Suspense,
} from 'solid-js';
import {
  type QuewCardStatusKind,
  quewCardDeadline,
  quewCardProgress,
  quewCardStatus,
} from '../../core/quew-card';
import type { DateBucketBoundaries } from '../../core/task-due-date';
import { QuewCardCountdown, QuewTimeBar } from './QuewCardParts';
import {
  TASK_DUE_DATE_COLUMN,
  TASK_GRID_COLUMNS,
  type TaskGridColumn,
} from './task-grid-template';
import {
  type TaskCardMediaDeps,
  useTaskCardMedia,
} from './use-task-card-media';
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
  /**
   * The card's picture (legacy `generationThumbnailUrl`): a still of the
   * task's media. Shown at the right of the first two rows in place of the
   * clock, only when there is one. Without it the card shows the first image
   * or video among the task's linked files (Relevant Docs), if any.
   */
  mediaUrl?: string | null;
  /** Reads for the linked-file picture; the Assets lookups by default. */
  mediaReads?: TaskCardMediaDeps;
  /**
   * True only when the task's order is still waiting on its requirements:
   * then an undated card says "Waiting on order requirements". A task with
   * no order (or a dated one) never shows it. Set from the task's order.
   */
  awaitingRequirements?: boolean;
};

/** The phone swipe surface under a card: clear, with the card's 28px radius,
 * so no square panel shows behind the card's rounded corners. */
export const QUEW_CARD_SWIPE_SURFACE = 'bg-transparent rounded-[28px]';

/**
 * A task row drawn as the task card, on desktop and phone: the same controls
 * as the grid row, without priority.
 */
export function QuewCardLayout(props: QuewCardLayoutProps) {
  const entity = () => props.entity;
  const viewerId = useUserId();

  // The card leads with the other party. When the owner is someone other than
  // you and is not already one of the assignees, their avatar sits before the
  // assignee stack, so the row reads owner + assignees (minus you where it can).
  // With no one assigned the row names the creator, as the legacy card did.
  const noAssignees = () => getTaskAssigneeIds(props.entity).length === 0;
  const showOwnerAvatar = () => {
    const owner = props.entity.ownerId;
    return (
      !!owner &&
      owner !== viewerId() &&
      !noAssignees() &&
      !getTaskAssigneeIds(props.entity).includes(owner)
    );
  };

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
  // A task carrying a marketplace order runs on the order: its due date
  // (none while the order waits on requirements) and where the order stands.
  const order = useTaskOrder(() => props.entity.id);
  const orderClock = createMemo(() => {
    const carried = order();
    return carried ? orderTaskClock(carried) : undefined;
  });
  // Told by the caller, else from the task's order (never a null date alone).
  const awaitingRequirements = () =>
    props.awaitingRequirements ?? orderClock()?.awaitingRequirements ?? false;
  const statusKind = (): QuewCardStatusKind | undefined => {
    const fromOrder = orderClock();
    if (fromOrder) return fromOrder.status;
    if (props.entity.subType?.is_completed === true) return 'completed';
    const optionId = getTaskStatusOptionId(props.entity);
    return optionId === undefined ? undefined : STATUS_KINDS[optionId];
  };
  // Handed over for review or closed: the card stops counting to the due date.
  const clockStopped = () =>
    isTaskClosed(props.entity) || statusKind() === 'in_review';
  const timeZone = () => props.calendar().timeZone;
  const dueHasTime = () => {
    // An order's due date is an instant.
    if (orderClock()) return true;
    const due = propertyMap().get(TASK_DUE_DATE_COLUMN.defId);
    return due !== undefined && isDateProperty(due) && due.hasTime === true;
  };
  const deadline = createMemo(() => {
    const fromOrder = orderClock();
    if (fromOrder) return fromOrder.deadline;
    return quewCardDeadline(
      getTaskDueDate(props.entity),
      dueHasTime(),
      timeZone()
    );
  });
  // Legacy's client side: you asked for the work and are not doing it.
  const viewerIsClient = () =>
    props.entity.ownerId === viewerId() &&
    !getTaskAssigneeIds(props.entity).includes(viewerId() ?? '');
  const status = createMemo(() =>
    quewCardStatus({
      status: statusKind(),
      due: deadline(),
      now: props.now(),
      timeZone: timeZone(),
      wholeDay: !dueHasTime(),
      viewerIsClient: viewerIsClient(),
      // The row's last change: for completed work, when it was completed.
      completedAt:
        statusKind() === 'completed'
          ? (props.entity.updatedAt ?? undefined)
          : undefined,
    })
  );
  // The bar's window starts when the work starts: the start date, or for work
  // already under way its created time. A task not started has no window yet.
  const progress = createMemo(() =>
    quewCardProgress({
      status: statusKind(),
      start:
        getTaskStartDate(props.entity) ??
        (statusKind() === 'not_started' || statusKind() === undefined
          ? undefined
          : props.entity.createdAt),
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
  const dueDatesEditor = startDueEditorFor({
    field: 'due',
    enabled: startDateEnabled,
    other: startProperty,
    saveOther: (property, value) => saveOne(property, value),
  });

  const linkedMedia = useTaskCardMedia(() => {
    const linked = propertyMap().get(SYSTEM_PROPERTY_IDS.RELEVANT_DOCUMENTS);
    return linked ? getEntityValues(linked) : [];
  }, props.mediaReads);
  const media = () => {
    if (props.mediaUrl) return { url: props.mediaUrl, kind: 'image' as const };
    const url = linkedMedia.url();
    const kind = linkedMedia.kind();
    return url && kind ? { url, kind } : undefined;
  };
  const [failedMedia, setFailedMedia] = createSignal<string | null>(null);
  const shownMedia = () => {
    const m = media();
    return m && failedMedia() !== m.url ? m : undefined;
  };

  const updatedTitle = () => {
    const updated = props.entity.sortTs ?? props.entity.updatedAt;
    return updated ? `Updated ${formatTimestamp(updated)}` : undefined;
  };
  const clockLabel = () => {
    if (statusKind() === 'completed') return 'Complete';
    if (statusKind() === 'canceled') return 'Canceled';
    // Handed over: legacy's caption while the review runs.
    if (statusKind() === 'in_review') return 'Awaiting completion';
    return undefined;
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
      {/* The legacy.quewd.com list card (QuewTaskCard variant "stack":
          QuewStackCardFrame, QuewStackCard.module.css, QuewTimeProgress):
          who; where the task stands over its title; the countdown; the time
          bar. Drawn on the Quewd card surface (ComposerSurface card). */}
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
                tap on the unread dot opens the task instead of selecting it. */}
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

        {/* Row 1: avatar and name. With no one assigned the creator's name
            shows, as the legacy card named the other party. */}
        <Entity.Slot placement="person" class="quew-card-person ph-no-capture">
          <Show when={showOwnerAvatar()}>
            <UserIcon
              id={props.entity.ownerId}
              size="sm"
              suppressClick
              showTooltip={false}
            />
          </Show>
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
              emptyText={
                <OwnerLabel
                  ownerId={props.entity.ownerId}
                  suppressClick
                  showTooltip={false}
                />
              }
            />
          </Show>
          <Show when={props.isShared}>
            <span class="shrink-0">
              <SharedBadgeSmall ownerId={props.entity.ownerId} />
            </span>
          </Show>
          <span class="quew-card-tags">
            <EntityRowTags
              entityId={props.entity.id}
              entityType={EntityType.TASK}
              properties={entity().properties}
              onFilterByTag={props.onFilterByTag}
            />
          </span>
        </Entity.Slot>

        {/* Row 2: the status line ("Due Monday, 1:50 PM", "Late", "Not
            started") over the task's title. The status line is the due
            date's picker: a click sets or moves the due date. */}
        <Entity.Slot placement="stat" class="quew-card-stat ph-no-capture">
          <span class="quew-card-due">
            <ListPropertyValue
              entityId={props.entity.id}
              class="quew-card-status"
              valueText={status()}
              emptyText={status()}
              editor={dueDatesEditor}
              hoverNote={updatedTitle()}
              property={
                propertyMap().get(TASK_DUE_DATE_COLUMN.defId) ??
                buildStubProperty(TASK_DUE_DATE_COLUMN)
              }
            />
          </span>
          <span class="quew-card-subline">
            <span class="quew-card-title">
              <Entity.Title entity={props.entity} />
            </span>
            <TaskTimerCount taskId={props.entity.id} />
            <Show when={props.referencePropertyIds}>
              {(ids) => (
                <>
                  <span class="quew-card-subline-muted" aria-hidden="true">
                    {'\u2022'}
                  </span>
                  <span class="quew-card-subline-rest">
                    <EntityReferenceProperties
                      entity={props.entity}
                      propertyIds={ids()}
                      compact={false}
                    />
                  </span>
                </>
              )}
            </Show>
          </span>
        </Entity.Slot>

        {/* Row 2, right: "1d | 4h | 12m" to the due date (red inside 12
            hours, "+" once late). With no due date it is empty, unless the
            task's order waits on its requirements, which it then says. */}
        <Show
          when={shownMedia()}
          keyed
          fallback={
            <Entity.Slot placement="timer" class="quew-card-timer">
              <div class="quew-card-clock">
                <QuewCardCountdown
                  due={deadline()}
                  now={props.now()}
                  closed={clockStopped()}
                  closedLabel={clockLabel()}
                  complete={statusKind() === 'completed'}
                  awaitingRequirements={awaitingRequirements()}
                />
              </div>
            </Entity.Slot>
          }
        >
          {(m) => (
            // Legacy: the media replaces the clock; a link that fails to load
            // falls back to the clock. A video shows its first frame.
            <div class="quew-card-media" data-testid="quew-card-media">
              <Show
                when={m.kind === 'video'}
                fallback={
                  <img
                    src={m.url}
                    alt=""
                    width={68}
                    height={68}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() => setFailedMedia(m.url)}
                    data-testid="quew-card-thumbnail"
                  />
                }
              >
                <video
                  src={`${m.url}#t=0.1`}
                  width={68}
                  height={68}
                  muted
                  playsinline
                  preload="metadata"
                  aria-hidden="true"
                  onError={() => setFailedMedia(m.url)}
                  data-testid="quew-card-thumbnail"
                />
              </Show>
            </div>
          )}
        </Show>

        <Entity.Slot placement="bar" class="quew-card-bar">
          <QuewTimeBar
            progress={progress()}
            hideWaitingMarker
            awaitingRequirements={awaitingRequirements()}
          />
        </Entity.Slot>
      </ComposerSurface>
      <Suspense>
        <Modals />
      </Suspense>
    </PropertiesProvider>
  );
}
