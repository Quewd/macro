import {
  QuewClock,
  QuewTimeBar,
  useSecondClock,
} from '@app/features/tasks-view/components/task-list/QuewCardParts';
import '@app/features/tasks-view/components/task-list/quew-card.css';
import { useTaskOrder } from '@app/features/orders/queries/orders';
import {
  type QuewCardStatusKind,
  quewCardProgress,
} from '@app/features/tasks-view/core/quew-card';
import {
  taskCardStatusPill,
  taskClock,
} from '@app/features/tasks-view/core/task-card-face';
import { UserIcon } from '@core/component/UserIcon';
import { getDisplayName, tryQuewdId } from '@core/user';
import { getPropertyOptionLabel } from '@entity/utils/task-properties';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import { useEntityProperties } from '@property/hooks';
import type { Property } from '@property/types';
import { children, createMemo, type JSX, Show } from 'solid-js';
import { useMarkdownDocument } from '../context/markdown-document-context';

const STATUS_KINDS: Record<string, QuewCardStatusKind> = {
  [PROPERTY_OPTION_IDS.STATUS.NOT_STARTED]: 'not_started',
  [PROPERTY_OPTION_IDS.STATUS.IN_PROGRESS]: 'in_progress',
  [PROPERTY_OPTION_IDS.STATUS.IN_REVIEW]: 'in_review',
  [PROPERTY_OPTION_IDS.STATUS.COMPLETED]: 'completed',
  [PROPERTY_OPTION_IDS.STATUS.CANCELED]: 'canceled',
};

// Legacy order page: "DEC 4, 2026 11:42 PM" (caps come from the CSS).
const DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});

function findProperty(properties: Property[], definitionId: string) {
  return properties.find(
    (property) => property.propertyDefinitionId === definitionId
  );
}

function dateOf(property: Property | undefined) {
  if (property?.valueType !== 'DATE' || !property.value) return undefined;
  return { date: property.value, hasTime: property.hasTime === true };
}

function firstOptionId(property: Property | undefined) {
  if (
    property?.valueType !== 'SELECT_STRING' &&
    property?.valueType !== 'SELECT_NUMBER'
  )
    return undefined;
  return property.value?.[0];
}

/**
 * The task page's header card (mockup A2, Direction A): who it is assigned
 * to, the title, the due date large with the status beside it, and the time
 * bar. Display only: every value is still edited in the Details pills.
 */
export function TaskPageHead(props: {
  title: JSX.Element;
  status?: JSX.Element;
  due?: JSX.Element;
}) {
  const { documentId } = useMarkdownDocument();
  const { properties } = useEntityProperties(documentId(), 'TASK', false);
  const order = useTaskOrder(documentId);
  return (
    <TaskPageHeadView
      title={props.title}
      properties={properties}
      awaitingRequirements={order()?.status === 'awaiting_requirements'}
      status={props.status}
      due={props.due}
    />
  );
}

/** Whether resolved JSX holds anything to show. */
function rendered(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(rendered);
  if (value instanceof Node) {
    return value instanceof Element || (value.textContent ?? '') !== '';
  }
  return (
    value !== undefined && value !== null && value !== false && value !== ''
  );
}

/** The header card from the task's properties alone (also used by fixtures). */
export function TaskPageHeadView(props: {
  title: JSX.Element;
  properties: () => Property[];
  /**
   * The task's editable Status pill. Given, it is the page's one status: the
   * Details row leaves it out and the header shows no second status.
   */
  status?: JSX.Element;
  /** The task's editable Due Date pill, the page's one due date. */
  due?: JSX.Element;
  /**
   * True only when the task's order is still waiting on its requirements; an
   * undated task then says so in the clock's place. No order: nothing.
   */
  awaitingRequirements?: boolean;
}) {
  const properties = () => props.properties();
  const now = useSecondClock();
  // Each slot is read once: a JSX prop is a getter, and every read would
  // build another pill (and its queries) behind the other conditions.
  const statusSlot = children(() => props.status);
  const dueSlot = children(() => props.due);
  // A slot that rendered nothing (no such property) falls back to the
  // read-only text, so the header never shows a blank.
  const hasStatus = () => rendered(statusSlot());
  const hasDue = () => rendered(dueSlot());

  const statusOptionId = () =>
    firstOptionId(findProperty(properties(), SYSTEM_PROPERTY_IDS.STATUS));
  const statusKind = () => {
    const id = statusOptionId();
    return id === undefined ? undefined : STATUS_KINDS[id];
  };
  const due = createMemo(() =>
    dateOf(findProperty(properties(), SYSTEM_PROPERTY_IDS.DUE_DATE))
  );
  const start = () =>
    dateOf(findProperty(properties(), SYSTEM_PROPERTY_IDS.START_DATE));
  // A due date with no time of day runs to the end of that day.
  const deadline = () => {
    const value = due();
    if (!value) return null;
    if (value.hasTime) return value.date.getTime();
    const end = new Date(value.date);
    end.setHours(23, 59, 59, 999);
    return end.getTime();
  };
  const assigneeId = () => {
    const property = findProperty(properties(), SYSTEM_PROPERTY_IDS.ASSIGNEES);
    if (property?.valueType !== 'ENTITY') return undefined;
    const first = property.value?.[0]?.entity_id;
    return first ? tryQuewdId(first) : undefined;
  };
  const assigneeCount = () => {
    const property = findProperty(properties(), SYSTEM_PROPERTY_IDS.ASSIGNEES);
    return property?.valueType === 'ENTITY' ? (property.value?.length ?? 0) : 0;
  };
  const assigneeName = () => {
    const id = assigneeId();
    if (!id) return 'Unassigned';
    const name = getDisplayName(id, { emailFallback: 'local-part' }) || id;
    const more = assigneeCount() - 1;
    return more > 0 ? `${name} +${more}` : name;
  };
  const statusLabel = () => {
    const id = statusOptionId();
    return (id && getPropertyOptionLabel(id)) || 'Not Started';
  };
  const pill = () =>
    taskCardStatusPill({
      status: statusKind(),
      deadline: deadline(),
      now: now(),
    });
  // The legacy Quew clock, the same one as the task's card, in its capsule.
  const clock = createMemo(() =>
    taskClock({
      status: statusKind(),
      deadline: deadline(),
      now: now(),
      awaitingRequirements: props.awaitingRequirements === true,
    })
  );
  const ticking = () => clock().state === 'running' || clock().state === 'late';
  const dueText = () => {
    const value = due();
    if (!value) return 'No due date';
    const day = DAY_FORMAT.format(value.date);
    return value.hasTime ? `${day} ${TIME_FORMAT.format(value.date)}` : day;
  };
  const progress = () =>
    quewCardProgress({
      status: statusKind(),
      start: start()?.date,
      due: deadline(),
      now: now(),
    });

  return (
    <section class="task-page-card task-page-head" aria-label="Task summary">
      <div class="task-page-head-who">
        <Show
          when={assigneeId()}
          fallback={<span class="task-page-head-avatar-empty" />}
        >
          {(id) => (
            <UserIcon id={id()} size="sm" suppressClick showTooltip={false} />
          )}
        </Show>
        <span class="task-page-head-name">{assigneeName()}</span>
        <Show
          when={hasStatus()}
          fallback={
            <span class="quew-card-pill" data-tone={pill().tone}>
              {pill().label}
            </span>
          }
        >
          <div class="flex shrink-0 items-center">{statusSlot()}</div>
        </Show>
      </div>
      <div class="task-page-head-title">{props.title}</div>
      <div class="task-page-head-due">
        <div class="min-w-0">
          <div class="task-page-head-label">
            {clock().state === 'late'
              ? 'Was due'
              : statusKind() === 'in_review'
                ? 'Due'
                : 'Expected delivery'}
          </div>
          <Show
            when={hasDue()}
            fallback={<div class="task-page-head-date">{dueText()}</div>}
          >
            <div class="flex min-w-0 items-center">{dueSlot()}</div>
          </Show>
        </div>
        <Show when={!hasStatus()}>
          <div class="text-right">
            <div class="task-page-head-label">Status</div>
            <div class="task-page-head-status">{statusLabel()}</div>
          </div>
        </Show>
      </div>
      <div class="quew-card-row task-page-head-bar">
        <QuewTimeBar progress={progress()} />
      </div>
      {/* No due date: the clock's place stays empty, or says the task's
          order waits on its requirements. */}
      <Show when={ticking() || clock().state === 'waiting'}>
        <div class="task-page-head-clock">
          <QuewClock clock={clock()} variant="boxes" />
        </div>
      </Show>
    </section>
  );
}
