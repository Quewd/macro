import { t } from '@app/lib/i18n';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import CheckIcon from '@icon/system/regular/check.svg';
import XIcon from '@icon/system/regular/x.svg';
import type { CollectionNode } from '@kobalte/core';
import { Button } from '@ui/components/Button';
import { Select } from '@ui/components/Select';
import {
  DESIGN_KINDS,
  DESIGN_SYSTEMS,
  type DesignLabelKey,
  type DesignSelection,
  designKind,
  designSystem,
} from '../core/catalog';

type Option = { id: string; labelKey: DesignLabelKey };
/** An option with its label in the interface language, for type-ahead. */
type ShownOption = { id: string; text: string };

function DesignSelect(props: {
  label: string;
  options: readonly Option[];
  value: Option;
  onChange: (id: string) => void;
}) {
  const shown = (option: Option): ShownOption => ({
    id: option.id,
    text: t(option.labelKey),
  });
  const options = () => props.options.map(shown);
  return (
    <Select<ShownOption>
      options={options()}
      value={options().find((option) => option.id === props.value.id)}
      onChange={(option) => option && props.onChange(option.id)}
      optionValue="id"
      optionTextValue="text"
      gutter={4}
      disallowEmptySelection
      itemComponent={(item: { item: CollectionNode<ShownOption> }) => (
        <Select.Item
          item={item.item}
          class="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm outline-none data-highlighted:bg-hover"
        >
          <Select.ItemLabel>{item.item.rawValue.text}</Select.ItemLabel>
          <Select.ItemIndicator>
            <CheckIcon class="size-3" />
          </Select.ItemIndicator>
        </Select.Item>
      )}
    >
      <Select.Trigger
        aria-label={props.label}
        class="flex h-7 items-center gap-1.5 rounded-full border border-edge-muted px-2.5 text-xs text-ink hover:bg-hover"
      >
        <Select.Value<ShownOption>>
          {(state) => state.selectedOption().text}
        </Select.Value>
        <CaretDownIcon class="size-3 shrink-0 text-ink-subtle" />
      </Select.Trigger>
      <Select.Content portalScope="local">
        <Select.Listbox />
      </Select.Content>
    </Select>
  );
}

/**
 * The AI Design row under the agent composer: what to make and in which
 * design system. Removing it turns the composer back into a plain chat.
 */
export function DesignPicker(props: {
  selection: DesignSelection;
  onChange: (selection: DesignSelection) => void;
  onRemove: () => void;
}) {
  return (
    <div
      class="flex flex-wrap items-center justify-center gap-2 self-center"
      data-ai-design-picker
    >
      <span class="text-xs font-medium text-ink-muted">
        {t('create.aiDesignLabel')}
      </span>
      <DesignSelect
        label={t('create.aiDesignWhat')}
        options={DESIGN_KINDS}
        value={designKind(props.selection.kind)}
        onChange={(kind) => props.onChange({ ...props.selection, kind })}
      />
      <DesignSelect
        label={t('create.aiDesignSystem')}
        options={DESIGN_SYSTEMS}
        value={designSystem(props.selection.system)}
        onChange={(system) => props.onChange({ ...props.selection, system })}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('create.aiDesignRemove')}
        onClick={() => props.onRemove()}
      >
        <XIcon />
      </Button>
    </div>
  );
}
