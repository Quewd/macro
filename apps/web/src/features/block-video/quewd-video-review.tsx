/**
 * The video review as the app mounts it, in the video block and in Drive's
 * detail pane: Quewd comments on the document, and a Comments toggle in the
 * header after Download.
 */

import { t } from '@app/lib/i18n';
import { SidePanel } from '@components/app/side-panel';
import { getDisplayName, tryQuewdId } from '@core/user';
import { getPresignedUrl } from '@service-storage/util/presignedUrl';
import { VideoReview } from './video-review';
import { useMacroComments } from './views/quewd-comments';

const displayName = (userId: string) =>
  getDisplayName(tryQuewdId(userId), { emailFallback: 'local-part' }) ||
  t('video.someone');

export function QuewdVideoReview(props: {
  documentId: string;
  versionId: number | undefined;
  videoUrl: string | undefined;
  fileType: string | null | undefined;
  canComment: boolean;
  /** Delete other people's comments (the document's owner). */
  canModerate: boolean;
}) {
  const comments = useMacroComments({
    documentId: () => props.documentId,
    canComment: () => props.canComment,
    canModerate: () => props.canModerate,
    displayName,
  });

  // The link is asked for again, so it is refused once access is gone.
  const renewVideoUrl = async () => {
    const { documentId, versionId } = props;
    if (versionId === undefined) throw new Error('no version id');
    return getPresignedUrl({ documentId, versionId, invalidateCache: true });
  };

  return (
    <VideoReview
      videoUrl={props.videoUrl}
      renewVideoUrl={renewVideoUrl}
      fileType={props.fileType}
      comments={comments}
      headerActions={SidePanel.HeaderActions}
    />
  );
}
