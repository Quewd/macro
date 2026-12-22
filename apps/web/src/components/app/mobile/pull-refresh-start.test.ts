import { QueryClient, QueryObserver } from '@tanstack/solid-query';
import { afterEach, describe, expect, it } from 'vitest';
import { pullCanStart, refetchQueries } from './pull-refresh-start';

function mount(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

function at(host: HTMLElement, selector: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`missing ${selector}`);
  return el;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('pullCanStart', () => {
  const page = `
    <div data-page>
      <div data-list>
        <div data-row><span data-text>row</span></div>
      </div>
    </div>`;

  it('starts at the very top of the list', () => {
    const host = mount(page);
    expect(pullCanStart(at(host, '[data-page]'))).toBe(true);
  });

  it('never starts while the page itself is scrolled down', () => {
    const host = mount(page);
    at(host, '[data-page]').scrollTop = 120;
    expect(pullCanStart(at(host, '[data-page]'))).toBe(false);
  });

  // The page body wraps a list that scrolls on its own: a drag down there,
  // mid-list, is the reader scrolling back up, not a refresh.
  it('never starts while a list inside the page is scrolled down', () => {
    const host = mount(page);
    at(host, '[data-list]').scrollTop = 400;
    expect(pullCanStart(at(host, '[data-page]'))).toBe(false);
  });

  // A drag that starts on a toolbar beside that list is still mid-list.
  it('never starts from beside a list inside the page that is scrolled down', () => {
    const host = mount(`
      <div data-page>
        <div data-toolbar><span data-label>Filters</span></div>
        <div data-list><div data-row>row</div></div>
      </div>`);
    at(host, '[data-list]').scrollTop = 400;
    expect(pullCanStart(at(host, '[data-page]'))).toBe(false);
  });

  it('ignores scrolled elements outside the page', () => {
    const host = mount(page);
    host.scrollTop = 50;
    expect(pullCanStart(at(host, '[data-page]'))).toBe(true);
  });
});

describe('refetchQueries', () => {
  it('refetches the page’s queries from the server and keeps what is shown', async () => {
    const client = new QueryClient();
    let calls = 0;
    const key = ['quips', 'feed'];
    // A mounted page holds an active observer on its query.
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: async () => ++calls,
      staleTime: Number.POSITIVE_INFINITY,
    });
    const unsubscribe = observer.subscribe(() => {});
    await client.fetchQuery({ queryKey: key, queryFn: async () => ++calls });
    expect(client.getQueryData(key)).toBe(1);

    const refreshing = refetchQueries(client, [key]);
    // Still on screen while the refetch runs.
    expect(client.getQueryData(key)).toBe(1);
    await refreshing;
    expect(client.getQueryData(key)).toBe(2);
    unsubscribe();
  });

  it('rejects when the refetch failed, so the pull can say so', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const key = ['orders', 'list'];
    let fail = false;
    await client.fetchQuery({
      queryKey: key,
      queryFn: async () => {
        if (fail) throw new Error('offline');
        return 'shown';
      },
    });
    fail = true;
    await expect(refetchQueries(client, [key], 'all')).rejects.toThrow();
    expect(client.getQueryData(key)).toBe('shown');
  });
});
