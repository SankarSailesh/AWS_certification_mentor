export type AudioRecorder = { start(): Promise<void>; stop(): Promise<Blob>; dispose(): void };

export function createAudioRecorder(): AudioRecorder {
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: Blob[] = [];
  const cleanup = () => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    recorder = null;
    chunks = [];
  };

  return {
    async start() {
      if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
        throw new Error("Voice dictation is not supported in this browser.");
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks = [];
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size) chunks.push(event.data);
      });
      recorder.start();
    },
    stop() {
      return new Promise((resolve, reject) => {
        if (!recorder || recorder.state === "inactive") return reject(new Error("No voice recording is active."));
        const active = recorder;
        active.addEventListener("stop", () => {
          const blob = new Blob(chunks, { type: active.mimeType || "audio/webm" });
          cleanup();
          resolve(blob);
        }, { once: true });
        active.addEventListener("error", () => {
          cleanup();
          reject(new Error("Voice recording failed. Please try again."));
        }, { once: true });
        active.stop();
      });
    },
    dispose: cleanup,
  };
}
