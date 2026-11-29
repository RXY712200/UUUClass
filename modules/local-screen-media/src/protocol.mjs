import { createHash } from 'node:crypto';
export const MAX_AU = 2 * 1024 * 1024;
export const sha256 = bytes => createHash('sha256').update(bytes).digest();

export function inspect(bytes) {
  let flags = 0, vcl = false, aud = 0;
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] || bytes[i+1]) continue;
    let n = bytes[i+2] === 1 ? i+3 : bytes[i+2] === 0 && bytes[i+3] === 1 ? i+4 : -1;
    if (n < 0 || n >= bytes.length) continue;
    const t = bytes[n] & 31;
    if (t === 5) flags |= 1;
    if (t === 7) flags |= 2;
    if (t === 8) flags |= 4;
    if (t === 9) aud++;
    if (t === 1 || t === 5) vcl = true;
    i = n;
  }
  return { flags, vcl, aud };
}

// Streaming AUD-delimited Annex-B parser; FFmpeg inserts AUDs, not slice heuristics.
export class AccessUnits {
  pending = Buffer.alloc(0);
  constructor(consume) { this.consume = consume; }
  push(chunk) {
    if (this.pending.length + chunk.length > MAX_AU * 2) throw Error('Annex-B buffer bound exceeded');
    this.pending = Buffer.concat([this.pending, chunk]);
    const starts = [];
    for (let i = 0; i + 4 < this.pending.length; i++) {
      if (this.pending[i] || this.pending[i+1]) continue;
      const n = this.pending[i+2] === 1 ? i+3 : this.pending[i+2] === 0 && this.pending[i+3] === 1 ? i+4 : -1;
      if (n >= 0 && (this.pending[n] & 31) === 9) { starts.push(i); i = n; }
    }
    if (starts.length > 1) {
      // Headers preceding the first AUD belong to the first AU.
      let begin = 0;
      for (let i = 1; i < starts.length; i++) { this.emit(this.pending.subarray(begin, starts[i])); begin = starts[i]; }
      this.pending = Buffer.from(this.pending.subarray(begin));
    }
    // Four bytes of lookahead may be a split delimiter after an exactly-full AU.
    if (this.pending.length > MAX_AU + 4) throw Error('Access unit exceeds S.3 bound');
  }
  emit(bytes) {
    const info = inspect(bytes);
    if (!info.vcl || info.aud !== 1 || bytes.length > MAX_AU) throw Error('Invalid Annex-B access unit');
    if ((info.flags & 1) && info.flags !== 7) throw Error('IDR missing SPS/PPS');
    this.consume(Buffer.from(bytes), info.flags);
  }
  end() { if (this.pending.length) this.emit(this.pending); this.pending = Buffer.alloc(0); }
}

// S.3 wire layout is reused verbatim; no network listener is opened here.
export function pack({ type = 3, flags = 0, sequence, timestampUs, payload }) {
  if (payload.length > MAX_AU) throw Error('Payload bound');
  const h = Buffer.alloc(64); h.write('US31'); h[4] = type; h[5] = flags;
  h.writeBigUInt64LE(BigInt(sequence), 8); h.writeBigUInt64LE(BigInt(timestampUs), 16);
  h.writeUInt32LE(payload.length, 24); sha256(payload).copy(h, 28);
  return Buffer.concat([h, payload]);
}
export class WireReader {
  sequence = -1n; timestamp = -1n; hello = false; stopped = false;
  accept(bytes) {
    if (this.stopped || bytes.length < 64 || bytes.toString('ascii',0,4) !== 'US31') throw Error('Invalid S.3 header');
    const type = bytes[4], flags = bytes[5], size = bytes.readUInt32LE(24);
    if (![1,3,5].includes(type) || flags > 7 || bytes.readUInt16LE(6) || bytes.readUInt32LE(60) || size > MAX_AU || bytes.length !== 64 + size) throw Error('Invalid S.3 fields');
    const payload = bytes.subarray(64);
    if (!sha256(payload).equals(bytes.subarray(28,60))) throw Error('S.3 hash mismatch');
    const sequence = bytes.readBigUInt64LE(8), timestampUs = bytes.readBigUInt64LE(16);
    if (sequence <= this.sequence) throw Error('S.3 non-monotonic sequence');
    if (type === 1) {
      if (this.hello || flags || sequence !== 0n || timestampUs !== 0n || size !== 16 || payload.readUInt32LE(0) !== 1920 || payload.readUInt32LE(4) !== 1080 || ![10,15].includes(payload.readUInt32LE(8)) || payload.readUInt32LE(12) !== 1) throw Error('Invalid HELLO');
      this.hello = true;
    } else {
      if (!this.hello) throw Error('HELLO required');
      if (type === 3) {
        const info = inspect(payload);
        if (!info.vcl || info.flags !== flags || ((flags & 1) && flags !== 7) || timestampUs <= this.timestamp) throw Error('Invalid VIDEO');
        this.timestamp = timestampUs;
      } else { if (size || flags) throw Error('Invalid STOP'); this.stopped = true; }
    }
    this.sequence = sequence;
    return { type, flags, sequence, timestampUs, payload };
  }
}

// One in-flight + two pending AUs. Dropping a reference requires recovery IDR.
export class Mailbox {
  queue = []; bytes = 0; peakBytes = 0; peakFrames = 0; dropped = 0; waiting = true; closed = false; wake;
  constructor(requestKeyframe = () => {}) { this.requestKeyframe = requestKeyframe; }
  push(frame) {
    if (this.closed) return false;
    if (frame.payload.length > MAX_AU) throw Error('Mailbox AU bound');
    if (this.queue.length >= 2 || this.bytes + frame.payload.length > MAX_AU * 2) {
      this.dropped += this.queue.length; this.queue = []; this.bytes = 0; this.waiting = true;
      this.requestKeyframe();
    }
    if (this.waiting && frame.flags !== 7) { this.dropped++; return false; }
    this.waiting = false;
    this.queue.push(frame); this.bytes += frame.payload.length;
    this.peakBytes = Math.max(this.peakBytes, this.bytes); this.peakFrames = Math.max(this.peakFrames, this.queue.length);
    this.wake?.(); this.wake = undefined; return true;
  }
  async take() {
    while (!this.queue.length && !this.closed) await new Promise(r => this.wake = r);
    const f = this.queue.shift(); if (f) this.bytes -= f.payload.length; return f;
  }
  close() { this.closed = true; this.wake?.(); this.wake = undefined; }
  clear() { this.dropped += this.queue.length; this.queue = []; this.bytes = 0; this.waiting = true; }
}
