import { SearchBar } from '@app/components/view-shell/SearchBar';
import { t } from '@app/lib/i18n';
import { onMount } from 'solid-js';
import type { MobileSearchSession } from './mobileSearchState';
import { useTypedSearch } from './use-typed-search';

/**
 * The Search page's field on the phone website, which has no dock to hold
 * the app's search bar: at the top with the keyboard up, as ChatGPT, Claude
 * and Grok open search on a phone. Typing narrows the results as it goes;
 * the keyboard's Search key runs the full-text search.
 */
export function MobileWebSearchField(props: { session: MobileSearchSession }) {
  let input: HTMLInputElement | undefined;
  const typedSearch = useTypedSearch();
  onMount(() => {
    // Mounted from the tap that opened Search, so iOS raises the keyboard.
    input?.focus({ preventScroll: true });
  });

  return (
    <div
      class="pointer-events-auto flex w-full min-w-0 px-(--mobile-chrome-gutter)"
      data-mobile-web-search=""
    >
      <SearchBar
        ref={(element) => {
          input = element;
        }}
        label={t('tasks.searchPlaceholder')}
        placeholder={t('tasks.searchPlaceholder')}
        value={props.session.query()}
        onValueChange={props.session.setQuery}
        autocomplete="off"
        enterkeyhint="search"
        inputClass="text-base"
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.isComposing) return;
          event.preventDefault();
          props.session.searchFullText(
            typedSearch() ? 'all' : props.session.category()
          );
          input?.blur();
        }}
      />
    </div>
  );
}
