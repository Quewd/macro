import HandIcon from '@icon/system/regular/hand-palm.svg';
import LockIcon from '@icon/system/regular/lock-key.svg';
import ShieldIcon from '@icon/system/regular/shield-check.svg';
import { ContinueButton } from './controls';
import { FeatureOverview } from './feature-overview';

export function VisionStep(props: {
  accent: string;
  onContinue: (features: string[]) => void;
}) {
  return (
    <FeatureOverview accent={props.accent} onContinue={props.onContinue} />
  );
}

export function SecurityStep(props: {
  githubStars?: number | undefined;
  onContinue: () => void;
}) {
  return (
    <div class="mx-auto flex w-full max-w-lg flex-col items-center py-2 text-center sm:py-4">
      <section
        data-security-scene
        data-security-proof
        aria-label="Built on trust"
        class="grid w-full grid-cols-1 gap-6 border-b border-edge-muted pb-8 min-[360px]:grid-cols-3 min-[360px]:gap-3 sm:gap-6"
      >
        <div data-security-item class="flex min-w-0 flex-col items-center">
          <span class="flex h-10 items-center justify-center text-ink-muted">
            <LockIcon class="size-6 shrink-0" aria-hidden="true" />
          </span>
          <span class="mt-3 text-sm font-normal leading-6 text-ink-extra-muted">
            Encrypted
          </span>
        </div>
        <div data-security-item class="flex min-w-0 flex-col items-center">
          <span class="flex h-10 items-center justify-center text-ink-muted">
            <ShieldIcon class="size-6 shrink-0" aria-hidden="true" />
          </span>
          <span class="mt-3 text-sm font-normal leading-6 text-ink-extra-muted">
            Access checked per item
          </span>
        </div>
        <div data-security-item class="flex min-w-0 flex-col items-center">
          <span class="flex h-10 items-center justify-center text-ink-muted">
            <HandIcon class="size-6 shrink-0" aria-hidden="true" />
          </span>
          <span class="mt-3 text-sm font-normal leading-6 text-ink-extra-muted">
            You control sharing
          </span>
        </div>
      </section>
      <h1 tabindex="-1" class="sr-only">
        A workspace built to earn your trust.
      </h1>
      <p class="mb-6 mt-9 max-w-[440px] font-[Inter_Variable] text-sm font-normal leading-6 text-ink-muted sm:text-[15px] [text-wrap:balance]">
        We never sell your data or train AI on it. Our agreements with OpenAI
        and Anthropic mean they keep nothing. You can review permissions and
        disconnect whenever you like.
      </p>
      <ContinueButton label="Continue" onClick={props.onContinue} />
    </div>
  );
}
