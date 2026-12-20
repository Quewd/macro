import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { webPagePath } from '@core/util/hashRoute';
import { catchToResult } from '@core/util/result';
import { getWebOrigin } from '@core/util/webOrigin';
import ShareIcon from '@icon/share.svg';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import { Button, cn } from '@ui';
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  type JSX,
  on,
  onCleanup,
  type ParentProps,
  Show,
  useContext,
} from 'solid-js';
import { Portal } from 'solid-js/web';

type OpenShare = () => void;

/**
 * The title row's Share: the page (or the share panel) registers how it
 * shares. Without one, Share copies the page's link.
 */
export type ViewShare = {
  open: Accessor<OpenShare | undefined>;
  register: (open: OpenShare) => void;
};

export const ViewShareContext = createContext<ViewShare>();

export function createViewShare(): ViewShare {
  const [open, setOpen] = createSignal<OpenShare>();
  return {
    open,
    register(next) {
      setOpen(() => next);
      onCleanup(() =>
        setOpen((current) => (current === next ? undefined : current))
      );
    },
  };
}

/** Lets a page (or the share panel) take over the title row's Share. */
export function registerViewShare(open: OpenShare) {
  useContext(ViewShareContext)?.register(open);
}

/**
 * The title row's extra controls (view and sort, the page's New, Ask AI,
 * filters, search): collapsed behind one button, as ChatGPT's title row
 * keeps only icons. The controls stay mounted while the panel is closed, so
 * their shortcuts and openers keep working.
 */
type TitleRowExtras = {
  panel: Accessor<HTMLDivElement | undefined>;
  /** Where a page's own controls menu puts its trigger, in the extras button's place. */
  menuSlot: Accessor<HTMLSpanElement | undefined>;
  /** Counts a page menu while it is mounted; it replaces the extras button. */
  registerMenu: () => void;
  /** Counts a contributor while it is mounted; the button shows for any. */
  register: () => void;
  /** Opens the panel, for a shortcut to a control inside it. */
  show: () => void;
};

const TitleRowExtrasContext = createContext<TitleRowExtras>();

/** Renders a title row's controls into its extras panel on desktop. */
export function TitleRowExtrasSlot(
  props: ParentProps<{
    /** A control inside is open, so the panel opens around it. */
    open?: boolean;
  }>
) {
  const extras = useContext(TitleRowExtrasContext);
  if (!extras) return props.children;
  extras.register();
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) extras.show();
      }
    )
  );
  return (
    <Show when={extras.panel()}>
      {(panel) => <Portal mount={panel()}>{props.children}</Portal>}
    </Show>
  );
}

/**
 * A page's controls as one dropdown menu (its own `Dropdown`, trigger
 * included), drawn where the title row's sliders button sits. The menu floats
 * over the page and moves nothing. Outside a title row it renders in place.
 */
export function TitleRowMenuSlot(props: ParentProps) {
  const extras = useContext(TitleRowExtrasContext);
  if (!extras) return props.children;
  extras.registerMenu();
  return (
    <Show when={extras.menuSlot()}>
      {(slot) => (
        <Portal
          mount={slot()}
          ref={(host) => {
            host.style.display = 'contents';
          }}
        >
          {props.children}
        </Portal>
      )}
    </Show>
  );
}

/** Whether a menu, popover or dialog opened from the panel holds the target. */
function inLayer(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest(
      '[data-kb-popper-content-wrapper], [role="menu"], [role="dialog"], [role="listbox"]'
    ) !== null
  );
}

/**
 * The title row's right end, icons only: More (the page's actions), Share,
 * the extras, then whatever follows (the side panel's toggle).
 */
export function TitleRowActions(
  props: ParentProps<{ trailing?: JSX.Element }>
) {
  const [panel, setPanel] = createSignal<HTMLDivElement>();
  const [count, setCount] = createSignal(0);
  const [menuSlot, setMenuSlot] = createSignal<HTMLSpanElement>();
  const [menus, setMenus] = createSignal(0);
  const [open, setOpenState] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  const share = createViewShare();

  const stopListening = () =>
    document.removeEventListener('pointerdown', closeOnOutside, true);
  const closeOnOutside = (event: PointerEvent) => {
    const target = event.target;
    if (target instanceof Node && panel()?.contains(target)) return;
    if (target instanceof Node && trigger?.contains(target)) return;
    if (inLayer(target)) return;
    setOpen(false);
  };
  const setOpen = (next: boolean) => {
    if (next === open()) return;
    setOpenState(next);
    if (next) document.addEventListener('pointerdown', closeOnOutside, true);
    else stopListening();
  };
  onCleanup(stopListening);

  // The open panel moves the page down by its height instead of lying over
  // the first rows, at every width (it wraps onto more lines when narrow).
  createEffect(() => {
    const element = panel();
    if (!open() || !element) return;
    const row = element.closest<HTMLElement>('[data-title-row]');
    if (!row) return;
    const reserve = () => {
      row.style.marginBottom = `${element.offsetHeight + 4}px`;
    };
    const watch = new ResizeObserver(reserve);
    watch.observe(element);
    reserve();
    // A press outside closes the panel on pointer-down; moving the page up
    // then would put a different row under the pointer and lose the click.
    // So the room goes once that press is over.
    let pressed = false;
    const press = () => {
      pressed = true;
    };
    window.addEventListener('pointerdown', press, true);
    onCleanup(() => {
      watch.disconnect();
      window.removeEventListener('pointerdown', press, true);
      const release = () => {
        if (panel() === element && open()) return;
        row.style.marginBottom = '';
      };
      if (!pressed) return release();
      const after = () => setTimeout(release);
      window.addEventListener('click', after, { capture: true, once: true });
      window.addEventListener('pointercancel', after, {
        capture: true,
        once: true,
      });
      setTimeout(release, 1000);
    });
  });

  const extras: TitleRowExtras = {
    panel,
    menuSlot,
    registerMenu() {
      setMenus((value) => value + 1);
      onCleanup(() => {
        setMenus((value) => value - 1);
        if (menus() === 0) setMenuSlot(undefined);
      });
    },
    show: () => setOpen(true),
    register() {
      setCount((value) => value + 1);
      onCleanup(() => setCount((value) => value - 1));
    },
  };

  const openMore = (event: MouseEvent) => {
    // The page's actions are the split menu the title row already carries
    // on right-click: open it under the button.
    const button = event.currentTarget as HTMLElement;
    const box = button.getBoundingClientRect();
    button.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left,
        clientY: box.bottom + 4,
      })
    );
  };

  const shareNow = async () => {
    const custom = share.open();
    if (custom) return custom();
    const link = `${getWebOrigin()}${webPagePath(window.location)}`;
    const copied = await catchToResult(() =>
      navigator.clipboard.writeText(link)
    );
    if (copied.isErr()) toast.failure(t('nav.linkCopyFailed'));
    else toast.success(t('nav.linkCopied'));
  };

  return (
    <ViewShareContext.Provider value={share}>
      <TitleRowExtrasContext.Provider value={extras}>
        {props.children}
      </TitleRowExtrasContext.Provider>
      <div
        class="relative ml-auto flex shrink-0 items-center gap-0.5"
        data-title-row-actions=""
      >
        <Button
          aria-label={t('nav.pageActions')}
          tooltip={t('nav.pageActions')}
          variant="ghost"
          size="icon-sm"
          class="rounded-full"
          data-title-row-more=""
          onClick={openMore}
        >
          <DotsThreeIcon class="size-[18px]" />
        </Button>
        <Button
          aria-label={t('nav.share')}
          tooltip={t('nav.share')}
          variant="ghost"
          size="icon-sm"
          class="rounded-full"
          data-title-row-share=""
          onClick={() => fireAndForget(shareNow(), 'title-row-share')}
        >
          <ShareIcon class="size-[18px]" />
        </Button>
        <Show when={menus() > 0}>
          <span ref={setMenuSlot} class="contents" data-title-row-menu="" />
        </Show>
        <Show when={count() > 0 && menus() === 0}>
          <Button
            ref={trigger}
            aria-label={t('nav.pageControls')}
            tooltip={t('nav.pageControls')}
            aria-expanded={open()}
            variant="ghost"
            size="icon-sm"
            class="rounded-full"
            data-title-row-extras=""
            onClick={() => setOpen(!open())}
          >
            <SlidersIcon class="size-[18px]" />
          </Button>
        </Show>
        {props.trailing}
        <div
          ref={setPanel}
          data-title-row-extras-panel=""
          data-sizes-to-content=""
          class={cn(
            'menu-surface absolute top-full right-0 z-20 mt-1 flex w-max max-w-[min(40rem,calc(100vw-2rem))] flex-wrap items-center justify-end gap-2 rounded-xl p-2',
            !open() && 'pointer-events-none invisible'
          )}
          aria-hidden={!open()}
        />
      </div>
    </ViewShareContext.Provider>
  );
}
