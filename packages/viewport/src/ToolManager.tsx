/**
 * ToolManager — React context that owns the active tool instance.
 *
 * It mirrors the `activeTool` field from `@s2d/editor-ui`'s `useUIStore`,
 * keeping a single Tool instance per ToolId alive so they preserve internal
 * state across pointer events. Switching tools triggers `deactivate` / `activate`.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { useUIStore, type ToolId as UiToolId } from '@s2d/editor-ui';
import {
  SelectTool,
  BoneTool,
  MeshTool,
  WeightTool,
  PoseTool,
  IkTool,
  PanTool,
  KnifeTool,
} from './tools/index.js';
import type { Tool, ToolContext, ToolId } from './tools/Tool.js';

export interface ToolRegistry {
  select: Tool;
  bone: Tool;
  mesh: Tool;
  weight: Tool;
  pose: Tool;
  ik: Tool;
  pan: Tool;
  knife: Tool;
}

export function createDefaultRegistry(): ToolRegistry {
  return {
    select: new SelectTool(),
    bone: new BoneTool(),
    mesh: new MeshTool(),
    weight: new WeightTool(),
    pose: new PoseTool(),
    ik: new IkTool(),
    pan: new PanTool(),
    knife: new KnifeTool(),
  };
}

interface ToolManagerContextValue {
  registry: ToolRegistry;
  /** Returns the currently-active tool instance. */
  getActive: () => Tool;
}

const ToolManagerContext = createContext<ToolManagerContextValue | null>(null);

export interface ToolManagerProviderProps {
  /**
   * Provide a getter for the current tool context. The returned context
   * is passed into `tool.activate` / `deactivate` when the active tool
   * changes. The Viewport supplies this via a stable ref.
   */
  contextRef: { readonly current: ToolContext | null };
  /** Optional custom registry, e.g. for tests. */
  registry?: ToolRegistry;
  children: ReactNode;
}

export function ToolManagerProvider(props: PropsWithChildren<ToolManagerProviderProps>): ReactNode {
  const registry = useMemo(() => props.registry ?? createDefaultRegistry(), [props.registry]);
  const activeId = useUIStore((s) => s.activeTool);
  const lastActiveRef = useRef<UiToolId | null>(null);

  useEffect(() => {
    const prev = lastActiveRef.current;
    if (prev === activeId) return;
    const ctx = props.contextRef.current;
    if (prev && ctx) {
      const prevTool = registry[prev as ToolId];
      prevTool?.deactivate(ctx);
    }
    if (ctx) {
      const nextTool = registry[activeId as ToolId];
      nextTool?.activate(ctx);
    }
    lastActiveRef.current = activeId;
  }, [activeId, registry, props.contextRef]);

  const value = useMemo<ToolManagerContextValue>(
    () => ({
      registry,
      getActive: () => registry[useUIStore.getState().activeTool as ToolId],
    }),
    [registry],
  );

  return (
    <ToolManagerContext.Provider value={value}>
      {props.children}
    </ToolManagerContext.Provider>
  );
}

export function useActiveTool(): Tool {
  const ctx = useContext(ToolManagerContext);
  if (!ctx) throw new Error('useActiveTool: not inside ToolManagerProvider');
  return ctx.getActive();
}

export function useToolRegistry(): ToolRegistry {
  const ctx = useContext(ToolManagerContext);
  if (!ctx) throw new Error('useToolRegistry: not inside ToolManagerProvider');
  return ctx.registry;
}
