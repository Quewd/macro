import QuewdLogo from '@icon/quewd-logo.svg';
import CheckIcon from '@icon/system/regular/check.svg';
import XIcon from '@icon/system/regular/x.svg';
import { useQuickAccessSkillsQuery } from '@queries/soup/quick-access-skills';
import { useSystemSkillsQuery } from '@queries/storage/system-skills';
import { Button, Dialog, Panel } from '@ui';
import { type Accessor, createMemo, createSignal, For, Show } from 'solid-js';
import { LogoTile } from './logo-tile';

export type SkillRow = {
  id: string;
  name: string;
  scope: 'personal' | 'system';
};

/** The user's own skills, then Quewd's built-in ones. */
export function useSkillRows(): Accessor<SkillRow[]> {
  const system = useSystemSkillsQuery();
  const personal = useQuickAccessSkillsQuery();
  return createMemo(() => [
    ...personal.skills().map(
      (skill): SkillRow => ({
        id: skill.id,
        name: skill.name,
        scope: 'personal',
      })
    ),
    ...system.skills().map(
      (skill): SkillRow => ({
        id: skill.id,
        name: skill.name,
        scope: 'system',
      })
    ),
  ]);
}

function SkillGroup(props: {
  title: string;
  rows: SkillRow[];
  onOpen: (row: SkillRow) => void;
}) {
  return (
    <Show when={props.rows.length > 0}>
      <section aria-label={props.title} class="flex flex-col gap-1">
        <h2 class="py-2 text-[13px] font-medium text-ink-muted">
          {props.title}
        </h2>
        <div class="grid grid-cols-1 gap-x-8 @[640px]/skills:grid-cols-2">
          <For each={props.rows}>
            {(row) => (
              <button
                type="button"
                onClick={() => props.onOpen(row)}
                class="flex min-h-[60px] items-center gap-3 border-b border-ink/6 py-3 text-left outline-none not-touch:hover:bg-list-hover/40 focus-visible:bg-list-hover/40"
              >
                <LogoTile name={row.name}>
                  <QuewdLogo class="text-accent" />
                </LogoTile>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="truncate text-[15px] font-semibold text-ink">
                    {row.name}
                  </span>
                  <span class="truncate text-[13px] text-ink-extra-muted">
                    {row.scope === 'system' ? 'Built into Quewd' : 'Your skill'}
                  </span>
                </span>
                <CheckIcon class="size-4 shrink-0 text-ink-muted" />
              </button>
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

/** Personal and system skills in two columns; a row opens its card. */
export function SkillsPanel(props: { rows: Accessor<SkillRow[]> }) {
  const [open, setOpen] = createSignal<SkillRow>();
  const personal = () => props.rows().filter((row) => row.scope === 'personal');
  const system = () => props.rows().filter((row) => row.scope === 'system');
  return (
    <div class="@container/skills flex flex-col">
      <Show
        when={props.rows().length > 0}
        fallback={
          <p class="py-8 text-center text-sm text-ink-muted">No skills yet.</p>
        }
      >
        <SkillGroup title="Personal" rows={personal()} onOpen={setOpen} />
        <SkillGroup title="System" rows={system()} onOpen={setOpen} />
      </Show>
      <Dialog
        open={open() !== undefined}
        onOpenChange={(next) => {
          if (!next) setOpen(undefined);
        }}
        position="center"
        visibleScrim
        class="w-[min(520px,calc(100vw-2rem))]"
      >
        <Panel depth={2} class="rounded-xl">
          <Panel.Body class="flex flex-col gap-4 p-5">
            <div class="flex items-center gap-3">
              <LogoTile name={open()?.name ?? ''}>
                <QuewdLogo class="text-accent" />
              </LogoTile>
              <div class="flex min-w-0 flex-1 flex-col">
                <span class="truncate text-[15px] font-semibold text-ink">
                  /{open()?.name} Skill
                </span>
                <span class="text-[13px] text-ink-extra-muted">
                  {open()?.scope === 'system'
                    ? 'Built into Quewd'
                    : 'Your skill'}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon-md"
                aria-label="Close"
                onClick={() => setOpen(undefined)}
              >
                <XIcon class="size-4" />
              </Button>
            </div>
            <div class="max-h-64 overflow-y-auto rounded-lg bg-ink/4 p-4 text-sm leading-relaxed text-ink-muted">
              {open()?.scope === 'system'
                ? `Type /${open()?.name} in a chat to use this skill. It is part of Quewd and cannot be edited.`
                : `Type /${open()?.name} in a chat to use this skill. Open it from your documents to edit it.`}
            </div>
          </Panel.Body>
        </Panel>
      </Dialog>
    </div>
  );
}
