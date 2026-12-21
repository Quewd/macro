import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import { TaskPageHeadView } from './TaskPageHead';

describe('task page head slots', () => {
  it('builds each slot once and shows the status and due date once', () => {
    let statusMounts = 0;
    let dueMounts = 0;
    const Status = () => {
      statusMounts += 1;
      return <span data-testid="status-pill">Not Started</span>;
    };
    const Due = () => {
      dueMounts += 1;
      return <span data-testid="due-pill">Dec 21</span>;
    };
    const rendered = render(() => (
      <TaskPageHeadView
        title="Task"
        properties={() => []}
        status={<Status />}
        due={<Due />}
      />
    ));
    expect(statusMounts).toBe(1);
    expect(dueMounts).toBe(1);
    expect(rendered.getAllByTestId('status-pill')).toHaveLength(1);
    expect(rendered.getAllByTestId('due-pill')).toHaveLength(1);
    // The header's second, read-only status is not shown beside the pill.
    expect(rendered.queryByText('Status')).toBeNull();
    rendered.unmount();
  });

  it('falls back to the read-only status and date when a slot is empty', () => {
    const Empty = () => null;
    const rendered = render(() => (
      <TaskPageHeadView
        title="Task"
        properties={() => []}
        status={<Empty />}
        due={<Empty />}
      />
    ));
    expect(rendered.getByText('Status')).toBeTruthy();
    expect(rendered.getByText('No due date')).toBeTruthy();
    rendered.unmount();
  });
});

describe('task page clock with no due date', () => {
  it('shows nothing for a task with no order', () => {
    const r = render(() => (
      <TaskPageHeadView title="Task" properties={() => []} />
    ));
    expect(r.queryByText('Waiting on order requirements')).toBeNull();
    expect(r.container.querySelector('.quew-clock')).toBeNull();
    r.unmount();
  });

  it('says the order waits on its requirements', () => {
    const r = render(() => (
      <TaskPageHeadView
        title="Task"
        properties={() => []}
        awaitingRequirements
      />
    ));
    expect(r.getByText('Waiting on order requirements')).toBeTruthy();
    r.unmount();
  });
});
