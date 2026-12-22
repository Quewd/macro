import { DesktopDragStrip } from '@app/components/app/DesktopDragStrip';
import { Login } from '@app/features/auth/auth';
import { makeEmailAuthComponents } from '@app/features/auth/EmailAuth';
import { MobileAuthWelcome } from '@app/features/mobile-onboarding/MobileAuthWelcome';
import { MobileOnboarding } from '@app/features/mobile-onboarding/MobileOnboarding';
import { Onboarding } from '@app/features/onboarding/onboarding';
import {
  BookingReceiptPage,
  PublicBookingPage,
} from '@app/features/scheduling/public-booking';
import { ROUTER_BASE } from '@app/lib/constants/routerBase';
import { useRouteParams } from '@app/lib/split-router';
import { publishLoginSuccess } from '@core/auth/login-events';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import { lazy } from '@core/util/lazy';
import LogoIcon from '@icon/quewd-logo.svg';
import { Navigate, useNavigate } from '@solidjs/router';
import { Button } from '@ui';
import { onCleanup, onMount } from 'solid-js';
import { legacyAddressTarget } from './legacy-addresses';
import {
  bookingReceiptRoute,
  EMAIL_SIGNUP_CALLBACK_PATH,
  formRespondRoute,
  INBOX_LINK_CALLBACK_PATH,
  listingRoute,
  portalRoute,
  profileRoute,
  publicBookingRoute,
  reviewRoute,
  shareNamedRoute,
  shareRoute,
  taskSlugRoute,
} from './routes';
import { TaskRoute } from './TaskRoute';

export const { EmailCallback, EmailLinkCallback } = makeEmailAuthComponents({
  callbackPath: EMAIL_SIGNUP_CALLBACK_PATH,
  linkCallbackPath: INBOX_LINK_CALLBACK_PATH,
  successPath: '/',
});

export function LoginPage() {
  return <Login />;
}

export function SignupPage() {
  return <Login signupMode />;
}

/** The retired phone email capture forwards to signup, keeping attribution. */
export function MobileEmailSignupRedirect() {
  const navigate = useNavigate();
  onMount(() => {
    navigate(`/signup${window.location.search}`, { replace: true });
  });
  return null;
}

export function WelcomePage() {
  return isNativeMobilePlatform() ? <MobileAuthWelcome /> : <Login />;
}

export function OnboardingPage() {
  return isNativeMobilePlatform() ? (
    <MobileOnboarding />
  ) : (
    <>
      <DesktopDragStrip />
      <Onboarding />
    </>
  );
}

/**
 * Where a sign-in popup lands. It tells the opener and closes itself; when
 * the browser will not let it close (the page was not opened by a script),
 * it says sign-in worked and offers a way into Quewd.
 */
export function LoginPopupSuccess() {
  const navigate = useNavigate();
  onMount(() => {
    publishLoginSuccess();
    window.close();
  });

  onCleanup(() => {
    window.close();
  });

  const continueToQuewd = () => {
    publishLoginSuccess();
    if (window.opener) {
      window.close();
      return;
    }
    navigate('/', { replace: true });
  };

  return (
    <div class="h-full overflow-y-auto bg-scrim">
      <div class="flex min-h-full flex-col items-center justify-center gap-4 px-6 py-12 text-center">
        <LogoIcon class="size-12 text-accent" aria-hidden="true" />
        <h1 class="text-xl font-semibold text-ink">You’re signed in</h1>
        <p class="max-w-xs text-sm text-ink-muted">
          You can close this window and go back to Quewd.
        </p>
        <Button variant="primary" onClick={continueToQuewd}>
          Continue to Quewd
        </Button>
      </div>
    </div>
  );
}

/** GitHub's connect step; its code loads only when someone connects GitHub. */
const GithubConnectPage = lazy(async () => ({
  default: (
    await import('@app/features/settings/connections/github-connect-page')
  ).GithubConnectPage,
}));

export function GithubConnectRoutePage() {
  return <GithubConnectPage />;
}

export function TaskSlugPage() {
  const params = useRouteParams(taskSlugRoute);
  return <TaskRoute taskSlug={params.taskSlug} />;
}

export function PublicBookingRoutePage() {
  const params = useRouteParams(publicBookingRoute);
  return <PublicBookingPage profile={params.profile} slug={params.slug} />;
}

/** Forms code loads only when someone opens a respond link. */
const FormRespondPage = lazy(async () => ({
  default: (await import('@app/features/block-form/form-respond-page'))
    .FormRespondPage,
}));

export function FormRespondRoutePage() {
  const params = useRouteParams(formRespondRoute);
  return <FormRespondPage formId={params.formId} />;
}

export function BookingReceiptRoutePage() {
  const params = useRouteParams(bookingReceiptRoute);
  return <BookingReceiptPage id={params.id} />;
}

/** quewd.com's legal and help pages; their code loads only when opened. */
const LegalRoutePage = lazy(async () => ({
  default: (await import('@app/features/public-site/legal/legal-page'))
    .LegalRoutePage,
}));

export const PrivacyRoutePage = () => <LegalRoutePage slug="privacy" />;
export const TermsRoutePage = () => <LegalRoutePage slug="terms" />;
export const DeleteAccountRoutePage = () => (
  <LegalRoutePage slug="delete-account" />
);
export const SupportRoutePage = () => <LegalRoutePage slug="support" />;

const PageNotFound = lazy(async () => ({
  default: (await import('@app/features/public-site/views/page-not-found'))
    .PageNotFound,
}));
/**
 * An address nothing handles: an old app address goes to its page now (or
 * Home); anything else is the 404 page, with a way home.
 */
export const PageNotFoundRoutePage = () => {
  const target = legacyAddressTarget(window.location.pathname, ROUTER_BASE);
  return target ? <Navigate href={target} /> : <PageNotFound />;
};

const PortfolioPage = lazy(async () => ({
  default: (await import('@app/features/public-site/views/portfolio-page'))
    .PortfolioRoutePage,
}));
const ProfilePage = lazy(async () => ({
  default: (await import('@app/features/public-site/views/profile-page'))
    .ProfileRoutePage,
}));
const ListingPage = lazy(async () => ({
  default: (await import('@app/features/public-site/views/listing-page'))
    .ListingRoutePage,
}));

export const PortfolioRoutePage = () => <PortfolioPage />;

export function ProfileRoutePage() {
  const params = useRouteParams(profileRoute);
  return <ProfilePage handle={params.handle} />;
}

export function ListingRoutePage() {
  const params = useRouteParams(listingRoute);
  return <ListingPage store={params.store} listing={params.listing} />;
}

const ReviewPage = lazy(async () => ({
  default: (await import('@app/features/quewd-data/review/ReviewPage'))
    .ReviewPage,
}));

export function ReviewRoutePage() {
  const params = useRouteParams(reviewRoute);
  return <ReviewPage id={params.id} />;
}

const SharePage = lazy(async () => ({
  default: (await import('@app/features/public-site/views/share-page'))
    .SharePage,
}));

export function ShareRoutePage() {
  const params = useRouteParams(shareRoute);
  return <SharePage token={params.token} />;
}

const PortalPage = lazy(async () => ({
  default: (await import('@app/features/clients/views/portal-page')).PortalPage,
}));

export function PortalRoutePage() {
  const params = useRouteParams(portalRoute);
  return <PortalPage token={params.token} />;
}

/** The named form `/share/<token>/<title>/<shareId>` carries the token last. */
export function ShareNamedRoutePage() {
  const params = useRouteParams(shareNamedRoute);
  return <SharePage token={params.shareId} />;
}

/** An old quewd.com verify or reset-password email link: V2's sign-in. */
export function OldAuthLinkRedirect() {
  return <Navigate href="/login" />;
}
