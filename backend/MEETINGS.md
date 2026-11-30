# Meetings

Open the frontend’s **Meetings** page to create a one-to-one or group call. A one-to-one room has two seats. Group rooms have six seats by default and can be configured for two to eight. Share the generated URL or room ID. Invitees sign in through the existing Google and email verification flow, then return to the room. Microphone and camera start off.

## Signaling and room lifecycle

Express exposes three authenticated, origin-checked endpoints. The room ID is random and grants access only to signed-in users admitted by the room policy.

| Endpoint | Input and response |
| --- | --- |
| `POST /api/meetings` | `{ kind: "direct" \| "group" }` → `{ id }` |
| `POST /api/meetings/:id/token` | Returns `{ token, iceServers, expiresAt }`. The HMAC-SHA-256 join token expires after two minutes and binds the room and user to the current Express session. `expiresAt` is the ICE credential expiry. |
| `POST /api/meetings/:id/ice` | Returns fresh `{ iceServers, expiresAt }` for the active participant’s authenticated session. |

The Socket.IO `/meetings` namespace shares Express’s cookie session and Passport middleware. Connections recheck auth session revocation and expiry every minute. Client events acknowledge with `{ ok: true }` or `{ ok: false, error }`. SDP and ICE go only to the named peer in the same room. Participant IDs in socket events are socket IDs.

| Client event | Payload |
| --- | --- |
| `room:join` | `{ id, token }`. Success also returns `state` and recent text chat. |
| `room:leave` | `{}` |
| `rtc:signal` | `{ to, description }` for an offer or answer, or `{ to, candidate }` for ICE |
| `participant:media` | `{ mic, camera, sharing }` booleans |
| `participant:hand` | `{ raised }` |
| `chat:send` | `{ text }` (including emoji) or `{ file: { name, data } }` with binary data up to 512 KB |
| `host:action` | `{ action, to?, value? }`. Actions are `mute`, `kick`, `lock`, `cohost`, `share`, `chat`, `recording`, and `end`. The host alone can assign co-hosts, record, or end the meeting. |

The server emits `room:state` snapshots, `rtc:signal` with a server-assigned `from`, `chat:message`, `participant:muted`, and `room:ended`. Host and co-host permissions are enforced on the server. Locking blocks new attendees while previously admitted users can reconnect. Kicked users cannot rejoin. One active connection per account in a room avoids duplicate audio after reload.

Rooms and the last 50 text messages live in one backend process. Chat files go to currently connected members and have no server-side history. A room ends when the host ends it, when it is empty for ten minutes, after eight hours, or on backend restart. Clients request a fresh token after signaling drops, rebuild the peer connections, and restore the same room after a browser refresh. Refresh starts the camera and microphone off again.

## Media, TURN, and recording

Browser WebRTC transports media over DTLS-SRTP. Use HTTPS for the frontend and API in production and allow WebSocket upgrades on `/socket.io/`. The backend relays signaling and chat. It does not mix or record media.

Set `MEETING_STUN_URLS` and `MEETING_TURN_URLS` to comma-separated ICE URLs. For coturn, enable `use-auth-secret` and configure the same high-entropy secret as `MEETING_TURN_SECRET`. The server generates one-hour TURN REST credentials. Clients refresh before expiry and restart ICE to use the new credentials. Rotate the shared secret on the TURN service and backend in coordination. TURN is needed to reach peers behind restrictive NAT or firewalls. Blank ICE settings are suitable for local testing with directly reachable peers.

The browser requests echo cancellation and noise suppression and reduces video bitrate on constrained connections where the browser supports it. Host mute and screen-sharing controls are enforced by the supported clients. A modified peer can disguise a screen source as a camera in a mesh call, so use an SFU for deployments that need server-controlled media routing or larger rooms.

The host can record the video grid and microphone audio locally when supported by the browser. The room displays a recording indicator. Stop recording or leave the call to make the file available to download in that tab. Recordings are kept in browser memory until downloaded, with a roughly 100 MB cap. Screen system audio is not captured. Download the recording before closing or refreshing the tab.
