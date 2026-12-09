import {
  type Accessor,
  createContext,
  createSignal,
  type ParentProps,
  type Setter,
  useContext,
} from 'solid-js';

/**
 * The client Quew's list is narrowed to: a CRM company, or a Quewd client
 * (brand), whose tasks are read from Quewd.
 */
export type QuewClient = { id: string; name: string; source?: 'crm' | 'quewd' };

type QuewClientFilter = {
  client: Accessor<QuewClient | undefined>;
  setClient: Setter<QuewClient | undefined>;
};

const QuewClientFilterContext = createContext<QuewClientFilter>();

/**
 * Quew's Client filter. A client's own Tasks tab is the same task list scoped
 * to that client by the CRM record page; here the person picks one.
 */
export function QuewClientFilterProvider(props: ParentProps) {
  const [client, setClient] = createSignal<QuewClient>();
  return (
    <QuewClientFilterContext.Provider value={{ client, setClient }}>
      {props.children}
    </QuewClientFilterContext.Provider>
  );
}

/** The Client filter, or undefined outside Quew (no Client choice shown). */
export function useQuewClientFilter() {
  return useContext(QuewClientFilterContext);
}
