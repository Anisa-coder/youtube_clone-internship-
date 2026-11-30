export function recordMeeting(stage: HTMLElement, onFinish: (recording: Blob | null) => void) {
  if (typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined") throw new Error("Recording is unavailable in this browser.");
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const painter = canvas.getContext("2d");
  if (!painter || !canvas.captureStream) throw new Error("Recording is unavailable in this browser.");
  const context = new AudioContext();
  void context.resume().catch(() => {});
  const destination = context.createMediaStreamDestination();
  const output = canvas.captureStream(15);
  for (const track of destination.stream.getAudioTracks()) output.addTrack(track);
  const sources = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  let frame: ReturnType<typeof setInterval> | undefined;
  let chunks: Blob[] = [];
  let size = 0;
  let cancelled = false;

  const cleanup = () => {
    clearInterval(frame);
    for (const source of sources.values()) source.disconnect();
    output.getTracks().forEach(track => track.stop());
    void context.close().catch(() => {});
  };
  try {
    const recorder = new MediaRecorder(output, { videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 96_000 });
    function draw() {
      if (!painter) return;
      const tiles = [...stage.querySelectorAll<HTMLVideoElement>("video[data-recording-name]")];
      const columns = tiles.length > 1 ? Math.ceil(Math.sqrt(tiles.length)) : 1;
      const width = canvas.width / columns;
      const height = canvas.height / Math.max(1, Math.ceil(tiles.length / columns));
      painter.fillStyle = "#12151b";
      painter.fillRect(0, 0, canvas.width, canvas.height);
      const tracks = new Set<MediaStreamTrack>();
      tiles.forEach((video, index) => {
        const x = (index % columns) * width;
        const y = Math.floor(index / columns) * height;
        if (video.dataset.recordingVideo === "true" && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
          const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
          const w = video.videoWidth * scale;
          const h = video.videoHeight * scale;
          painter.drawImage(video, x + (width - w) / 2, y + (height - h) / 2, w, h);
        }
        painter.fillStyle = "#12151b";
        painter.fillRect(x + 6, y + height - 28, width - 12, 22);
        painter.fillStyle = "#fff";
        painter.font = "14px sans-serif";
        painter.fillText(video.dataset.recordingName || "Participant", x + 12, y + height - 12, width - 24);
        if (video.dataset.recordingMic === "true" && video.srcObject instanceof MediaStream) {
          for (const track of video.srcObject.getAudioTracks()) if (track.readyState === "live") tracks.add(track);
        }
      });
      for (const [track, source] of sources) {
        if (!tracks.has(track)) { source.disconnect(); sources.delete(track); }
      }
      for (const track of tracks) {
        if (sources.has(track)) continue;
        const source = context.createMediaStreamSource(new MediaStream([track]));
        source.connect(destination);
        sources.set(track, source);
      }
    }
    recorder.ondataavailable = ({ data }) => {
      if (!data.size || cancelled) return;
      chunks.push(data);
      size += data.size;
      if (size >= 100 * 1024 * 1024 && recorder.state !== "inactive") recorder.stop();
    };
    recorder.onstop = () => {
      cleanup();
      if (!cancelled) onFinish(chunks.length ? new Blob(chunks, { type: recorder.mimeType }) : null);
      chunks = [];
    };
    recorder.start(1000);
    frame = setInterval(draw, 66);
    return {
      stop(discard = false) {
        cancelled = discard;
        if (recorder.state !== "inactive") recorder.stop();
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
