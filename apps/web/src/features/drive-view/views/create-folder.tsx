import { fireAndForget } from '@core/util/fireAndForget';
import { handleFileFolderDrop } from '@core/util/upload';
import { InlineTagsPill, useLocalDocTags } from '@property/tags';
import { createSignal, onCleanup, onMount, Suspense } from 'solid-js';
import { FolderComposer } from '../components/folder-composer';
import type {
  FolderCreationCommands,
  FolderDraft,
  FolderSubmission,
} from '../core/folder-composer';
import { createFolderComposer } from '../primitives/folder-composer';

export function CreateFolder(props: {
  commands: FolderCreationCommands;
  initialDraft?: FolderDraft;
  showUploads?: boolean;
  onClose(): void;
  onSubmit(submission: FolderSubmission): void;
}) {
  const composer = createFolderComposer(props.commands, props.initialDraft);
  const [preparing, setPreparing] = createSignal(false);
  const [preparationError, setPreparationError] = createSignal<string>();
  const busy = () => composer.pending() || preparing();
  const tags = useLocalDocTags(
    (id) => composer.tags()[id] ?? [],
    (definition, ids) => {
      composer.setTags((current) => ({ ...current, [definition.id]: ids }));
    }
  );
  let form: HTMLDivElement | undefined;
  onMount(() => {
    const focusName = () =>
      form?.querySelector<HTMLInputElement>('input')?.focus();
    focusName();
    // The New menu that opened this closes after we mount and returns focus
    // to its trigger, so typing would hit global shortcuts. Reclaim focus
    // for a moment unless the user has moved inside the composer.
    const timers = [50, 150, 300].map((ms) =>
      setTimeout(() => {
        if (!form?.contains(document.activeElement)) focusName();
      }, ms)
    );
    onCleanup(() => timers.forEach(clearTimeout));
  });

  const prepare = async (action: () => Promise<void>) => {
    if (busy()) return;
    setPreparing(true);
    setPreparationError(undefined);
    try {
      await action();
    } catch {
      setPreparationError(
        'Could not prepare the files. Please select them again.'
      );
    } finally {
      setPreparing(false);
    }
  };
  const submit = () => {
    if (busy()) return;
    const submission = composer.submit();
    if (submission) props.onSubmit(submission);
  };

  return (
    <div ref={form} class="h-full min-h-0">
      <FolderComposer
        name={composer.name()}
        files={composer.files()}
        showUploads={props.showUploads}
        tags={
          <Suspense
            fallback={<span class="text-xs text-ink-muted">Loading tags…</span>}
          >
            <InlineTagsPill docTags={tags} showAddButton />
          </Suspense>
        }
        busy={busy()}
        preparing={preparing()}
        created={!!composer.createdId()}
        error={preparationError() ?? composer.error()}
        onName={composer.setName}
        onRemove={composer.removeFile}
        onClose={props.onClose}
        onSubmit={submit}
        onDrop={(files, folders) => {
          fireAndForget(
            prepare(() =>
              handleFileFolderDrop(files, folders, composer.addFiles)
            ),
            'drive-view'
          );
        }}
      />
    </div>
  );
}
