import { buildFlatTaskSoupInput } from '@app/features/tasks-view/queries/task-query';
import { catchToResult } from '@core/util/result';
import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import { fetchGraphqlSoupPage } from '@queries/soup/graphql/fetch-page';

/**
 * Whether a task whose Source is `folderId` already exists; undefined when
 * the read fails.
 */
export async function folderHasClientTask(
  folderId: string
): Promise<boolean | undefined> {
  const input = buildFlatTaskSoupInput({
    tab: 'team-tasks',
    userId: undefined,
    facets: {},
    groupBy: 'none',
    sort: [],
    reference: {
      propertyDefinitionId: SYSTEM_PROPERTY_IDS.SOURCE,
      entityId: folderId,
    },
  });
  const page = await catchToResult(() =>
    fetchGraphqlSoupPage(
      { initial: { ...input, limit: 1 } },
      { requestPolicy: 'network-only', allowOfflineFallback: false }
    )
  );
  return page.isOk() ? page.value.items.length > 0 : undefined;
}
