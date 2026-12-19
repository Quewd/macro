import { t } from '@app/lib/i18n';
import type { CatalogModelOption } from '@core/component/AI/component/input/modelCatalog';
import { ModelIcon } from '@core/component/AI/component/ProviderIcon';
import { usePaywallState } from '@core/constant/PaywallState';
import Check from '@icon/system/regular/check.svg';
import LockIcon from '@icon/system/regular/lock.svg';
import { Key } from '@solid-primitives/keyed';
import { Button } from '@ui';
import { cn } from '@ui/utils/classname';
import { Show } from 'solid-js';

/** Keyed rows retain focused DOM nodes when capabilities or selection update. */
export function ModelRows(props: {
  models: CatalogModelOption[];
  class?: string;
  mobile?: boolean;
  selected?: string;
  disabled?: boolean;
  showLogos?: boolean;
  onPick: (id: string) => void;
  /** A locked row asks for an upgrade instead of picking the model. */
  onLocked?: () => void;
}) {
  const { showPaywall } = usePaywallState();
  return (
    <Key each={props.models} by="id">
      {(option) => (
        <Button
          variant="ghost"
          appearance="bare"
          data-model-choice
          class={cn(
            'flex w-full items-center text-left font-normal gap-2.5 px-2.5 py-2 rounded-lg not-touch:hover:bg-hover focus-visible:bg-active text-sm',
            props.mobile
              ? 'h-11 rounded-[22px] gap-3 px-3 py-2.5 text-base leading-[22px]'
              : 'min-h-9',
            props.class
          )}
          disabled={props.disabled}
          data-locked={option().locked ? '' : undefined}
          onClick={() =>
            option().locked
              ? (props.onLocked ?? showPaywall)()
              : props.onPick(option().id)
          }
        >
          <Show when={props.showLogos !== false}>
            <ModelIcon
              model={option().id}
              class={props.mobile ? 'size-[18px] shrink-0' : 'size-4 shrink-0'}
            />
          </Show>
          <span
            class="min-w-0 flex-1 truncate"
            classList={{ 'text-ink-muted': option().locked }}
          >
            {option().label}
          </span>
          <Show when={option().locked}>
            <span class="flex shrink-0 items-center gap-1 rounded-full bg-hover px-2 py-0.5 text-xs text-ink-muted">
              <LockIcon class="size-3" aria-hidden="true" />
              {t('agentControls.upgradeToUse')}
            </span>
          </Show>
          <Show when={props.selected === option().id}>
            <Check
              class={
                props.mobile
                  ? 'size-[18px] text-accent'
                  : 'size-3.5 text-accent'
              }
            />
          </Show>
        </Button>
      )}
    </Key>
  );
}
