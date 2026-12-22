import { createCloseOnNavigation } from '@components/app/mobile/close-on-navigation';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { Dialog as KobalteDialog } from '@kobalte/core/dialog';
import { mergeRefs } from '@solid-primitives/refs';
import type { JSX, Ref } from 'solid-js';
import { createEffect, createSignal, onCleanup } from 'solid-js';
import { cn } from '../utils/classname';

const DIALOG_HANDOFF_WINDOW_MS = 180;

/**
 * Centre screen unless a dialog asks otherwise (Eric 2026-12-10: "it should
 * be center screen"). Safe centring: a dialog taller than the screen starts
 * at its top edge instead of losing its header above it.
 */
const DIALOG_POSITION_CLASSES = {
  center: 'items-center-safe',
  top: 'items-start pt-[10vh]',
  pinned: 'items-start pt-[12.5vh]',
} as const;

let openDialogCount = 0;
let lastAllDialogsClosedAt = Number.NEGATIVE_INFINITY;

export type DialogProps = {
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onOpenAutoFocus?: (event: Event) => void;
  onOpenChange?: (open: boolean) => void;
  contentRef?: Ref<HTMLDivElement> /* content element ref  */;
  /**
   * Vertical position, centre by default. `pinned` holds the top where a
   * dialog at its 75vh cap is centred, for one whose height changes as you
   * type (the command menu), so its input never moves.
   */
  position?: 'top' | 'center' | 'pinned';
  /** Edge-to-edge takeover: fills the viewport with no gutter or centering. */
  fullscreen?: boolean /* Fill the viewport */;
  children: JSX.Element /* Content children */;
  class?: string /* classes for content */;
  /** The dialog's accessible name, when it has no `Dialog.Title`. */
  'aria-label'?: string;
  open: boolean /* if dialog is open */;
  visibleScrim?: boolean /* if the scrim is visible */;
  /** Opening animation. */
  animate?: boolean;
  /**
   * Stay open when the app navigates (touch closes dialogs on navigation).
   * Only for a dialog whose dismissal records a choice the user didn't make.
   */
  keepOpenOnNavigation?: boolean;
};

/**
 * A dialog, centred on screen on every device (Eric 2026-12-10: "all should
 * be the same no matter the device"); phones get the same centred card as
 * desktop, not a bottom sheet.
 */
export function Dialog(props: DialogProps) {
  return <DesktopDialog {...props} />;
}

function DesktopDialog(props: DialogProps) {
  const [animateOnOpen, setAnimateOnOpen] = createSignal(false);
  let countedOpen = false;

  // Touch closes dialogs on navigation as it does sheets (phones' fullscreen
  // dialogs, tablets' cards); desktop keeps its dialogs.
  createCloseOnNavigation({
    open: () => isTouchDevice() && !props.keepOpenOnNavigation && props.open,
    close: () => props.onOpenChange?.(false),
  });

  createEffect(() => {
    if (props.open) {
      if (!countedOpen) {
        const isDialogHandoff =
          openDialogCount > 0 ||
          performance.now() - lastAllDialogsClosedAt < DIALOG_HANDOFF_WINDOW_MS;

        setAnimateOnOpen(!isDialogHandoff && Boolean(props.animate));
        openDialogCount += 1;
        countedOpen = true;
      }
      return;
    }

    if (countedOpen) {
      openDialogCount = Math.max(0, openDialogCount - 1);
      countedOpen = false;
      setAnimateOnOpen(false);

      if (openDialogCount === 0) {
        lastAllDialogsClosedAt = performance.now();
      }
    }
  });

  onCleanup(() => {
    if (!countedOpen) return;

    openDialogCount = Math.max(0, openDialogCount - 1);

    if (openDialogCount === 0) {
      lastAllDialogsClosedAt = performance.now();
    }
  });

  let content: HTMLElement | undefined;
  return (
    <KobalteDialog onOpenChange={props.onOpenChange} open={props.open} modal>
      <KobalteDialog.Portal>
        <KobalteDialog.Overlay
          class={cn(
            // Every floating dialog dims the page behind it with the shared
            // scrim; `visibleScrim` layers the heavier legacy coat on top for
            // destructive flows (its background-color wins over the scrim's).
            'fixed inset-0 z-modal scrim-glass',
            animateOnOpen() && 'dialog-overlay-open-animation',
            Boolean(props.visibleScrim) && 'bg-modal-overlay'
          )}
        />
        <div
          class={cn(
            'fixed top-0 bottom-(--virtual-keyboard-height,0) inset-x-0 z-modal flex',
            !props.fullscreen &&
              cn(
                'justify-center px-2',
                DIALOG_POSITION_CLASSES[props.position ?? 'center']
              )
          )}
        >
          <KobalteDialog.Content
            ref={mergeRefs(props.contentRef, (element) => {
              content = element;
            })}
            aria-label={props['aria-label']}
            class={cn(
              'portal-scope isolate',
              // A fullscreen dialog paints the whole screen but keeps its
              // content between the horizontal safe areas, like the app frame
              // (the iPhone Duo's clock and camera column is a right safe area).
              props.fullscreen
                ? 'size-full bg-page pl-(--safe-left) pr-(--safe-right)'
                : 'w-200 max-w-[calc(100vw-16px)] elevated-surface [&>[data-layer]>[data-surface]]:border-0! [&>[data-layer]>[data-surface]]:bg-transparent [&>[data-layer]>[data-surface]]:rounded-[24px]',
              animateOnOpen() &&
                (props.fullscreen
                  ? 'dialog-fullscreen-open-animation'
                  : 'dialog-content-open-animation'),
              props.class
            )}
            onCloseAutoFocus={props.onCloseAutoFocus}
            onEscapeKeyDown={(event) => {
              // Escape closes the sheet on top (a picker), not this dialog.
              if (sheetAbove(content)) event.preventDefault();
              props.onEscapeKeyDown?.(event);
            }}
            onPointerDownOutside={(event) => {
              if (inSheetAbove(content, event.detail.originalEvent.target))
                event.preventDefault();
            }}
            onFocusOutside={(event) => {
              if (inSheetAbove(content, event.detail.originalEvent.target))
                event.preventDefault();
            }}
            onOpenAutoFocus={props.onOpenAutoFocus}
          >
            {props.children}
          </KobalteDialog.Content>
        </div>
      </KobalteDialog.Portal>
    </KobalteDialog>
  );
}

Dialog.CloseButton = KobalteDialog.CloseButton;
Dialog.Description = KobalteDialog.Description;
Dialog.Title = KobalteDialog.Title;

/**
 * A touch sheet (a corvu drawer, such as a date picker) opened from a dialog
 * portals beside it, outside Kobalte's layers: a tap or focus there belongs
 * to the sheet, so the dialog under it stays open.
 */
const SHEET = '[data-corvu-drawer-content]';

/** A target inside a sheet opened after (so above) the dialog. */
function inSheetAbove(
  dialog: HTMLElement | undefined,
  target: EventTarget | null
) {
  if (!(target instanceof Element)) return false;
  const sheet = target.closest(SHEET);
  return Boolean(sheet && dialog && opensAfter(dialog, sheet));
}

function opensAfter(dialog: HTMLElement, sheet: Element) {
  return (
    !dialog.contains(sheet) &&
    (dialog.compareDocumentPosition(sheet) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
      0
  );
}

/** A sheet opened after the dialog: portaled later, so later in the page. */
function sheetAbove(dialog: HTMLElement | undefined) {
  if (!dialog) return false;
  return [...document.querySelectorAll(SHEET)].some((sheet) =>
    opensAfter(dialog, sheet)
  );
}
