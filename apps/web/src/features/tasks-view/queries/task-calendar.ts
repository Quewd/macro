import type { TaskEntityWithProperties } from '@entity/types/entity';
import {
  getTaskStatusOptionId,
  isTaskClosed,
} from '@entity/utils/task-properties';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import { taskDueDayKey } from '../core/task-calendar';
import {
  type DateBucketBoundaries,
  taskDueDateUrgency,
} from '../core/task-due-date';

/** A task as the Calendar layout shows it. */
export type TaskCalendarItem = {
  id: string;
  title: string;
  /** The day it is due (`yyyy-MM-dd` in the viewer's zone), or none. */
  dayKey?: string;
  /** The due instant, to order a day. */
  due?: number;
  closed: boolean;
  canceled: boolean;
  /** Open and past due, by the rule the Tasks list uses. */
  overdue: boolean;
};

function dueOf(task: TaskEntityWithProperties) {
  const value = task.properties?.find(
    (property) => property.definition.id === SYSTEM_PROPERTY_IDS.DUE_DATE
  )?.value;
  if (value?.type !== 'Date' || typeof value.value !== 'string') return;
  return { value: value.value, hasTime: value.has_time === true };
}

/** Reads a task's due date once, from the payload the list already holds. */
export function toTaskCalendarItem(
  task: TaskEntityWithProperties,
  options: {
    timeZone: string;
    wholeDays: boolean;
    calendar?: DateBucketBoundaries;
    now?: number;
  }
): TaskCalendarItem {
  const due = dueOf(task);
  const closed = isTaskClosed(task);
  const dayKey = due
    ? taskDueDayKey(due.value, due.hasTime, options.timeZone, options.wholeDays)
    : undefined;
  const instant = due ? Date.parse(due.value) : Number.NaN;
  return {
    id: task.id,
    title: task.name,
    dayKey,
    due: Number.isFinite(instant) ? instant : undefined,
    closed,
    canceled:
      getTaskStatusOptionId(task) === PROPERTY_OPTION_IDS.STATUS.CANCELED,
    overdue:
      !!options.calendar &&
      !!dayKey &&
      taskDueDateUrgency(
        due?.value,
        closed,
        options.calendar,
        due?.hasTime ? { now: options.now ?? Date.now() } : undefined
      ) === 'danger',
  };
}
