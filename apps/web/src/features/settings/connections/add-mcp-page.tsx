import { Button } from '@ui';
import { createSignal, Show } from 'solid-js';
import { SettingsPage } from '../primitives';
import { pluginNameFromUrl, useAddPlugin } from './add-plugin';

/**
 * "Connect to a custom MCP": the page behind Add → Add MCP server. Any remote
 * (Streamable HTTP) MCP server by its address; if it needs an account, its
 * sign-in page opens right after it is added.
 */
export function AddMcpPage(props: { onBack: () => void; onAdded: () => void }) {
  const [name, setName] = createSignal('');
  const [url, setUrl] = createSignal('');
  const [apiKey, setApiKey] = createSignal('');
  const [header, setHeader] = createSignal('');
  const plugin = useAddPlugin();

  const submit = () => {
    if (plugin.pending()) return;
    const address = url().trim();
    const label = name().trim() || pluginNameFromUrl(address);
    if (!label || !address) return;
    void plugin
      .add({
        name: label,
        url: address,
        apiKey: apiKey().trim() || undefined,
        apiKeyHeader: header().trim() || undefined,
      })
      .then((added) => {
        if (added) props.onAdded();
      });
  };

  return (
    <SettingsPage
      title="Connect to a custom MCP"
      showTitleInSheet
      description="Paste the address of any MCP server, the plugins Claude and ChatGPT use. If it needs an account, its sign-in page opens next; if it takes an API key, add the key here."
      onBack={props.onBack}
      backLabel="Integrations"
      contentClass="max-w-[640px]"
    >
      <form
        class="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label class="flex flex-col gap-1.5">
          <span class="text-sm font-medium text-ink">Name</span>
          <input
            type="text"
            class="settings-input w-full"
            placeholder={pluginNameFromUrl(url()) || 'Linear'}
            value={name()}
            onInput={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <div class="flex flex-col gap-1.5">
          <span class="text-sm font-medium text-ink">Type</span>
          <div
            role="group"
            aria-label="Type"
            class="inline-flex w-fit rounded-lg bg-ink/5 p-0.5 text-sm"
          >
            <span
              aria-current="true"
              class="rounded-md bg-panel px-3 py-1 font-medium text-ink shadow-sm"
            >
              Streamable HTTP
            </span>
          </div>
        </div>
        <label class="flex flex-col gap-1.5">
          <span class="text-sm font-medium text-ink">URL</span>
          <input
            type="url"
            class="settings-input w-full"
            placeholder="https://mcp.example.com/mcp"
            value={url()}
            onInput={(event) => setUrl(event.currentTarget.value)}
          />
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-sm font-medium text-ink">API key (optional)</span>
          <input
            type="password"
            autocomplete="off"
            class="settings-input w-full"
            placeholder="For servers that take a key instead of a sign-in"
            value={apiKey()}
            onInput={(event) => setApiKey(event.currentTarget.value)}
          />
          <span class="text-xs text-ink-extra-muted">
            Sent to the server as a bearer token unless you name a header below.
            Stored encrypted.
          </span>
        </label>
        <Show when={apiKey().trim()}>
          <label class="flex flex-col gap-1.5">
            <span class="text-sm font-medium text-ink">
              Header name (optional)
            </span>
            <input
              type="text"
              autocomplete="off"
              class="settings-input w-full"
              placeholder="X-Api-Key"
              value={header()}
              onInput={(event) => setHeader(event.currentTarget.value)}
            />
          </label>
        </Show>
        <div class="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="md" onClick={props.onBack}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            type="submit"
            disabled={!url().trim() || plugin.pending()}
          >
            {plugin.pending() ? 'Adding…' : 'Save'}
          </Button>
        </div>
      </form>
    </SettingsPage>
  );
}
