import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Icon } from './icons';

// Where a photo comes from: a small sheet (Take a photo / Choose from gallery) and a live in-app camera,
// so the customer never leaves the page. If the browser blocks the camera, the phone's own camera app is offered.
export function usePhotoSource(onPhoto: (file: File) => void): { open: () => void; ui: ReactNode } {
  const [sheet, setSheet] = useState(false);
  const [cam, setCam] = useState(false);
  const [failed, setFailed] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [note, setNote] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const native = useRef<HTMLInputElement>(null);

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  useEffect(() => {
    if (!cam) return;
    let alive = true;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((st) => {
        if (!alive) return st.getTracks().forEach((t) => t.stop());
        stream.current = st;
        const v = video.current;
        if (v) {
          v.srcObject = st;
          v.play().catch(() => {});
        }
      })
      .catch(() => {
        if (!alive) return;
        setCam(false);
        setFailed(true);
        setSheet(true);
        setNote('The camera is blocked here. Allow it, or use another option.');
      });
    return () => {
      alive = false;
      stop();
    };
  }, [cam, facing]);

  const take = () => {
    setSheet(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setFailed(true);
      setSheet(true);
      setNote('The in-app camera is not available here.');
      return;
    }
    setNote('');
    setCam(true);
  };

  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return setNote('The camera is not ready yet.');
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob(
      (b) => {
        stop();
        setCam(false);
        if (b) onPhoto(new File([b], 'photo.jpg', { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.85,
    );
  }

  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) onPhoto(f);
  };

  const ui = (
    <>
      <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={picked} aria-label="Choose a photo" />
      <input ref={native} type="file" accept="image/*" capture="environment" hidden onChange={picked} aria-label="Use the phone camera app" />
      {sheet && (
        <>
          <button className="sheet-bg" aria-label="Close" onClick={() => setSheet(false)} />
          <div className="sheet g" role="dialog" aria-label="Add a photo">
            {note && <p className="sheet-note" role="status">{note}</p>}
            <button className="opt" onClick={take}>
              <Icon name="cam" />Take a photo
            </button>
            <button className="opt" onClick={() => (setSheet(false), gallery.current?.click())}>
              <Icon name="img" />Choose from gallery
            </button>
            {failed && (
              <button className="opt" onClick={() => (setSheet(false), native.current?.click())}>
                <Icon name="cam" />Use phone camera app
              </button>
            )}
            <button className="opt plain" onClick={() => setSheet(false)}>Cancel</button>
          </div>
        </>
      )}
      {cam && (
        <div className="camv" role="dialog" aria-label="Camera">
          <video ref={video} autoPlay playsInline muted />
          <button className="camb camx" aria-label="Close camera" onClick={() => setCam(false)}><Icon name="x" /></button>
          <div className="camctl">
            <span style={{ width: 52 }} />
            <button className="shutter" aria-label="Take photo" onClick={snap} />
            <button className="camb" aria-label="Switch camera" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}><Icon name="flip" /></button>
          </div>
        </div>
      )}
    </>
  );
  return { open: () => (setNote(''), setSheet(true)), ui };
}

// A photo taken on the home page is handed to the photo page here.
let pending: File | null = null;
export const setPendingPhoto = (f: File) => {
  pending = f;
};
export const takePendingPhoto = (): File | null => {
  const f = pending;
  pending = null;
  return f;
};
