import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api, timeAgo, type RemoteDevice } from '../api';
import { Icon } from '../components/Icon';
import { Button, ErrorAlert, Modal, useToast } from '../components/ui';
import { usePublicOrigin } from '../auth';

interface PairCode {
  code: string;
  token: string;
  expiresAt: number;
  serverTime: number;
}

/**
 * Pair a phone or tablet as a wireless controller: scan the QR code, or open /remote and type the code.
 * Codes last 5 minutes, work once, and a new one is created automatically when they expire.
 */
export function PairPhoneModal({ sessionId, devices, onClose }: { sessionId: number; devices: RemoteDevice[]; onClose(): void }) {
  const [pc, setPc] = useState<PairCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const offset = useRef(0);
  const toast = useToast();
  const known = useRef(new Set(devices.map((d) => d.id)));

  const fresh = async () => {
    try {
      const r = await api.post<PairCode>(`/api/sessions/${sessionId}/remote/pair-code`);
      offset.current = r.serverTime - Date.now();
      setPc(r);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    fresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!pc) return;
    const tick = () => {
      const s = Math.max(0, Math.round((pc.expiresAt - (Date.now() + offset.current)) / 1000));
      setLeft(s);
      if (s === 0) fresh();
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pc]);

  // Close when a new phone pairs.
  useEffect(() => {
    const added = devices.find((d) => !known.current.has(d.id));
    if (added) {
      toast(`${added.label} paired. You can now control the lesson from it.`);
      onClose();
    }
  }, [devices, onClose, toast]);

  const pub = usePublicOrigin();
  const url = pc ? `${pub.origin}/remote?pair=${pc.token}` : '';
  return (
    <Modal title="Use your phone as a remote" description="Move between slides, play videos, ask questions and point at the screen from anywhere in the room." onClose={onClose} wide>
      <ErrorAlert error={error} />
      <div className="pair-grid">
        <div style={{ textAlign: 'center' }}>
          {pc ? (
            <>
              <div className="pair-qr">
                <QRCodeSVG value={url} size={220} marginSize={1} title="QR code to pair your phone" />
              </div>
              <p className="small" style={{ marginTop: 8 }}>
                <b>1.</b> Open the camera on your phone and scan this code.
              </p>
            </>
          ) : (
            <div className="spinner" style={{ margin: '80px auto' }} />
          )}
        </div>
        <div className="stack">
          <div>
            <p className="small">
              <b>2.</b> Or open <b className="mono">{pub.host}/remote</b> on your phone and type this code:
            </p>
            <div className="pair-code mono" aria-label={pc ? `Pairing code ${pc.code.split('').join(' ')}` : undefined}>
              {pc ? `${pc.code.slice(0, 3)} ${pc.code.slice(3)}` : '··· ···'}
            </div>
            <p className="tiny muted">
              New code in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}. Each code works once.
            </p>
          </div>
          <div className="alert alert-info small">
            <Icon name="shield" />
            <span>
              The phone controls <b>this session only</b> and does not get your password. It stops working when you end the session or click Disconnect below.
              The phone must be on a network that can reach this website.
            </span>
          </div>
        </div>
      </div>
      {devices.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h3>Paired devices</h3>
          </div>
          <ul className="list">
            {devices.map((d) => (
              <li key={d.id}>
                <Icon name="phone" />
                <div className="grow">
                  <div className="title">{d.label}</div>
                  <div className="small muted">
                    {d.connected ? 'Connected now' : `Last seen ${timeAgo(d.lastSeenAt)}`} · paired {timeAgo(d.pairedAt)}
                  </div>
                </div>
                <span className={`dot ${d.connected ? 'on' : ''}`} />
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      await api.del(`/api/sessions/${sessionId}/remote/${d.id}`);
                      toast(`${d.label} disconnected`);
                    } catch (e) {
                      toast((e as Error).message, 'error');
                    }
                  }}
                >
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
