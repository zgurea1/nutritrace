import test from 'node:test';
import assert from 'node:assert/strict';
import { rearCameraId } from '../src/lib/scanner-camera.js';
function devices(settings, cameras) {
  let stopped = false;
  return {
    async getUserMedia(constraints) {
      assert.deepEqual(constraints, { video: { facingMode: { ideal: 'environment' } } });
      const track = { getSettings: () => settings, stop: () => { stopped = true; } };
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    },
    async enumerateDevices() { assert.ok(stopped, 'release initial camera before decoder opens'); return cameras; },
  };
}
test('use actual rear camera even when a different lens is first in device list', async () => {
  assert.equal(await rearCameraId(devices({ facingMode: 'environment', deviceId: 'rear' }, [{ kind: 'videoinput', deviceId: 'front' }])), 'rear');
});
test('choose labelled rear lens when browser ignores facing preference', async () => {
  assert.equal(await rearCameraId(devices({ deviceId: 'front' }, [{ kind: 'videoinput', deviceId: 'front', label: 'Front' }, { kind: 'videoinput', deviceId: 'rear', label: 'Back Camera' }])), 'rear');
});
test('single-camera computers remain usable without a camera selector', async () => {
  assert.equal(await rearCameraId(devices({}, [{ kind: 'videoinput', deviceId: 'webcam', label: '' }])), 'webcam');
  assert.equal(await rearCameraId(devices({}, [])), '');
});
test('camera permission failure is returned without retrying another lens', async () => {
  const denied = new Error('permission denied');
  await assert.rejects(rearCameraId({ getUserMedia: async () => { throw denied; } }), error => error === denied);
});
