import MacroBrandLoader from '@icon/quewd-brand-loader-2.svg';
import { cn } from '@ui';
import { createSignal, onMount } from 'solid-js';

export function LoadingSpinner(props: { class?: string }) {
  return (
    <div class={cn('text-accent size-48 p-14', props.class)}>
      {/* The view box is square and centred on the swirl, so it turns about its own centre. */}
      <MacroBrandLoader
        aria-hidden="true"
        class="size-full animate-[spin_1.6s_linear_infinite]"
      />
    </div>
  );
}

export function LoadingPanel() {
  const [showSpinner, setShowSpinner] = createSignal(false);

  onMount(() => {
    const timeoutId = setTimeout(() => {
      setShowSpinner(true);
    }, 500);

    return () => clearTimeout(timeoutId);
  });

  return (
    <div
      class="flex flex-col size-full justify-center items-center relative font-mono"
      classList={{
        'opacity-100': showSpinner(),
        'opacity-0': !showSpinner(),
      }}
    >
      <LoadingSpinner />
    </div>
  );
}
