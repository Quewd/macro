import { useOpenEventComposer } from '@app/features/calendar-view/components/use-open-event-composer';
import { openCalendarEventSplit } from '@app/features/calendar-view/open-calendar-event';
import {
  setCreateMenuOpen,
  useCreateMenuBlocks,
} from '@app/features/command/Launcher';
import { openCreateCompanyModal } from '@app/features/crm/creation-adapter';
import { TASK_REMINDERS_NOTIFY } from '@app/features/task-composer/core/reminders';
import { NEW_TASK_TITLE_SELECTOR } from '@app/features/task-composer/new-task-title-focus';
import { type TranslationKey, t } from '@app/lib/i18n';
import { openNewChannelModal } from '@channel/CreateChannelModal';
import { triggerFocusNewElement } from '@core/directive/focusInput';
import { virtualKeyboardVisible } from '@core/mobile/virtualKeyboard';
import { fireAndForget } from '@core/util/fireAndForget';
import BellIcon from '@icon/system/regular/bell.svg';
import { crmAccessAllowed } from '@service-storage/crm-access-authority';
import {
  CalendarIcon,
  FileIcon as DocumentIcon,
  EmailIcon,
  ChannelIcon as HashIcon,
  ChatIcon as MessageIcon,
  MoreIcon,
  CallIcon as PhoneIcon,
  TaskIcon,
} from '@ui/icons';
import { Match, Show, Switch } from 'solid-js';
import { useSplitLayout } from '../split-layout/layout';
import { MobileCreateButton } from './MobileCreateButton';
import {
  MobileCreateMenu,
  type MobileCreateMenuItem,
} from './MobileCreateMenu';
import type { MobileNavViewId } from './mobile-nav-views';
import { mobilePageCreateBlock } from './mobile-page-create-action';
import { pageCreateControl } from './mobile-page-create-control';
import {
  useForegroundIsNotifications,
  useForegroundMobileView,
} from './use-mobile-nav';

const QUICK_CREATE_VIEWS = [
  { view: 'mail', icon: EmailIcon },
  { view: 'channels', icon: MessageIcon },
  { view: 'documents', icon: DocumentIcon },
  { view: 'calendar', icon: CalendarIcon },
  { view: 'tasks', icon: TaskIcon },
] as const;

/**
 * Accessible names for each view's New button, keyed by view rather than built
 * from the visible label, so translations control their own word order.
 */
const NEW_ITEM_LABELS: Partial<Record<MobileNavViewId, TranslationKey>> = {
  home: 'mobile.newMessage',
  mail: 'mobile.newEmail',
  channels: 'mobile.newMessage',
  documents: 'mobile.newDocument',
  tasks: 'mobile.newTask',
  projects: 'viewMenus.newProject',
  companies: 'mobile.newCompany',
};

type PageCreateAction = Pick<
  MobileCreateMenuItem,
  'label' | 'onSelect' | 'raiseKeyboard'
>;

/** The current non-AI view's New action above the navigation dock. */
export function MobilePageCreateButton() {
  const foregroundView = useForegroundMobileView();
  const isNotifications = useForegroundIsNotifications();
  const createBlocks = useCreateMenuBlocks();
  const openEventComposer = useOpenEventComposer();
  const openCreateMenu = () => setCreateMenuOpen(true);
  const layout = useSplitLayout();

  const actionForView = (
    view: MobileNavViewId | undefined
  ): PageCreateAction | undefined => {
    if (view === 'companies') {
      if (!crmAccessAllowed()) return;
      return { label: t('mobile.company'), onSelect: openCreateCompanyModal };
    }
    if (view === 'calendar') {
      return {
        label: t('mobile.event'),
        // Created away from the calendar, the event shows there next.
        onSelect: () =>
          openEventComposer({
            onCreated: (created) =>
              fireAndForget(openCalendarEventSplit(created), 'mobile-create'),
          }),
      };
    }
    const block = mobilePageCreateBlock(view, createBlocks());
    return (
      block && {
        label: block.label,
        onSelect: block.keyDownHandler,
        ...(block.blockName === 'task'
          ? {
              raiseKeyboard: () =>
                triggerFocusNewElement(NEW_TASK_TITLE_SELECTOR, {
                  touchOnly: true,
                }),
            }
          : {}),
      }
    );
  };

  const quickActions = (): MobileCreateMenuItem[] => [
    ...QUICK_CREATE_VIEWS.flatMap(({ view, icon }) => {
      const action = actionForView(view);
      return action ? [{ ...action, icon }] : [];
    }),
    { label: t('mobile.more'), icon: MoreIcon, onSelect: openCreateMenu },
  ];
  const calendarActions = (): MobileCreateMenuItem[] => {
    const blocks = createBlocks();
    const call = blocks.find((block) => block.blockName === 'call');
    return [
      {
        label: t('mobile.event'),
        icon: CalendarIcon,
        onSelect: () => openEventComposer(),
      },
      ...(call
        ? [
            {
              label: t('mobile.call'),
              icon: PhoneIcon,
              onSelect: () => {
                call.keyDownHandler();
              },
            },
          ]
        : []),
    ];
  };
  const viewAction = () => actionForView(foregroundView());
  // The quewd. page's New: a task in legacy's create sheet, or a reminder
  // (a private task timed for its maker).
  const tasksActions = (): MobileCreateMenuItem[] => {
    const task = viewAction();
    return [
      ...(task
        ? [
            {
              ...task,
              label: t('create.taskLabel'),
              icon: TaskIcon,
              onSelect: () =>
                layout.popoverSplit({
                  type: 'component',
                  id: 'task-compose',
                  params: { legacyCreate: true },
                }),
            },
          ]
        : []),
      ...(TASK_REMINDERS_NOTIFY
        ? [
            {
              label: t('create.reminderLabel'),
              icon: BellIcon,
              raiseKeyboard: () =>
                triggerFocusNewElement(NEW_TASK_TITLE_SELECTOR, {
                  touchOnly: true,
                }),
              onSelect: () =>
                layout.popoverSplit({
                  type: 'component',
                  id: 'task-compose',
                  params: {
                    reminder: true,
                    composerContext: { key: 'reminder' },
                  },
                }),
            },
          ]
        : []),
    ];
  };
  // The desktop Chat menu's two entries: a new message, a new channel.
  const channelsActions = (): MobileCreateMenuItem[] => {
    const message = viewAction();
    return [
      ...(message
        ? [{ ...message, label: t('mobile.newMessage'), icon: MessageIcon }]
        : []),
      {
        label: t('channelSections.newChannel'),
        icon: HashIcon,
        onSelect: openNewChannelModal,
      },
    ];
  };
  const control = () =>
    pageCreateControl(
      foregroundView(),
      viewAction() !== undefined,
      isNotifications(),
      TASK_REMINDERS_NOTIFY
    );
  // The quewd. page holds tasks, orders and reminders: its button reads
  // "New", not the kind of item. Home's quick menu keeps "Task".
  const buttonLabel = (action: PageCreateAction) =>
    foregroundView() === 'tasks' ? t('tasks.newItem') : action.label;
  const actionAriaLabel = (action: PageCreateAction) => {
    const view = foregroundView();
    const key = view ? NEW_ITEM_LABELS[view] : undefined;
    return key ? t(key) : action.label;
  };

  return (
    <Show when={!virtualKeyboardVisible()}>
      <Switch>
        <Match when={control() === 'menu' && foregroundView() === 'home'}>
          <MobileCreateMenu items={quickActions()} />
        </Match>
        <Match when={control() === 'menu' && foregroundView() === 'channels'}>
          <MobileCreateMenu items={channelsActions()} />
        </Match>
        <Match when={control() === 'menu' && foregroundView() === 'tasks'}>
          <MobileCreateMenu items={tasksActions()} label={t('tasks.newItem')} />
        </Match>
        <Match when={control() === 'menu' && foregroundView() === 'calendar'}>
          <MobileCreateMenu items={calendarActions()} />
        </Match>
        <Match when={control() === 'button' && viewAction()}>
          {(action) => (
            <MobileCreateButton
              ariaLabel={actionAriaLabel(action())}
              label={buttonLabel(action())}
              onClick={() =>
                // The quewd. page's New opens legacy's create sheet.
                foregroundView() === 'tasks'
                  ? tasksActions()[0]?.onSelect()
                  : action().onSelect()
              }
            />
          )}
        </Match>
      </Switch>
    </Show>
  );
}
