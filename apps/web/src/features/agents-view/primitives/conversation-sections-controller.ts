import {
  makeArchiveSessionAction,
  makeMarkNotificationsReadAction,
} from '@app/features/next-soup/actions';
import { t } from '@app/lib/i18n';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import { openDialog } from '@ui';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  getOwner,
} from 'solid-js';
import { SectionNameDialog } from '../components/conversation-sections/name-dialog';
import {
  acceptSuggestion,
  type ConversationSectionRecord,
  conversationIdentity,
  createSection,
  findNewConversation,
  NEW_CHAT_CLAIM_MS,
  placeConversation,
  removeSection,
  renameSection,
  type SectionSort,
  type SectionsDocument,
  sectionConversations,
  setSectionCollapsed,
  setSectionSort,
  suggestedIdentities,
  undoSuggestion,
} from '../core/conversation-sections';
import type { AgentConversationEntity } from '../core/recent-conversations';
import type { ConversationSections } from '../queries/conversation-sections';
import { createAutoOrganize } from './auto-organize';

type Claim = { section: string; since: number; known: Set<string> };

/**
 * Everything the sidebars need to show and change the user's sections:
 * the split of the conversation list, every menu action, auto-organize, and
 * placing the chat a section's pencil button starts.
 */
export function createConversationSectionsController(options: {
  sections: ConversationSections;
  /** The conversations to split, in Recent's order. */
  conversations: Accessor<readonly AgentConversationEntity[]>;
  /** Every loaded conversation, for auto-organize and new-chat placement. */
  allConversations: Accessor<readonly AgentConversationEntity[]>;
  /** Opens the screen that starts a new chat. */
  startNewChat: () => void;
  autoOrganize?: Accessor<boolean>;
}) {
  const owner = getOwner();
  const userId = useUserId();
  const notificationSource = useGlobalNotificationSource();
  const markRead = makeMarkNotificationsReadAction({
    notificationSource: () => notificationSource,
  });
  const archive = makeArchiveSessionAction({ userId });
  const [claim, setClaim] = createSignal<Claim>();

  const doc = options.sections.doc;
  const split = createMemo(() =>
    sectionConversations(options.conversations(), doc())
  );
  const suggested = createMemo(() => new Set(suggestedIdentities(doc())));

  createAutoOrganize({
    sections: options.sections,
    conversations: options.allConversations,
    enabled: () => options.autoOrganize?.() ?? true,
  });

  // The chat started from a section's pencil lands in that section.
  createEffect(() => {
    const pending = claim();
    if (!pending) return;
    if (Date.now() - pending.since > NEW_CHAT_CLAIM_MS) {
      setClaim(undefined);
      return;
    }
    const found = findNewConversation(
      options.allConversations(),
      pending.known,
      pending.since,
      doc()
    );
    if (!found) return;
    setClaim(undefined);
    options.sections.update((current) =>
      placeConversation(current, conversationIdentity(found), pending.section)
    );
  });

  const update = (edit: (doc: SectionsDocument) => SectionsDocument) =>
    options.sections.update(edit);

  const askName = (config: {
    title: string;
    initial?: string;
    submitLabel: string;
    key: string;
    onSubmit: (name: string) => void;
  }) => {
    openDialog(SectionNameDialog, config, { owner, key: config.key });
  };

  const newSection = (after?: (id: string) => void) =>
    askName({
      title: t('conversationSections.newSectionTitle'),
      submitLabel: t('conversationSections.create'),
      key: 'conversation-sections:new',
      onSubmit: (name) => {
        let created: string | undefined;
        update((current) => {
          const made = createSection(current, name);
          created = made.id;
          return made.doc;
        });
        if (created) after?.(created);
      },
    });

  const itemsOf = (section: ConversationSectionRecord) =>
    split().sections.find((entry) => entry.section.id === section.id)?.items ??
    [];

  return {
    sections: () => split().sections,
    recent: () => split().recent,
    suggested,
    hasSections: () => doc().sections.length > 0,
    sectionRecords: () => doc().sections,
    sectionIdOf: (item: AgentConversationEntity): string | null =>
      doc().placements[conversationIdentity(item)]?.section ?? null,
    newSection,
    rename: (section: ConversationSectionRecord) =>
      askName({
        title: t('conversationSections.renameSection'),
        initial: section.name,
        submitLabel: t('conversationSections.save'),
        key: `conversation-sections:rename:${section.id}`,
        onSubmit: (name) =>
          update((current) => renameSection(current, section.id, name)),
      }),
    setSort: (id: string, sort: SectionSort) =>
      update((current) => setSectionSort(current, id, sort)),
    setOpen: (id: string, open: boolean) =>
      update((current) => setSectionCollapsed(current, id, !open)),
    remove: (id: string) => update((current) => removeSection(current, id)),
    move: (item: { type: string; id: string }, section: string | null) =>
      update((current) =>
        placeConversation(current, conversationIdentity(item), section)
      ),
    moveByIdentity: (identity: string, section: string | null) =>
      update((current) => placeConversation(current, identity, section)),
    keep: (identity: string) =>
      update((current) => acceptSuggestion(current, identity)),
    undo: (identity: string) =>
      update((current) => undoSuggestion(current, identity)),
    canMarkRead: (section: ConversationSectionRecord) =>
      itemsOf(section).some(markRead.canExecute),
    markAllRead: (section: ConversationSectionRecord) =>
      fireAndForget(
        markRead.execute(itemsOf(section).filter(markRead.canExecute)),
        'agents-view'
      ),
    canArchive: (section: ConversationSectionRecord) =>
      itemsOf(section).some(
        (item) => archive.canExecute(item) && !archive.isArchived(item)
      ),
    archiveAll: (section: ConversationSectionRecord) => {
      const rows = itemsOf(section).filter(
        (item) => archive.canExecute(item) && !archive.isArchived(item)
      );
      fireAndForget(
        (async () => {
          for (const row of rows) await archive.execute([row]);
          if (rows.length)
            toast.success(
              t('conversationSections.archivedChats', { count: rows.length })
            );
        })(),
        'agents-view'
      );
    },
    newChat: (section: ConversationSectionRecord) => {
      setClaim({
        section: section.id,
        since: Date.now(),
        known: new Set(options.allConversations().map(conversationIdentity)),
      });
      options.startNewChat();
    },
  };
}

export type ConversationSectionsController = ReturnType<
  typeof createConversationSectionsController
>;
