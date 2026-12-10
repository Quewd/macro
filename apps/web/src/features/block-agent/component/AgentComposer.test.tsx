import { Model } from '@core/component/AI/constant/model';
import {
  preferredSpeed,
  setPreferredSpeed,
} from '@core/component/AI/signal/speed';
import type { TurnState } from '@service-agent-fold/generated/types';
import type { DiscoverAgentCapabilitiesRequest } from '@service-agent-harness/generated/schemas';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, mergeProps } from 'solid-js';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import type { UnifiedModelSelectorState } from '../../agents-view/components/unified-model-selector/root';
import type { SelectSessionConfigOption } from '../state/session-config';
import type { AgentInputProps } from '../ui/AgentInput';
import type { QueuedPromptsProps } from '../ui/QueuedPrompts';
import { AgentComposer } from './AgentComposer';

const speedOption = (values: string[]) => ({
  id: 'speed',
  name: 'Priority tier',
  category: null,
  description: null,
  type: 'select',
  currentValue: values[0],
  options: values.map((value) => ({
    value,
    name: value,
    group: null,
    description: null,
  })),
});

const mocks = vi.hoisted(() => ({
  session: (): { canEdit?: boolean; harness?: string } => ({ canEdit: false }),
  turn: () => 'idle' as TurnState,
  issue: vi.fn(),
  selectModel: vi.fn(),
  steer: vi.fn(),
  editQueued: vi.fn(),
  removeQueued: vi.fn(),
  steerQueued: vi.fn(),
  upload: vi.fn(),
  consumeNotes: vi.fn(),
  metadata: () =>
    undefined as { model: string; configOptions: unknown[] } | undefined,
  input: undefined as AgentInputProps | undefined,
  model: undefined as UnifiedModelSelectorState | undefined,
  realSelector: false,
  capabilityTarget: undefined as
    | (() => DiscoverAgentCapabilitiesRequest | undefined)
    | undefined,
  capabilities: () => ({ configOptions: [] as SelectSessionConfigOption[] }),
  queued: undefined as QueuedPromptsProps | undefined,
  bot: (): { name: string } | undefined => undefined,
  messages: (): unknown[] => [],
  hotkeys: [] as {
    hotkey: string;
    condition?: () => boolean;
    keyDownHandler?: (event?: KeyboardEvent) => boolean;
  }[],
  queueEntries: (): { actionId: string; kind: string; prompt?: string }[] => [
    { actionId: 'queued-1', kind: 'prompt', prompt: 'Queued request' },
  ],
}));

vi.mock('@app/features/changes/context/changes-controller', () => ({
  useOptionalChanges: () => ({ consumeSendableNotes: mocks.consumeNotes }),
}));
vi.mock('@channel/Input', () => ({
  createInputAttachmentTracker: () => ({
    attachments: () => [],
    clearAttachments: vi.fn(),
    removeAttachment: vi.fn(),
  }),
  uploadInputAttachments: mocks.upload,
}));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: vi.fn(), success: vi.fn() },
}));
vi.mock('@core/hotkey/hotkeys', () => ({
  registerHotkey: (registration: (typeof mocks.hotkeys)[number]) => {
    mocks.hotkeys.push(registration);
    return { dispose: () => {} };
  },
}));
vi.mock('@components/app/split-layout/layoutUtils', () => ({
  useSplitPanel: () => ({ splitHotkeyScope: 'split-scope' }),
}));
vi.mock('@core/util/upload', () => ({ uploadFile: vi.fn() }));
vi.mock('@queries/agents/capabilities', () => ({
  useAgentCapabilitiesQuery: (
    target: () => DiscoverAgentCapabilitiesRequest | undefined
  ) => {
    mocks.capabilityTarget = target;
    return {
      get isSuccess() {
        return target() !== undefined;
      },
      get data() {
        return mocks.capabilities();
      },
    };
  },
}));
vi.mock('../context/AgentSessionContext', () => ({
  useAgentSession: () => ({
    session: () => mocks.session(),
    displayName: (id: string) => id,
    userId: () => 'viewer',
    interactions: { pending: () => [], canAnswer: () => false },
    toolApprovals: { pending: () => [] },
    issue: mocks.issue,
    selectModel: mocks.selectModel,
    loadFailed: () => false,
    messages: () => mocks.messages(),
    bot: () => mocks.bot(),
    metadata: () => mocks.metadata(),
    pending: () => false,
    initialInput: 'Document context',
    queue: {
      entries: () => mocks.queueEntries(),
      edit: mocks.editQueued,
      remove: mocks.removeQueued,
      steer: mocks.steerQueued,
    },
    steer: mocks.steer,
    steerFailed: () => new Set(),
    turn: () => mocks.turn(),
    sessionId: () => 'session-1',
    registerQuoteInsert: vi.fn(),
  }),
}));
vi.mock('../ui', () => ({
  AgentInput: (props: AgentInputProps) => {
    mocks.input = props;
    return <div>{props.modelControl}</div>;
  },
  QueuedPrompts: (props: QueuedPromptsProps) => {
    mocks.queued = props;
    return null;
  },
  ComposerNotice: () => null,
}));
vi.mock('@app/features/agents-view/model-selector', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@app/features/agents-view/model-selector')
    >();
  return {
    UnifiedModelSelector: (props: { state: UnifiedModelSelectorState }) => {
      mocks.model = mergeProps(() => props.state);
      return mocks.realSelector ? (
        <actual.UnifiedModelSelector {...props} />
      ) : null;
    },
  };
});
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'viewer' }));
vi.mock('./PermissionRequest', () => ({ PermissionRequest: () => null }));
// AI usage reads the billing summary; it has its own browser coverage.
vi.mock('@app/features/usage/chat-usage', () => ({
  createChatUsage: () => ({ meter: () => null, notice: () => null }),
}));

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  mocks.turn = () => 'idle';
  mocks.metadata = () => undefined;
  mocks.realSelector = false;
  mocks.capabilityTarget = undefined;
  mocks.capabilities = () => ({ configOptions: [] });
  mocks.session = () => ({ canEdit: false });
  mocks.bot = () => undefined;
  mocks.messages = () => [];
  mocks.hotkeys = [];
  mocks.queueEntries = () => [
    { actionId: 'queued-1', kind: 'prompt', prompt: 'Queued request' },
  ];
  mocks.issue.mockResolvedValue({ isErr: () => false });
  setPreferredSpeed('priority');
});
afterEach(cleanup);

it('passes opening context to the composer without issuing it', () => {
  render(() => <AgentComposer />);
  expect(mocks.input?.initialInput).toBe('Document context');
  expect(mocks.issue).not.toHaveBeenCalled();
});

it('opens Auto directly from the session composer', async () => {
  mocks.realSelector = true;
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  mocks.metadata = () => ({ model: 'auto', configOptions: [] });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  render(() => <AgentComposer />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Choose an agent or model' })
  );
  expect(
    await screen.findByRole('textbox', { name: 'Search agents and models' })
  ).toBeTruthy();
  expect(mocks.model?.model).toBe('auto');
});

it('keeps the advertised default separate from confirmed session effort and scopes it to the model', () => {
  const effort: SelectSessionConfigOption = {
    id: 'opaque-effort',
    name: 'Thinking',
    description: null,
    category: 'thought_level',
    type: 'select',
    currentValue: 'high',
    options: [
      { value: 'low', name: 'Low', description: null, group: null },
      { value: 'high', name: 'High', description: null, group: null },
    ],
  };
  const [model, setModel] = createSignal('gpt-6.1-sol');
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  mocks.metadata = () => ({ model: model(), configOptions: [effort] });
  mocks.capabilities = () => ({
    configOptions: [{ ...effort, currentValue: 'low' }],
  });
  render(() => <AgentComposer />);
  expect(mocks.model?.effort?.currentValue).toBe('high');
  expect(mocks.model?.defaultEffortValue).toBe('low');
  expect(mocks.capabilityTarget?.()).toEqual({
    harness: 'in-memory',
    model: 'gpt-6.1-sol',
  });
  setModel('gpt-6-astra');
  expect(mocks.capabilityTarget?.()?.model).toBe('gpt-6-astra');
  mocks.session = () => ({ canEdit: true, harness: 'macrod' });
  expect(mocks.capabilityTarget?.()).toBeUndefined();
});
describe('view-only session controls', () => {
  it('disables and guards prompt, model, stop, queue, and attachment actions', async () => {
    render(() => <AgentComposer />);

    expect(mocks.input?.disabled).toBe(true);
    expect(mocks.input?.readOnly).toBe(true);
    expect(mocks.input?.placeholder).toBe(
      'You have view-only access to this agent session'
    );
    expect(mocks.model?.disabled).toBe(true);
    expect(mocks.queued?.disabled).toBe(true);

    mocks.input?.onSend('A new prompt', []);
    mocks.input?.onStop?.();
    mocks.input?.onAttachFiles?.([new File(['text'], 'note.txt')]);
    await mocks.model?.onModel('new-model');
    // Read-only: the edit is not sent, so nothing is there to await.
    expect(mocks.queued?.onEdit('queued-1', 'Edited prompt')).toBeUndefined();
    mocks.queued?.onRemove('queued-1');

    expect(mocks.issue).not.toHaveBeenCalled();
    expect(mocks.selectModel).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.consumeNotes).not.toHaveBeenCalled();
    mocks.queued?.onSteer?.('queued-1');
    expect(mocks.editQueued).not.toHaveBeenCalled();
    expect(mocks.removeQueued).not.toHaveBeenCalled();
    expect(mocks.steer).not.toHaveBeenCalled();
    expect(mocks.queued?.onSteer).toBeUndefined();
  });

  it('steers one queued message while a turn is in flight', () => {
    mocks.session = () => ({ canEdit: true });
    mocks.turn = () => 'running';
    render(() => <AgentComposer />);

    expect(mocks.queued?.onSteer).toEqual(expect.any(Function));
    mocks.queued?.onSteer?.('queued-1');
    expect(mocks.steer).toHaveBeenCalledWith('queued-1');
  });

  it('reacts to a permission downgrade without remounting', () => {
    const [canEdit, setCanEdit] = createSignal(true);
    mocks.session = () => ({ canEdit: canEdit() });
    render(() => <AgentComposer />);
    expect(mocks.input?.disabled).toBe(false);
    expect(mocks.model?.disabled).toBe(false);

    setCanEdit(false);

    expect(mocks.input?.readOnly).toBe(true);
    expect(mocks.model?.disabled).toBe(true);
    expect(mocks.queued?.disabled).toBe(true);
    mocks.input?.onSend('Cannot send now', []);
    expect(mocks.issue).not.toHaveBeenCalled();
    expect(mocks.selectModel).not.toHaveBeenCalled();
  });

  it.each([true, undefined])(
    'preserves editable drafts before a read-only result (%s)',
    (canEdit) => {
      mocks.session = () => ({ canEdit });
      render(() => <AgentComposer />);

      expect(mocks.input?.disabled).toBe(false);
      expect(mocks.input?.readOnly).toBe(false);
      expect(mocks.queued?.disabled).toBe(false);
      mocks.input?.onSend('A permitted prompt', []);
      expect(mocks.issue).toHaveBeenCalledWith({
        type: 'prompt',
        prompt: 'A permitted prompt',
      });
    }
  );
});

describe('Enter on an empty composer', () => {
  it('steers the top rendered queued row once: the newest, not the next to send', () => {
    mocks.session = () => ({ canEdit: true });
    mocks.turn = () => 'running';
    mocks.queueEntries = () => [
      { actionId: 'oldest', kind: 'prompt', prompt: 'Next to send' },
      { actionId: 'newest', kind: 'prompt', prompt: 'Just queued' },
    ];
    render(() => <AgentComposer />);

    mocks.input?.onEnterEmpty?.();
    expect(mocks.steer).toHaveBeenCalledOnce();
    expect(mocks.steer).toHaveBeenCalledWith('newest');
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it('steers a queued compact at the top like its Steer button', () => {
    mocks.session = () => ({ canEdit: true });
    mocks.turn = () => 'stopping';
    mocks.queueEntries = () => [
      { actionId: 'prompt-1', kind: 'prompt', prompt: 'Queued request' },
      { actionId: 'compact-1', kind: 'compact' },
    ];
    render(() => <AgentComposer />);

    mocks.input?.onEnterEmpty?.();
    expect(mocks.steer).toHaveBeenCalledWith('compact-1');
  });

  it('does nothing without a queue, a turn to steer, or edit access', () => {
    mocks.session = () => ({ canEdit: true });
    mocks.turn = () => 'running';
    mocks.queueEntries = () => [];
    const { unmount } = render(() => <AgentComposer />);
    expect(mocks.input?.onEnterEmpty).toBeUndefined();
    unmount();

    mocks.queueEntries = () => [
      { actionId: 'queued-1', kind: 'prompt', prompt: 'Queued request' },
    ];
    mocks.turn = () => 'idle';
    const idle = render(() => <AgentComposer />);
    expect(mocks.input?.onEnterEmpty).toBeUndefined();
    idle.unmount();

    mocks.turn = () => 'running';
    mocks.session = () => ({ canEdit: false });
    render(() => <AgentComposer />);
    expect(mocks.input?.onEnterEmpty).toBeUndefined();
    expect(mocks.steer).not.toHaveBeenCalled();
  });
});

it('keeps steering queued messages while the turn transitions', () => {
  const [turn, setTurn] = createSignal<TurnState>('running');
  mocks.turn = turn;
  mocks.session = () => ({ canEdit: true });
  render(() => <AgentComposer />);
  expect(mocks.queued?.onSteer).toEqual(expect.any(Function));
  for (const next of ['stopping', 'starting'] as const) {
    setTurn(next);
    expect(mocks.queued?.onSteer).toEqual(expect.any(Function));
  }
});

it('resets speed only after a confirmed in-memory model pick', async () => {
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  mocks.selectModel.mockResolvedValue(undefined);
  render(() => <AgentComposer />);
  expect(await mocks.model?.onModel('new-model')).toBe(true);
  expect(preferredSpeed()).toBe('standard');
  setPreferredSpeed('priority');
  mocks.session = () => ({ canEdit: true, harness: 'cursor' });
  expect(await mocks.model?.onModel('cursor-model')).toBe(true);
  expect(preferredSpeed()).toBe('priority');
});

it('preserves later speed picks across an asynchronous model change', async () => {
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  let finish!: () => void;
  mocks.selectModel.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  render(() => <AgentComposer />);
  const change = mocks.model?.onModel('new-model');
  expect(preferredSpeed()).toBe('priority');
  setPreferredSpeed('ultrafast');
  setPreferredSpeed('priority');
  finish();
  expect(await change).toBe(true);
  expect(preferredSpeed()).toBe('priority');
});

it('does not reset speed after a rejected model pick', async () => {
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  mocks.selectModel.mockRejectedValue(new Error('Unavailable'));
  render(() => <AgentComposer />);
  expect(await mocks.model?.onModel('new-model')).toBe(false);
  expect(preferredSpeed()).toBe('priority');
});

it('retains an unsent draft when speed configuration is rejected', async () => {
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  mocks.metadata = () => ({
    model: 'openai/gpt-6-astra',
    configOptions: [speedOption(['standard', 'priority', 'ultrafast'])],
  });
  mocks.selectModel.mockRejectedValue(new Error('Unavailable'));
  render(() => <AgentComposer />);
  mocks.input?.onDraftChange?.('Keep this draft');
  mocks.input?.onDraftChange?.('');
  mocks.input?.onSend('Keep this draft', []);
  await vi.waitFor(() => expect(mocks.input?.draft).toBe('Keep this draft'));
  expect(mocks.issue).not.toHaveBeenCalled();
  expect(mocks.consumeNotes).not.toHaveBeenCalled();
});

it('skips the tier round trip when the session already runs the preferred tier', () => {
  mocks.session = () => ({ canEdit: true, harness: 'in-memory' });
  setPreferredSpeed('standard');
  mocks.metadata = () => ({
    model: 'openai/gpt-6-astra',
    configOptions: [speedOption(['standard', 'priority'])],
  });
  render(() => <AgentComposer />);
  mocks.input?.onSend('Standard is current', []);
  expect(mocks.selectModel).not.toHaveBeenCalled();
});

it.each([
  ['macrod', ['standard', 'priority', 'fast']],
  ['in-memory', ['default', 'turbo']],
])('leaves %s speed values %j alone', (harness, values) => {
  mocks.session = () => ({ canEdit: true, harness });
  mocks.metadata = () => ({
    model: 'external/model',
    configOptions: [speedOption(values)],
  });
  render(() => <AgentComposer />);
  mocks.input?.onSend('Use external settings', []);
  expect(mocks.selectModel).not.toHaveBeenCalled();
  expect(mocks.issue).toHaveBeenCalledWith({
    type: 'prompt',
    prompt: 'Use external settings',
  });
});

it('retains the draft if editing access is revoked while applying speed', async () => {
  const [canEdit, setCanEdit] = createSignal(true);
  mocks.session = () => ({ canEdit: canEdit(), harness: 'in-memory' });
  mocks.metadata = () => ({
    model: 'openai/gpt-6-astra',
    configOptions: [speedOption(['standard', 'priority', 'ultrafast'])],
  });
  let finish!: () => void;
  mocks.selectModel.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  render(() => <AgentComposer />);
  mocks.input?.onSend('Keep after permission change', []);
  expect(mocks.selectModel).toHaveBeenCalledWith('openai/gpt-6-astra', {
    configId: 'speed',
    value: 'priority',
  });
  setCanEdit(false);
  finish();
  await vi.waitFor(() =>
    expect(mocks.input?.draft).toBe('Keep after permission change')
  );
  expect(mocks.issue).not.toHaveBeenCalled();
  expect(mocks.consumeNotes).not.toHaveBeenCalled();
});

it('allows another prompt after a failed turn', () => {
  mocks.session = () => ({ canEdit: true });
  mocks.turn = () => 'failed';
  render(() => <AgentComposer />);

  expect(mocks.input?.busy).toBe(false);
  mocks.input?.onSend('Try again', []);
  expect(mocks.issue).toHaveBeenCalledWith({
    type: 'prompt',
    prompt: 'Try again',
  });
});

it.each([
  ['in-memory', Model.gpt62Sol],
  ['macrod', 'openai/gpt-5.6'],
])(
  "shows a %s session's last model %s until its next turn",
  (harness, shown) => {
    mocks.session = () => ({ canEdit: true, harness });
    mocks.metadata = () => ({ model: 'openai/gpt-5.6', configOptions: [] });
    render(() => <AgentComposer />);
    expect(mocks.model?.model).toBe(shown);
    expect(mocks.selectModel).not.toHaveBeenCalled();
  }
);

const hotkey = (key: string) => {
  const found = mocks.hotkeys.find((entry) => entry.hotkey === key);
  if (!found) throw new Error(`no ${key} hotkey`);
  return found;
};
const reply = (text: string) => ({
  key: '2:agent',
  turn: 2,
  author: { kind: 'agent' },
  parts: [{ kind: 'text', text }],
});

describe('chat placeholder', () => {
  it('names the session bot, falling back to quewd', () => {
    mocks.session = () => ({ canEdit: true });
    render(() => <AgentComposer />);
    expect(mocks.input?.placeholder).toBe('Reply to quewd…');
    cleanup();
    mocks.bot = () => ({ name: 'Scout' });
    render(() => <AgentComposer />);
    expect(mocks.input?.placeholder).toBe('Reply to Scout…');
    cleanup();
    mocks.bot = () => ({ name: 'Quewd' });
    render(() => <AgentComposer />);
    expect(mocks.input?.placeholder).toBe('Reply to quewd…');
  });
});

describe('chat shortcuts', () => {
  it('Escape stops a running turn when the draft is empty', () => {
    mocks.session = () => ({ canEdit: true });
    mocks.turn = () => 'running';
    render(() => <AgentComposer />);
    mocks.input?.onDraftChange?.('');
    const escapeKey = hotkey('escape');
    expect(escapeKey.condition?.()).toBe(true);
    expect(escapeKey.keyDownHandler?.()).toBe(true);
    expect(mocks.issue).toHaveBeenCalledWith({ type: 'stop' });
  });

  it('Escape leaves the turn running while a draft is typed', () => {
    mocks.session = () => ({ canEdit: true });
    mocks.turn = () => 'running';
    render(() => <AgentComposer />);
    mocks.input?.onDraftChange?.('half a thought');
    const escapeKey = hotkey('escape');
    expect(escapeKey.condition?.()).toBe(false);
    expect(escapeKey.keyDownHandler?.()).toBe(false);
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it('Escape does nothing when no turn is running', () => {
    mocks.session = () => ({ canEdit: true });
    render(() => <AgentComposer />);
    mocks.input?.onDraftChange?.('');
    expect(hotkey('escape').keyDownHandler?.()).toBe(false);
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it('Cmd+Shift+C copies the last reply and Cmd+Shift+; its last code block', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    mocks.session = () => ({ canEdit: true });
    mocks.messages = () => [
      {
        key: '1:user',
        turn: 1,
        author: { kind: 'user' },
        parts: [{ kind: 'text', text: 'hi' }],
      },
      reply(
        'Try this:\n```ts\nconst a = 1;\n```\nor\n```sh\nbun run test\n```'
      ),
    ];
    render(() => <AgentComposer />);
    expect(hotkey('shift+cmd+c').keyDownHandler?.()).toBe(true);
    expect(hotkey('shift+cmd+;').keyDownHandler?.()).toBe(true);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[0]?.[0]).toBe(
      'Try this:\n```ts\nconst a = 1;\n```\nor\n```sh\nbun run test\n```'
    );
    expect(writeText.mock.calls[1]?.[0]).toBe('bun run test');
  });

  it('copy shortcuts pass the key on when there is nothing to copy', () => {
    mocks.messages = () => [reply('No code here')];
    render(() => <AgentComposer />);
    expect(hotkey('shift+cmd+;').keyDownHandler?.()).toBe(false);
    mocks.messages = () => [];
    expect(hotkey('shift+cmd+c').keyDownHandler?.()).toBe(false);
  });
});

describe('pane file drop', () => {
  it('forwards the composer attachment path through registerDropFiles', () => {
    mocks.session = () => ({ canEdit: true });
    const register = vi.fn();
    render(() => <AgentComposer registerDropFiles={register} />);
    expect(mocks.input?.registerDropFiles).toBe(register);
  });
});
