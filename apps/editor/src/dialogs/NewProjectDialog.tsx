/**
 * Modal dialog for "New Project" — collects canvas size + fps and dispatches
 * via the document adapter. Plain React + portal (no Radix dep at app layer).
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NumberDrag } from '@s2d/editor-ui';
import { useAdapter } from '../adapters/DocumentContext';
import { openAssetPicker } from '../adapters/assetAdapter';

interface NewProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PRESETS: { label: string; w: number; h: number }[] = [
  { label: '1080p (1920×1080)', w: 1920, h: 1080 },
  { label: '4K (3840×2160)', w: 3840, h: 2160 },
  { label: '720p (1280×720)', w: 1280, h: 720 },
  { label: 'Square 1024', w: 1024, h: 1024 },
  { label: 'Mobile (1170×2532)', w: 1170, h: 2532 },
];

/**
 * Project kind selector. "Animation" is the standard skeletal-animation flow
 * (alpha-traced mesh, character cutouts). "Image Deformer" is the
 * image-deform-style flow: a single image, uniform grid mesh, bone-driven
 * warping — best for photos / rectangular art where you want predictable
 * deformation density.
 */
type ProjectKind = 'animation' | 'image-deformer';

export function NewProjectDialog({ open, onOpenChange }: NewProjectDialogProps): JSX.Element | null {
  const { adapter } = useAdapter();
  const [name, setName] = useState('Untitled');
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [fps, setFps] = useState(60);
  const [kind, setKind] = useState<ProjectKind>('animation');

  // Reset on open
  useEffect(() => {
    if (open) {
      setName('Untitled');
      setWidth(1920);
      setHeight(1080);
      setFps(60);
      setKind('animation');
    }
  }, [open]);

  // Esc to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  const handleCreate = async () => {
    await adapter.newProject({ width, height, fps });
    onOpenChange(false);
    // Image Deformer flow: immediately open the file picker with the grid
    // mesh option forced on. The user picks an image; assetAdapter creates
    // the collection + root bone + grid mesh + slot, and auto-fits the
    // camera. From here the standard Bone → Pose tool flow deforms the image.
    if (kind === 'image-deformer') {
      try {
        await openAssetPicker({ mode: 'grid' });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[newProject] image-deformer import skipped', e);
      }
    }
  };

  return createPortal(
    <>
      <div
        onClick={() => onOpenChange(false)}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.5)',
          zIndex: 100,
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="newproject-title"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'var(--s2d-bg-1)',
          border: '1px solid var(--s2d-border-1)',
          borderRadius: 8,
          padding: 20,
          minWidth: 360,
          zIndex: 101,
          color: 'var(--s2d-text-1)',
          fontFamily: 'inherit',
          boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
        }}
      >
        <h2
          id="newproject-title"
          style={{
            margin: 0,
            fontSize: 'var(--s2d-fs-md)',
            fontWeight: 600,
            marginBottom: 16,
          }}
        >
          New Project
        </h2>

        <div style={{ display: 'grid', gap: 14 }}>
          <Field label="Project type">
            <div style={{ display: 'flex', gap: 8 }}>
              <KindButton
                active={kind === 'animation'}
                onClick={() => setKind('animation')}
                title="Animation"
                subtitle="Skeleton + cutout art"
              />
              <KindButton
                active={kind === 'image-deformer'}
                onClick={() => setKind('image-deformer')}
                title="Image Deformer"
                subtitle="Grid mesh + bone warping"
              />
            </div>
          </Field>

          <Field label="Name">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={inputStyle}
              autoFocus
            />
          </Field>

          <Field label="Preset">
            <select
              onChange={(e) => {
                const p = PRESETS[Number(e.target.value)];
                if (p) {
                  setWidth(p.w);
                  setHeight(p.h);
                }
              }}
              style={{ ...inputStyle, padding: '4px 6px' }}
            >
              {PRESETS.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>

          <div style={{ display: 'flex', gap: 8 }}>
            <Field label="Width">
              <NumberDrag value={width} onChange={setWidth} min={16} max={16384} step={1} />
            </Field>
            <Field label="Height">
              <NumberDrag value={height} onChange={setHeight} min={16} max={16384} step={1} />
            </Field>
            <Field label="FPS">
              <NumberDrag value={fps} onChange={setFps} min={1} max={240} step={1} />
            </Field>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            marginTop: 20,
          }}
        >
          <button type="button" onClick={() => onOpenChange(false)} style={btnSecondary}>
            Cancel
          </button>
          <button type="button" onClick={handleCreate} style={btnPrimary}>
            {kind === 'image-deformer' ? 'Create & pick image…' : 'Create'}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

function KindButton({
  active,
  onClick,
  title,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  subtitle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        flex: 1,
        textAlign: 'left',
        background: active ? 'var(--s2d-bg-3, #2a2f3a)' : 'var(--s2d-bg-2)',
        border: `1px solid ${active ? 'var(--s2d-accent, #4f8cff)' : 'var(--s2d-border-1)'}`,
        borderRadius: 6,
        padding: '10px 12px',
        cursor: 'pointer',
        color: 'var(--s2d-text-1)',
        fontFamily: 'inherit',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
    >
      <span style={{ fontSize: 'var(--s2d-fs-sm)', fontWeight: 600 }}>{title}</span>
      <span style={{ fontSize: 'var(--s2d-fs-xs)', color: 'var(--s2d-text-3)' }}>{subtitle}</span>
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
      <span
        style={{
          color: 'var(--s2d-text-3)',
          fontSize: 'var(--s2d-fs-xs)',
          textTransform: 'uppercase',
          letterSpacing: 0.4,
        }}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  background: 'var(--s2d-bg-2)',
  border: '1px solid var(--s2d-border-1)',
  borderRadius: 4,
  color: 'var(--s2d-text-1)',
  padding: '6px 8px',
  fontSize: 'var(--s2d-fs-sm)',
  fontFamily: 'inherit',
  outline: 'none',
};

const btnPrimary: React.CSSProperties = {
  background: 'var(--s2d-accent)',
  color: 'white',
  border: 0,
  borderRadius: 4,
  padding: '6px 14px',
  fontSize: 'var(--s2d-fs-sm)',
  cursor: 'pointer',
};

const btnSecondary: React.CSSProperties = {
  background: 'transparent',
  color: 'var(--s2d-text-2)',
  border: '1px solid var(--s2d-border-1)',
  borderRadius: 4,
  padding: '6px 14px',
  fontSize: 'var(--s2d-fs-sm)',
  cursor: 'pointer',
};
