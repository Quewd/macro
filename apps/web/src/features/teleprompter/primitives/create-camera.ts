import { fireAndForget } from '@core/util/fireAndForget';
import { createSignal, onCleanup } from 'solid-js';

export type CameraState = 'starting' | 'live' | 'none' | 'denied';

/** The camera preview of the Camera tab: nothing is recorded or sent. */
export function createCamera() {
  const [devices, setDevices] = createSignal<{ id: string; name: string }[]>(
    []
  );
  const [deviceId, setDeviceId] = createSignal<string>();
  const [stream, setStream] = createSignal<MediaStream>();
  const [state, setState] = createSignal<CameraState>('starting');
  let session = 0;

  const release = () => {
    for (const track of stream()?.getTracks() ?? []) track.stop();
    setStream(undefined);
  };

  const start = async (id?: string) => {
    const mine = ++session;
    release();
    setState('starting');
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id } } : true,
      });
      // The tab was left or another camera picked while this one opened.
      if (mine !== session) {
        for (const track of next.getTracks()) track.stop();
        return;
      }
      setStream(next);
      // Unplugged while showing.
      next.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (mine !== session) return;
        release();
        setState('none');
      });
      setState('live');
      setDeviceId(next.getVideoTracks()[0]?.getSettings().deviceId ?? id);
    } catch (error) {
      if (mine !== session) return;
      const denied =
        error instanceof DOMException && error.name === 'NotAllowedError';
      setState(denied ? 'denied' : 'none');
    }
    await list(mine);
  };

  const list = async (mine: number) => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      if (mine !== session) return;
      setDevices(
        all
          .filter((device) => device.kind === 'videoinput' && device.deviceId)
          .map((device, index) => ({
            id: device.deviceId,
            name: device.label || `${index + 1}`,
          }))
      );
    } catch {
      setDevices([]);
    }
  };

  // A camera plugged in: show it if there was none, else just list it.
  const changed = () => {
    if (state() === 'none') fireAndForget(start(), 'teleprompter-camera');
    else if (state() === 'live')
      fireAndForget(list(session), 'teleprompter-camera');
  };
  navigator.mediaDevices?.addEventListener('devicechange', changed);

  onCleanup(() => {
    navigator.mediaDevices?.removeEventListener('devicechange', changed);
    session++;
    release();
  });

  return { devices, deviceId, stream, state, start };
}
