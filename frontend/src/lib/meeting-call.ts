import { io, type Socket } from "socket.io-client";
import { api, API_BASE } from "@/lib/api";

export type Participant = {
  id: string;
  name: string;
  role: "host" | "cohost" | "participant";
  mic: boolean;
  camera: boolean;
  sharing: boolean;
  hand: boolean;
  canShare: boolean;
  canChat: boolean;
};
export type RoomState = {
  id: string;
  startedAt: number;
  capacity: number;
  locked: boolean;
  recording: boolean;
  participants: Participant[];
};
export type MeetingMessage = {
  id: string;
  name: string;
  at: number;
  text?: string;
  file?: { name: string; data: ArrayBuffer };
};
type IceConfig = { iceServers: RTCIceServer[]; expiresAt: number };
type Admission = IceConfig & { token: string };
type Signal = { from: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
type Quality = "Connecting" | "Good" | "Fair" | "Poor";
type Peer = {
  connection: RTCPeerConnection;
  stream: MediaStream;
  audio?: RTCRtpSender;
  video?: RTCRtpSender;
  pending: RTCIceCandidateInit[];
  chain: Promise<void>;
  makingOffer: boolean;
  settingAnswer: boolean;
  ignoreOffer: boolean;
  bitrate: number;
  received: number;
  lost: number;
  quality: Quality;
};
export type CallView = {
  room: RoomState | null;
  selfId: string | null;
  streams: Map<string, MediaStream>;
  local: MediaStream;
  qualities: Map<string, Quality>;
  speaker: string | null;
  status: "connecting" | "joined" | "reconnecting";
};
type CallEvents = {
  view: (state: CallView) => void;
  chat: (messages: MeetingMessage[]) => void;
  error: (message: string) => void;
  ended: (message: string) => void;
};

const audioConstraints: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const videoConstraints: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } };

export class MeetingCall {
  private socket: Socket;
  private room: RoomState | null = null;
  private peers = new Map<string, Peer>();
  private status: CallView["status"] = "connecting";
  private mic: MediaStreamTrack | null = null;
  private camera: MediaStreamTrack | null = null;
  private screen: MediaStreamTrack | null = null;
  private local = new MediaStream();
  private audioContext: AudioContext | null = null;
  private meters = new Map<string, { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; track: MediaStreamTrack }>();
  private speaker: string | null = null;
  private closed = false;
  private ice: IceConfig | null = null;
  private admission: Admission | null = null;
  private joined = false;
  private renewal?: ReturnType<typeof setTimeout>;
  private qualityTimer: ReturnType<typeof setInterval>;
  private speakerTimer: ReturnType<typeof setInterval>;
  private mediaBusy = false;

  constructor(private id: string, private events: CallEvents) {
    this.socket = io(API_BASE + "/meetings", {
      withCredentials: true, autoConnect: false,
      auth: callback => {
        void api<Admission>(`/api/meetings/${id}/token`, { method: "POST", body: "{}" })
          .then(admission => {
            if (this.closed) return;
            this.admission = admission;
            callback({});
          })
          .catch(error => this.finish(error instanceof Error ? error.message : "Could not join the meeting."));
      },
    });
    this.socket.on("connect", () => void this.join());
    this.socket.on("connect_error", error => {
      if (!this.socket.active) this.finish(error.message || "Could not connect to the meeting.");
      else { this.status = "reconnecting"; this.publish(); }
    });
    this.socket.on("disconnect", () => {
      if (this.closed) return;
      this.joined = false;
      this.status = "reconnecting";
      for (const id of this.peers.keys()) this.removePeer(id);
      this.publish();
    });
    this.socket.on("room:state", (room: RoomState) => this.receiveRoom(room));
    this.socket.on("room:ended", (message: string) => this.finish(message));
    this.socket.on("participant:muted", () => {
      if (this.mic) this.mic.enabled = false;
      this.syncLocal();
    });
    this.socket.on("rtc:signal", (signal: Signal) => this.receiveSignal(signal));
    this.socket.on("chat:message", (message: MeetingMessage) => this.events.chat([message]));
    this.qualityTimer = setInterval(() => void this.sampleQuality(), 5000);
    this.speakerTimer = setInterval(() => this.sampleSpeakers(), 250);
    this.socket.connect();
  }

  private async join() {
    if (!this.admission) return;
    this.ice = this.admission;
    try {
      const response = await this.send<{ state: RoomState; chat: MeetingMessage[] }>("room:join", { id: this.id, token: this.admission.token });
      if (this.closed || !this.socket.connected) return;
      this.admission = null;
      this.joined = true;
      this.status = "joined";
      this.receiveRoom(response.state);
      this.events.chat(response.chat);
      this.syncLocal();
      this.scheduleIce();
    } catch (error) {
      if (this.socket.connected) this.finish(error instanceof Error ? error.message : "Could not join the meeting.");
    }
  }

  async send<T = object>(event: string, payload: object): Promise<T> {
    if (!this.socket.connected || this.closed) throw new Error("Meeting connection is unavailable.");
    const reply = await this.socket.timeout(8000).emitWithAck(event, payload);
    if (!reply?.ok) throw new Error(reply?.error || "The meeting request failed.");
    return reply as T;
  }

  private receiveRoom(room: RoomState) {
    if (this.closed) return;
    this.room = room;
    const self = room.participants.find(participant => participant.id === this.socket.id);
    if (self && !self.canShare && this.screen) this.stopShare();
    const current = new Set(room.participants.map(participant => participant.id));
    for (const id of this.peers.keys()) if (!current.has(id)) this.removePeer(id);
    for (const participant of room.participants) {
      if (participant.id !== this.socket.id && !this.peers.has(participant.id)) this.addPeer(participant.id);
    }
    this.publish();
  }

  private addPeer(id: string) {
    const connection = new RTCPeerConnection({ iceServers: this.ice?.iceServers || [] });
    const peer: Peer = {
      connection, stream: new MediaStream(), pending: [], chain: Promise.resolve(), makingOffer: false,
      settingAnswer: false, ignoreOffer: false, bitrate: 0, received: 0, lost: 0, quality: "Connecting",
    };
    this.peers.set(id, peer);
    const initiator = (this.socket.id || "") < id;
    if (initiator) {
      peer.audio = connection.addTransceiver("audio", { direction: "sendrecv" }).sender;
      peer.video = connection.addTransceiver("video", { direction: "sendrecv" }).sender;
      void this.updateSenders(peer);
    }
    connection.ontrack = ({ track }) => {
      peer.stream.addTrack(track);
      this.publish();
    };
    connection.onicecandidate = ({ candidate }) => {
      if (candidate && this.socket.connected) this.socket.emit("rtc:signal", { to: id, candidate: candidate.toJSON() });
    };
    connection.onnegotiationneeded = async () => {
      if (!this.socket.connected || connection.signalingState !== "stable") return;
      try {
        peer.makingOffer = true;
        await connection.setLocalDescription();
        this.socket.emit("rtc:signal", { to: id, description: connection.localDescription?.toJSON() });
      } catch {
        if (this.peers.get(id) === peer) this.events.error("A media connection could not negotiate. Trying again when the network recovers.");
      } finally {
        peer.makingOffer = false;
      }
    };
    connection.onconnectionstatechange = () => {
      peer.quality = connection.connectionState === "connected" ? "Good" : connection.connectionState === "failed" ? "Poor" : "Connecting";
      if (connection.connectionState === "failed") connection.restartIce();
      this.publish();
    };
  }

  private receiveSignal({ from, description, candidate }: Signal) {
    const peer = this.peers.get(from);
    if (!peer) return;
    const { connection } = peer;
    peer.chain = peer.chain.then(async () => {
      if (connection.signalingState === "closed") return;
      if (description) {
        const collision = description.type === "offer" && (peer.makingOffer || (connection.signalingState !== "stable" && !peer.settingAnswer));
        peer.ignoreOffer = (this.socket.id || "") < from && collision;
        if (peer.ignoreOffer) return;
        peer.settingAnswer = description.type === "answer";
        try {
          await connection.setRemoteDescription(description);
        } finally {
          peer.settingAnswer = false;
        }
        for (const ice of peer.pending.splice(0)) await connection.addIceCandidate(ice).catch(() => {});
        if (description.type === "offer") {
          for (const transceiver of connection.getTransceivers()) {
            transceiver.direction = "sendrecv";
            if (transceiver.receiver.track.kind === "audio") peer.audio = transceiver.sender;
            else if (transceiver.receiver.track.kind === "video") peer.video = transceiver.sender;
          }
          await this.updateSenders(peer);
          await connection.setLocalDescription();
          if (this.socket.connected) this.socket.emit("rtc:signal", { to: from, description: connection.localDescription?.toJSON() });
        }
      } else if (candidate && !peer.ignoreOffer) {
        if (connection.remoteDescription) await connection.addIceCandidate(candidate).catch(() => {});
        else if (peer.pending.length < 100) peer.pending.push(candidate);
      }
    }).catch(() => {
      if (connection.signalingState !== "closed") this.events.error("A peer connection could not be established.");
    });
  }

  private removePeer(id: string) {
    this.peers.get(id)?.connection.close();
    this.peers.delete(id);
    this.meters.get(id)?.source.disconnect();
    this.meters.delete(id);
  }

  private async updateSenders(peer: Peer) {
    await Promise.allSettled([
      peer.audio?.replaceTrack(this.mic),
      peer.video?.replaceTrack(this.screen || this.camera),
    ]);
  }

  private syncLocal() {
    const tracks = [this.mic, this.screen || this.camera].filter((track): track is MediaStreamTrack => !!track);
    this.local = new MediaStream(tracks);
    for (const peer of this.peers.values()) void this.updateSenders(peer);
    if (this.joined && this.socket.connected) {
      this.socket.emit("participant:media", { mic: !!this.mic?.enabled, camera: !!this.camera, sharing: !!this.screen });
    }
    this.publish();
  }

  async resumeAudio() {
    if (this.closed || typeof AudioContext === "undefined") return;
    this.audioContext ??= new AudioContext();
    await this.audioContext.resume().catch(() => {});
  }

  async microphone(deviceId?: string) {
    if (this.mic && !deviceId) {
      this.mic.enabled = !this.mic.enabled;
      this.syncLocal();
      return;
    }
    const enabled = this.mic?.enabled ?? true;
    await this.capture("audio", { ...audioConstraints, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) }, enabled);
  }

  async video(device?: { deviceId: string } | { facingMode: "user" | "environment" }) {
    if (this.camera && !device) {
      this.camera.stop();
      this.camera = null;
      this.syncLocal();
      return;
    }
    const choice = device && ("deviceId" in device ? { deviceId: { exact: device.deviceId } } : { facingMode: { exact: device.facingMode } });
    await this.capture("video", { ...videoConstraints, ...choice }, true);
  }

  async switchCamera() {
    if (!this.camera) return;
    const facingMode = this.camera.getSettings().facingMode === "environment" ? "user" : "environment";
    await this.video({ facingMode });
  }

  private async capture(kind: "audio" | "video", constraints: MediaTrackConstraints, enabled: boolean) {
    if (this.closed || this.mediaBusy) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera and microphone require HTTPS or localhost.");
    this.mediaBusy = true;
    const field = kind === "audio" ? "mic" : "camera";
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ [kind]: constraints });
      } catch (error) {
        // Some phones cannot open the second camera until the first is released.
        if (kind !== "video" || !this.camera || !(error instanceof DOMException) || error.name !== "NotReadableError") throw error;
        this.camera.stop();
        this.camera = null;
        this.syncLocal();
        stream = await navigator.mediaDevices.getUserMedia({ video: constraints });
      }
      const track = stream.getTracks()[0];
      if (this.closed || !track) { stream.getTracks().forEach(item => item.stop()); return; }
      this[field]?.stop();
      this[field] = track;
      track.enabled = enabled;
      track.onended = () => {
        if (this[field] === track) { this[field] = null; this.syncLocal(); }
      };
      this.syncLocal();
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") throw new Error("Device permission was denied. You can stay in the meeting and enable access later.");
      throw new Error(`Could not open the ${kind === "audio" ? "microphone" : "camera"}. Check your device selection and browser settings.`);
    } finally {
      this.mediaBusy = false;
    }
  }

  async share() {
    if (this.screen) { this.stopShare(); return; }
    if (!this.room?.participants.find(person => person.id === this.socket.id)?.canShare) throw new Error("Screen sharing is disabled for you.");
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Screen sharing is unavailable in this browser.");
    if (this.mediaBusy) return;
    this.mediaBusy = true;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      if (this.closed || !this.socket.connected || !this.room?.participants.find(person => person.id === this.socket.id)?.canShare || !track) {
        stream.getTracks().forEach(item => item.stop());
        return;
      }
      this.screen = track;
      track.onended = () => { if (this.screen === track) this.stopShare(); };
      this.syncLocal();
    } finally {
      this.mediaBusy = false;
    }
  }

  private stopShare() {
    this.screen?.stop();
    this.screen = null;
    this.syncLocal();
  }

  private scheduleIce(delay?: number) {
    clearTimeout(this.renewal);
    this.renewal = setTimeout(async () => {
      if (!this.joined || this.closed) return;
      try {
        const ice = await api<IceConfig>(`/api/meetings/${this.id}/ice`, { method: "POST", body: "{}" });
        if (this.closed || !this.joined) return;
        this.ice = ice;
        for (const { connection } of this.peers.values()) {
          connection.setConfiguration({ ...connection.getConfiguration(), iceServers: ice.iceServers });
          if (ice.iceServers.some(server => !!server.credential)) connection.restartIce();
        }
        this.scheduleIce();
      } catch {
        if (!this.closed) this.scheduleIce(30_000);
      }
    }, delay ?? Math.max(10_000, (this.ice?.expiresAt || Date.now()) - Date.now() - 300_000));
  }

  private async sampleQuality() {
    for (const peer of this.peers.values()) {
      if (peer.connection.connectionState !== "connected") continue;
      try {
        let rtt = 0;
        let loss = 0;
        let bitrate = Infinity;
        const stats = await peer.connection.getStats();
        stats.forEach(report => {
          if (report.type === "candidate-pair" && report.nominated && report.state === "succeeded") {
            rtt = report.currentRoundTripTime || 0;
            bitrate = report.availableOutgoingBitrate ?? Infinity;
          }
          if (report.type === "inbound-rtp" && report.kind === "video") {
            const received = Math.max(0, (report.packetsReceived ?? 0) - peer.received);
            const lost = Math.max(0, (report.packetsLost ?? 0) - peer.lost);
            loss = lost / Math.max(1, received + lost);
            peer.received = report.packetsReceived ?? 0;
            peer.lost = report.packetsLost ?? 0;
          }
        });
        peer.quality = rtt > 0.6 || loss > 0.1 || bitrate < 160_000 ? "Poor" : rtt > 0.25 || loss > 0.03 || bitrate < 400_000 ? "Fair" : "Good";
        const ceiling = peer.quality === "Poor" ? 110_000 : peer.quality === "Fair" ? 280_000 : this.screen ? 900_000 : 550_000;
        if (peer.video && peer.bitrate !== ceiling) {
          const params = peer.video.getParameters();
          if (params.encodings.length) {
            params.encodings[0].maxBitrate = ceiling;
            params.encodings[0].scaleResolutionDownBy = peer.quality === "Poor" ? 2 : 1;
            await peer.video.setParameters(params);
            peer.bitrate = ceiling;
          }
        }
      } catch {
        // Statistics and encoding parameters vary by browser.
      }
    }
    this.publish();
  }

  private sampleSpeakers() {
    const context = this.audioContext;
    if (!context || context.state !== "running") return;
    let loudest = 0.032;
    let speaker = null;
    const samples = new Uint8Array(256);
    for (const person of this.room?.participants || []) {
      const track = person.id === this.socket.id ? this.mic : this.peers.get(person.id)?.stream.getAudioTracks()[0];
      if (!person.mic || !track || track.muted || !track.enabled) continue;
      let meter = this.meters.get(person.id);
      if (meter?.track !== track) {
        meter?.source.disconnect();
        const source = context.createMediaStreamSource(new MediaStream([track]));
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        meter = { source, analyser, track };
        this.meters.set(person.id, meter);
      }
      meter.analyser.getByteTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length);
      if (level > loudest) { loudest = level; speaker = person.id; }
    }
    if (speaker !== this.speaker) { this.speaker = speaker; this.publish(); }
  }

  private publish() {
    if (this.closed) return;
    this.events.view({
      room: this.room, selfId: this.socket.id || null, local: this.local, speaker: this.speaker, status: this.status,
      streams: new Map([...this.peers].map(([id, peer]) => [id, peer.stream])),
      qualities: new Map([...this.peers].map(([id, peer]) => [id, peer.quality])),
    });
  }

  private finish(message: string) {
    if (this.closed) return;
    this.close();
    this.events.ended(message);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.joined && this.socket.connected) this.socket.emit("room:leave", {});
    this.socket.disconnect();
    clearInterval(this.qualityTimer);
    clearInterval(this.speakerTimer);
    clearTimeout(this.renewal);
    for (const id of this.peers.keys()) this.removePeer(id);
    for (const meter of this.meters.values()) meter.source.disconnect();
    this.meters.clear();
    void this.audioContext?.close().catch(() => {});
    for (const track of [this.mic, this.camera, this.screen]) track?.stop();
  }
}
