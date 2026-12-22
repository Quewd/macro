import { taskDueDayKey } from './task-calendar';

/**
 * Legacy's Late: work whose due moment has passed. A timed task is late from
 * its due time, so one due at 9:00 is late at 9:01 today; a whole-day task is
 * late once its day is over.
 */
export function quewTaskIsLate(input: {
  due: string | undefined;
  hasTime: boolean;
  now: number;
  timeZone: string;
  today: string;
}): boolean {
  if (!input.due) return false;
  const instant = Date.parse(input.due);
  if (!Number.isFinite(instant)) return false;
  if (input.hasTime) return instant <= input.now;
  const day = taskDueDayKey(input.due, false, input.timeZone, true);
  return day !== undefined && day < input.today;
}

/**
 * The Late filter asks the server for everything due by the end of today;
 * this keeps only the tasks already late and drops groups left empty.
 */
export function keepLateTasks<T, G extends { entities: T[]; count?: number }>(
  groups: G[],
  isLate: (task: T) => boolean
): G[] {
  return groups.flatMap((group) => {
    const entities = group.entities.filter(isLate);
    const removed = group.entities.length - entities.length;
    const count =
      group.count === undefined
        ? undefined
        : Math.max(0, group.count - removed);
    if (entities.length === 0 && !count) return [];
    return [{ ...group, entities, count }];
  });
}
