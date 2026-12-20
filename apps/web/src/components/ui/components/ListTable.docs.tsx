import { defineDoc } from '@app/features/ui-gallery/types';
import { createSignal, For } from 'solid-js';
import { ListTable } from './ListTable';

// #region demo:list
function ListDemo() {
  const [selected, setSelected] = createSignal('Brief.pdf');
  return (
    <div role="grid" class="w-full max-w-lg overflow-hidden rounded-xl">
      <ListTable.Header>
        <ListTable.Column class="flex-1">Name</ListTable.Column>
        <ListTable.Column class="w-28">Owner</ListTable.Column>
      </ListTable.Header>
      <For each={['Brief.pdf', 'Cut v2.mp4', 'Notes.md']}>
        {(name) => (
          <ListTable.Row
            class="h-10 text-sm text-ink"
            selected={selected() === name}
            onClick={() => setSelected(name)}
          >
            <span class="min-w-0 flex-1 truncate">{name}</span>
            <span class="w-28 text-xs text-ink-muted">me</span>
          </ListTable.Row>
        )}
      </For>
    </div>
  );
}
// #endregion

export default defineDoc({
  name: 'ListTable',
  category: 'Data Display',
  description:
    'A list with a column header. The header and rows paint `bg-list-header` and `bg-list-row`, one token by definition, so the header always matches its rows; hover, press and the selected fill come from the list tokens.',
  status: 'stable',
  import: "import { ListTable } from '@ui';",
  exports: ['ListTable'],
  propTypes: ['ListTableHeaderProps', 'ListTableRowProps'],
  demos: [
    {
      id: 'list',
      title: 'Header and rows',
      render: ListDemo,
    },
  ],
});
