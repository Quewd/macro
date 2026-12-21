import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import { QuewCardCountdown, QuewTimeBar } from './QuewCardParts';

const UNDATED = {
  percent: 0,
  tone: 'neutral',
  hasFill: false,
  marker: false,
} as const;

const WAITING = 'Waiting on order requirements';

describe('undated card clock: waiting note only for an order missing its requirements', () => {
  it('a task with no order and no due date shows nothing', () => {
    const r = render(() => (
      <div>
        <QuewCardCountdown
          due={null}
          now={0}
          closed={false}
          closedLabel={undefined}
        />
        <QuewTimeBar progress={UNDATED} hideWaitingMarker />
      </div>
    ));
    expect(r.queryByText(WAITING)).toBeNull();
    expect(r.container.textContent).toBe('');
    expect(r.getByLabelText('No due date')).toBeTruthy();
    r.unmount();
  });

  it('a task whose order waits on its requirements says so', () => {
    const r = render(() => (
      <div>
        <QuewCardCountdown
          due={null}
          now={0}
          closed={false}
          closedLabel={undefined}
          awaitingRequirements
        />
        <QuewTimeBar
          progress={UNDATED}
          hideWaitingMarker
          awaitingRequirements
        />
      </div>
    ));
    expect(r.getByText(WAITING)).toBeTruthy();
    expect(
      r.getByLabelText(`${WAITING}; the time starts with a due date`)
    ).toBeTruthy();
    r.unmount();
  });
});
