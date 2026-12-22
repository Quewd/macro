import { formatLocale, t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import { createStaticFile } from '@core/util/create';
import { openFilePicker } from '@core/util/filePicker';
import { fireAndForget } from '@core/util/fireAndForget';
import { thrownResultErrorHasCode } from '@core/util/result';
import ProhibitIcon from '@icon/system/regular/prohibit.svg';
import SpeakerSlashIcon from '@icon/system/regular/speaker-slash.svg';
import { refreshChannelDirectory } from '@queries/channel/directory';
import {
  openQuipsConversation,
  useBlockMutation,
  useFollowMutation,
  useMuteMutation,
  useProfileQuipsQuery,
  useQuipsProfileQuery,
  useSourceRequestMutation,
  useUpdateProfileMutation,
} from '@queries/quips/quips';
import type {
  ProfileTab,
  QuipsProfile,
  SourceLabel,
} from '@queries/quips/types';
import { Button, Dropdown } from '@ui';
import { MoreIcon as DotsIcon } from '@ui/icons';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import { QuipAvatar } from '../components/quip-avatar';
import { QuipList } from '../components/quip-list';
import { SourceLabelChip } from '../components/source-label';
import { failureKey } from '../core/errors';
import { shownHandle } from '../core/format';
import { authorPicture, quipFileUrl } from '../core/media';
import { profileContent } from '../navigation';
import { useQuipName } from '../primitives/own-name';
import { QuipsPage } from './quips-page';

const TABS: readonly ProfileTab[] = ['quips', 'replies', 'media'];

const tabLabel = (tab: ProfileTab): string =>
  tab === 'quips'
    ? t('quips.tabQuips')
    : tab === 'replies'
      ? t('quips.tabReplies')
      : t('quips.tabMedia');

/** The one profile of an account: who they are and what they wrote. */
export function ProfileView(props: { who: string }) {
  const profile = useQuipsProfileQuery(() => props.who);
  const [tab, setTab] = createSignal<ProfileTab>('quips');
  const quips = useProfileQuipsQuery(() => props.who, tab);
  const data = () =>
    profile.isPending || profile.isLoadingError ? undefined : profile.data;
  const quipName = useQuipName();

  return (
    <QuipsPage
      title={data() ? quipName(data()!.name, data()!.isMe) : t('quips.title')}
      back
    >
      <Switch>
        <Match when={profile.isLoadingError}>
          <p class="px-4 py-10 text-center text-ink-muted text-sm">
            {t('quips.notFoundProfile')}
          </p>
        </Match>
        <Match when={data()}>
          {(loaded) => (
            <>
              <ProfileHeader profile={loaded()} />
              <div role="tablist" class="flex border-edge-muted border-b">
                <For each={TABS}>
                  {(value) => (
                    <button
                      type="button"
                      role="tab"
                      data-testid={`quips-tab-${value}`}
                      aria-selected={tab() === value}
                      class={`flex-1 border-b-2 py-3 font-semibold text-sm ${
                        tab() === value
                          ? 'border-accent text-ink'
                          : 'border-transparent text-ink-muted'
                      }`}
                      onClick={() => setTab(value)}
                    >
                      {tabLabel(value)}
                    </button>
                  )}
                </For>
              </div>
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

function ProfileHeader(props: { profile: QuipsProfile }) {
  const follow = useFollowMutation();
  const mute = useMuteMutation();
  const block = useBlockMutation();
  const { openWithSplit } = useSplitLayout();
  const [messaging, setMessaging] = createSignal(false);
  const message = async () => {
    setMessaging(true);
    try {
      const { channelId } = await openQuipsConversation(props.profile.handle);
      // The conversation may be new: the channel list has to hear of it.
      fireAndForget(refreshChannelDirectory([channelId]), 'channel-list');
      openWithSplit({ type: 'channel', id: channelId }, { activate: true });
    } catch {
      toast.failure(t('quips.actionFailed'));
    } finally {
      setMessaging(false);
    }
  };
  const [editing, setEditing] = createSignal(false);
  const [blocking, setBlocking] = createSignal(false);
  const joined = () =>
    new Intl.DateTimeFormat(formatLocale(), {
      month: 'long',
      year: 'numeric',
    }).format(new Date(props.profile.joinedAt));
  const failed = (error?: unknown) =>
    toast.failure(t(failureKey(error, 'quips.actionFailed')));
  const quipName = useQuipName();
  const name = () => quipName(props.profile.name, props.profile.isMe);

  return (
    <section
      data-testid="quips-profile"
      class="flex flex-col gap-3 border-edge-muted border-b px-4 pt-4 pb-4"
    >
      <div class="flex items-start justify-between gap-3">
        <QuipAvatar
          name={name()}
          url={authorPicture(props.profile)}
          class="size-20 text-2xl"
        />
        <div class="flex flex-wrap items-center justify-end gap-2">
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
            <Dropdown placement="bottom-end">
              <Dropdown.Trigger
                variant="ghost"
                size="icon-sm"
                aria-label={t('quips.more')}
                data-testid="quips-profile-more"
              >
                <DotsIcon class="size-4 pointer-events-none" />
              </Dropdown.Trigger>
              <Dropdown.Content class="min-w-48">
                <Dropdown.Group>
                  <Dropdown.Item
                    onSelect={() =>
                      mute.mutate(
                        {
                          handle: props.profile.handle,
                          muted: !props.profile.mutedByMe,
                        },
                        { onError: failed }
                      )
                    }
                  >
                    <SpeakerSlashIcon class="size-4" />
                    <Dropdown.ItemLabel>
                      {props.profile.mutedByMe
                        ? t('quips.unmute')
                        : t('quips.mute')}
                    </Dropdown.ItemLabel>
                  </Dropdown.Item>
                  <Dropdown.Item
                    onSelect={() =>
                      props.profile.blockedByMe
                        ? block.mutate(
                            { handle: props.profile.handle, blocked: false },
                            { onError: failed }
                          )
                        : setBlocking(true)
                    }
                  >
                    <ProhibitIcon class="size-4" />
                    <Dropdown.ItemLabel>
                      {props.profile.blockedByMe
                        ? t('quips.unblock')
                        : t('quips.block')}
                    </Dropdown.ItemLabel>
                  </Dropdown.Item>
                </Dropdown.Group>
              </Dropdown.Content>
            </Dropdown>
            <Show when={!props.profile.source}>
              <Button
                variant="ghost"
                size="sm"
                data-testid="quips-message"
                disabled={messaging() || props.profile.blockedByMe}
                onClick={() => fireAndForget(message(), 'profile-view')}
              >
                {t('quips.message')}
              </Button>
            </Show>
            <Button
              variant={props.profile.followedByMe ? 'ghost' : 'accent'}
              size="sm"
              data-testid="quips-follow"
              aria-pressed={props.profile.followedByMe}
              disabled={follow.isPending || props.profile.blockedByMe}
              onClick={() =>
                follow.mutate(
                  {
                    handle: props.profile.handle,
                    following: !props.profile.followedByMe,
                  },
                  { onError: failed }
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
        <h2 class="flex items-center gap-2 truncate font-bold text-ink text-xl">
          {name()}
          <Show when={props.profile.official}>
            <span class="rounded-full bg-accent px-2 text-accent-contrast text-xs leading-5">
              {t('quips.official')}
            </span>
          </Show>
        </h2>
        <Show when={shownHandle(props.profile.handle)}>
          {(handle) => (
            <p class="truncate text-ink-muted text-sm">{handle()}</p>
          )}
        </Show>
        <Show when={props.profile.source}>
          {(source) => <SourceLabelChip source={source()} class="mt-1" />}
        </Show>
      </div>
      <Show when={props.profile.source}>
        {(source) => <SourceAbout profile={props.profile} source={source()} />}
      </Show>
      <Show when={blocking()}>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span>
            {t('quips.blockConfirm', { handle: props.profile.handle })}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setBlocking(false)}>
            {t('quips.cancel')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            class="text-failure"
            data-testid="quips-block-confirm"
            disabled={block.isPending}
            onClick={() =>
              block.mutate(
                { handle: props.profile.handle, blocked: true },
                {
                  onSuccess: () => setBlocking(false),
                  onError: failed,
                }
              )
            }
          >
            {t('quips.block')}
          </Button>
        </div>
      </Show>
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
        <span>{t('quips.quipCount', { count: props.profile.quipCount })}</span>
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
  const [displayName, setDisplayName] = createSignal(
    props.profile.displayName ?? ''
  );
  const [avatarFileId, setAvatarFileId] = createSignal<string>();
  const [uploading, setUploading] = createSignal(false);
  const field =
    'w-full rounded-md border border-edge bg-transparent px-3 py-2 text-base text-ink outline-none focus:border-accent';
  const preview = () => {
    const chosen = avatarFileId();
    if (chosen === '') return props.profile.avatarUrl ?? null;
    return chosen ? quipFileUrl(chosen) : authorPicture(props.profile);
  };
  const hasOwnPicture = () =>
    avatarFileId() === undefined
      ? Boolean(props.profile.avatarFileId)
      : avatarFileId() !== '';

  const pickPicture = () =>
    openFilePicker({ acceptedMimeTypes: ['image/*'] }, async (files) => {
      const file = files[0];
      if (!file) return;
      setUploading(true);
      try {
        setAvatarFileId(await createStaticFile(file));
      } catch {
        toast.failure(t('quips.mediaFailed'));
      } finally {
        setUploading(false);
      }
    });

  return (
    <form
      class="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const previous = props.profile.handle;
        update.mutate(
          {
            handle: handle(),
            bio: bio(),
            displayName: displayName(),
            avatarFileId: avatarFileId(),
          },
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
            onError: (error) =>
              toast.failure(
                thrownResultErrorHasCode(error, 'CONFLICT')
                  ? t('quips.handleTaken')
                  : thrownResultErrorHasCode(error, 'HTTP_ERROR')
                    ? t('quips.handleRefused')
                    : t('quips.saveFailed')
              ),
          }
        );
      }}
    >
      <div class="flex items-center gap-3">
        <QuipAvatar
          name={displayName() || props.profile.name}
          url={preview()}
          class="size-14"
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="quips-avatar-upload"
          disabled={uploading()}
          onClick={pickPicture}
        >
          {uploading() ? t('quips.uploading') : t('quips.changePicture')}
        </Button>
        <Show when={hasOwnPicture()}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="quips-avatar-remove"
            disabled={uploading()}
            onClick={() => setAvatarFileId('')}
          >
            {t('quips.removePicture')}
          </Button>
        </Show>
      </div>
      <label class="flex flex-col gap-1 text-ink-muted text-xs">
        {t('quips.displayName')}
        <input
          class={field}
          data-testid="quips-display-name"
          value={displayName()}
          maxLength={50}
          autocomplete="off"
          onInput={(event) => setDisplayName(event.currentTarget.value)}
        />
      </label>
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
          data-testid="quips-bio"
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
          data-testid="quips-save-profile"
          disabled={update.isPending || uploading()}
        >
          {t('quips.save')}
        </Button>
      </div>
    </form>
  );
}

/** What a source feed is, where it comes from, and how its owner can claim or remove it. */
function SourceAbout(props: { profile: QuipsProfile; source: SourceLabel }) {
  const request = useSourceRequestMutation();
  const [kind, setKind] = createSignal<'claim' | 'remove' | null>(null);
  const [contact, setContact] = createSignal('');
  const [note, setNote] = createSignal('');
  const send = (asked: 'claim' | 'remove') =>
    request.mutate(
      {
        handle: props.profile.handle,
        kind: asked,
        contact: contact().trim(),
        note: note().trim(),
      },
      {
        onSuccess: () => {
          setKind(null);
          toast.alert(t('quips.sourceSent'));
        },
        onError: () => toast.failure(t('quips.actionFailed')),
      }
    );
  return (
    <div
      data-testid="quips-source-about"
      class="flex flex-col gap-2 rounded-xl border border-edge-muted p-3 text-sm"
    >
      <p class="text-ink">
        {t('quips.sourceFeedAbout', { name: props.source.personName })}
      </p>
      <a
        href={props.source.homeUrl}
        target="_blank"
        rel="noopener noreferrer"
        class="w-fit font-semibold text-accent text-xs hover:underline"
      >
        {t('quips.viewOn', { site: props.source.platformName })} ↗
      </a>
      <Show
        when={kind()}
        fallback={
          <div class="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              data-testid="quips-source-claim"
              onClick={() => setKind('claim')}
            >
              {t('quips.sourceClaim')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              data-testid="quips-source-remove"
              onClick={() => setKind('remove')}
            >
              {t('quips.sourceRemove')}
            </Button>
          </div>
        }
      >
        {(asked) => (
          <form
            class="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(asked());
            }}
          >
            <input
              data-testid="quips-source-contact"
              class="rounded-lg border border-edge-muted bg-transparent px-2 py-1.5 text-ink"
              placeholder={t('quips.sourceContact')}
              maxLength={200}
              required
              value={contact()}
              onInput={(e) => setContact(e.currentTarget.value)}
            />
            <textarea
              class="rounded-lg border border-edge-muted bg-transparent px-2 py-1.5 text-ink"
              placeholder={t('quips.sourceNote')}
              maxLength={500}
              rows={2}
              value={note()}
              onInput={(e) => setNote(e.currentTarget.value)}
            />
            <div class="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setKind(null)}>
                {t('quips.cancel')}
              </Button>
              <Button
                size="sm"
                variant="accent"
                type="submit"
                disabled={request.isPending || contact().trim().length < 3}
              >
                {t('quips.sourceSend')}
              </Button>
            </div>
          </form>
        )}
      </Show>
    </div>
  );
}
