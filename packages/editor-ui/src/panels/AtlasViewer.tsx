import { Panel } from '../widgets/Panel';

export interface AtlasSprite {
  id: string;
  name: string;
  /** Rect in atlas pixel space. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AtlasViewerProps {
  atlasUrl?: string;
  width: number;
  height: number;
  sprites: AtlasSprite[];
}

export function AtlasViewer({
  atlasUrl,
  width,
  height,
  sprites,
}: AtlasViewerProps): JSX.Element {
  return (
    <Panel title="Atlas">
      <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: `${width} / ${height}`,
          background: atlasUrl
            ? `center / contain no-repeat url(${atlasUrl})`
            : `repeating-conic-gradient(var(--s2d-bg-2) 0% 25%, var(--s2d-bg-3) 0% 50%) 50% / 24px 24px`,
          border: '1px solid var(--s2d-border-2)',
          borderRadius: 'var(--s2d-radius-2)',
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid meet"
          style={{ position: 'absolute', inset: 0 }}
        >
          {sprites.map((s) => (
            <g key={s.id}>
              <rect
                x={s.x}
                y={s.y}
                width={s.w}
                height={s.h}
                fill="rgba(110,123,255,0.15)"
                stroke="var(--s2d-accent)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={s.x + 4}
                y={s.y + 12}
                fill="var(--s2d-accent-text)"
                fontSize={10}
                fontFamily="var(--s2d-font-mono)"
              >
                {s.name}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div
        style={{
          marginTop: 8,
          fontSize: 'var(--s2d-fs-sm)',
          color: 'var(--s2d-text-3)',
          fontFamily: 'var(--s2d-font-mono)',
        }}
      >
        {width}×{height} · {sprites.length} sprites
      </div>
    </Panel>
  );
}
