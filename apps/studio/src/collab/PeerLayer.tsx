import type { LayoutResult } from '@diagram/layout';
import { useStore } from '@xyflow/react';
import { useCollab } from './presence.js';

/**
 * Other people's presence on the canvas: an outline in their colour around what they have
 * selected, and their pointer (a small arrow with their name). Drawn inside React Flow's viewport,
 * so it pans and zooms with the diagram; sizes are divided by the zoom so pointers stay readable.
 */
export function PeerLayer({ layout }: { layout: LayoutResult | null }) {
  const peers = useCollab((s) => s.peers);
  const zoom = useStore((s) => s.transform[2]);
  if (peers.length === 0) return null;
  return (
    <>
      {layout &&
        peers.flatMap((peer) =>
          peer.selection.flatMap((id) => {
            const rect = layout.nodes[id];
            if (!rect) return [];
            const pad = 4 / zoom;
            return [
              <div
                key={`${peer.clientId}:${id}`}
                className="ds-peer-outline"
                style={{
                  left: rect.x - pad,
                  top: rect.y - pad,
                  width: rect.width + 2 * pad,
                  height: rect.height + 2 * pad,
                  borderColor: peer.user.color,
                  borderWidth: 2 / zoom,
                  borderRadius: 6 / zoom,
                }}
              >
                <span
                  className="ds-peer-tag"
                  style={{
                    background: peer.user.color,
                    transform: `scale(${1 / zoom})`,
                  }}
                >
                  {peer.user.name}
                </span>
              </div>,
            ];
          }),
        )}
      {peers.map(
        (peer) =>
          peer.pointer && (
            <div
              key={peer.clientId}
              className="ds-peer-pointer"
              style={{
                transform: `translate(${peer.pointer.x}px, ${peer.pointer.y}px) scale(${1 / zoom})`,
              }}
            >
              <svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true">
                <path
                  d="M1 1 L1 15 L5 11.5 L8 18 L10.5 16.8 L7.6 10.6 L13 10.4 Z"
                  fill={peer.user.color}
                  stroke="#fff"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="ds-peer-name" style={{ background: peer.user.color }}>
                {peer.user.name}
              </span>
            </div>
          ),
      )}
    </>
  );
}
