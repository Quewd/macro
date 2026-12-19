import { t } from '@app/lib/i18n';
import {
  ActionDialogShell,
  Button,
  Dialog,
  type ManagedDialogProps,
  TextField,
} from '@ui';
import { createSignal } from 'solid-js';
import {
  cleanSectionName,
  MAX_SECTION_NAME,
} from '../../core/conversation-sections';

/** Asks for a section name: used to create a section and to rename one. */
export function SectionNameDialog(
  props: ManagedDialogProps & {
    title: string;
    initial?: string;
    submitLabel: string;
    onSubmit: (name: string) => void;
    onCloseAutoFocus?: (event: Event) => void;
  }
) {
  const [value, setValue] = createSignal(props.initial ?? '');
  const name = () => cleanSectionName(value());
  const canSubmit = () => name().length > 0 && name() !== props.initial;
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!canSubmit()) return;
    props.onSubmit(name());
    props.onOpenChange(false);
  };
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      onCloseAutoFocus={props.onCloseAutoFocus}
      position="center"
      class="w-96"
      visibleScrim
    >
      <ActionDialogShell>
        <form class="flex min-h-0 flex-col" onSubmit={submit}>
          <ActionDialogShell.Body>
            <ActionDialogShell.Header>
              <ActionDialogShell.Title>{props.title}</ActionDialogShell.Title>
            </ActionDialogShell.Header>
            <TextField value={value()} onChange={setValue}>
              <TextField.Label>
                {t('conversationSections.sectionName')}
              </TextField.Label>
              <TextField.Input
                maxLength={MAX_SECTION_NAME}
                placeholder={t('conversationSections.sectionNamePlaceholder')}
                onFocus={(event) => event.currentTarget.select()}
              />
            </TextField>
          </ActionDialogShell.Body>
          <ActionDialogShell.Footer>
            <Button
              type="button"
              variant="ghost"
              onClick={() => props.onOpenChange(false)}
            >
              {t('conversationSections.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={!canSubmit()}>
              {props.submitLabel}
            </Button>
          </ActionDialogShell.Footer>
        </form>
      </ActionDialogShell>
    </Dialog>
  );
}
