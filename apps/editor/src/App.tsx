import { useEffect, useMemo, useState } from 'react';
import { useAdapter, useDocument } from './adapters/DocumentContext';
import {
  FileText,
  FolderOpen,
  Save,
  Upload,
  Download,
  Play,
  Pause,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Contrast,
  Keyboard,
  Command as CommandIcon,
  ClipboardCopy,
} from 'lucide-react';
import { dumpLogs } from './render/logBuffer';
import {
  Shell,
  TopBar,
  StatusBar,
  ToolsPalette,
  Hierarchy,
  Inspector,
  AssetBrowser,
  AtlasViewer,
  StateMachineEditor,
  CheatsheetOverlay,
  CommandPalette,
  PerfHUD,
  IconButton,
  useUIStore,
  useHotkey,
  useTheme,
  type TopBarMenu,
  type CommandAction,
  type PanelId,
} from '@s2d/editor-ui';
import {
  mockHierarchy,
  mockAssets,
  mockAtlasSprites,
  mockAtlasWidth,
  mockAtlasHeight,
  mockSMStates,
  mockSMTransitions,
} from './mocks/scene';
import { mockDocumentAdapter, mockPlaybackAdapter } from './mocks/adapters';
import { ViewportStub } from './ViewportStub';
import { TimelineStub } from './TimelineStub';
import { AssetBrowserHost } from './AssetBrowserHost';
import { HierarchyHost } from './HierarchyHost';
import { InspectorHost } from './InspectorHost';
import { NewProjectDialog } from './dialogs/NewProjectDialog';
import { RecentFilesDialog } from './RecentFiles';
import { openDialog, closeDialog, useDialogKind } from './dialogs/dialogStore';
import { useCutoutMode, setCutoutMode } from './cutoutMode';
import { insertKeyframes, type InsertScope } from './keyframe/insertKeyframes';
import { getActiveCollectionId, setActiveCollectionId } from './adapters/activeCollection';
import { getPlayhead } from './playback/playheadStore';
import { getAdapterSingleton } from './adapters/singleton';
import { addCollection } from '@s2d/document';
import { useEditorUIStore } from './uiStore';

function createNewCollection(): void {
  const { store } = getAdapterSingleton();
  const before = new Set(Object.keys(store.getState().collections));
  store.dispatch(addCollection({ name: 'New Collection' }));
  const after = store.getState().collections;
  for (const id of Object.keys(after)) {
    if (!before.has(id)) {
      setActiveCollectionId(id);
      break;
    }
  }
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';

function useMenus(): TopBarMenu[] {
  return useMemo<TopBarMenu[]>(
    () => [
      {
        id: 'file',
        label: 'File',
        items: [
          { id: 'new', label: 'New Project…', hotkey: `${mod}+N`, onSelect: () => openDialog('newProject') },
          { id: 'new-collection', label: 'New Collection…', onSelect: () => createNewCollection() },
          { id: 'open', label: 'Open…', hotkey: `${mod}+O`, onSelect: () => mockDocumentAdapter.open() },
          { id: 'recent', label: 'Recent Projects…', onSelect: () => openDialog('recentFiles') },
          { id: 'sep1', label: '', separator: true },
          { id: 'save', label: 'Save', hotkey: `${mod}+S`, onSelect: () => mockDocumentAdapter.save() },
          { id: 'saveas', label: 'Save As…', hotkey: `${mod}+⇧+S`, onSelect: () => mockDocumentAdapter.saveAs() },
          { id: 'sep2', label: '', separator: true },
          { id: 'import', label: 'Import Asset…', onSelect: () => mockDocumentAdapter.importFile() },
          { id: 'export', label: 'Export…', hotkey: `${mod}+E`, onSelect: () => mockDocumentAdapter.exportProject() },
        ],
      },
      {
        id: 'edit',
        label: 'Edit',
        items: [
          { id: 'undo', label: 'Undo', hotkey: `${mod}+Z`, onSelect: () => mockDocumentAdapter.undo() },
          { id: 'redo', label: 'Redo', hotkey: `${mod}+⇧+Z`, onSelect: () => mockDocumentAdapter.redo() },
          { id: 'sep', label: '', separator: true },
          { id: 'cut', label: 'Cut', hotkey: `${mod}+X`, onSelect: () => mockDocumentAdapter.cut() },
          { id: 'copy', label: 'Copy', hotkey: `${mod}+C`, onSelect: () => mockDocumentAdapter.copy() },
          { id: 'paste', label: 'Paste', hotkey: `${mod}+V`, onSelect: () => mockDocumentAdapter.paste() },
        ],
      },
      {
        id: 'view',
        label: 'View',
        items: [
          { id: 'p-hierarchy', label: 'Toggle Hierarchy', onSelect: () => useUIStore.getState().togglePanel('hierarchy') },
          { id: 'p-inspector', label: 'Toggle Inspector', onSelect: () => useUIStore.getState().togglePanel('inspector') },
          { id: 'p-assets', label: 'Toggle Assets', onSelect: () => useUIStore.getState().togglePanel('assets') },
          { id: 'p-timeline', label: 'Toggle Timeline', onSelect: () => useUIStore.getState().togglePanel('timeline') },
          { id: 'p-atlas', label: 'Toggle Atlas Viewer', onSelect: () => useUIStore.getState().togglePanel('atlas') },
          { id: 'p-sm', label: 'Toggle State Machine', onSelect: () => useUIStore.getState().togglePanel('stateMachine') },
          { id: 'p-perf', label: 'Toggle Perf HUD', onSelect: () => useUIStore.getState().togglePanel('perfHud') },
          { id: 'sep-wf', label: '', separator: true },
          {
            id: 'wireframe',
            label: 'Show Mesh Wireframe',
            hotkey: '⇧W',
            onSelect: () => useEditorUIStore.getState().toggleMeshWireframe(),
          },
        ],
      },
      {
        id: 'play',
        label: 'Play',
        items: [
          { id: 'play', label: 'Play', hotkey: 'Space', onSelect: () => mockPlaybackAdapter.play() },
          { id: 'pause', label: 'Pause', onSelect: () => mockPlaybackAdapter.pause() },
          { id: 'stop', label: 'Stop', onSelect: () => mockPlaybackAdapter.stop() },
        ],
      },
      {
        id: 'export',
        label: 'Export',
        items: [
          { id: 's2d', label: 'Web bundle (.s2d + .ktx2)…', onSelect: () => mockDocumentAdapter.exportProject() },
          { id: 'video', label: 'Video (MP4)…', disabled: true },
          { id: 'png', label: 'PNG sequence…', disabled: true },
        ],
      },
      {
        id: 'help',
        label: 'Help',
        items: [
          { id: 'cheats', label: 'Keyboard shortcuts…', hotkey: '?', onSelect: () => useUIStore.getState().openCheatsheet() },
          { id: 'about', label: 'About spine2d', disabled: true },
        ],
      },
    ],
    [],
  );
}

function ThemeSwitcher(): JSX.Element {
  const { theme, toggleTheme } = useTheme();
  const Icon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Contrast;
  return (
    <IconButton
      size="sm"
      tooltip={`Theme: ${theme}`}
      onClick={toggleTheme}
      aria-label="Toggle theme"
    >
      <Icon size={14} />
    </IconButton>
  );
}

function CutoutToggle(): JSX.Element {
  const mode = useCutoutMode();
  const doc = useDocument();
  const assetList = useMemo(() => Object.values(doc.assets), [doc.assets]);
  const hasAssets = assetList.length > 0;
  const disabled = !mode.active && !hasAssets;

  // Auto-switch tools: cutout mode → KnifeTool; exit → SelectTool. The user
  // can still manually pick a different tool while cutout mode is on, but
  // the default expectation is "press Cutout, start drawing".
  const setActiveTool = useUIStore((s) => s.setActiveTool);
  useEffect(() => {
    if (mode.active) setActiveTool('knife');
    else if (useUIStore.getState().activeTool === 'knife') setActiveTool('select');
  }, [mode.active, setActiveTool]);

  const onClick = (): void => {
    if (disabled) return;
    if (mode.active) {
      setCutoutMode({ active: false, assetId: null });
    } else {
      const first = assetList[0];
      if (!first) return;
      setCutoutMode({ active: true, assetId: first.id });
    }
  };

  const baseStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '2px 8px',
    height: 24,
    color: disabled ? 'var(--s2d-text-3)' : 'var(--s2d-text-1)',
    border: '1px solid var(--s2d-border-1)',
    borderRadius: 'var(--s2d-radius-1)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    fontSize: 'var(--s2d-fs-sm)',
    background: mode.active
      ? 'var(--s2d-accent-bg, rgba(110,123,255,0.16))'
      : 'var(--s2d-bg-2)',
  };

  const tooltip = disabled
    ? 'Import an image first'
    : mode.active
      ? 'Exit cutout mode'
      : 'Enter cutout mode';

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={tooltip}
        aria-label={tooltip}
        data-cutout-toggle
        style={baseStyle}
      >
        {mode.active ? 'Exit Cutout' : 'Cutout'}
      </button>
      {mode.active && assetList.length > 1 ? (
        <select
          value={mode.assetId ?? ''}
          onChange={(e) => setCutoutMode({ assetId: e.target.value })}
          aria-label="Cutout asset"
          style={{
            background: 'var(--s2d-bg-2)',
            border: '1px solid var(--s2d-border-1)',
            color: 'var(--s2d-text-1)',
            padding: '2px 6px',
            height: 24,
            fontSize: 'var(--s2d-fs-sm)',
            borderRadius: 'var(--s2d-radius-1)',
          }}
        >
          {assetList.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      ) : null}
    </>
  );
}

function PanelToggles(): JSX.Element {
  const panels = useUIStore((s) => s.panels);
  const togglePanel = useUIStore((s) => s.togglePanel);
  const items: { id: PanelId; label: string }[] = [
    { id: 'hierarchy', label: 'Hierarchy' },
    { id: 'inspector', label: 'Inspector' },
    { id: 'assets', label: 'Assets' },
    { id: 'timeline', label: 'Timeline' },
  ];
  return (
    <>
      {items.map((it) => (
        <IconButton
          key={it.id}
          size="sm"
          tooltip={`Toggle ${it.label}`}
          active={panels[it.id]}
          onClick={() => togglePanel(it.id)}
          aria-label={`Toggle ${it.label}`}
        >
          {panels[it.id] ? <Eye size={14} /> : <EyeOff size={14} />}
        </IconButton>
      ))}
    </>
  );
}

function useGlobalHotkeys(): void {
  useHotkey('?', () => useUIStore.getState().toggleCheatsheet(), {
    description: 'Show keyboard shortcuts',
  });
  useHotkey('Shift+/', () => useUIStore.getState().toggleCheatsheet(), {
    description: 'Show keyboard shortcuts (alt binding)',
  });
  useHotkey('Mod+K', () => useUIStore.getState().toggleCommandPalette(), {
    description: 'Command palette',
  });
  useHotkey('Mod+S', () => mockDocumentAdapter.save(), {
    description: 'Save project',
  });
  useHotkey('Mod+Shift+S', () => mockDocumentAdapter.saveAs(), {
    description: 'Save as…',
  });
  useHotkey('Mod+O', () => mockDocumentAdapter.open(), {
    description: 'Open project',
  });
  useHotkey('Mod+N', () => openDialog('newProject'), {
    description: 'New project',
  });
  useHotkey('Mod+E', () => mockDocumentAdapter.exportProject(), {
    description: 'Export project',
  });
  useHotkey('Mod+Z', () => mockDocumentAdapter.undo(), {
    description: 'Undo',
  });
  useHotkey('Mod+Shift+Z', () => mockDocumentAdapter.redo(), {
    description: 'Redo',
  });
  useHotkey('space', () => mockPlaybackAdapter.play(), {
    description: 'Play / Pause',
  });
  useHotkey('Shift+W', () => useEditorUIStore.getState().toggleMeshWireframe(), {
    description: 'Toggle mesh wireframe overlay',
  });

  useHotkey(
    'K',
    () => {
      const requested: InsertScope = 'bone';
      runInsertKeyframes(requested);
    },
    { description: 'Insert keyframe (selected bone)' },
  );
  useHotkey(
    'Shift+K',
    () => {
      runInsertKeyframes('bone+descendants');
    },
    { description: 'Insert keyframe (bone + descendants)' },
  );
  useHotkey(
    'Alt+K',
    () => {
      runInsertKeyframes('collection');
    },
    { description: 'Insert keyframe (active collection)' },
  );
}

/**
 * Resolve the actual scope to insert at, applying graceful fallbacks:
 *   - K with no bone selected but an active collection  → collection
 *   - Shift+K with no bone selected                     → collection
 *   - Alt+K with no active collection                   → warn + no-op
 *
 * Returns null when there's nothing reasonable to do.
 */
function runInsertKeyframes(requested: InsertScope): void {
  const { store, selection } = getAdapterSingleton();
  const activeCollectionId = getActiveCollectionId();
  const primary = selection.getState().primary;
  const hasBone = primary !== null && primary.kind === 'bone';

  let effective: InsertScope = requested;
  if ((requested === 'bone' || requested === 'bone+descendants') && !hasBone) {
    if (activeCollectionId) {
      effective = 'collection';
    } else {
      // eslint-disable-next-line no-console
      console.warn('[keyframe] no bone selected and no active collection — keyframe insert skipped');
      return;
    }
  }
  if (effective === 'collection' && !activeCollectionId) {
    // eslint-disable-next-line no-console
    console.warn('[keyframe] no active collection — keyframe insert skipped');
    return;
  }

  insertKeyframes({
    store,
    selection,
    playheadTime: getPlayhead(),
    activeCollectionId,
    scope: effective,
  });
}

function useActions(): CommandAction[] {
  return useMemo<CommandAction[]>(
    () => [
      {
        id: 'file.new',
        title: 'New Project',
        group: 'File',
        icon: <FileText size={12} />,
        hotkey: `${mod}+N`,
        run: () => openDialog('newProject'),
      },
      {
        id: 'file.open',
        title: 'Open Project',
        group: 'File',
        icon: <FolderOpen size={12} />,
        hotkey: `${mod}+O`,
        run: () => mockDocumentAdapter.open(),
      },
      {
        id: 'file.save',
        title: 'Save',
        group: 'File',
        icon: <Save size={12} />,
        hotkey: `${mod}+S`,
        run: () => mockDocumentAdapter.save(),
      },
      {
        id: 'file.import',
        title: 'Import Asset',
        group: 'File',
        icon: <Upload size={12} />,
        run: () => mockDocumentAdapter.importFile(),
      },
      {
        id: 'file.export',
        title: 'Export',
        group: 'File',
        icon: <Download size={12} />,
        hotkey: `${mod}+E`,
        run: () => mockDocumentAdapter.exportProject(),
      },
      {
        id: 'edit.undo',
        title: 'Undo',
        group: 'Edit',
        icon: <Undo2 size={12} />,
        hotkey: `${mod}+Z`,
        run: () => mockDocumentAdapter.undo(),
      },
      {
        id: 'edit.redo',
        title: 'Redo',
        group: 'Edit',
        icon: <Redo2 size={12} />,
        hotkey: `${mod}+⇧+Z`,
        run: () => mockDocumentAdapter.redo(),
      },
      {
        id: 'play.play',
        title: 'Play',
        group: 'Playback',
        icon: <Play size={12} />,
        hotkey: 'Space',
        run: () => mockPlaybackAdapter.play(),
      },
      {
        id: 'play.pause',
        title: 'Pause',
        group: 'Playback',
        icon: <Pause size={12} />,
        run: () => mockPlaybackAdapter.pause(),
      },
      ...(['hierarchy', 'inspector', 'assets', 'timeline', 'atlas', 'stateMachine', 'perfHud'] as PanelId[]).map(
        (p) => ({
          id: `view.toggle.${p}`,
          title: `Toggle ${p}`,
          group: 'View',
          icon: <Eye size={12} />,
          run: () => useUIStore.getState().togglePanel(p),
        }),
      ),
      {
        id: 'help.shortcuts',
        title: 'Keyboard Shortcuts',
        group: 'Help',
        icon: <Keyboard size={12} />,
        hotkey: '?',
        run: () => useUIStore.getState().openCheatsheet(),
      },
    ],
    [],
  );
}

function CenterArea(): JSX.Element {
  const panels = useUIStore((s) => s.panels);
  if (panels.atlas) {
    return (
      <AtlasViewer
        width={mockAtlasWidth}
        height={mockAtlasHeight}
        sprites={mockAtlasSprites}
      />
    );
  }
  if (panels.stateMachine) {
    return (
      <StateMachineEditor
        states={mockSMStates}
        transitions={mockSMTransitions}
      />
    );
  }
  return <ViewportStub />;
}

function useProjectTitle(): string {
  const doc = useDocument();
  const isDirty = useIsDirty();
  return `${doc.meta.name}${isDirty ? ' •' : ''}`;
}

function useIsDirty(): boolean {
  const { store } = useAdapter();
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const update = () => setDirty(store.isDirty());
    update();
    return store.subscribe(update);
  }, [store]);
  return dirty;
}

export function App(): JSX.Element {
  const menus = useMenus();
  const actions = useActions();
  useGlobalHotkeys();
  const dialogKind = useDialogKind();
  const title = useProjectTitle();

  return (
    <>
      <NewProjectDialog
        open={dialogKind === 'newProject'}
        onOpenChange={(o) => (o ? openDialog('newProject') : closeDialog())}
      />
      <RecentFilesDialog
        open={dialogKind === 'recentFiles'}
        onOpenChange={(o) => (o ? openDialog('recentFiles') : closeDialog())}
      />
      <Shell
        topBar={
          <TopBar
            appName="spine2d"
            projectName={title}
            menus={menus}
            rightSlot={
              <>
                <CutoutToggle />
                <PanelToggles />
                <IconButton
                  size="sm"
                  tooltip="Command palette"
                  hotkey={`${mod}+K`}
                  onClick={() => useUIStore.getState().openCommandPalette()}
                  aria-label="Command palette"
                >
                  <CommandIcon size={14} />
                </IconButton>
                <IconButton
                  size="sm"
                  tooltip="Dump logs to clipboard"
                  onClick={() => dumpLogs()}
                  aria-label="Dump logs"
                >
                  <ClipboardCopy size={14} />
                </IconButton>
                <ThemeSwitcher />
              </>
            }
          />
        }
        toolsPalette={<ToolsPalette />}
        hierarchy={<HierarchyHost />}
        assets={<AssetBrowserHost />}
        viewport={<CenterArea />}
        timeline={<TimelineStub />}
        inspector={<InspectorHost />}
        statusBar={<StatusBar />}
        overlays={
          <>
            <CommandPalette actions={actions} />
            <CheatsheetOverlay />
            <PerfHUD />
          </>
        }
      />
    </>
  );
}
