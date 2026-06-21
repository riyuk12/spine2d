import {
  MousePointer2,
  Bone,
  Grid3x3,
  Brush,
  PersonStanding,
  Anchor,
  Hand,
  Scissors,
  type LucideIcon,
} from 'lucide-react';
import { TOOLS, type ToolId, useUIStore } from '../store/uiStore';
import { useHotkey } from '../hotkeys/useHotkey';
import { IconButton } from '../widgets/IconButton';

const ICONS: Record<ToolId, LucideIcon> = {
  select: MousePointer2,
  bone: Bone,
  mesh: Grid3x3,
  weight: Brush,
  pose: PersonStanding,
  ik: Anchor,
  pan: Hand,
  knife: Scissors,
};

/** A non-rendering helper that registers a single tool's hotkey. */
function ToolHotkey({
  toolId,
  hotkey,
  label,
}: {
  toolId: ToolId;
  hotkey: string;
  label: string;
}): null {
  const setActiveTool = useUIStore((s) => s.setActiveTool);
  useHotkey(hotkey, () => setActiveTool(toolId), {
    description: `Activate ${label} tool`,
  });
  return null;
}

export function ToolsPalette(): JSX.Element {
  const activeTool = useUIStore((s) => s.activeTool);
  const setActiveTool = useUIStore((s) => s.setActiveTool);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '6px 4px',
        gap: 2,
        height: '100%',
      }}
    >
      {TOOLS.map((t) => (
        <ToolHotkey
          key={`hk-${t.id}`}
          toolId={t.id}
          hotkey={t.hotkey}
          label={t.label}
        />
      ))}
      {TOOLS.map((t) => {
        const Icon = ICONS[t.id];
        return (
          <IconButton
            key={t.id}
            tooltip={t.label}
            hotkey={t.hotkey}
            active={t.id === activeTool}
            onClick={() => setActiveTool(t.id)}
            aria-label={t.label}
          >
            <Icon size={16} strokeWidth={1.75} />
          </IconButton>
        );
      })}
    </div>
  );
}
