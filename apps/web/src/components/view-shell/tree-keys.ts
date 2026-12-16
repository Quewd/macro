const ROW = '[data-view-sidebar-item]';
const BRANCH = '[data-view-sidebar-branch]';

const disclosureOf = (row: HTMLElement) =>
  row.parentElement?.querySelector<HTMLElement>(
    ':scope > span > [aria-expanded], :scope > [aria-expanded]'
  ) ?? undefined;

/** The row whose branch holds this one: the last row before that branch. */
function parentOf(row: HTMLElement, rows: HTMLElement[]) {
  const branch = row.closest(BRANCH);
  if (!branch) return undefined;
  const first = rows.findIndex((other) => branch.contains(other));
  return rows[first - 1];
}

/**
 * The arrow keys of a folder tree, on rows built from `ViewSidebar`: Up and
 * Down step through the rows on screen; Right opens a closed folder, then
 * steps into it; Left closes an open one, then steps out to its parent.
 */
export function onTreeKeyDown(
  event: KeyboardEvent & { currentTarget: HTMLElement }
) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW)];
  // A chevron that was just clicked has the focus; it stands for its row.
  const row = rows.find(
    (other) => other === target || disclosureOf(other) === target
  );
  if (!row) return;
  const at = rows.indexOf(row);
  const disclosure = disclosureOf(row);
  const expanded = disclosure?.getAttribute('aria-expanded') === 'true';

  let next: HTMLElement | undefined;
  switch (event.key) {
    case 'ArrowDown':
      next = rows[at + 1];
      break;
    case 'ArrowUp':
      next = rows[at - 1];
      break;
    case 'ArrowRight':
      if (disclosure && !expanded) disclosure.click();
      else if (expanded) next = rows[at + 1];
      break;
    case 'ArrowLeft':
      if (disclosure && expanded) disclosure.click();
      else next = parentOf(row, rows);
      break;
    default:
      return;
  }
  // These keys are the tree's here: the page must neither scroll nor use them.
  event.preventDefault();
  event.stopPropagation();
  next?.focus();
}
