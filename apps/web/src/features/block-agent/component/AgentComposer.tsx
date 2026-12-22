import { UnifiedModelSelector } from '@app/features/agents-view/model-selector';
import { reportComposerListening } from '@app/features/q-assistant/iq/composer-activity';
import {
  catalogModelLabel,
  modelLabel,
} from '@core/component/AI/constant/model-label';
import { nativeSpeeds, resolveSpeed } from '@core/component/AI/constant/speed';
import {
  preferredSpeed,
  preferredSpeedRevision,
  setPreferredSpeed,
} from '@core/component/AI/signal/speed';
import { MACRO_AGENT_NAME } from '@core/constant/quewdAgent';
/**
 * The block's composer container: reads the session from context and drives
 * the dumb `AgentInput` with derived props. Every in-flight state it shows
 * comes from the fold. The composer also holds the model selector while a
 * combined model-and-effort change waits for runtime confirmation.
 */

import { isQuewdHarness } from '@app/features/agents-view/core/agent-kind';
import { composerRuntimeOf } from '@app/features/agents-view/core/local-agent-kinds';
import { useOptionalChanges } from '@app/features/changes/context/changes-controller';
import { createChatUsage } from '@app/features/usage/chat-usage';
import {
  type InputAttachmentData,
  uploadInputAttachments,
} from '@channel/Input';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import type { ComposerToolsConfig } from '@core/component/LexicalMarkdown/builder/types';
import { toast } from '@core/component/Toast/Toast';
import { registerHotkey } from '@core/hotkey/hotkeys';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { nativeNetworkStatus } from '@core/mobile/native-network-status';
import { fireAndForget } from '@core/util/fireAndForget';
import { catchToResult } from '@core/util/result';
import { uploadFile } from '@core/util/upload';
import { useAgentCapabilitiesQuery } from '@queries/agents/capabilities';
import type { AgentAction } from '@service-agent-harness/generated/schemas';
import { isNoRuntimeAccessError } from '@service-agent-harness/no-runtime-access';
import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from 'solid-js';
import { useAgentSession } from '../context/AgentSessionContext';
import { lastCodeBlock, lastReplyText } from '../core/chat-copy';
import {
  createOfflineOutbox,
  type Delivery,
  wentOffline,
} from '../core/offline-outbox';
import {
  createSessionAttachmentTracker,
  createSessionComposerDraft,
} from '../primitives/session-composer-draft';
import {
  changingConfig,
  changingModel,
  hasPendingStop,
} from '../state/control-message';
import {
  type EffortSelection,
  effortConfigOption,
  selectConfigOption,
} from '../state/session-config';
import { shownSessionModel, shownSessionModels } from '../state/session-model';
import {
  AgentInput,
  type AgentInputProps,
  ComposerNotice,
  type QueuedPromptItem,
  QueuedPrompts,
} from '../ui';
import { PermissionRequest } from './PermissionRequest';
import { promptActionOf } from './prompt-action';
import { ToolApprovalRequest } from './ToolApprovalRequest';

export function AgentComposer(props: {
  /**
   * Whether the composer opens focused. The block adapter decides, from the
   * split layout and j/k navigation — same contract as Chat and Channel.
   */
  autofocus?: boolean;
  input?: Component<AgentInputProps>;
  /** Replaces the default hint, as Q's own thread does. */
  placeholder?: string;
  /** iQ's own thread: iQ picks its model, so the box has no model picker. */
  hideModelPicker?: boolean;
  /** Ref-style: how files dropped elsewhere on the chat pane reach the
   *  composer's attachments; `undefined` again when the input unmounts. */
  registerDropFiles?: (drop: ((files: File[]) => void) | undefined) => void;
}) {
  const Input = props.input ?? AgentInput;
  const {
    session,
    selectModel,
    displayName,
    userId,
    interactions,
    toolApprovals,
    issue,
    loadFailed,
    messages,
    metadata,
    pending,
    queue,
    steer,
    steerFailed,
    turn,
    registerQuoteInsert,
    initialInput,
    sessionId,
    bot,
  } = useAgentSession();
  const persistedDraft = createSessionComposerDraft(
    sessionId,
    () => initialInput
  );
  const changes = useOptionalChanges();
  // The built-in assistant is "iQ" in the product; other bots keep their name.
  const assistantName = () => {
    const name = bot()?.name;
    return !name || ['q', 'q.', 'iq', 'quewd'].includes(name.toLowerCase())
      ? MACRO_AGENT_NAME
      : name;
  };
  const readOnly = () => session()?.canEdit === false;

  // The fold speculates the action the moment it is issued, so success is
  // observed there; only a refusal needs saying here.
  const act = async (action: AgentAction, failure: string) => {
    if (readOnly()) return;
    try {
      const result = await issue(action);
      // A stopped agent says why in the transcript instead.
      if (result?.isErr() && !result.error.some(isNoRuntimeAccessError))
        toast.failure(failure);
    } catch {
      toast.failure(failure);
    }
  };

  // Messages written while the cloud can't be reached wait on this device
  // and go out in order when it is back, so a conversation (iQ above all)
  // carries on through an outage.
  const offline = () =>
    nativeNetworkStatus() === 'offline' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
  const outbox = createMemo(() => {
    const id = sessionId();
    return id ? createOfflineOutbox(localStorage, id) : undefined;
  });
  const deliver = async (prompt: string): Promise<Delivery> => {
    let issued: Awaited<ReturnType<typeof issue>>;
    try {
      issued = await issue(promptActionOf(prompt, []));
    } catch {
      return 'unreachable';
    }
    if (!issued) return 'unreachable';
    if (issued.isOk()) return 'sent';
    if (wentOffline(issued.error)) return 'unreachable';
    if (!issued.error.some(isNoRuntimeAccessError))
      toast.failure('The message couldn’t be sent');
    return 'refused';
  };
  const flushOutbox = () => {
    const box = outbox();
    if (!box || offline() || readOnly() || box.held().length === 0) return;
    fireAndForget(box.flush(deliver), 'agent-composer.outbox');
  };
  createEffect(flushOutbox);
  // Back online but the cloud still down: try again now and then.
  const outboxRetry = setInterval(flushOutbox, 30_000);
  // The browser says the connection is back: send now, not at the next tick.
  window.addEventListener('online', flushOutbox);
  onCleanup(() => {
    clearInterval(outboxRetry);
    window.removeEventListener('online', flushOutbox);
  });

  const [configuring, setConfiguring] = createSignal(false);
  const chooseModel = async (model: string, selection?: EffortSelection) => {
    if (readOnly() || configuring()) return false;
    const resetSpeed = !selection && isQuewdHarness(session()?.harness);
    const speedRevision = preferredSpeedRevision();
    setConfiguring(true);
    try {
      await selectModel(model, selection);
      if (resetSpeed && speedRevision === preferredSpeedRevision())
        setPreferredSpeed('standard');
      return true;
    } catch (error) {
      toast.failure(
        error instanceof Error
          ? error.message
          : 'The model settings couldn’t be changed'
      );
      return false;
    } finally {
      setConfiguring(false);
    }
  };

  const effort = () => effortConfigOption(metadata()?.configOptions ?? []);
  // Session currentValue changes after confirmation; discovery retains the model default.
  const defaultCapabilities = useAgentCapabilitiesQuery(() => {
    const source = session()?.harness;
    const harness = isQuewdHarness(source) ? 'in-memory' : source;
    const model = metadata()?.model;
    if (
      !model ||
      !effort() ||
      (harness !== 'in-memory' && harness !== 'cursor')
    )
      return;
    return { harness, model };
  });
  const defaultEffortValue = () =>
    effortConfigOption(
      defaultCapabilities.isSuccess
        ? defaultCapabilities.data.configOptions
        : []
    )?.currentValue;
  /** Quewd's tier option, when the current model offers more than standard.
   * Other harnesses' speed values are theirs to interpret, so they are left alone. */
  const speedOption = () => {
    if (!isQuewdHarness(session()?.harness)) return;
    const option = selectConfigOption(
      metadata()?.configOptions ?? [],
      'speed',
      'speed'
    );
    const offered = nativeSpeeds(
      option?.options.map((choice) => choice.value) ?? []
    );
    return option && offered ? { id: option.id, option, offered } : undefined;
  };
  const speed = () => {
    const tiers = speedOption();
    return tiers ? resolveSpeed(preferredSpeed(), tiers.offered) : undefined;
  };
  const changingEffort = () => {
    const option = effort();
    return option ? changingConfig(messages(), option.id) : undefined;
  };

  const sessionModel = (): string | undefined => {
    const model = metadata()?.model ?? undefined;
    return model && shownSessionModel(model, session()?.harness);
  };

  // Quewd's own agent has every Quewd tool; Claude Code only the web tools of
  // its own; another agent, or one still loading, none.
  const composerTools: ComposerToolsConfig = {
    runtime: () => {
      const current = session();
      return current
        ? composerRuntimeOf({
            id: current.botId,
            botId: current.botId,
            name: bot()?.name,
            harness: current.harness,
          })
        : 'other';
    },
  };

  const runtimeModels = createMemo(() =>
    shownSessionModels(metadata()?.supportedModels ?? [], session()?.harness)
  );

  const catalog = createMemo(() =>
    runtimeModels().map((option) => ({
      id: option.id,
      label: modelLabel(option.id, option.name, option.description),
      group: option.group ?? undefined,
    }))
  );

  // A turn is open in some form: the send button becomes a stop square and
  // prompts sent now wait in the server queue behind it. A stop the fold has
  // speculated already reads as done - the button goes back to send with the
  // rest of the transcript, and the log confirms the end of the turn later.
  const busy = () => {
    const state = turn();
    return (
      state === 'starting' ||
      state === 'running' ||
      state === 'blocked' ||
      resuming()
    );
  };
  // The runtime is gone and the user has asked it for something anyway, so
  // the service is bringing its sandbox back before it can deliver. There is
  // no signal for this on the wire; it is the one honest inference from a
  // disconnected runtime and a pending action of ours. The wake is a turn in
  // all but name, so it can be stopped - and a pending stop ends it here as
  // it does everywhere else, before the log says so.
  const resuming = () =>
    turn() === 'disconnected' &&
    messages().some((message) => message.pending) &&
    !hasPendingStop(messages());
  // Usage is read again when each reply ends.
  const usage = createChatUsage({ busy });

  const pendingPermissions = () =>
    interactions.pending().filter((request) => request.kind === 'permission');
  const pendingElicitation = () =>
    interactions.pending().some((request) => request.kind === 'elicitation');
  // Files dropped, pasted, or picked into the composer. Every one goes to
  // the static file service - documents too, not only media - because the
  // agent can only reach a file by a URL it can fetch. The chips and the
  // upload flow are the channel composer's.
  const attachmentTracker = createSessionAttachmentTracker(sessionId);
  const attachFiles = (files: File[]) => {
    if (readOnly()) return;
    fireAndForget(
      uploadInputAttachments({
        files,
        tracker: attachmentTracker,
        uploadFile: (file) =>
          uploadFile(file, 'static', { hideProgressIndicator: true }),
      }),
      'agent-composer'
    );
  };
  // Attachments ride the prompt action itself, so they take the same path as
  // the text: issued once, speculated by the fold, and queued server-side
  // behind a running turn with the files still on them.
  const send = async (markdown: string, attachments: InputAttachmentData[]) => {
    if (readOnly() || configuring()) return;
    const meta = metadata();
    const tiers = speedOption();
    const tier = speed();
    if (meta?.model && tiers && tier && tiers.option.currentValue !== tier) {
      setConfiguring(true);
      try {
        await selectModel(meta.model, { configId: tiers.id, value: tier });
      } catch {
        persistedDraft.setDraft(markdown);
        toast.failure('The speed setting couldn’t be applied. Try again.');
        return;
      } finally {
        setConfiguring(false);
      }
    }
    if (readOnly()) {
      persistedDraft.setDraft(markdown);
      return;
    }
    // Queued review notes ride this send: taking them here marks them sent
    // before the prompt is issued, so a second Enter cannot post them again
    // as their own queued prompt (which would then stop-and-flush).
    const notes = changes?.consumeSendableNotes() ?? '';
    const prompt = [markdown, notes]
      .filter((part) => part.length > 0)
      .join('\n\n');
    const box = outbox();
    if (box && attachments.length === 0) {
      // Text alone can wait for the connection; files need it to upload.
      if (offline() || box.held().length > 0) {
        box.hold(prompt);
        flushOutbox();
        return;
      }
      fireAndForget(
        deliver(prompt).then((outcome) => {
          if (outcome === 'unreachable') box.hold(prompt);
        }),
        'agent-composer'
      );
      return;
    }
    fireAndForget(
      act(promptActionOf(prompt, attachments), 'The message couldn’t be sent'),
      'agent-composer'
    );
    attachmentTracker.clearAttachments();
  };

  // Focus plumbing between the input and the queue list above it: Up at the
  // start of the input lands on the bottom (next-to-dispatch) queue row, and
  // Down past that row comes back. Plain variables, read only at call time.
  let focusQueueBottom: (() => void) | undefined;
  let focusInput: (() => void) | undefined;
  const restoreInputFocus = (event: Event) => {
    if (!isTouchDevice()) return;
    event.preventDefault();
    focusInput?.();
  };

  // The server queue's entries, shaped for display: prompt text as-is, and
  // attribution only when somebody other than the current user queued it —
  // one's own waiting prompts need no byline.
  const queuedItems = (): QueuedPromptItem[] =>
    queue.entries().map((entry) => {
      const actor = entry.actorUserId ?? undefined;
      return {
        actionId: entry.actionId,
        kind: entry.kind,
        prompt: entry.prompt ?? undefined,
        attachments: entry.attachments,
        queuedBy: actor && actor !== userId() ? displayName(actor) : undefined,
        sendFailed: steerFailed().has(entry.actionId),
      };
    });

  // Each queued row offers Steer while a turn is in flight (or winding down).
  const canSteer = () => (busy() || turn() === 'stopping') && !readOnly();
  // Enter on an empty composer presses the top row's Steer. The list renders
  // newest-first, so the top row is the last entry in dispatch order: the
  // message the user just queued.
  const steerTopRow = () => {
    const top = queuedItems().at(-1);
    return canSteer() && top ? () => steer(top.actionId) : undefined;
  };

  // Chat shortcuts, as in ChatGPT and Claude: Esc stops a running reply
  // (only with nothing typed, so Esc keeps its other jobs while writing),
  // Cmd+Shift+C copies the last reply, Cmd+Shift+; its last code block.
  const draftEmpty = () => (persistedDraft.draft() ?? '').trim().length === 0;
  const stop = () =>
    fireAndForget(
      act({ type: 'stop' }, 'The agent couldn’t be stopped'),
      'agent-composer'
    );
  const copyToClipboard = async (text: string, done: string) => {
    const copied = await catchToResult(() =>
      navigator.clipboard.writeText(text)
    );
    if (copied.isErr()) toast.failure('Could not copy');
    else toast.success(done);
  };
  const splitPanel = useSplitPanel();
  const hotkeyScope = splitPanel?.splitHotkeyScope;
  if (hotkeyScope) {
    registerHotkey({
      hotkey: 'escape',
      scopeId: hotkeyScope,
      description: 'Stop reply',
      runWithInputFocused: true,
      condition: () => busy() && draftEmpty() && !readOnly(),
      keyDownHandler: () => {
        if (!busy() || !draftEmpty() || readOnly()) return false;
        stop();
        return true;
      },
    });
    registerHotkey({
      hotkey: 'shift+cmd+c',
      scopeId: hotkeyScope,
      description: 'Copy last reply',
      runWithInputFocused: true,
      keyDownHandler: () => {
        const text = lastReplyText(messages());
        if (!text) return false;
        fireAndForget(copyToClipboard(text, 'Reply copied'), 'agent-composer');
        return true;
      },
    });
    registerHotkey({
      hotkey: 'shift+cmd+;',
      scopeId: hotkeyScope,
      description: 'Copy last code block',
      runWithInputFocused: true,
      keyDownHandler: () => {
        const code = lastCodeBlock(lastReplyText(messages()) ?? '');
        if (code === undefined) return false;
        fireAndForget(copyToClipboard(code, 'Code copied'), 'agent-composer');
        return true;
      },
    });
  }

  return (
    <>
      <Show when={(outbox()?.held().length ?? 0) > 0}>
        <div class="pb-1.5" data-agent-offline-outbox>
          <div class="mb-1 px-1 text-xs text-ink-muted">
            {outbox()?.held().length} waiting to send when Quewd is reachable
          </div>
          <For each={outbox()?.held() ?? []}>
            {(message) => (
              <div class="flex items-start gap-2 rounded px-1 py-0.5 text-sm text-ink-muted">
                <span class="min-w-0 flex-1 truncate">{message.prompt}</span>
                <button
                  type="button"
                  class="shrink-0 text-xs hover:text-ink"
                  onClick={() => outbox()?.remove(message.id)}
                >
                  Remove
                </button>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show when={queuedItems().length > 0}>
        <div class="pb-1.5">
          <div class="mb-1 px-1 text-xs text-ink-muted">
            {queuedItems().length} queued
          </div>
          <div class="max-h-[25dvh] overflow-y-auto overscroll-contain">
            <QueuedPrompts
              items={queuedItems()}
              disabled={readOnly()}
              onEdit={(actionId, prompt) =>
                readOnly() ? undefined : queue.edit(actionId, prompt)
              }
              onRemove={(actionId) => {
                if (!readOnly())
                  fireAndForget(queue.remove(actionId), 'agent-composer');
              }}
              onSteer={canSteer() ? (actionId) => steer(actionId) : undefined}
              onNavigateBelow={() => focusInput?.()}
              registerFocusFromBelow={(focus) => {
                focusQueueBottom = focus;
              }}
            />
          </div>
        </div>
      </Show>
      {usage.notice()}
      <Show when={resuming()}>
        <ComposerNotice text="Waking the agent's sandbox…" active />
      </Show>
      <Show when={pendingElicitation()}>
        <ComposerNotice
          text={
            interactions.canAnswer()
              ? 'The agent is waiting for your answer above; Skip lets it continue without one. Messages sent now are queued.'
              : 'The agent is waiting for an editor to answer above. Messages sent now are queued.'
          }
        />
      </Show>
      <For each={pendingPermissions()}>
        {(permission) => (
          <div class="mb-2 min-w-0">
            <PermissionRequest request={permission} />
          </div>
        )}
      </For>
      <For each={toolApprovals.pending()}>
        {(approval) => (
          <div class="mb-2 min-w-0">
            <ToolApprovalRequest request={approval} />
          </div>
        )}
      </For>
      <Input
        tools={composerTools}
        initialInput={initialInput}
        draft={persistedDraft.draft()}
        onDraftChange={persistedDraft.setDraft}
        placeholder={
          readOnly()
            ? 'You have view-only access to this agent session'
            : (props.placeholder ?? `Reply to ${assistantName()}…`)
        }
        readOnly={readOnly()}
        autofocus={props.autofocus}
        busy={busy()}
        // Prompts go straight to the service, so sending needs a session to
        // post to — a block whose create is still on the wire can be typed
        // into, but not sent from, until the id lands.
        disabled={loadFailed() || pending() || readOnly() || configuring()}
        commands={() => metadata()?.availableCommands ?? []}
        onSend={(markdown, attachments) =>
          fireAndForget(send(markdown, attachments), 'agent-composer')
        }
        onEnterEmpty={steerTopRow()}
        onStop={stop}
        modelName={catalogModelLabel(sessionModel(), runtimeModels())}
        supportsImages={
          runtimeModels().find((model) => model.id === sessionModel())
            ?.supportsImages
        }
        attachments={attachmentTracker.attachments()}
        onAttachFiles={attachFiles}
        onRemoveAttachment={(attachment) =>
          attachmentTracker.removeAttachment(attachment.id)
        }
        // Installed only while a queue row exists to land on: an installed
        // handler claims the keys (Up, and the shared plugin's other
        // leave-at-start keys), which must keep their defaults when there is
        // nowhere to go.
        onNavigateUp={
          queuedItems().length > 0 ? () => focusQueueBottom?.() : undefined
        }
        registerFocus={(focus) => {
          focusInput = focus;
        }}
        registerQuoteInsert={registerQuoteInsert}
        registerDropFiles={props.registerDropFiles}
        // iQ listens while the mic is open in its thread.
        onListeningChange={(listening) =>
          reportComposerListening(sessionId(), listening)
        }
        modelControl={
          <div class="flex min-w-0 items-center gap-1">
            {/* On desktop the side panel's footer shows usage. */}
            <Show when={isTouchDevice()}>{usage.meter()}</Show>
            <Show when={!props.hideModelPicker}>
              <div class="min-w-0">
                <UnifiedModelSelector
                  state={{
                    model:
                      changingModel(messages(), metadata()?.model ?? null) ??
                      sessionModel(),
                    models: catalog(),
                    suggestedModels: catalog(),
                    effort: effort(),
                    effortValue: changingEffort(),
                    defaultEffortValue: defaultEffortValue(),
                    effortDisabled:
                      changingModel(messages(), metadata()?.model ?? null) !==
                      undefined,
                    speeds: speedOption()?.option.options.map(
                      (option) => option.value
                    ),
                    speedValue: speed(),
                    disabled:
                      loadFailed() ||
                      readOnly() ||
                      pending() ||
                      configuring() ||
                      changingEffort() !== undefined,
                    onModel: chooseModel,
                    onEffort: (choice) => {
                      if (
                        changingModel(messages(), metadata()?.model ?? null) !==
                        undefined
                      )
                        return;
                      const model = sessionModel();
                      if (model) return chooseModel(model, choice);
                    },
                    onSpeed: setPreferredSpeed,
                    onCloseAutoFocus: restoreInputFocus,
                  }}
                />
              </div>
            </Show>
          </div>
        }
      />
    </>
  );
}
