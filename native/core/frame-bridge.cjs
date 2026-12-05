"use strict";
// Decoded-frame handoff from the student receiver to the native window.
//
// The player decodes H.264 into a BGRA frame; the window process owns the actual
// rendering surface. Frames therefore travel through one bounded shared file (one
// frame buffer, reused) plus a small JSON notification, never as base64 JSON. The
// window reads the buffer and paints it; a frame that arrives while the previous
// one is still being read is dropped rather than queued, so memory stays flat.
const fs = require("node:fs");
const path = require("node:path");

const FRAME_FILE = "media-frame.bin";
const DEFAULT_WIDTH = 1920;
const DEFAULT_HEIGHT = 1080;

class FrameBridge {
  constructor({ dataDir, send, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT }) {
    this.dataDir = dataDir;
    this.send = send;
    this.width = width;
    this.height = height;
    this.file = path.join(dataDir, FRAME_FILE);
    this.bytes = width * height * 4;
    this.seq = 0;
    this.fd = null;
    this.closed = false;
  }

  ensureFile() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.fd ??= fs.openSync(this.file, "w+");
    return this.fd;
  }

  /**
   * Writes one decoded frame and announces it. Returns true when the frame was
   * handed over; false for a malformed frame that must not be displayed.
   */
  write(frame) {
    if (this.closed || !frame || !frame.bgra) return false;
    const width = Number(frame.width) || this.width;
    const height = Number(frame.height) || this.height;
    if (width !== this.width || height !== this.height) return false;
    if (frame.bgra.length !== this.bytes) return false;
    const seq = this.seq + 1;
    try {
      const fd = this.ensureFile();
      // Layout: [before marker][pixels][after marker]. The writer publishes the
      // sequence before it touches the pixels and again after them, so a reader that
      // overlaps a newer write sees a marker mismatch instead of a torn frame.
      const marker = Buffer.alloc(4);
      marker.writeUInt32LE(seq >>> 0, 0);
      fs.writeSync(fd, marker, 0, 4, 0);
      fs.writeSync(fd, frame.bgra, 0, this.bytes, 4);
      fs.writeSync(fd, marker, 0, 4, 4 + this.bytes);
    } catch {
      return false;
    }
    this.seq = seq;
    try {
      this.send({
        event: "media.frame",
        data: {
          seq,
          file: this.file,
          width: this.width,
          height: this.height,
          stride: this.width * 4,
          bytes: this.bytes,
          broadcast: typeof frame.broadcast === "string" ? frame.broadcast.slice(0, 128) : "",
          broadcastGeneration: Number(frame.broadcastGeneration) || 0,
          generation: Number(frame.generation) || 0,
          ordinal: Number(frame.decodedOrdinal) || 0,
        },
      });
    } catch {
      return true;
    }
    return true;
  }

  close() {
    this.closed = true;
    if (this.fd !== null) {
      try {
        fs.closeSync(this.fd);
      } catch {
        /* already closed */
      }
      this.fd = null;
    }
  }
}

module.exports = { FrameBridge, FRAME_FILE, DEFAULT_WIDTH, DEFAULT_HEIGHT };
