import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import ResetIcon from '@icon/system/regular/arrow-counter-clockwise.svg';
import NoVideoIcon from '@icon/system/regular/video-camera-slash.svg';
import { cn } from '@ui/utils/classname';
import { createEffect, For, Show } from 'solid-js';
import type { createCamera } from '../primitives/create-camera';
import { Row, Section, Select, SliderRow, ToolButton } from './controls';

const RANGE = { min: 0, max: 100, step: 1 };

/** How the preview looks; 50 leaves the camera's own picture. */
export const NEUTRAL_PICTURE = { brightness: 50, contrast: 50, saturation: 50 };
export type Picture = typeof NEUTRAL_PICTURE;

type Camera = ReturnType<typeof createCamera>;

/** The camera's picture, to frame a shot while reading. */
export function CameraViewer(props: {
  camera: Camera;
  picture: Picture;
  class?: string;
}) {
  let video!: HTMLVideoElement;
  createEffect(() => {
    video.srcObject = props.camera.stream() ?? null;
  });
  const filter = () => {
    const { brightness, contrast, saturation } = props.picture;
    return `brightness(${brightness / 50}) contrast(${contrast / 50}) saturate(${saturation / 50})`;
  };
  const state = () => props.camera.state();
  return (
    <div
      class={cn(
        'relative flex min-h-0 min-w-0 flex-col items-center justify-center gap-1 overflow-hidden bg-[black]',
        props.class
      )}
      data-testid="camera-view"
    >
      <video
        ref={video}
        autoplay
        muted
        playsinline
        class={cn(
          'absolute inset-0 size-full object-contain',
          state() !== 'live' && 'hidden'
        )}
        style={{ filter: filter() }}
        data-testid="camera-preview"
      />
      <Show when={state() !== 'live'}>
        <NoVideoIcon class="size-8 text-(--tp-muted)" />
        <p class="font-semibold text-(--tp-muted) text-sm">
          {state() === 'starting'
            ? t('teleprompter.cameraStarting')
            : t('teleprompter.noSignal')}
        </p>
        <p class="px-4 text-center text-(--tp-muted) text-[11px]">
          {state() === 'denied'
            ? t('teleprompter.cameraDenied')
            : t('teleprompter.noSignalHint')}
        </p>
      </Show>
    </div>
  );
}

/** Which camera shows, and how its preview looks. */
export function CameraSections(props: {
  camera: Camera;
  picture: Picture;
  onPicture: (picture: Picture) => void;
}) {
  const sliders = () =>
    (['brightness', 'contrast', 'saturation'] as const).map((key) => ({
      key,
      label: t(`teleprompter.${key}`),
      name: t('teleprompter.cameraSetting', {
        setting: t(`teleprompter.${key}`),
      }),
    }));
  return (
    <>
      <Section title={t('teleprompter.device')}>
        <Row label={t('teleprompter.input')}>
          <Select
            label={t('teleprompter.input')}
            options={props.camera.devices()}
            value={props.camera.deviceId()}
            placeholder={t('teleprompter.noCamera')}
            onChange={(id) =>
              fireAndForget(props.camera.start(id), 'teleprompter-camera')
            }
          />
        </Row>
      </Section>
      <Section title={t('teleprompter.picture')}>
        <For each={sliders()}>
          {(slider) => (
            <SliderRow
              label={slider.label}
              name={slider.name}
              value={props.picture[slider.key]}
              range={RANGE}
              unit="%"
              onChange={(value) =>
                props.onPicture({ ...props.picture, [slider.key]: value })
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
            onClick={() => props.onPicture(NEUTRAL_PICTURE)}
            class="size-8"
          >
            <ResetIcon class="size-4" />
          </ToolButton>
        </div>
      </Section>
    </>
  );
}
