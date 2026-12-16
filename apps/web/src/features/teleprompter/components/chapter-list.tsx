import { t } from '@app/lib/i18n';
import { cn } from '@ui';
import { For } from 'solid-js';
import type { Chapter } from '../core/script';

/** The script's jump points, the one being read marked. */
export function ChapterList(props: {
  chapters: Chapter[];
  current: number;
  onJump: (index: number) => void;
}) {
  return (
    <section class="flex min-h-0 flex-col gap-1">
      <h2 class="flex h-8 shrink-0 items-center px-3 font-semibold text-ink-muted text-xs">
        {t('teleprompter.chapters')}
      </h2>
      <ol class="flex min-h-0 flex-col overflow-y-auto">
        <For each={props.chapters}>
          {(chapter, index) => (
            <li>
              <button
                type="button"
                onClick={() => props.onJump(index())}
                aria-current={index() === props.current ? 'true' : undefined}
                class={cn(
                  'flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-ink-muted text-sm outline-none not-touch:hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent',
                  index() === props.current && 'bg-hover text-ink'
                )}
                data-testid="chapter"
              >
                <span class="w-5 shrink-0 text-xs tabular-nums">
                  {index() + 1}
                </span>
                <span class="truncate">{chapter.label}</span>
              </button>
            </li>
          )}
        </For>
      </ol>
    </section>
  );
}
