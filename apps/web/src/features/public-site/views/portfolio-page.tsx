import { t } from '@app/lib/i18n';
import { A, useSearchParams } from '@solidjs/router';
import { buttonClasses } from '@ui';
import { Tabs } from '@ui/components/Tabs';
import { createMemo, createResource, Show, Suspense } from 'solid-js';
import { VideoGrid } from '../components/video-grid';
import { VideoViewer } from '../components/video-viewer';
import {
  creatorHref,
  findItem,
  parseGroup,
  portfolioTiles,
  viewerPoster,
  viewerSource,
} from '../core/public-pages-model';
import { loadPublicPortfolio } from '../data/public-data';
import { usePageTitle } from '../page-title';
import { PublicSitePage } from '../public-site-page';
import { GridSkeleton } from './grid-skeleton';

/**
 * quewd.com/portfolio in V2: every portfolio video, vertical work and wide
 * work on two tabs (`?group=`), and the viewer on one video (`?video=`).
 */
export function PortfolioRoutePage() {
  const [search, setSearch] = useSearchParams<{
    group?: string;
    video?: string;
  }>();
  const [portfolio] = createResource(loadPublicPortfolio);
  const group = () => parseGroup(search.group);
  const tiles = createMemo(() => portfolioTiles(portfolio() ?? [], group()));
  const open = createMemo(() => findItem(portfolio() ?? [], search.video));
  const source = createMemo(() => {
    const item = open();
    return item ? viewerSource(item, Math.floor(Date.now() / 1000)) : null;
  });
  usePageTitle(() => open()?.title ?? t('publicSite.portfolio_title'));

  return (
    <PublicSitePage testId="public-portfolio">
      <div class="mx-auto flex w-full max-w-[1600px] flex-col gap-8 px-4 pt-8 pb-16 touch:px-(--mobile-chrome-gutter) @3xl:px-8 @3xl:pt-14">
        <section class="flex flex-col items-center gap-4 text-center">
          <h1 class="font-bold text-4xl text-ink uppercase tracking-tight @3xl:text-6xl">
            {t('publicSite.portfolio_title')}
          </h1>
          <p class="max-w-xl text-base text-ink-muted">
            {t('publicSite.portfolio_body')}
          </p>
          <div class="flex flex-wrap justify-center gap-2">
            <A
              href="/signup"
              class={buttonClasses({
                variant: 'accent',
                size: 'md',
                class: 'quewd-send-blue',
              })}
              data-testid="portfolio-start-project"
            >
              {t('publicSite.portfolio_startProject')}
            </A>
            <A
              href="/"
              class={buttonClasses({ variant: 'secondary', size: 'md' })}
            >
              {t('publicSite.portfolio_seeServices')}
            </A>
          </div>
        </section>
        <Tabs
          aria-label={t('publicSite.portfolio_groups')}
          class="self-center"
          touch="segmented"
          options={[
            { value: 'shorts', label: t('publicSite.portfolio_shorts') },
            { value: 'content', label: t('publicSite.portfolio_content') },
          ]}
          value={group()}
          onChange={(value) => setSearch({ group: value, video: undefined })}
        />
        <section class="flex flex-col gap-4">
          <div class="flex flex-col gap-1">
            <h2 class="font-semibold text-ink text-xl">
              {group() === 'shorts'
                ? t('publicSite.portfolio_shorts')
                : t('publicSite.portfolio_content')}
            </h2>
            <p class="text-ink-muted text-sm">
              {group() === 'shorts'
                ? t('publicSite.portfolio_shortsBody')
                : t('publicSite.portfolio_contentBody')}
            </p>
          </div>
          <Suspense fallback={<GridSkeleton tall={group() === 'shorts'} />}>
            <VideoGrid
              tiles={tiles()}
              tall={group() === 'shorts'}
              testId={`portfolio-grid-${group()}`}
            />
          </Suspense>
        </section>
      </div>
      <Show when={open()}>
        {(item) => (
          <Show when={source()}>
            {(src) => (
              <VideoViewer
                item={item()}
                src={src()}
                poster={viewerPoster(item())}
                creatorHref={creatorHref(item())}
                onClose={() => setSearch({ video: undefined })}
              />
            )}
          </Show>
        )}
      </Show>
    </PublicSitePage>
  );
}
