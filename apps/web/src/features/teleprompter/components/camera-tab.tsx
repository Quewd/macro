import { t } from '@app/lib/i18n';
import ResetIcon from '@icon/system/regular/arrow-counter-clockwise.svg';
import NoVideoIcon from '@icon/system/regular/video-camera-slash.svg';
import { cn } from '@ui/utils/classname';
import { createEffect, createSignal, For, onMount, Show } from 'solid-js';
import { createCamera } from '../primitives/create-camera';
import { Row, Section, Select, SliderRow, ToolButton } from './controls';

const PICTURE = { min: 0, max: 100, step: 1 };
const NEUTRAL = { brightness: 50, contrast: 50, saturation: 50 };

/** The camera preview, to frame a shot before filming. */
export function CameraTab(props: { panelClass: string; mainClass: string }) {
  const camera = createCamera();
  const [picture, setPicture] = createSignal(NEUTRAL);
  let video!: HTMLVideoElement;
  onMount(() => void camera.start());
  createEffect(() => {
    video.srcObject = camera.stream() ?? null;
  });
  const filter = () => {
    const { brightness, contrast, saturation } = picture();
    return `brightness(${brightness / 50}) contrast(${contrast / 50}) saturate(${saturation / 50})`;
  };
  const sliders = () =>
    (['brightness', 'contrast', 'saturation'] as const).map((key) => ({
      key,
      label: t(`teleprompter.${key}`),
    }));
  return (
    <>
      <aside class={props.panelClass}>
        <Section title={t('teleprompter.device')}>
          <Row label={t('teleprompter.input')}>
            <Select
              label={t('teleprompter.input')}
              options={camera.devices()}
              value={camera.deviceId()}
              placeholder={t('teleprompter.noCamera')}
              onChange={(id) => void camera.start(id)}
            />
          </Row>
        </Section>
        <Section title={t('teleprompter.picture')}>
          <For each={sliders()}>
            {(slider) => (
              <SliderRow
                label={slider.label}
                value={picture()[slider.key]}
                range={PICTURE}
                unit="%"
                onChange={(value) =>
                  setPicture((current) => ({
                    ...current,
                    [slider.key]: value,
                  }))
                }
              />
            )}
          </For>
          <div class="flex items-center justify-between gap-2">
            <span class="text-(--tp-muted) text-[11px]">
              {t('teleprompter.previewOnly')}
            </span>
            <ToolButton
              label={t('teleprompter.reset')}
              onClick={() => setPicture(NEUTRAL)}
              class="size-8"
            >
              <ResetIcon class="size-4" />
            </ToolButton>
          </div>
        </Section>
      </aside>
      <main class={cn(props.mainClass, 'items-center justify-center p-4')}>
        <div class="relative flex aspect-video w-full max-w-[1200px] flex-col items-center justify-center gap-3 bg-(--tp-panel)">
          <video
            ref={video}
            autoplay
            muted
            playsinline
            class={cn(
              'absolute inset-0 size-full object-contain',
              camera.state() !== 'live' && 'hidden'
            )}
            style={{ filter: filter() }}
            data-testid="camera-preview"
          />
          <Show when={camera.state() !== 'live'}>
            <NoVideoIcon class="size-12 text-(--tp-muted)" />
            <p class="font-semibold text-(--tp-muted) text-xl">
              {camera.state() === 'starting'
                ? t('teleprompter.cameraStarting')
                : t('teleprompter.noSignal')}
            </p>
            <p class="px-4 text-center text-(--tp-muted) text-xs">
              {camera.state() === 'denied'
                ? t('teleprompter.cameraDenied')
                : t('teleprompter.noSignalHint')}
            </p>
          </Show>
        </div>
      </main>
    </>
  );
}
