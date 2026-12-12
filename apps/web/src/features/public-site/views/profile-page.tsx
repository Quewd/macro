import { t } from '@app/lib/i18n';
import SealCheckIcon from '@phosphor-fill/seal-check-fill.svg';
import { A } from '@solidjs/router';
import { buttonClasses } from '@ui';
import { Avatar } from '@ui/components/Avatar';
import { createMemo, createResource, Show, Suspense } from 'solid-js';
import { VideoGrid } from '../components/video-grid';
import { HIRE_HREF, profileView } from '../core/public-pages-model';
import { loadProfiles } from '../data/public-data';
import { NotFoundPanel } from '../not-found-panel';
import { usePageTitle } from '../page-title';
import { PublicSitePage } from '../public-site-page';
import { loadSignedPortfolio } from '../queries/signed-data';
import { GridSkeleton } from './grid-skeleton';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** quewd.com/@<handle> in V2: a creator's name, avatar and the videos they made. */
export function ProfileRoutePage(props: { handle: string }) {
  const [data] = createResource(async () => {
    const [profiles, portfolio] = await Promise.all([
      loadProfiles(),
      loadSignedPortfolio(),
    ]);
    return { profiles, portfolio };
  });
  const view = createMemo(() => {
    const loaded = data();
    return loaded
      ? profileView(loaded.profiles, loaded.portfolio, props.handle)
      : undefined;
  });
  usePageTitle(() => view()?.name);

  return (
    <PublicSitePage testId="public-profile">
      <Suspense
        fallback={
          <div class="mx-auto w-full max-w-[1600px] px-4 pt-10 @3xl:px-8">
            <GridSkeleton tall />
          </div>
        }
      >
        <Show when={view() !== undefined}>
          <Show when={view()} fallback={<NotFoundPanel />}>
            {(profile) => (
              <div class="mx-auto flex w-full max-w-[1600px] flex-col gap-8 px-4 pt-8 pb-16 touch:px-(--mobile-chrome-gutter) @3xl:px-8 @3xl:pt-12">
                <section class="flex flex-col items-center gap-3 text-center">
                  <Avatar size="fill" class="size-24">
                    <Avatar.Image src={profile().avatar ?? ''} alt="" />
                    <Avatar.Fallback>
                      {initials(profile().name)}
                    </Avatar.Fallback>
                  </Avatar>
                  <div class="flex items-center gap-1.5">
                    <h1 class="font-bold text-3xl text-ink">
                      {profile().name}
                    </h1>
                    <Show when={profile().verified}>
                      <SealCheckIcon
                        class="size-6 text-accent"
                        aria-label={t('publicSite.profile_verified')}
                        role="img"
                      />
                    </Show>
                  </div>
                  <p class="text-ink-muted">@{profile().handle}</p>
                  <A
                    href={HIRE_HREF}
                    data-testid="profile-hire"
                    class={buttonClasses({
                      variant: 'accent',
                      size: 'md',
                      class: 'quewd-send-blue',
                    })}
                  >
                    {t('publicSite.profile_hire', {
                      name: profile().name.split(' ')[0],
                    })}
                  </A>
                </section>
                <section class="flex flex-col gap-4">
                  <div class="flex items-baseline gap-2">
                    <h2 class="font-semibold text-ink text-xl">
                      {t('publicSite.profile_videos')}
                    </h2>
                    <span class="text-ink-muted text-sm">
                      {t('publicSite.profile_videoCount', {
                        count: profile().tiles.length,
                      })}
                    </span>
                  </div>
                  <VideoGrid
                    tiles={profile().tiles.filter((tile) => tile.tall)}
                    tall
                    testId="profile-grid-tall"
                  />
                  <VideoGrid
                    tiles={profile().tiles.filter((tile) => !tile.tall)}
                    tall={false}
                    testId="profile-grid-wide"
                  />
                </section>
              </div>
            )}
          </Show>
        </Show>
      </Suspense>
    </PublicSitePage>
  );
}
