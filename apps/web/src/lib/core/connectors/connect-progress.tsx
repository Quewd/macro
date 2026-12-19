import {
  type Accessor,
  createContext,
  createSignal,
  type ParentProps,
  useContext,
} from 'solid-js';

/** A connect that has opened the provider's own sign-in and is waiting. */
export type PendingConnect = {
  key: string;
  name: string;
  /** Opens the provider's sign-in again. */
  reopen: () => void;
};

type ConnectProgress = {
  pending: Accessor<PendingConnect | undefined>;
  begin: (pending: PendingConnect) => void;
  /** Clears the pending connect if it is still the one for `key`. */
  end: (key: string) => void;
  dismiss: () => void;
};

const ConnectProgressContext = createContext<ConnectProgress>();

/** Tracks the connect in flight so a page can show one banner for it. */
export function ConnectProgressProvider(props: ParentProps) {
  const [pending, setPending] = createSignal<PendingConnect>();
  const value: ConnectProgress = {
    pending,
    begin: setPending,
    end: (key) => {
      if (pending()?.key === key) setPending(undefined);
    },
    dismiss: () => setPending(undefined),
  };
  return (
    <ConnectProgressContext.Provider value={value}>
      {props.children}
    </ConnectProgressContext.Provider>
  );
}

/** Absent outside a provider: connecting then simply shows no banner. */
export function useConnectProgress(): ConnectProgress | undefined {
  return useContext(ConnectProgressContext);
}
