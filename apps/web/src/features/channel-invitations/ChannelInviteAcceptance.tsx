import {
  InviteAction,
  InviteFrame,
  InviteLoading,
  InviteMessage,
} from '@app/features/team-invitations/invite-card';
import { ThrownResultError } from '@core/util/result';
import { useUserInfo } from '@queries/auth';
import { useJoinChannelByCodeMutation } from '@queries/channel/join-links';
import { useLocation, useNavigate, useSearchParams } from '@solidjs/router';
import { Match, Switch } from 'solid-js';

export function ChannelInviteAcceptance() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const userInfo = useUserInfo();

  const joinCode = () => {
    const code = searchParams.code;
    return typeof code === 'string' && code.length > 0 ? code : undefined;
  };

  const joinMutation = useJoinChannelByCodeMutation({
    onSuccess() {
      navigate('/', { replace: true });
    },
  });

  function handleLogin() {
    const invitationRoute = `${location.pathname}${location.search}`;
    navigate(`/login?redirect=${encodeURIComponent(invitationRoute)}`);
  }

  function handleJoin() {
    const code = joinCode();
    if (!code) return;
    joinMutation.mutate({ joinCode: code });
  }

  const errorCode = () => {
    const error = joinMutation.error;
    if (!(error instanceof ThrownResultError)) return undefined;
    return error.errors[0]?.code;
  };

  return (
    <InviteFrame>
      <Switch>
        <Match when={!joinCode()}>
          <InvalidInviteLink />
        </Match>
        <Match when={!userInfo()?.authenticated}>
          <UnauthenticatedView onLogin={handleLogin} />
        </Match>
        <Match when={joinMutation.isPending}>
          <InviteLoading />
        </Match>
        <Match when={errorCode() === 'NOT_FOUND'}>
          <InvalidInviteLink />
        </Match>
        <Match when={joinMutation.isError}>
          <ServerError onRetry={handleJoin} />
        </Match>
        <Match when={joinCode()}>
          <JoinConfirmation onJoin={handleJoin} />
        </Match>
      </Switch>
    </InviteFrame>
  );
}

function InvalidInviteLink() {
  const navigate = useNavigate();
  return (
    <InviteMessage
      title="This invite link isn’t valid"
      body="This channel invitation is invalid or no longer available."
    >
      <InviteAction label="Go home" onClick={() => navigate('/')} />
    </InviteMessage>
  );
}

function UnauthenticatedView(props: { onLogin: () => void }) {
  return (
    <InviteMessage
      title="You’ve been invited"
      body="Sign in or create an account to accept this channel invitation."
    >
      <InviteAction label="Sign in to continue" onClick={props.onLogin} />
    </InviteMessage>
  );
}

function JoinConfirmation(props: { onJoin: () => void }) {
  return (
    <InviteMessage
      title="Join channel"
      body="Confirm that you want to join this channel."
    >
      <InviteAction label="Join channel" onClick={props.onJoin} />
    </InviteMessage>
  );
}

function ServerError(props: { onRetry: () => void }) {
  return (
    <InviteMessage
      title="Couldn’t join channel"
      body="Something went wrong while joining the channel. Try again."
    >
      <InviteAction label="Try again" onClick={props.onRetry} />
    </InviteMessage>
  );
}
