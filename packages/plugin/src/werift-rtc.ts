/**
 * Node RTC factory for the Host/Client plugin.
 *
 * Native libwebrtc is preferred when present; the pure-TypeScript werift
 * implementation is shared with the self-hosted Server through
 * @dsh-remote/webrtc. Both backends load lazily so DSH startup is unaffected
 * when WebRTC is unused or forceRelay is enabled.
 */

import type {
  RtcDataChannel,
  RtcDataChannelInit,
  RtcIceCandidateInit,
  RtcIceServer,
  RtcPeerConnection,
  RtcPeerConnectionFactory,
  RtcSessionDescriptionInit,
  RtcStats,
} from '@dsh-remote/webrtc'
import { loadWeriftFactory, type WeriftFactoryOptions } from '@dsh-remote/webrtc'
import { normalizeSdpMLineIndex } from '@dsh-remote/protocol'
import { loadExternalNativeRtcFactory } from './native-rtc-helper.js'

export {
  buildWeriftFactory,
  detectHostIpv4Candidates,
  detectRouteHostIpv4Candidates,
  loadWeriftFactory,
  orderIceServersForWerift,
  shouldAdvertiseCandidate,
} from '@dsh-remote/webrtc'
export type { WeriftFactoryOptions } from '@dsh-remote/webrtc'

let cachedNativeFactory: RtcPeerConnectionFactory | undefined

interface NativeRtcModule {
  RTCPeerConnection?: new (config?: { iceServers?: RtcIceServer[] }) => NativePeerConnection
  default?: {
    RTCPeerConnection?: new (config?: { iceServers?: RtcIceServer[] }) => NativePeerConnection
  }
}

interface NativePeerConnection {
  connectionState: string
  iceConnectionState: string
  iceGatheringState: string
  signalingState: string
  onconnectionstatechange: (() => void) | null
  oniceconnectionstatechange: (() => void) | null
  onicegatheringstatechange: (() => void) | null
  onicecandidate: ((event: { candidate: NativeIceCandidate | null }) => void) | null
  ondatachannel: ((event: { channel: NativeDataChannel }) => void) | null
  createDataChannel(label: string, options?: RtcDataChannelInit): NativeDataChannel
  createOffer(): Promise<RtcSessionDescriptionInit>
  createAnswer(): Promise<RtcSessionDescriptionInit>
  setLocalDescription(description?: RtcSessionDescriptionInit): Promise<void>
  setRemoteDescription(description: RtcSessionDescriptionInit): Promise<void>
  addIceCandidate(candidate?: RtcIceCandidateInit | null): Promise<void>
  getStats(): Promise<RtcStats>
  close(): void
}

interface NativeIceCandidate extends RtcIceCandidateInit {
  toJSON?: () => RtcIceCandidateInit
}

interface NativeDataChannel {
  readonly label: string
  readonly ordered: boolean
  readyState: string
  bufferedAmount: number
  binaryType: string
  onopen: (() => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onbufferedamountlow: (() => void) | null
  send(data: Buffer | ArrayBuffer | string): void
  close(): void
}

/**
 * Node RTC factory used by the Plugin/VS Code clients and Host. Native
 * libwebrtc is preferred because its ICE behavior matches browser Remote Web;
 * werift remains the no-native fallback for environments that cannot load it.
 */
export async function loadNodeRtcFactory(options: WeriftFactoryOptions = {}): Promise<RtcPeerConnectionFactory | undefined> {
  const nativeFactory = isElectronRuntime()
    ? await loadExternalNativeRtcFactory().catch(() => undefined)
    : await loadNativeRtcFactory().catch(() => undefined)
  return nativeFactory ?? await loadWeriftFactory(options)
}

async function loadNativeRtcFactory(): Promise<RtcPeerConnectionFactory | undefined> {
  if (cachedNativeFactory !== undefined) return cachedNativeFactory
  try {
    const wrtc = (await import('@roamhq/wrtc')) as unknown as NativeRtcModule
    const RTCPeerConnection = wrtc.RTCPeerConnection ?? wrtc.default?.RTCPeerConnection
    if (RTCPeerConnection === undefined) return undefined
    cachedNativeFactory = buildNativeRtcFactory(RTCPeerConnection)
    return cachedNativeFactory
  } catch {
    return undefined
  }
}

function isElectronRuntime(): boolean {
  const versions = process.versions as NodeJS.ProcessVersions & { electron?: string }
  return typeof versions.electron === 'string' || process.env.ELECTRON_RUN_AS_NODE === '1'
}

function buildNativeRtcFactory(
  RTCPeerConnection: new (config?: { iceServers?: RtcIceServer[] }) => NativePeerConnection,
): RtcPeerConnectionFactory {
  return {
    create(configuration) {
      const raw = new RTCPeerConnection({ iceServers: configuration.iceServers })
      return {
        get connectionState(): string { return raw.connectionState },
        get iceConnectionState(): string { return raw.iceConnectionState },
        get iceGatheringState(): string { return raw.iceGatheringState },
        get signalingState(): string { return raw.signalingState },
        set onconnectionstatechange(value) { raw.onconnectionstatechange = value },
        get onconnectionstatechange() { return raw.onconnectionstatechange },
        set oniceconnectionstatechange(value) { raw.oniceconnectionstatechange = value },
        get oniceconnectionstatechange() { return raw.oniceconnectionstatechange },
        set onicegatheringstatechange(value) { raw.onicegatheringstatechange = value },
        get onicegatheringstatechange() { return raw.onicegatheringstatechange },
        set onicecandidate(value) {
          raw.onicecandidate = value === null ? null : event => value({
            candidate: event.candidate === null ? null : normalizeNativeCandidate(event.candidate),
          })
        },
        get onicecandidate() { return raw.onicecandidate as ((event: { candidate: RtcIceCandidateInit | null }) => void) | null },
        set ondatachannel(value) {
          raw.ondatachannel = value === null ? null : event => value({ channel: adaptNativeDataChannel(event.channel) })
        },
        get ondatachannel() { return raw.ondatachannel as ((event: { channel: RtcDataChannel }) => void) | null },
        createDataChannel(label, options) { return adaptNativeDataChannel(raw.createDataChannel(label, options)) },
        createOffer() { return raw.createOffer() },
        createAnswer() { return raw.createAnswer() },
        setLocalDescription(description) { return raw.setLocalDescription(description) },
        setRemoteDescription(description) { return raw.setRemoteDescription(description) },
        addIceCandidate(candidate) { return raw.addIceCandidate(candidate) },
        getStats() { return raw.getStats() },
        close() { raw.close() },
      }
    },
  }
}

function adaptNativeDataChannel(raw: NativeDataChannel): RtcDataChannel {
  let onmessage: ((event: { data: ArrayBuffer | string }) => void) | null = null
  return {
    get label(): string { return raw.label },
    get ordered(): boolean { return raw.ordered },
    get readyState() { return raw.readyState as RtcDataChannel['readyState'] },
    get bufferedAmount(): number { return raw.bufferedAmount },
    get binaryType(): string { return raw.binaryType },
    set binaryType(value: string) { raw.binaryType = value },
    set onopen(value: (() => void) | null) { raw.onopen = value },
    get onopen(): (() => void) | null { return raw.onopen },
    set onmessage(value: ((event: { data: ArrayBuffer | string }) => void) | null) {
      onmessage = value
      raw.onmessage = value === null ? null : event => value({ data: normalizeNativeMessageData(event.data) })
    },
    get onmessage(): ((event: { data: ArrayBuffer | string }) => void) | null { return onmessage },
    set onclose(value: (() => void) | null) { raw.onclose = value },
    get onclose(): (() => void) | null { return raw.onclose },
    set onerror(value: (() => void) | null) { raw.onerror = value },
    get onerror(): (() => void) | null { return raw.onerror },
    set onbufferedamountlow(value: (() => void) | null) { raw.onbufferedamountlow = value },
    get onbufferedamountlow(): (() => void) | null { return raw.onbufferedamountlow },
    send(data: ArrayBuffer | string) {
      raw.send(typeof data === 'string' ? data : Buffer.from(data))
    },
    close() { raw.close() },
  }
}

function normalizeNativeCandidate(candidate: NativeIceCandidate): RtcIceCandidateInit {
  const json = typeof candidate.toJSON === 'function'
    ? candidate.toJSON()
    : {
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
        usernameFragment: candidate.usernameFragment,
      }
  return {
    ...json,
    sdpMLineIndex: normalizeSdpMLineIndex(json.sdpMLineIndex),
  }
}

function normalizeNativeMessageData(data: unknown): ArrayBuffer | string {
  if (typeof data === 'string') return data
  if (data instanceof ArrayBuffer) return data
  if (ArrayBuffer.isView(data)) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  }
  return new Uint8Array().buffer
}
