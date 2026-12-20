import FileText from '@phosphor-icons/core/regular/file-text.svg';
import FolderOpen from '@phosphor-icons/core/regular/folder-open.svg';
import { createSignal, For, Show } from 'solid-js';
import { BaseTool } from './BaseTool';
import { Tool } from './Tool';
import { createToolRenderer } from './ToolRenderer';

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export const listLibraryItemsHandler = createToolRenderer({
  name: 'ListLibraryItems',
  render: (ctx) => {
    const [expanded, setExpanded] = createSignal(false);
    const data = () => ctx.response?.data;
    const count = () =>
      data() ? data()!.folders.length + data()!.files.length : 0;
    return (
      <BaseTool
        icon={FolderOpen}
        renderContext={ctx.renderContext}
        type="call"
        response={
          expanded() && data() ? (
            <div class="flex flex-col gap-1 p-3 text-sm text-ink">
              <Show when={data()!.note}>
                <p>{data()!.note}</p>
              </Show>
              <For each={data()!.folders}>
                {(folder) => <p class="truncate">{folder.path}/</p>}
              </For>
              <For each={data()!.files}>
                {(file) => <p class="truncate">{file.name}</p>}
              </For>
              <Show when={data()!.truncated}>
                <p>More items matched. Narrow the search by name.</p>
              </Show>
            </div>
          ) : undefined
        }
      >
        <div class="flex min-w-0 flex-1 items-center justify-between gap-3">
          <span>Looked in the library</span>
          <Tool.ResultToggle
            expanded={expanded()}
            onToggle={() => setExpanded((value) => !value)}
            showToggle={data() !== undefined}
            status={data() ? plural(count(), 'item', 'items') : ''}
          />
        </div>
      </BaseTool>
    );
  },
});

export const readLibraryFileHandler = createToolRenderer({
  name: 'ReadLibraryFile',
  render: (ctx) => {
    const [expanded, setExpanded] = createSignal(false);
    const data = () => ctx.response?.data;
    return (
      <BaseTool
        icon={FileText}
        renderContext={ctx.renderContext}
        type="call"
        response={
          expanded() && data() ? (
            <pre class="whitespace-pre-wrap break-words p-3 font-sans text-sm text-ink">
              {data()!.text ?? data()!.note ?? 'Nothing to show.'}
            </pre>
          ) : undefined
        }
      >
        <div class="flex min-w-0 flex-1 items-center justify-between gap-3">
          <span class="truncate">
            {data() ? `Read ${data()!.name}` : 'Read a library file'}
          </span>
          <Tool.ResultToggle
            expanded={expanded()}
            onToggle={() => setExpanded((value) => !value)}
            showToggle={data() !== undefined}
            status={
              data()
                ? data()!.text
                  ? data()!.truncated
                    ? 'Part read'
                    : 'Read'
                  : 'Details only'
                : ''
            }
          />
        </div>
      </BaseTool>
    );
  },
});
