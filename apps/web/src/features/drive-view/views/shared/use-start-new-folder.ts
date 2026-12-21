import { fireAndForget } from '@core/util/fireAndForget';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import type { InlineFolderCreateTarget } from '../../core/drive-inline-edit';
import { makeClientsRoot } from '../../primitives/client-folder-tasks-app';
import { newFolderPlace } from '../../primitives/clients-list';

/**
 * Opens the name field for a new folder where the viewer is. On the Clients
 * list the folder is a client, so it goes inside Clients, made first when
 * there is none yet; a top-level folder would never show on that list.
 */
export function useStartNewFolder(clientsRootId: () => string | undefined) {
  const { state, actions } = useDriveView();
  const { inlineEdit, host } = useDriveRedesign();

  const openInClients = async (
    surface: InlineFolderCreateTarget['surface']
  ) => {
    const rootId = await makeClientsRoot(
      host.createFolderInline,
      actions.userId()
    );
    if (!rootId) return;
    state.replaceWithFolder(rootId);
    inlineEdit.startCreateFolder({ parentId: rootId, surface });
  };

  return (target: InlineFolderCreateTarget) => {
    const location = state.value().location;
    const place = newFolderPlace({
      rootView: state.value().rootView,
      atOwnedRoot: location.kind === 'tab' && location.tab === 'owned',
      parentId: target.parentId,
      clientsRootId: clientsRootId(),
    });
    if (place === 'make-clients-root') {
      fireAndForget(openInClients(target.surface), 'drive-new-client-folder');
      return;
    }
    inlineEdit.startCreateFolder({ ...target, parentId: place.parentId });
  };
}
