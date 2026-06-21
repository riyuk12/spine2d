import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { Document } from '@s2d/document';
import { getAdapterSingleton } from './singleton';
import type { AdapterContext } from './documentAdapter';

const Ctx = createContext<AdapterContext | null>(null);

export function DocumentProvider({ children }: { children: ReactNode }) {
  const value = getAdapterSingleton();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdapter(): AdapterContext {
  const v = useContext(Ctx);
  return v ?? getAdapterSingleton();
}

export function useDocument(): Document {
  const { store } = useAdapter();
  return useSyncExternalStore(
    (cb) => store.subscribe(() => cb()),
    () => store.getState(),
    () => store.getState(),
  );
}
