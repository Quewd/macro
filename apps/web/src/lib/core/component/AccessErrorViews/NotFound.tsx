import { useNavigate, useOptionalSplitRouter } from '@app/lib/split-router';
import NotFoundGraphic from '@design/empty-state-no-search-match.svg';
import { EmptyStatePanel } from '@ui';

/** Home, or the Q composer, from wherever the not-found view is mounted. */
function useLeaveNotFound() {
  // Outside the split router (a preview card in a test, a crashed shell) the
  // page loads the app again instead.
  const navigate = useOptionalSplitRouter() ? useNavigate() : undefined;
  return (path: '/' | '/agents') => {
    if (navigate) {
      navigate(path);
      return;
    }
    window.location.assign(
      `${window.location.origin}/app${path === '/' ? '' : path}`
    );
  };
}

/**
 * @description This is the view for when a user tries to access an item that returns a 404 indicating it does not exist or it has been deleted.
 * `message` names the item when it is not a file, such as a calendar event.
 */
export default function NotFound(props: { message?: string }) {
  const leave = useLeaveNotFound();
  return (
    <EmptyStatePanel
      centered
      graphic={NotFoundGraphic}
      graphicClass="mb-6"
      title="We can’t find that"
      description={props.message ?? 'It may have been moved or deleted.'}
      primaryAction={{ label: 'Go home', onClick: () => leave('/') }}
      secondaryAction={{ label: 'Ask quewd', onClick: () => leave('/agents') }}
    />
  );
}
