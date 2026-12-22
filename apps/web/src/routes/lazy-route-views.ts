import { lazy } from '@core/util/lazy';
import { lazyNamed } from '@core/util/lazyNamed';

/**
 * Every view except Home (the default landing) loads as its own chunk. The
 * split router warms a route's chunks while it navigates, and `AppShell`
 * fetches the likely-next ones once the first screen settles.
 */
export const ForYouRouteView = lazyNamed(
  () => import('@app/features/suggestions/route-views'),
  'ForYouRouteView'
);
export const ActivityRouteView = lazyNamed(
  () => import('@app/features/activity/route-views'),
  'ActivityRouteView'
);
export const BookingLinksRouteView = lazyNamed(
  () => import('@app/features/scheduling/route-views'),
  'BookingLinksRouteView'
);
export const OrdersRouteView = lazyNamed(
  () => import('@app/features/orders/route-views'),
  'OrdersRouteView'
);
export const OrderRouteView = lazyNamed(
  () => import('@app/features/orders/route-views'),
  'OrderRouteView'
);
export const CheckoutRouteView = lazyNamed(
  () => import('@app/features/orders/route-views'),
  'CheckoutRouteView'
);
export const StudioRouteView = lazyNamed(
  () => import('@app/features/studio/route-views'),
  'StudioRouteView'
);
export const StudioToolRouteView = lazyNamed(
  () => import('@app/features/studio/route-views'),
  'StudioToolRouteView'
);
export const TeleprompterRouteView = lazyNamed(
  () => import('@app/features/teleprompter/route-views'),
  'TeleprompterRouteView'
);
export const ExternalRouteView = lazyNamed(
  () => import('@app/features/external-view/route-views'),
  'ExternalRouteView'
);
export const ExternalChatRouteView = lazyNamed(
  () => import('@app/features/external-view/route-views'),
  'ExternalChatRouteView'
);
export const AgentsRouteView = lazyNamed(
  () => import('@app/features/agents-view/route-views'),
  'AgentsRouteView'
);
export const AgentScreenRouteView = lazyNamed(
  () => import('@app/features/agent-screen/route-views'),
  'AgentScreenRouteView'
);
export const CallDetailRouteView = lazyNamed(
  () => import('@app/features/block-call/route-views'),
  'CallDetailRouteView'
);

export const CallsCallDetail = lazyNamed(
  () => import('@app/features/calls-view/views/call-detail'),
  'CallsCallDetail'
);
export const NotificationsCalendarRouteView = lazyNamed(
  () => import('@app/features/notifications-inbox/route-views'),
  'NotificationsCalendarRouteView'
);
export const NotificationsRouteView = lazyNamed(
  () => import('@app/features/notifications-inbox/route-views'),
  'NotificationsRouteView'
);
export const PrDetailRouteView = lazyNamed(
  () => import('@app/features/block-pr/route-views'),
  'PrDetailRouteView'
);
export const CalendarSearchRouteView = lazyNamed(
  () => import('@app/features/calendar-view/calendar-search-route'),
  'CalendarSearchRouteView'
);
export const CalendarSettingsRouteView = lazyNamed(
  () => import('@app/features/calendar-view/calendar-settings-route'),
  'CalendarSettingsRouteView'
);
export const CalendarRouteView = lazyNamed(
  () => import('@app/features/calendar-view/route-views'),
  'CalendarRouteView'
);
export const ChannelDetailRouteView = lazyNamed(
  () => import('@app/features/channels-view/channels-view'),
  'ChannelDetailRouteView'
);
export const ChannelsRouteView = lazyNamed(
  () => import('@app/features/channels-view/route-views'),
  'ChannelsRouteView'
);
export const CompaniesRouteView = lazyNamed(
  () => import('@app/features/crm/route-views'),
  'CompaniesRouteView'
);
export const DriveDetailView = lazyNamed(
  () => import('@app/features/drive-view/components/DriveDetailView'),
  'DriveDetailView'
);
export const DriveCallRouteView = lazyNamed(
  () => import('@app/features/drive-view/route-views'),
  'DriveCallRouteView'
);
export const DriveRouteView = lazyNamed(
  () => import('@app/features/drive-view/route-views'),
  'DriveRouteView'
);
export const EmailComposeRouteView = lazyNamed(
  () => import('@app/features/email-view/components/EmailComposeRouteView'),
  'EmailComposeRouteView'
);
export const EmailDetailRouteView = lazyNamed(
  () => import('@app/features/email-view/components/EmailDetailView'),
  'EmailDetailRouteView'
);
export const MailRouteView = lazyNamed(
  () => import('@app/features/email-view/route-views'),
  'MailRouteView'
);
export const HomeEntityDetailRouteView = lazyNamed(
  () => import('@app/features/home/components/HomeEntityDetailRouteView'),
  'HomeEntityDetailRouteView'
);
export const MeetingRouter = lazyNamed(
  () => import('@app/features/meetings/meeting-router'),
  'MeetingRouter'
);
export const CallsRouteView = lazyNamed(
  () => import('@app/features/next-soup/route-views'),
  'CallsRouteView'
);
export const RecentRouteView = lazyNamed(
  () => import('@app/features/next-soup/route-views'),
  'RecentRouteView'
);
export const SearchRouteView = lazyNamed(
  () => import('@app/features/next-soup/route-views'),
  'SearchRouteView'
);
export const ReviewsPrDetailRouteView = lazyNamed(
  () => import('@app/features/reviews-view/components/ReviewsPrDetail'),
  'ReviewsPrDetailRouteView'
);
export const ReviewsRouteView = lazyNamed(
  () => import('@app/features/reviews-view/route-views'),
  'ReviewsRouteView'
);
export const SettingsRouteView = lazyNamed(
  () => import('@app/features/settings/route-views'),
  'SettingsRouteView'
);
export const TasksDetailRouteView = lazyNamed(
  () => import('@app/features/tasks-view/components/TasksDetailView'),
  'TasksDetailRouteView'
);
export const ProjectDetailRouteView = lazyNamed(
  () => import('@app/features/tasks-view/route-views'),
  'ProjectDetailRouteView'
);
export const ProjectTaskRouteView = lazyNamed(
  () => import('@app/features/tasks-view/route-views'),
  'ProjectTaskRouteView'
);
export const TasksTimeTaskRouteView = lazyNamed(
  () => import('@app/features/tasks-view/route-views'),
  'TasksTimeTaskRouteView'
);
export const TasksRouteView = lazyNamed(
  () => import('@app/features/tasks-view/route-views'),
  'TasksRouteView'
);
export const FormRespondRoutePage = lazyNamed(
  () => import('./pages'),
  'FormRespondRoutePage'
);
export const ExploreRouteView = lazyNamed(
  () => import('@app/features/explore/route-views'),
  'ExploreRouteView'
);
export const QuipsRouteView = lazyNamed(
  () => import('@app/features/quips/route-views'),
  'QuipsRouteView'
);
export const QuipsPersonRouteView = lazyNamed(
  () => import('@app/features/quips/route-views'),
  'QuipsPersonRouteView'
);
export const QuipsPostRouteView = lazyNamed(
  () => import('@app/features/quips/route-views'),
  'QuipsPostRouteView'
);
export const PasswordsRouteView = lazyNamed(
  () => import('@app/features/passwords/route-views'),
  'PasswordsRouteView'
);
/** The phone settings sheet: mounted on first open, warmed on touch devices. */
export const MobileSettingsSheet = lazyNamed(
  () => import('@app/features/settings/MobileSettings'),
  'MobileSettings'
);
export const NotFound = lazy(
  () => import('@core/component/AccessErrorViews/NotFound')
);

/**
 * Explore's data: the catalog, the portfolio and the signed addresses of its
 * pictures. Read while the app is idle, so Explore opens with its first tiles'
 * posters already on their way instead of waiting for them after the click.
 */
export const ExploreDataWarm = {
  preload: async () => {
    const { warmExplore } = await import(
      '@app/features/explore/queries/warm-explore'
    );
    await warmExplore();
  },
};

/**
 * Loro, the document engine, and its 3 MB WASM. Documents wait for it; startup
 * does not, so it is fetched here instead of with the HTML.
 */
export const DocumentEngineWarm = {
  preload: () => import('loro-crdt'),
};

/**
 * Views a session is likely to open next. Fetching them while the browser is
 * idle keeps the first navigation as fast as it was with one big bundle.
 */
export const LIKELY_NEXT_VIEWS = [
  // First: the first search after a load waited ~1.5 s for this code.
  SearchRouteView,
  // Explore is the front door: the code, then its data.
  ExploreRouteView,
  ExploreDataWarm,
  HomeEntityDetailRouteView,
  ChannelsRouteView,
  ChannelDetailRouteView,
  MailRouteView,
  EmailDetailRouteView,
  DriveRouteView,
  DriveDetailView,
  DocumentEngineWarm,
  TasksRouteView,
  AgentsRouteView,
  CalendarRouteView,
];

/**
 * The app's other views. The native apps read chunks from their own bundle, so
 * they warm these too, after the likely ones: nothing downloads, and a view
 * nobody warmed shows its skeleton while its code loads.
 */
export const OTHER_APP_VIEWS = [
  AgentScreenRouteView,
  ForYouRouteView,
  NotificationsRouteView,
  NotificationsCalendarRouteView,
  RecentRouteView,
  CallsRouteView,
  CallsCallDetail,
  CallDetailRouteView,
  TasksDetailRouteView,
  ProjectDetailRouteView,
  ProjectTaskRouteView,
  EmailComposeRouteView,
  DriveCallRouteView,
  ReviewsRouteView,
  ReviewsPrDetailRouteView,
  PrDetailRouteView,
  ActivityRouteView,
  CompaniesRouteView,
  SettingsRouteView,
  BookingLinksRouteView,
  OrdersRouteView,
  OrderRouteView,
  CheckoutRouteView,
  TeleprompterRouteView,
  StudioRouteView,
  StudioToolRouteView,
  ExternalRouteView,
  ExternalChatRouteView,
  PasswordsRouteView,
  ExploreRouteView,
  QuipsRouteView,
  QuipsPersonRouteView,
  QuipsPostRouteView,
];
