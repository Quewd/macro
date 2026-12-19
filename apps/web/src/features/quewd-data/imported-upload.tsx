import { useDriveView } from '@app/features/drive-view/context/drive-context';
import { useImportedFolders } from '@app/features/drive-view/views/shared/use-imported-folders';
import { t } from '@app/lib/i18n';
import { createProject } from '@app/lib/queries/storage/projects';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { uploadFiles } from '@core/util/upload';
import { setAssetsSideView } from './sounds-open';

/**
 * Upload into the imported folder that is open. The files are stored in the
 * folder's V2 twin (made, with any missing folders above it, the first time),
 * which opens with the imported files beside them, so nothing imported moves.
 * The New menu offers it as Upload files while an imported folder is open.
 */
export function useImportedUpload() {
  const imported = useImportedFolders();
  const { state } = useDriveView();

  const run = async (folderId: string, files: File[]) => {
    if (files.length === 0) return;
    try {
      let parent: string | undefined;
      for (const node of imported.twins().trail(folderId)) {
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
      const name = imported.twins().node(folderId)?.name ?? '';
      if (results.some((result) => !result || result.failed))
        toast.failure(t('drive.importedUploadFailed'));
      else toast.success(t('drive.importedUploaded', { name }));
      setAssetsSideView(undefined);
      state.selectFolder(parent);
    } catch {
      toast.failure(t('drive.importedUploadFailed'));
    }
  };

  /** Opens the file picker; the chosen files go into the folder. */
  return (folderId: string) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    input.dataset.quewdUploadInput = '';
    // Attached until it answers: WKWebView drops a detached picker.
    document.body.append(input);
    const done = () => input.remove();
    input.addEventListener(
      'change',
      () => {
        const files = [...(input.files ?? [])];
        done();
        fireAndForget(run(folderId, files), 'imported-upload');
      },
      { once: true }
    );
    input.addEventListener('cancel', done, { once: true });
    input.click();
  };
}
