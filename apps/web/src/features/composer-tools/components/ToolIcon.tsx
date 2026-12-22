import { ConnectorIcon } from '@core/connectors/ConnectorIcon';
import CodeIcon from '@icon/system/regular/code.svg';
import FileTextIcon from '@icon/system/regular/file-text.svg';
import GlobeIcon from '@icon/system/regular/globe.svg';
import ImageIcon from '@icon/system/regular/image.svg';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import PaletteIcon from '@icon/system/regular/palette.svg';
import { Match, Switch } from 'solid-js';
import { match } from 'ts-pattern';
import {
  BUILTIN_TOOL_IDS,
  type BuiltinIcon,
  DESIGN_TOOL_ID,
} from '../core/tools';

/** The icon of a built-in tool, from its toolset name. */
export function builtinIconOf(id: string): BuiltinIcon | undefined {
  return match(id)
    .with(BUILTIN_TOOL_IDS.webSearch, () => 'search' as const)
    .with(BUILTIN_TOOL_IDS.webFetch, () => 'globe' as const)
    .with(BUILTIN_TOOL_IDS.createDocument, () => 'document' as const)
    .with(BUILTIN_TOOL_IDS.runCode, () => 'code' as const)
    .with(BUILTIN_TOOL_IDS.createImage, () => 'image' as const)
    .with(DESIGN_TOOL_ID, () => 'design' as const)
    .otherwise(() => undefined);
}

/** A tool's icon: the app's real logo, or the built-in tool's glyph. */
export function ToolIcon(props: {
  icon?: BuiltinIcon;
  appSlug?: string | null;
  name: string;
  class?: string;
}) {
  return (
    <Switch
      fallback={
        <ConnectorIcon
          appSlug={props.appSlug ?? ''}
          monogramOf={props.name}
          class={props.class}
        />
      }
    >
      <Match when={props.icon === 'search'}>
        <SearchIcon class={props.class} />
      </Match>
      <Match when={props.icon === 'globe'}>
        <GlobeIcon class={props.class} />
      </Match>
      <Match when={props.icon === 'document'}>
        <FileTextIcon class={props.class} />
      </Match>
      <Match when={props.icon === 'code'}>
        <CodeIcon class={props.class} />
      </Match>
      <Match when={props.icon === 'image'}>
        <ImageIcon class={props.class} />
      </Match>
      <Match when={props.icon === 'design'}>
        <PaletteIcon class={props.class} />
      </Match>
    </Switch>
  );
}
