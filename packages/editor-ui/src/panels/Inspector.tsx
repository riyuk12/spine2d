import { useState, type ReactNode } from 'react';
import { Panel, EmptyHint } from '../widgets/Panel';
import { useUIStore } from '../store/uiStore';
import { Vec2Input, type Vec2 } from '../widgets/Vec2Input';
import { NumberDrag } from '../widgets/NumberDrag';
import { ColorPicker, type RGBA } from '../widgets/ColorPicker';

interface FieldRowProps {
  label: string;
  children: ReactNode;
}

function FieldRow({ label, children }: FieldRowProps) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '88px 1fr',
        alignItems: 'center',
        gap: 8,
        marginBottom: 6,
      }}
    >
      <span
        style={{
          color: 'var(--s2d-text-3)',
          fontSize: 'var(--s2d-fs-sm)',
        }}
      >
        {label}
      </span>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      style={{
        marginBottom: 12,
        borderBottom: '1px solid var(--s2d-border-1)',
        paddingBottom: 8,
      }}
    >
      <h3
        style={{
          margin: '0 0 6px',
          fontSize: 'var(--s2d-fs-sm)',
          color: 'var(--s2d-text-3)',
          fontWeight: 'var(--s2d-fw-medium)',
          textTransform: 'uppercase',
          letterSpacing: 0.4,
        }}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

/* --- Per-kind schemas. All values local-state mock for now. --- */

function BoneInspector({ name }: { name: string }) {
  const [pos, setPos] = useState<Vec2>({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [scaleX, setScaleX] = useState(1);
  const [scaleY, setScaleY] = useState(1);
  const [length, setLength] = useState(120);

  return (
    <>
      <Section title="Identity">
        <FieldRow label="Name">
          <span style={{ color: 'var(--s2d-text-1)' }}>{name}</span>
        </FieldRow>
        <FieldRow label="Type">
          <span style={{ color: 'var(--s2d-text-2)' }}>Bone</span>
        </FieldRow>
      </Section>
      <Section title="Transform">
        <FieldRow label="Position">
          <Vec2Input value={pos} onChange={setPos} precision={1} />
        </FieldRow>
        <FieldRow label="Rotation">
          <NumberDrag
            value={rotation}
            onChange={setRotation}
            suffix="°"
            step={1}
            precision={1}
          />
        </FieldRow>
        <FieldRow label="Scale X">
          <NumberDrag value={scaleX} onChange={setScaleX} step={0.01} precision={3} />
        </FieldRow>
        <FieldRow label="Scale Y">
          <NumberDrag value={scaleY} onChange={setScaleY} step={0.01} precision={3} />
        </FieldRow>
      </Section>
      <Section title="Bone">
        <FieldRow label="Length">
          <NumberDrag value={length} onChange={setLength} min={0} step={1} precision={1} />
        </FieldRow>
      </Section>
    </>
  );
}

function SlotInspector({ name }: { name: string }) {
  const [color, setColor] = useState<RGBA>({ r: 255, g: 255, b: 255, a: 1 });
  const [blend, setBlend] = useState('normal');
  return (
    <>
      <Section title="Identity">
        <FieldRow label="Name">
          <span style={{ color: 'var(--s2d-text-1)' }}>{name}</span>
        </FieldRow>
        <FieldRow label="Type">
          <span style={{ color: 'var(--s2d-text-2)' }}>Slot</span>
        </FieldRow>
      </Section>
      <Section title="Render">
        <FieldRow label="Color">
          <ColorPicker value={color} onChange={setColor} />
        </FieldRow>
        <FieldRow label="Blend">
          <select
            value={blend}
            onChange={(e) => setBlend(e.target.value)}
            style={{
              width: '100%',
              height: 'var(--s2d-control-h)',
              background: 'var(--s2d-bg-2)',
              border: '1px solid var(--s2d-border-2)',
              borderRadius: 'var(--s2d-radius-1)',
              color: 'var(--s2d-text-1)',
              padding: '0 6px',
              fontSize: 'var(--s2d-fs-md)',
            }}
          >
            <option value="normal">Normal</option>
            <option value="additive">Additive</option>
            <option value="multiply">Multiply</option>
            <option value="screen">Screen</option>
          </select>
        </FieldRow>
      </Section>
    </>
  );
}

function MeshInspector({ name }: { name: string }) {
  const [verts, setVerts] = useState(86);
  const [tris, setTris] = useState(142);
  return (
    <>
      <Section title="Identity">
        <FieldRow label="Name">
          <span style={{ color: 'var(--s2d-text-1)' }}>{name}</span>
        </FieldRow>
        <FieldRow label="Type">
          <span style={{ color: 'var(--s2d-text-2)' }}>Mesh</span>
        </FieldRow>
      </Section>
      <Section title="Topology">
        <FieldRow label="Vertices">
          <NumberDrag value={verts} onChange={setVerts} min={3} step={1} precision={0} />
        </FieldRow>
        <FieldRow label="Triangles">
          <NumberDrag value={tris} onChange={setTris} min={1} step={1} precision={0} />
        </FieldRow>
      </Section>
    </>
  );
}

function GenericInspector({ kind, name }: { kind: string; name: string }) {
  return (
    <Section title="Identity">
      <FieldRow label="Name">
        <span style={{ color: 'var(--s2d-text-1)' }}>{name}</span>
      </FieldRow>
      <FieldRow label="Type">
        <span style={{ color: 'var(--s2d-text-2)' }}>{kind}</span>
      </FieldRow>
    </Section>
  );
}

export function Inspector(): JSX.Element {
  const selection = useUIStore((s) => s.selection);

  let content: ReactNode = null;
  if (selection.kind === 'none' || !selection.id) {
    return (
      <Panel title="Inspector" flush>
        <EmptyHint title="No selection">
          Click an item in the viewport or hierarchy to edit its properties.
        </EmptyHint>
      </Panel>
    );
  }

  const label = selection.label ?? selection.id;
  switch (selection.kind) {
    case 'bone':
      content = <BoneInspector name={label} />;
      break;
    case 'slot':
      content = <SlotInspector name={label} />;
      break;
    case 'mesh':
      content = <MeshInspector name={label} />;
      break;
    default:
      content = <GenericInspector kind={selection.kind} name={label} />;
  }

  return <Panel title="Inspector">{content}</Panel>;
}
