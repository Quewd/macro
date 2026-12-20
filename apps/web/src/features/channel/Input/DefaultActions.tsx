import { isPlatform } from '@core/util/platform';
import { type JSX, Show } from 'solid-js';
import { YapButton } from '../../dictation/components/yap-button';
import type { DictationController } from '../../dictation/core/types';
import type { VoiceMemoController } from '../../dictation/core/voice-memo';
import { composerSendSlot } from '../../dictation/send-slot';
import { useInput } from './context';
import { Input } from './Input';
import { MicrophoneAction } from './MicrophoneAction';
import { type InputData, isReplyInput } from './types';
import { hasSendableInputContent } from './utils/sendable-content';

/** The composer's own action row, for hosts that bring none of their own. */
export function DefaultActions(props: {
  input: InputData;
  addMenu: JSX.Element;
  dictation: DictationController;
  /** Record, then Yap what was said into the draft. */
  startYap: () => Promise<void>;
  voiceMemo: VoiceMemoController;
  showDictation: boolean;
  showVoiceMemo: boolean;
}) {
  const input = useInput();
  // The iOS keyboard dictates on its own; the microphone records memos.
  const showDictation = () => props.showDictation && !isPlatform('ios');
  // Codex's end button: Yap's wave while the draft is empty, Send once it isn't.
  const sendSlot = () =>
    composerSendSlot({
      hasContent: hasSendableInputContent(input()),
      canYap: showDictation() && props.dictation.phase() !== 'unavailable',
      dictating: props.dictation.active(),
    });
  return (
    <>
      <Input.Layout.ActionsLeft>
        {props.addMenu}
        <Show when={isReplyInput(props.input)}>
          <Input.CloseReplyAction />
        </Show>
      </Input.Layout.ActionsLeft>
      <Input.Layout.ActionsRight>
        <MicrophoneAction
          dictation={props.dictation}
          memo={props.voiceMemo}
          showDictation={showDictation()}
          showMemo={props.showVoiceMemo}
        />
        <Show when={sendSlot() === 'yap'} fallback={<Input.SendAction />}>
          <YapButton
            startYap={props.startYap}
            disabled={props.dictation.disabled()}
          />
        </Show>
      </Input.Layout.ActionsRight>
    </>
  );
}
