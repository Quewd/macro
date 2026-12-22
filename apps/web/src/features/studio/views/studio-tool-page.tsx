import { t } from '@app/lib/i18n';
import { PullToRefresh } from '@components/app/mobile/PullToRefresh';
import { MobileHeader } from '@components/app/mobile-header/mobile-header';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { toast } from '@core/component/Toast/Toast';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { fireAndForget } from '@core/util/fireAndForget';
import { downloadImage } from '@core/util/imageActions';
import { ThrownResultError, thrownResultErrorHasCode } from '@core/util/result';
import { Button } from '@ui/components/Button';
import { ConfirmDialog } from '@ui/components/ConfirmDialog';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import { Composer } from '../components/composer';
import { GenerationViewer } from '../components/generation-viewer';
import { HistoryGrid } from '../components/history-grid';
import {
  STUDIO_MENU_ICONS,
  StudioMenu,
  type StudioMenuItem,
} from '../components/studio-menu';
import { ToolMediaIcon, toolLabel } from '../components/tool-card';
import {
  type GenerateFailure,
  MAX_REFERENCES,
  type PendingRecord,
  type StudioGeneration,
} from '../core/history';
import {
  isToolReady,
  type StudioAspect,
  type StudioToolId,
  studioLanding,
  studioTool,
} from '../core/tools';
import { createSaveToAssets } from '../primitives/save-to-assets';
import {
  useAssetsFolder,
  useGenerateImage,
  useHistory,
  useRecordImage,
  useRemoveGeneration,
} from '../queries/history';
import { studioContent, studioToolContent } from '../studio-navigation';

const FAILURES: readonly GenerateFailure[] = [
  'allowance',
  'refused',
  'unavailable',
  'badRequest',
  'notRecorded',
];

function failureMessage(error: unknown): string {
  const failure = FAILURES.find((kind) =>
    thrownResultErrorHasCode(error, `STUDIO_${kind}`)
  );
  return t(`studio.error_${failure ?? 'generic'}`);
}

/** The image a failed generation made but did not record, if any. */
function unrecorded(error: unknown): PendingRecord | undefined {
  if (!(error instanceof ThrownResultError)) return;
  for (const failure of error.errors as { record?: PendingRecord }[]) {
    if (failure.record) return failure.record;
  }
}

async function download(generation: StudioGeneration) {
  await downloadImage(async () => {
    const response = await fetch(generation.url).catch(() => undefined);
    return response?.ok ? await response.blob() : undefined;
  }, generation.id);
}

/** /app/studio/:tool: the tool's History with the composer floating below. */
export function StudioToolPage(props: { tool: StudioToolId }) {
  const tool = () => studioTool(props.tool);
  useSplitDisplayName(() => toolLabel(tool()));
  const layout = useSplitLayout();
  const history = useHistory(() => props.tool);
  const generate = useGenerateImage();
  const record = useRecordImage();
  const remove = useRemoveGeneration();
  const assets = createSaveToAssets();
  const folder = useAssetsFolder();
  // "All tools" only when there is a hub: with one working tool, Studio is it.
  const hasHub = () => studioLanding().kind === 'hub';
  const menuItems = (): StudioMenuItem[] => [
    ...(folder.data
      ? [
          {
            id: 'folder',
            label: t('studio.openFolder'),
            icon: STUDIO_MENU_ICONS.folder,
            action: () =>
              layout.openWithSplit({ type: 'project', id: folder.data ?? '' }),
          },
        ]
      : []),
    ...(hasHub()
      ? [
          {
            id: 'tools',
            label: t('studio.allTools'),
            icon: STUDIO_MENU_ICONS.tools,
            action: () => layout.openWithSplit(studioContent()),
          },
        ]
      : []),
  ];

  const [prompt, setPrompt] = createSignal('');
  const [aspect, setAspect] = createSignal<StudioAspect>(
    tool().aspects[0] ?? '1:1'
  );
  const [references, setReferences] = createSignal<StudioGeneration[]>([]);
  const [open, setOpen] = createSignal<StudioGeneration>();
  const [pendingRemove, setPendingRemove] = createSignal<StudioGeneration>();
  const confirmRemove = () => {
    const row = pendingRemove();
    setPendingRemove();
    if (!row) return;
    remove.mutate(row, {
      onError: () => toast.failure(t('studio.removeFailed')),
    });
  };

  const rows = () =>
    history.isSuccess
      ? history.data.pages.flatMap((page) => page.generations)
      : [];
  // The viewer shows the cached row, so a save to Assets shows at once.
  const shown = () => {
    const current = open();
    if (!current) return;
    return rows().find((row) => row.id === current.id) ?? current;
  };

  // Every finished generation is copied into Assets as well as History. Only
  // the image tool has a model here; any other tool's Generate is off.
  const runGenerate = () => {
    if (tool().media !== 'image' || !isToolReady(tool())) return;
    generate.mutate(
      {
        prompt: prompt().trim(),
        aspect: aspect(),
        references: references().flatMap((row) =>
          row.staticFileId ? [row.staticFileId] : []
        ),
      },
      {
        onSuccess: (generation) =>
          fireAndForget(assets.save(generation), 'studio'),
      }
    );
  };

  // A paid image whose History row failed: keep it without charging again.
  const pendingRecord = () =>
    generate.isError ? unrecorded(generate.error) : undefined;
  const retryRecord = () => {
    const pending = pendingRecord();
    if (!pending || record.isPending) return;
    record.mutate(pending, {
      onSuccess: (generation) => {
        generate.reset();
        fireAndForget(assets.save(generation), 'studio');
      },
    });
  };

  const recreate = (generation: StudioGeneration) => {
    setPrompt(generation.prompt);
    const shape = tool().aspects.find((a) => a === generation.aspectRatio);
    if (shape) setAspect(shape);
    setOpen();
  };

  const addReference = (generation: StudioGeneration) => {
    setReferences((current) =>
      current.some((row) => row.id === generation.id) ||
      current.length >= MAX_REFERENCES
        ? current
        : [...current, generation]
    );
    setOpen();
  };

  // Pulled at the top, History reads again; the composer keeps its text.
  const [pullTarget, setPullTarget] = createSignal<HTMLDivElement>();
  return (
    <SplitPanel.Root>
      <Show when={isTouchDevice()}>
        <MobileHeader trailing={<MobileHeader.More />}>
          <MobileHeader.Title
            label={toolLabel(tool())}
            icon={<ToolMediaIcon tool={tool()} class="size-4 text-accent" />}
          />
        </MobileHeader>
        <StudioMenu items={menuItems()} />
      </Show>
      <SplitPanel.Body>
        <PullToRefresh
          scrollContainer={pullTarget}
          onRefresh={() => history.refetch({ throwOnError: true })}
        />
        <div
          ref={setPullTarget}
          class="relative flex min-h-full flex-col touch:h-full touch:overflow-y-auto touch:pt-(--mobile-content-inset-top)"
          data-testid="studio-tool-page"
          data-tool={props.tool}
        >
          {/* On a phone the shared header (Back, title, ⋯) names the tool. */}
          <header class="flex items-center gap-3 px-4 py-3 touch:hidden">
            <span class="flex size-8 items-center justify-center rounded-lg bg-accent/12 text-accent">
              <ToolMediaIcon tool={tool()} class="size-4" />
            </span>
            <h1 class="font-semibold text-ink text-lg">{toolLabel(tool())}</h1>
            <span class="text-ink-muted text-sm">· {t('studio.history')}</span>
            <Show when={hasHub()}>
              <div class="ml-auto">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => layout.openWithSplit(studioContent())}
                  data-testid="studio-all-tools"
                >
                  {t('studio.allTools')}
                </Button>
              </div>
            </Show>
          </header>
          <div class="flex-1 pb-4">
            <Switch>
              <Match when={history.isPending}>
                <div class="grid grid-cols-2 gap-0.5 sm:grid-cols-3 lg:grid-cols-5">
                  <For each={[0, 1, 2, 3, 4]}>
                    {() => (
                      <div class="skeleton-shimmer aspect-square bg-skeleton" />
                    )}
                  </For>
                </div>
              </Match>
              <Match when={history.isError && rows().length === 0}>
                <p class="px-4 text-ink-muted text-sm">
                  {t('studio.historyLoadFailed')}
                </p>
              </Match>
              <Match when={rows().length === 0}>
                <div class="px-4 pt-10">
                  <EmptyStatePanel
                    title={t('studio.historyEmpty')}
                    description={t('studio.historyEmptyBody', {
                      tool: toolLabel(tool()),
                    })}
                  />
                </div>
              </Match>
              <Match when={rows().length > 0}>
                <HistoryGrid
                  generations={rows()}
                  onOpen={setOpen}
                  onDownload={(row) => fireAndForget(download(row), 'studio')}
                />
                <Show when={history.hasNextPage}>
                  <div class="flex justify-center py-4">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={history.isFetchingNextPage}
                      onClick={() =>
                        fireAndForget(history.fetchNextPage(), 'studio')
                      }
                    >
                      {t('studio.loadMore')}
                    </Button>
                  </div>
                </Show>
              </Match>
            </Switch>
          </div>
          <div class="pointer-events-none sticky bottom-0 flex justify-center px-3 pt-6 pb-4">
            <div class="pointer-events-auto flex w-full justify-center">
              <Composer
                tool={tool()}
                prompt={prompt()}
                onPrompt={setPrompt}
                aspect={aspect()}
                onAspect={setAspect}
                references={references()}
                onRemoveReference={(row) =>
                  setReferences((current) =>
                    current.filter((item) => item.id !== row.id)
                  )
                }
                generating={generate.isPending || record.isPending}
                error={
                  generate.isError ? failureMessage(generate.error) : undefined
                }
                onRetry={pendingRecord() ? retryRecord : undefined}
                onGenerate={runGenerate}
              />
            </div>
          </div>
        </div>
        <GenerationViewer
          generation={shown()}
          onClose={() => setOpen()}
          onTurnToVideo={() => {
            setOpen();
            layout.openWithSplit(studioToolContent('video'));
          }}
          onRecreate={recreate}
          onReference={addReference}
          onDownload={(row) => fireAndForget(download(row), 'studio')}
          onSaveToAssets={(row) => fireAndForget(assets.save(row), 'studio')}
          onOpenInAssets={(documentId) => {
            setOpen();
            layout.openWithSplit({ type: 'image', id: documentId });
          }}
          onRemove={(row) => {
            setOpen();
            setPendingRemove(row);
          }}
          saving={assets.saving}
          saveFailed={assets.failed}
          canReference={isToolReady(tool()) && tool().media === 'image'}
          canTurnToVideo={isToolReady(studioTool('video'))}
        />
        <ConfirmDialog
          open={pendingRemove() !== undefined}
          onOpenChange={(isOpen) => {
            if (!isOpen) setPendingRemove();
          }}
          title={t('studio.removeConfirmTitle')}
          body={t('studio.removeConfirmBody')}
          confirmLabel={t('studio.removeConfirmAction')}
          cancelLabel={t('studio.cancel')}
          tone="danger"
          onConfirm={confirmRemove}
        />
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
