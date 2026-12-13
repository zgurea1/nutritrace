// Ask the browser for its rear lens; use its actual device ID rather than
// restoring a previous front-camera choice. Release the permission stream
// before the decoder opens its own stream (important on mobile devices).
export async function rearCameraId(mediaDevices) {
  const stream = await mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
  let settings;
  try {
    settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
  } finally {
    stream.getTracks().forEach(track => track.stop());
  }
  const cameras = (await mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
  const rear = cameras.find(device => /back|rear|environment|arrière|trasera|rück|задн/i.test(device.label));
  if (settings.facingMode === 'environment' && settings.deviceId) return settings.deviceId;
  return rear?.deviceId || settings.deviceId || cameras[0]?.deviceId || '';
}
