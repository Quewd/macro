import { fireAndForget } from '@core/util/fireAndForget';
import { createSignal, For, Show } from 'solid-js';
import { quewdFileUrl, syncQuewd } from './api';
import { buildFolderTree, type QuewdFolderNode } from './model';
import { useQuewdItems } from './queries';

const MB = 1024 * 1024;

async function openFile(id: string) {
  // Fresh signed URL on every open; the app never stores one.
  const result = await quewdFileUrl(id);
  result.map((r) => window.open(r.url, '_blank', 'noopener'));
}

function Folder(props: { node: QuewdFolderNode }) {
  const [open, setOpen] = createSignal(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(!open())}
        data-quewd-folder=""
      >
        {open() ? '▾' : '▸'} {props.node.name}
      </button>
      <Show when={open()}>
        <ul class="ml-4">
          <For each={props.node.children}>{(c) => <Folder node={c} />}</For>
          <For each={props.node.files}>
            {(f) => (
              <li>
                <button
                  type="button"
                  onClick={() => fireAndForget(openFile(f.id), 'QuewdAssets')}
                  data-quewd-file=""
                >
                  {f.name}
                </button>
                <span class="ml-2 opacity-60">
                  {Math.max(1, Math.round(f.size / MB))} MB
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </li>
  );
}

/**
 * Quewd's Library, linked by reference: folders and files are rows that point
 * at quewd.com; nothing is copied, files play from a signed URL on open.
 */
export function QuewdAssets() {
  const folders = useQuewdItems('folder');
  const files = useQuewdItems('file');
  const tree = () => buildFolderTree(folders.items(), files.items());
  return (
    <section data-quewd-assets="">
      <header class="flex items-center gap-2">
        <h2>Quewd</h2>
        <button
          type="button"
          onClick={() =>
            fireAndForget(
              syncQuewd().then(() => {
                folders.retry();
                files.retry();
              }),
              'QuewdAssets'
            )
          }
        >
          Refresh
        </button>
      </header>
      <Show when={folders.ready()} fallback={<p>Loading</p>}>
        <Show
          when={tree().length > 0}
          fallback={<p>Connect Quewd, then Refresh.</p>}
        >
          <ul>
            <For each={tree()}>{(n) => <Folder node={n} />}</For>
          </ul>
        </Show>
      </Show>
    </section>
  );
}
