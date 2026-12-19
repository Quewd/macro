import { toast } from '@core/component/Toast/Toast';
import { createSkill } from '@core/util/create';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button, Dialog, Panel } from '@ui';
import { createSignal, For, Show } from 'solid-js';
import {
  readGithubRepo,
  readSkillFiles,
  type SkillDraft,
  skillsFromFiles,
} from './skill-import';

/**
 * Bring skills in from a folder, a zip or markdown files (the `SKILL.md`
 * layout other agents use): pick, check the list, import. Each becomes a
 * personal skill.
 */
export function ImportSkillsDialog(props: {
  open: boolean;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = createSignal<SkillDraft[]>([]);
  const [picked, setPicked] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [repo, setRepo] = createSignal('');

  const close = () => {
    setDrafts([]);
    setPicked(false);
    props.onClose();
  };

  const pick = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    setBusy(true);
    try {
      setDrafts(await readSkillFiles(files));
    } catch {
      setDrafts([]);
      toast.failure('Couldn’t read those files');
    } finally {
      setPicked(true);
      setBusy(false);
    }
  };

  const onPick = (input: HTMLInputElement) =>
    fireAndForget(pick(input), 'import-skills');

  const readRepo = async () => {
    setBusy(true);
    try {
      setDrafts(skillsFromFiles(await readGithubRepo(repo())));
    } catch {
      setDrafts([]);
      toast.failure('Couldn’t read that repository. It must be public.');
    } finally {
      setPicked(true);
      setBusy(false);
    }
  };

  const importAll = async () => {
    setBusy(true);
    let created = 0;
    try {
      for (const draft of drafts()) {
        const id = await createSkill({
          title: draft.name,
          description: draft.description,
          content: draft.markdown,
          source: 'integrations-import',
        });
        if (id) created += 1;
      }
    } catch {
      // Reported below with how many made it.
    } finally {
      setBusy(false);
    }
    if (created === drafts().length) {
      toast.success(
        `Imported ${created} ${created === 1 ? 'skill' : 'skills'}`
      );
      close();
      return;
    }
    toast.failure(`Imported ${created} of ${drafts().length} skills`);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      position="center"
      visibleScrim
      class="w-[min(520px,calc(100vw-2rem))]"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="px-6">
          <span class="text-sm font-semibold text-ink">Import skills</span>
        </Panel.Header>
        <Panel.Body class="flex flex-col gap-4 p-6">
          <p class="text-sm text-ink-muted">
            Choose a skills folder, a zip, markdown files, or a public GitHub
            repository. Each SKILL.md becomes one of your skills.
          </p>
          <div class="flex flex-wrap gap-2">
            <label class="contents">
              <input
                type="file"
                class="sr-only"
                id="import-skills-files"
                accept=".md,.markdown,.zip"
                multiple
                onChange={(event) => onPick(event.currentTarget)}
              />
              <Button
                variant="secondary"
                size="md"
                disabled={busy()}
                onClick={() =>
                  document.getElementById('import-skills-files')?.click()
                }
              >
                Choose files or zip
              </Button>
            </label>
            <label class="contents">
              <input
                type="file"
                class="sr-only"
                id="import-skills-folder"
                multiple
                // @ts-expect-error non-standard but supported by every engine we ship on
                webkitdirectory=""
                onChange={(event) => onPick(event.currentTarget)}
              />
              <Button
                variant="secondary"
                size="md"
                disabled={busy()}
                onClick={() =>
                  document.getElementById('import-skills-folder')?.click()
                }
              >
                Choose a folder
              </Button>
            </label>
          </div>
          <form
            class="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (repo().trim()) fireAndForget(readRepo(), 'import-skills');
            }}
          >
            <input
              type="text"
              aria-label="GitHub repository"
              placeholder="github.com/owner/repo"
              class="settings-input min-w-0 flex-1"
              value={repo()}
              onInput={(event) => setRepo(event.currentTarget.value)}
            />
            <Button
              type="submit"
              variant="secondary"
              size="md"
              disabled={busy() || !repo().trim()}
            >
              Read repository
            </Button>
          </form>
          <Show when={picked()}>
            <Show
              when={drafts().length > 0}
              fallback={
                <p role="status" class="text-sm text-ink-muted">
                  No skills found. A skill is a SKILL.md file (or any markdown
                  file) with instructions.
                </p>
              }
            >
              <ul
                aria-label="Skills to import"
                class="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg bg-ink/4 p-3 text-sm"
              >
                <For each={drafts()}>
                  {(draft) => (
                    <li class="flex min-w-0 flex-col">
                      <span class="truncate font-medium text-ink">
                        /{draft.name}
                      </span>
                      <span class="truncate text-[13px] text-ink-extra-muted">
                        {draft.description}
                      </span>
                      <span class="line-clamp-3 whitespace-pre-wrap text-[12px] text-ink-extra-muted">
                        {draft.markdown.slice(0, 280)}
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="md" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={busy() || drafts().length === 0}
              onClick={() => fireAndForget(importAll(), 'import-skills')}
            >
              {busy()
                ? 'Importing…'
                : `Import ${drafts().length || ''} ${drafts().length === 1 ? 'skill' : 'skills'}`.replace(
                    /\s+/g,
                    ' '
                  )}
            </Button>
          </div>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}
