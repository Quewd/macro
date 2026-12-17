import { formatLocale, t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import { useOpenDirectMessage } from '@core/util/open-direct-message';
import {
  fetchQuipsContact,
  useFollowMutation,
  useProfileQuipsQuery,
  useQuipsProfileQuery,
  useUpdateProfileMutation,
} from '@queries/quips/quips';
import type { QuipsProfile } from '@queries/quips/types';
import { Button } from '@ui/components/Button';
import { createEffect, createSignal, Match, Show, Switch } from 'solid-js';
import { QuipAvatar } from '../components/quip-avatar';
import { QuipList } from '../components/quip-list';
import { profileContent } from '../navigation';
import { QuipsPage } from './quips-page';

/** The one profile of an account: who they are and what they wrote. */
export function ProfileView(props: { who: string }) {
  const panel = useSplitPanelOrThrow();
  const profile = useQuipsProfileQuery(() => props.who);
  const quips = useProfileQuipsQuery(() => props.who);
  const data = () =>
    profile.isPending || profile.isLoadingError ? undefined : profile.data;

  // An account id holds an email address: the address bar gets the handle.
  createEffect(() => {
    const loaded = data();
    if (loaded && props.who.includes('|')) {
      panel.handle.replace({
        next: profileContent(loaded.handle),
        mergeHistory: true,
      });
    }
  });

  return (
    <QuipsPage title={data()?.name ?? t('quips.title')} back>
      <Switch>
        <Match when={profile.isLoadingError}>
          <p class="px-4 py-10 text-center text-ink-muted text-sm">
            {t('quips.notFoundProfile')}
          </p>
          {/* A contact with no account has no profile but can be written. */}
          <Show when={props.who.includes('|')}>
            <div class="flex justify-center">
              <MessageAccount userId={props.who} />
            </div>
          </Show>
        </Match>
        <Match when={data()}>
          {(loaded) => (
            <>
              <ProfileHeader profile={loaded()} />
              <QuipList
                query={quips}
                empty={t('quips.emptyProfile')}
                showReplyingTo
              />
            </>
          )}
        </Match>
      </Switch>
    </QuipsPage>
  );
}

function MessageAccount(props: { userId: string }) {
  const openDirectMessage = useOpenDirectMessage();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void openDirectMessage(props.userId, { activate: true })}
    >
      {t('quips.message')}
    </Button>
  );
}

function ProfileHeader(props: { profile: QuipsProfile }) {
  const follow = useFollowMutation();
  const openDirectMessage = useOpenDirectMessage();
  const [editing, setEditing] = createSignal(false);
  const joined = () =>
    new Intl.DateTimeFormat(formatLocale(), {
      month: 'long',
      year: 'numeric',
    }).format(new Date(props.profile.joinedAt));

  return (
    <section
      data-testid="quips-profile"
      class="flex flex-col gap-3 border-edge border-b px-4 pt-2 pb-4"
    >
      <div class="flex items-start justify-between gap-3">
        <QuipAvatar
          name={props.profile.name}
          url={props.profile.avatarUrl}
          class="size-20 text-2xl"
        />
        <div class="flex flex-wrap justify-end gap-2">
          <Show
            when={!props.profile.isMe}
            fallback={
              <Button
                variant="ghost"
                size="sm"
                data-testid="quips-edit-profile"
                onClick={() => setEditing(!editing())}
              >
                {t('quips.editProfile')}
              </Button>
            }
          >
            <Button
              variant="ghost"
              size="sm"
              data-testid="quips-message"
              onClick={() =>
                void fetchQuipsContact(props.profile.handle)
                  .then(({ userId }) =>
                    openDirectMessage(userId, { activate: true })
                  )
                  .catch(() => toast.failure(t('quips.actionFailed')))
              }
            >
              {t('quips.message')}
            </Button>
            <Button
              variant={props.profile.followedByMe ? 'ghost' : 'accent'}
              size="sm"
              data-testid="quips-follow"
              aria-pressed={props.profile.followedByMe}
              disabled={follow.isPending}
              onClick={() =>
                follow.mutate(
                  {
                    handle: props.profile.handle,
                    following: !props.profile.followedByMe,
                  },
                  { onError: () => toast.failure(t('quips.actionFailed')) }
                )
              }
            >
              {props.profile.followedByMe
                ? t('quips.unfollow')
                : t('quips.follow')}
            </Button>
          </Show>
        </div>
      </div>
      <div class="min-w-0">
        <h2 class="truncate font-bold text-ink text-xl">
          {props.profile.name}
        </h2>
        <p class="truncate text-ink-muted text-sm">@{props.profile.handle}</p>
      </div>
      <Show
        when={editing()}
        fallback={
          <Show when={props.profile.bio}>
            <p class="whitespace-pre-wrap break-words text-ink text-sm">
              {props.profile.bio}
            </p>
          </Show>
        }
      >
        <ProfileForm profile={props.profile} onDone={() => setEditing(false)} />
      </Show>
      <p class="flex flex-wrap gap-x-4 gap-y-1 text-ink-muted text-sm">
        <span>
          {t('quips.followingCount', { count: props.profile.followingCount })}
        </span>
        <span>
          {t('quips.followers', { count: props.profile.followerCount })}
        </span>
        <span>{t('quips.joined', { date: joined() })}</span>
      </p>
    </section>
  );
}

function ProfileForm(props: { profile: QuipsProfile; onDone: () => void }) {
  const update = useUpdateProfileMutation();
  const panel = useSplitPanelOrThrow();
  const [handle, setHandle] = createSignal(props.profile.handle);
  const [bio, setBio] = createSignal(props.profile.bio);
  const field =
    'w-full rounded-md border border-edge bg-transparent px-3 py-2 text-base text-ink outline-none focus:border-accent';

  return (
    <form
      class="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const previous = props.profile.handle;
        update.mutate(
          { handle: handle(), bio: bio() },
          {
            onSuccess: (saved) => {
              props.onDone();
              // The page's address was the old handle.
              if (saved.handle !== previous) {
                panel.handle.replace({
                  next: profileContent('me'),
                  mergeHistory: true,
                });
              }
            },
            onError: () => toast.failure(t('quips.handleTaken')),
          }
        );
      }}
    >
      <label class="flex flex-col gap-1 text-ink-muted text-xs">
        {t('quips.handle')}
        <input
          class={field}
          value={handle()}
          maxLength={21}
          autocomplete="off"
          onInput={(event) => setHandle(event.currentTarget.value)}
        />
        <span>{t('quips.handleRules')}</span>
      </label>
      <label class="flex flex-col gap-1 text-ink-muted text-xs">
        {t('quips.bio')}
        <textarea
          class={`${field} resize-none`}
          rows={2}
          maxLength={160}
          value={bio()}
          onInput={(event) => setBio(event.currentTarget.value)}
        />
      </label>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={props.onDone}>
          {t('quips.cancel')}
        </Button>
        <Button
          type="submit"
          variant="accent"
          size="sm"
          disabled={update.isPending}
        >
          {t('quips.save')}
        </Button>
      </div>
    </form>
  );
}
