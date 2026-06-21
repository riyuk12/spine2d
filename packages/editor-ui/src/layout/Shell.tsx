import { useEffect, type CSSProperties, type ReactNode } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Panel as RPanel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { useUIStore } from '../store/uiStore';
import { hotkeys } from '../hotkeys/registry';

export interface ShellSlots {
  topBar: ReactNode;
  toolsPalette: ReactNode;
  hierarchy?: ReactNode;
  assets?: ReactNode;
  viewport: ReactNode;
  timeline?: ReactNode;
  inspector?: ReactNode;
  statusBar: ReactNode;
  /** Overlays rendered above everything (palette, cheatsheet, perf HUD). */
  overlays?: ReactNode;
}

const handleStyle: CSSProperties = {
  background: 'transparent',
  position: 'relative',
};

function VHandle() {
  return (
    <PanelResizeHandle
      style={{ ...handleStyle, width: 4 }}
      className="s2d-handle s2d-handle-v"
    >
      <span
        style={{
          position: 'absolute',
          inset: 0,
          margin: 'auto',
          width: 1,
          background: 'var(--s2d-border-1)',
        }}
      />
    </PanelResizeHandle>
  );
}

function HHandle() {
  return (
    <PanelResizeHandle
      style={{ ...handleStyle, height: 4 }}
      className="s2d-handle s2d-handle-h"
    >
      <span
        style={{
          position: 'absolute',
          inset: 0,
          margin: 'auto',
          height: 1,
          background: 'var(--s2d-border-1)',
        }}
      />
    </PanelResizeHandle>
  );
}

/**
 * Top-level editor layout. Wraps in TooltipProvider + react-resizable-panels.
 *
 * Layout regions:
 *   TopBar
 *   ┌ Tools | Center (Hierarchy/Assets, Viewport+Timeline, Inspector) ┐
 *   StatusBar
 *
 * Panel visibility is driven by uiStore. Layout sizes are persisted via
 * `autoSaveId`.
 */
export function Shell({
  topBar,
  toolsPalette,
  hierarchy,
  assets,
  viewport,
  timeline,
  inspector,
  statusBar,
  overlays,
}: ShellSlots): JSX.Element {
  const panels = useUIStore((s) => s.panels);

  // Mount/unmount the document-level hotkey listener.
  useEffect(() => {
    hotkeys.attach(document);
    return () => hotkeys.detach(document);
  }, []);

  const showLeft = panels.hierarchy || panels.assets;
  const showRight = panels.inspector;
  const showBottom = panels.timeline;

  return (
    <Tooltip.Provider delayDuration={300}>
      <div
        className="s2d-root"
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          width: '100vw',
        }}
      >
        {topBar}

        <div
          style={{
            display: 'flex',
            flex: 1,
            minHeight: 0,
            background: 'var(--s2d-bg-0)',
          }}
        >
          {/* Tools palette (fixed width, always shown) */}
          <div
            style={{
              width: 'var(--s2d-tools-w)',
              flex: '0 0 var(--s2d-tools-w)',
              borderRight: '1px solid var(--s2d-border-1)',
              background: 'var(--s2d-bg-1)',
            }}
          >
            {toolsPalette}
          </div>

          {/* Main split: left / center / right */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <PanelGroup direction="horizontal" autoSaveId="s2d.layout.horizontal">
              {showLeft && (
                <>
                  <RPanel
                    defaultSize={16}
                    minSize={10}
                    maxSize={40}
                    id="left"
                    order={1}
                  >
                    <PanelGroup direction="vertical" autoSaveId="s2d.layout.left">
                      {panels.hierarchy && (
                        <RPanel
                          defaultSize={panels.assets ? 60 : 100}
                          minSize={20}
                          id="hierarchy"
                          order={1}
                        >
                          {hierarchy}
                        </RPanel>
                      )}
                      {panels.hierarchy && panels.assets && <HHandle />}
                      {panels.assets && (
                        <RPanel
                          defaultSize={40}
                          minSize={20}
                          id="assets"
                          order={2}
                        >
                          {assets}
                        </RPanel>
                      )}
                    </PanelGroup>
                  </RPanel>
                  <VHandle />
                </>
              )}

              <RPanel id="center" order={2} minSize={30}>
                <PanelGroup direction="vertical" autoSaveId="s2d.layout.center">
                  <RPanel id="viewport" order={1} minSize={20}>
                    {viewport}
                  </RPanel>
                  {showBottom && (
                    <>
                      <HHandle />
                      <RPanel
                        id="timeline"
                        order={2}
                        defaultSize={28}
                        minSize={10}
                        maxSize={70}
                      >
                        {timeline}
                      </RPanel>
                    </>
                  )}
                </PanelGroup>
              </RPanel>

              {showRight && (
                <>
                  <VHandle />
                  <RPanel
                    id="right"
                    order={3}
                    defaultSize={22}
                    minSize={14}
                    maxSize={45}
                  >
                    {inspector}
                  </RPanel>
                </>
              )}
            </PanelGroup>
          </div>
        </div>

        {statusBar}
        {overlays}
      </div>
    </Tooltip.Provider>
  );
}
