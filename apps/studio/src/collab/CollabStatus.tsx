import { renameLocalUser } from './session.js';
import { useCollab, type CollabStatus as Status } from './presence.js';

const LABEL: Record<Status, string> = {
  off: '',
  connecting: 'connecting…',
  online: 'online',
  offline: 'offline, retrying…',
};

/** Toolbar badge for collaboration: your name, who else is here, and the connection state. */
export function CollabStatus() {
  const status = useCollab((s) => s.status);
  const me = useCollab((s) => s.me);
  const peers = useCollab((s) => s.peers);
  if (status === 'off' || !me) return null;
  return (
    <span className={`collab-status ${status}`} title="Real-time collaboration is on">
      <button
        className="collab-me"
        title="Click to change the name others see"
        onClick={() => {
          const name = window.prompt('Your name in this session', me.name);
          if (name) renameLocalUser(name);
        }}
      >
        <i className="collab-dot" style={{ background: me.color }} />
        {me.name} (you)
      </button>
      {peers.map((peer) => (
        <span key={peer.clientId} className="collab-peer" title={`${peer.user.name} is here`}>
          <i className="collab-dot" style={{ background: peer.user.color }} />
          {peer.user.name}
        </span>
      ))}
      {status !== 'online' && <span className="collab-state">{LABEL[status]}</span>}
    </span>
  );
}
