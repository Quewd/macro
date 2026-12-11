// The composer's graphite material on the other surfaces that share it: the
// Quew task card, standalone text inputs, and the Create folder dialog.
import '@fontsource-variable/inter';
import '@app/index.css';
import '@app/features/tasks-view/components/task-list/quew-card.css';
import { ComposerSurface, Input, TextField } from '@ui';
import { render } from 'solid-js/web';
import { FolderComposer } from '../components/folder-composer';

function QuewCard() {
  return (
    <div class="quew-card-row w-[560px]">
      {/* The real card's surface: QuewCardLayout draws it the same way. */}
      <ComposerSurface as="div" card class="quew-card" data-tone="neutral">
        <div class="quew-card-person">Jordan Lee</div>
        <div class="text-sm text-ink-muted" style={{ 'grid-area': 'due' }}>
          Due Fri
        </div>
        <div class="text-xl font-semibold" style={{ 'grid-area': 'stat' }}>
          In review
        </div>
        <div class="text-sm" style={{ 'grid-area': 'timer' }}>
          2d 4h left
        </div>
      </ComposerSurface>
    </div>
  );
}

function Fixture() {
  return (
    <div class="flex min-h-screen gap-10 bg-page p-10 text-ink">
      <div class="flex w-[560px] flex-col gap-6">
        <QuewCard />
        <Input placeholder="Search assets" aria-label="Search assets" />
        <TextField>
          <TextField.TextArea placeholder="Notes" aria-label="Notes" />
        </TextField>
      </div>
      <div class="h-[620px] w-[560px]">
        <FolderComposer
          name=""
          files={[]}
          tags={<span class="text-xs text-ink-muted">+ Add tags</span>}
          busy={false}
          preparing={false}
          created={false}
          onName={() => undefined}
          onRemove={() => undefined}
          onDrop={() => undefined}
          onClose={() => undefined}
          onSubmit={() => undefined}
        />
      </div>
    </div>
  );
}

render(() => <Fixture />, document.getElementById('root')!);
