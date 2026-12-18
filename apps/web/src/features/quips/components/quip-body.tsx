import { openExternalUrl } from '@core/util/url';
import { For, Match, Switch } from 'solid-js';
import { splitQuipText } from '../core/text';

/** A quip's text, with its tags, mentions and links clickable. */
export function QuipBody(props: {
  body: string;
  class?: string;
  onTag: (tag: string) => void;
  onMention: (handle: string) => void;
}) {
  const segments = () => splitQuipText(props.body.replace(/​/g, ''));
  return (
    <p class={`whitespace-pre-wrap break-words ${props.class ?? ''}`}>
      <For each={segments()}>
        {(segment) => (
          <Switch fallback={segment.value}>
            <Match when={segment.type === 'tag'}>
              <button
                type="button"
                class="text-accent hover:underline"
                data-testid="quip-tag"
                onClick={(event) => {
                  event.stopPropagation();
                  props.onTag(segment.value);
                }}
              >
                #{segment.value}
              </button>
            </Match>
            <Match when={segment.type === 'mention'}>
              <button
                type="button"
                class="text-accent hover:underline"
                data-testid="quip-mention"
                onClick={(event) => {
                  event.stopPropagation();
                  props.onMention(segment.value);
                }}
              >
                @{segment.value}
              </button>
            </Match>
            <Match when={segment.type === 'link'}>
              <a
                class="text-accent hover:underline"
                href={segment.value}
                rel="noopener noreferrer nofollow"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openExternalUrl(segment.value);
                }}
              >
                {segment.value}
              </a>
            </Match>
          </Switch>
        )}
      </For>
    </p>
  );
}
