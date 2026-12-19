import { HOME_SETUP_PROMOTION as COPY } from '@app/features/sidebar-promotion/core/promotions';
import {
  allOf,
  SidebarPromotion,
} from '@app/features/sidebar-promotion/sidebar-promotion';
import { useSettingsState } from '@core/constant/SettingsState';

/** Home's prompt to connect tools (Settings → Integrations). */
export function HomeSetupPromotion(props: { class?: string }) {
  const { openSettings } = useSettingsState();
  return (
    <SidebarPromotion
      id={COPY.id}
      applies={allOf(true)}
      logos={COPY.logos}
      headline={COPY.headline}
      pitch={COPY.pitch}
      class={props.class}
      dismissLabel="Dismiss setup"
      action={{
        label: COPY.action,
        onClick: () => openSettings('Connected'),
      }}
    />
  );
}
