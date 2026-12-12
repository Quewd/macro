import { NotFoundPanel } from '@app/features/public-site/not-found-panel';
import { usePageTitle } from '@app/features/public-site/page-title';
import { PublicSitePage } from '@app/features/public-site/public-site-page';
import { A } from '@solidjs/router';
import { For, Match, Show, Switch } from 'solid-js';
import { legalBlocks, legalInline } from './legal-blocks';
import { type LegalPage, legalPage } from './legal-content';

function Inline(props: { text: string }) {
  return (
    <For each={legalInline(props.text)}>
      {(piece) =>
        piece.kind === 'link' ? (
          piece.internal ? (
            <A
              href={piece.href}
              class="text-accent underline underline-offset-2"
            >
              {piece.text}
            </A>
          ) : (
            <a
              href={piece.href}
              class="text-accent underline underline-offset-2"
            >
              {piece.text}
            </a>
          )
        ) : piece.bold ? (
          <strong class="font-semibold text-ink">{piece.text}</strong>
        ) : (
          piece.text
        )
      }
    </For>
  );
}

export function LegalDocument(props: { page: LegalPage }) {
  return (
    <article
      class="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 touch:px-(--mobile-chrome-gutter) @3xl:pt-12"
      data-testid="legal-document"
    >
      <h1 class="mb-8 font-bold text-3xl text-ink @3xl:text-4xl">
        {props.page.title}
      </h1>
      <div class="flex flex-col gap-4 text-base text-ink-muted leading-relaxed">
        <For each={legalBlocks(props.page.body)}>
          {(block) => (
            <Switch>
              <Match when={block.kind === 'heading' && block}>
                {(heading) => (
                  <h2 class="pt-6 font-semibold text-ink text-xl">
                    {heading().text}
                  </h2>
                )}
              </Match>
              <Match when={block.kind === 'list' && block}>
                {(list) => (
                  <ul class="flex list-disc flex-col gap-2 pl-6">
                    <For each={list().items}>
                      {(item) => (
                        <li>
                          <Inline text={item} />
                        </li>
                      )}
                    </For>
                  </ul>
                )}
              </Match>
              <Match when={block.kind === 'paragraph' && block}>
                {(paragraph) => (
                  <p>
                    <Inline text={paragraph().text} />
                  </p>
                )}
              </Match>
            </Switch>
          )}
        </For>
      </div>
    </article>
  );
}

/** One legal or help page (/privacy, /terms, /delete-account, /support). */
export function LegalRoutePage(props: { slug: string }) {
  const page = () => legalPage(props.slug);
  usePageTitle(() => page()?.title);
  return (
    <PublicSitePage testId="legal-page">
      <Show when={page()} fallback={<NotFoundPanel />}>
        {(found) => <LegalDocument page={found()} />}
      </Show>
    </PublicSitePage>
  );
}
