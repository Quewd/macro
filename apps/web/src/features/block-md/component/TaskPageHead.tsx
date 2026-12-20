import { QuewTimeBar } from '@app/features/tasks-view/components/task-list/QuewCardParts';
import '@app/features/tasks-view/components/task-list/quew-card.css';
import {
  type QuewCardStatusKind,
  quewCardProgress,
} from '@app/features/tasks-view/core/quew-card';
import {
  taskCardDueLine,
  taskCardStatusPill,
} from '@app/features/tasks-view/core/task-card-face';
import { UserIcon } from '@core/component/UserIcon';
import { getDisplayName, tryQuewdId } from '@core/user';
import { getPropertyOptionLabel } from '@entity/utils/task-properties';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import { useEntityProperties } from '@property/hooks';
import type { Property } from '@property/types';
import { createMemo, createSignal, type JSX, onCleanup, Show } from 'solid-js';
import { useMarkdownDocument } from '../context/markdown-document-context';

const STATUS_KINDS: Record<string, QuewCardStatusKind> = {
  [PROPERTY_OPTION_IDS.STATUS.NOT_STARTED]: 'not_started',
  [PROPERTY_OPTION_IDS.STATUS.IN_PROGRESS]: 'in_progress',
  [PROPERTY_OPTION_IDS.STATUS.IN_REVIEW]: 'in_review',
  [PROPERTY_OPTION_IDS.STATUS.COMPLETED]: 'completed',
  [PROPERTY_OPTION_IDS.STATUS.CANCELED]: 'canceled',
};

const DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});
const DAY_TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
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
export function TaskPageHead(props: { title: JSX.Element }) {
  const { documentId } = useMarkdownDocument();
  const { properties } = useEntityProperties(documentId(), 'TASK', false);
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));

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
  // The same ticking clock as the task's card.
  const countdown = () =>
    taskCardDueLine({ status: statusKind(), deadline: deadline(), now: now() });
  const dueText = () => {
    const value = due();
    if (!value) return 'No due date';
    return (value.hasTime ? DAY_TIME_FORMAT : DAY_FORMAT).format(value.date);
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
        <span class="quew-card-pill" data-tone={pill().tone}>
          {pill().label}
        </span>
      </div>
      <div class="task-page-head-title">{props.title}</div>
      <div class="task-page-head-due">
        <div class="min-w-0">
          <div class="task-page-head-label">Due</div>
          <div
            class="task-page-head-date"
            data-late={pill().tone === 'late' ? 'true' : undefined}
          >
            {dueText()}
          </div>
          <Show when={due()}>
            <div
              class="task-page-head-countdown"
              data-tone={countdown().tone}
            >
              {countdown().text}
            </div>
          </Show>
        </div>
        <div class="text-right">
          <div class="task-page-head-label">Status</div>
          <div class="task-page-head-status">{statusLabel()}</div>
        </div>
      </div>
      <div class="quew-card-row task-page-head-bar">
        <QuewTimeBar progress={progress()} />
      </div>
    </section>
  );
}
