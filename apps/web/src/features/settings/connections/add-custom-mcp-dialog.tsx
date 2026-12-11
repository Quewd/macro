import { Button, Dialog, Panel } from '@ui';
import { createSignal } from 'solid-js';
import {
  ADD_PLUGIN_DESCRIPTION,
  pluginNameFromUrl,
  useAddPlugin,
} from './add-plugin';

/**
 * Add any remote MCP server (a plugin, as Claude and ChatGPT call them) by
 * its URL. Its sign-in page opens right after, if it has one.
 */
export function AddCustomMcpDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded?: () => void;
}) {
  const [name, setName] = createSignal('');
  const [url, setUrl] = createSignal('');
  const plugin = useAddPlugin();

  const reset = () => {
    setName('');
    setUrl('');
  };

  const close = () => {
    reset();
    props.onOpenChange(false);
  };

  const handleSubmit = () => {
    if (plugin.pending()) return;
    const u = url().trim();
    const n = name().trim() || pluginNameFromUrl(u);
    if (!n || !u) return;
    void plugin.add({ name: n, url: u }).then((added) => {
      if (!added) return;
      close();
      props.onAdded?.();
    });
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      position="center"
      visibleScrim
      class="w-100"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="p-6">
          <div class="flex flex-col gap-1">
            <span class="text-ink text-sm font-semibold">
              {ADD_PLUGIN_DESCRIPTION}
            </span>
            <p class="text-xs text-ink-muted">
              Paste the address of any MCP server, the plugins Claude and
              ChatGPT use. If it needs an account, its sign-in page opens next.
            </p>
          </div>
        </Panel.Header>
        <Panel.Body class="p-6 flex flex-col gap-5">
          <div class="flex flex-col gap-4">
            <label class="flex flex-col gap-1.5">
              <span class="text-xs text-ink-muted">URL</span>
              <input
                type="url"
                class="settings-input w-full"
                placeholder="https://mcp.example.com/mcp"
                autofocus
                value={url()}
                onInput={(e) => setUrl(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmit();
                  if (e.key === 'Escape') close();
                }}
              />
            </label>
            <label class="flex flex-col gap-1.5">
              <span class="text-xs text-ink-muted">Name (optional)</span>
              <input
                type="text"
                class="settings-input w-full"
                placeholder={pluginNameFromUrl(url()) || 'Linear'}
                value={name()}
                onInput={(e) => setName(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmit();
                  if (e.key === 'Escape') close();
                }}
              />
            </label>
          </div>

          <div class="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!url().trim() || plugin.pending()}
              onClick={handleSubmit}
            >
              {plugin.pending() ? 'Adding…' : 'Add'}
            </Button>
          </div>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}
