import GmailIcon from '@icon/gmail-color.svg';
import { cn } from '@ui';
import { Match, Switch } from 'solid-js';
import type { ConnectProviderId } from './connect-providers';
import icloudLogo from './provider-logos/icloud.png';
import outlookLogo from './provider-logos/outlook.png';

/**
 * The provider's own artwork on a white tile, so each mark keeps the colours it
 * was drawn for on any theme. `row` is the square tile beside a provider's
 * name; `hero` is the round one heading a connect screen.
 */
export function ProviderLogo(props: {
  provider: ConnectProviderId;
  size?: 'row' | 'hero';
}) {
  const hero = () => props.size === 'hero';
  return (
    <span
      aria-hidden="true"
      // White whatever the theme: the marks are drawn for a white ground.
      style={{ background: '#fff' }}
      class={cn(
        'flex shrink-0 items-center justify-center border border-edge',
        hero()
          ? 'size-14 rounded-full [&_img]:size-7 [&_svg]:size-7'
          : 'size-9 rounded-[10px] shadow-[0_1px_2px_rgb(0_0_0/0.05)] [&_img]:size-5 [&_svg]:size-5'
      )}
    >
      <Switch>
        <Match when={props.provider === 'GMAIL'}>
          <GmailIcon />
        </Match>
        <Match when={props.provider === 'OUTLOOK'}>
          <img src={outlookLogo} alt="" class="object-contain" />
        </Match>
        <Match when={props.provider === 'ICLOUD'}>
          <img src={icloudLogo} alt="" class="object-contain" />
        </Match>
      </Switch>
    </span>
  );
}
