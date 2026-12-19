import { globalSplitManager } from '@app/signal/splitLayout';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { createSnippet } from '@core/util/create';
import { fireAndForget } from '@core/util/fireAndForget';
import QuewdLogo from '@icon/quewd-logo.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import { useQuickAccessSnippetsQuery } from '@queries/soup/quick-access-snippets';
import { fetchSnippetRaw } from '@queries/storage/snippets';
import { Button } from '@ui';
import { createSignal, For, Show } from 'solid-js';
import { ConnectAction } from '../integration-ui';
import { IntegrationListRow, IntegrationsTable } from './integrations-list';
import { openInComposer } from './open-in-composer';
import { PromptBuilder } from './prompt-builder';
import { promptText } from './prompt-text';

const NEW_PROMPT_TITLE = 'New prompt';

function openInSplit(target: { type: 'md' | 'agent'; id: string }) {
  globalSplitManager()?.openWithSplit(target, { preferNewSplit: true });
}

/** Make a saved prompt and open it to write. */
export async function createPrompt(): Promise<void> {
  const id = await createSnippet({
    title: NEW_PROMPT_TITLE,
    source: 'integrations-prompts',
  });
  if (!id) {
    toast.failure('Couldn’t create the prompt');
    return;
  }
  openInSplit({ type: 'md', id });
}

/**
 * Saved prompts: the user's snippets, in the same row style as everything
 * else on this page. A row opens its document to edit; "Try now" puts the
 * prompt in a new iQ chat's composer, unsent.
 */
export function PromptsPanel() {
  const userId = useUserId();
  const { snippets, query } = useQuickAccessSnippetsQuery();

  const [seed, setSeed] = createSignal<{ text: string; n: number }>();
  const openInBuilder = async (id: string) => {
    try {
      const text = promptText(await fetchSnippetRaw({ documentId: id }));
      setSeed({ text, n: (seed()?.n ?? 0) + 1 });
    } catch {
      toast.failure('Couldn’t open the prompt');
    }
  };

  const tryNow = async (id: string) => {
    try {
      const text = promptText(await fetchSnippetRaw({ documentId: id }));
      if (!text) {
        toast.failure('This prompt is empty');
        return;
      }
      openInComposer(text, userId());
    } catch {
      toast.failure('Couldn’t open the prompt');
    }
  };

  return (
    <div class="flex flex-col gap-3">
      <PromptBuilder
        seed={seed()}
        onSaved={() => fireAndForget(query.refetch(), 'refetch-prompts')}
      />
      <Show
        when={snippets().length > 0}
        fallback={
          <div class="flex flex-col items-center gap-3 px-1 py-10 text-center">
            <p class="text-sm text-ink-muted">
              {query.isPending
                ? 'Loading prompts…'
                : 'No saved prompts yet. Keep the ones you reuse here.'}
            </p>
            <Button
              variant="secondary"
              size="md"
              onClick={() => fireAndForget(createPrompt(), 'create-prompt')}
            >
              <PlusIcon class="size-4" />
              New prompt
            </Button>
          </div>
        }
      >
        <IntegrationsTable>
          <For each={snippets()}>
            {(snippet) => (
              <IntegrationListRow
                icon={<QuewdLogo class="text-accent" />}
                name={snippet.name || NEW_PROMPT_TITLE}
                description="Saved prompt"
                status="available"
              >
                <ConnectAction
                  label="Edit"
                  variant="neutral"
                  ariaLabel={`Edit ${snippet.name}`}
                  onClick={() => openInSplit({ type: 'md', id: snippet.id })}
                />
                <ConnectAction
                  label="Reopen"
                  variant="neutral"
                  ariaLabel={`Reopen ${snippet.name} in the builder`}
                  onClick={() =>
                    fireAndForget(openInBuilder(snippet.id), 'reopen-prompt')
                  }
                />
                <ConnectAction
                  label="Try now"
                  variant="neutral"
                  ariaLabel={`Try ${snippet.name} now`}
                  onClick={() =>
                    fireAndForget(tryNow(snippet.id), 'try-prompt')
                  }
                />
              </IntegrationListRow>
            )}
          </For>
        </IntegrationsTable>
      </Show>
    </div>
  );
}
