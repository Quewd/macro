import { t } from '@app/lib/i18n';
import ArticleIcon from '@icon/system/regular/article.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import { cn } from '@ui/utils/classname';
import { createEffect, createMemo, createSignal, Index, on } from 'solid-js';
import { joinBlocks, sameScript, splitBlocks } from '../core/script';

/**
 * The script as chapter blocks, each with a handle in the gutter that puts it
 * on the prompter. Typing changes only this script.
 */
export function ChapterEditor(props: {
  id: string;
  text: string;
  current: number;
  /** CSS pixels. */
  textSize: number;
  onChange: (text: string) => void;
  onJump: (index: number) => void;
}) {
  const [blocks, setBlocks] = createSignal<string[]>([]);
  let root!: HTMLDivElement;
  const read = (text: string) => {
    const next = splitBlocks(text);
    setBlocks(next.length > 0 ? next : ['']);
  };
  // A memo: the script's row is rebuilt at every keystroke, its id is not.
  const id = createMemo(() => props.id);
  createEffect(on(id, () => read(props.text)));
  // Text from elsewhere replaces the blocks; what was typed here does not, or
  // a paragraph break would move the cursor to another block mid-word.
  createEffect(
    on(
      () => props.text,
      (text) => {
        if (!sameScript(text, joinBlocks(blocks()))) read(text);
      },
      { defer: true }
    )
  );

  const type = (index: number, value: string) => {
    setBlocks((current) =>
      current.map((block, at) => (at === index ? value : block))
    );
    props.onChange(joinBlocks(blocks()));
  };
  // Pasted paragraphs become chapters once the block is left.
  const settle = () => {
    const next = splitBlocks(joinBlocks(blocks()));
    if (next.length !== blocks().length && next.length > 0) setBlocks(next);
  };
  const add = () => {
    if (blocks().at(-1) !== '') setBlocks((current) => [...current, '']);
    const fields = root.querySelectorAll('textarea');
    fields[fields.length - 1]?.focus();
  };

  return (
    <div ref={root} class="flex flex-col gap-px" data-testid="chapter-editor">
      <Index each={blocks()}>
        {(block, index) => (
          <div class="flex items-stretch gap-2 border-(--tp-line)/60 border-b pb-px">
            <button
              type="button"
              aria-label={t('teleprompter.chapter', {
                number: String(index + 1),
              })}
              aria-current={index === props.current ? 'true' : undefined}
              onClick={() => props.onJump(index)}
              class={cn(
                'flex w-8 shrink-0 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-(--tp-blue)',
                index === props.current
                  ? 'bg-(--tp-blue) text-[white]'
                  : 'bg-(--tp-raised) text-(--tp-muted)'
              )}
              data-testid="chapter"
            >
              <ArticleIcon class="size-4" />
            </button>
            <textarea
              aria-label={t('teleprompter.script')}
              rows={1}
              value={block()}
              placeholder={t('teleprompter.pasteScript')}
              onInput={(event) => type(index, event.currentTarget.value)}
              onBlur={settle}
              class="min-w-0 flex-1 resize-none bg-transparent py-3 text-(--tp-ink) leading-snug outline-none [field-sizing:content] placeholder:text-(--tp-muted) focus:bg-(--tp-field)"
              style={{ 'font-size': `${props.textSize}px` }}
              data-testid="script-text"
            />
          </div>
        )}
      </Index>
      <button
        type="button"
        aria-label={t('teleprompter.addChapter')}
        title={t('teleprompter.addChapter')}
        onClick={add}
        class="flex h-12 w-8 items-center justify-center bg-(--tp-raised) text-(--tp-muted) outline-none focus-visible:ring-2 focus-visible:ring-(--tp-blue)"
        data-testid="add-chapter"
      >
        <PlusIcon class="size-4" />
      </button>
    </div>
  );
}
