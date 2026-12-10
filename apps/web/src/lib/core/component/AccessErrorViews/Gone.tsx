import UploadGraphic from '@design/empty-state-doc.svg';
import { EmptyStatePanel } from '@ui';

/**
 * @description This is the view for when a user tries to access an item that returns a 410 indicating it was not successfully uploaded.
 * `onUploadAgain` offers the upload again where the caller can start one.
 */
export default function Gone(props: { onUploadAgain?: () => void }) {
  return (
    <EmptyStatePanel
      centered
      graphic={UploadGraphic}
      graphicClass="mb-6"
      title="That file didn’t finish uploading"
      description="Upload it again to open it."
      primaryAction={
        props.onUploadAgain
          ? { label: 'Upload again', onClick: props.onUploadAgain }
          : undefined
      }
    />
  );
}
