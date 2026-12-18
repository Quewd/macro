import { useDriveView } from '@app/features/drive-view/context/drive-context';
import { useImportedFolders } from '@app/features/drive-view/views/shared/use-imported-folders';
import { t } from '@app/lib/i18n';
import { createProject } from '@app/lib/queries/storage/projects';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { uploadFiles } from '@core/util/upload';
import { Button } from '@ui';
import { createSignal } from 'solid-js';
import { setAssetsSideView } from './sounds-open';

/**
 * Upload into the imported folder that is open. The files are stored in the
 * folder's V2 twin (made, with any missing folders above it, the first time),
 * which opens with the imported files beside them, so nothing imported moves.
 */
export function ImportedUploadButton(props: { folderId: string }) {
  const imported = useImportedFolders();
  const { state } = useDriveView();
  const [busy, setBusy] = createSignal(false);
  let input: HTMLInputElement | undefined;

  const run = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    try {
      let parent: string | undefined;
      for (const node of imported.twins().trail(props.folderId)) {
        const twin = imported.twins().nativeFor(node.id);
        if (twin) {
          parent = twin;
          continue;
        }
        parent = await createProject({ name: node.name, parentId: parent });
        if (!parent) throw new Error('Folder was not created');
      }
      if (!parent) throw new Error('No folder to upload into');
      const results = await uploadFiles(files, 'dss', { projectId: parent });
      const name = imported.twins().node(props.folderId)?.name ?? '';
      if (results.some((result) => !result || result.failed))
        toast.failure(t('drive.importedUploadFailed'));
      else toast.success(t('drive.importedUploaded', { name }));
      setAssetsSideView(undefined);
      state.selectFolder(parent);
    } catch {
      toast.failure(t('drive.importedUploadFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-quewd-upload-input=""
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          fireAndForget(run(files), 'imported-upload');
        }}
      />
      <Button
        variant="secondary"
        size="sm"
        disabled={busy()}
        data-quewd-upload=""
        onClick={() => input?.click()}
      >
        {busy() ? t('drive.importedUploading') : t('drive.importedUpload')}
      </Button>
    </>
  );
}
