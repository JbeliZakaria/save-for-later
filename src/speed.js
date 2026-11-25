'use strict'

// How fast this line can actually pull a video: a short range read from the CDN
// that serves it, which is far closer to playback than a generic speed test.
// The answer only chooses the starting rendition, so a blocked or slow probe is
// never fatal — the caller keeps whatever it had.

const http = require('node:http')
const https = require('node:https')

const SAMPLE_BYTES = 1_500_000
// A body that ends early still measured a real transfer, but a handful of bytes
// says nothing about throughput.
const MIN_BYTES = 120_000
// Below this the clock is dominated by connection setup, not by the transfer.
const MIN_MS = 120
const SAMPLE_TIMEOUT = 10_000

// Resolves to megabits per second, or 0 when nothing could be measured.
function measure(sampleUrl, { bytes = SAMPLE_BYTES, timeout = SAMPLE_TIMEOUT } = {}) {
  return new Promise((resolve) => {
    let settled = false
    let request = null
    let timer = null
    let received = 0
    let startedAt = 0

    const report = () => {
      if (!startedAt) return 0
      const elapsed = Date.now() - startedAt
      // A fast line can hand over the whole sample in well under 100 ms; the
      // floor keeps that from reading as "no speed at all". A transfer that
      // stopped early is only trusted once it has run long enough to mean
      // something.
      if (elapsed < MIN_MS && received < bytes) return 0
      return (received * 8) / 1e6 / (Math.max(elapsed, 30) / 1000)
    }

    const finish = (mbps) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (request) {
        try {
          request.destroy()
        } catch {
          /* already gone */
        }
      }
      resolve(Number.isFinite(mbps) && mbps > 0 ? Math.round(mbps * 10) / 10 : 0)
    }

    let parsed
    try {
      parsed = new URL(String(sampleUrl))
    } catch {
      finish(0)
      return
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      finish(0)
      return
    }

    const client = parsed.protocol === 'https:' ? https : http
    // An idle CDN connection can hang for a while; the timer is what keeps a
    // probe from delaying the quality decision indefinitely.
    timer = setTimeout(() => finish(report()), timeout)

    try {
      request = client.get(
        parsed,
        { headers: { Range: `bytes=0-${bytes - 1}`, 'Accept-Encoding': 'identity' } },
        (res) => {
          if (res.statusCode >= 400) {
            res.resume()
            finish(0)
            return
          }
          res.on('data', (chunk) => {
            if (!startedAt) startedAt = Date.now()
            received += chunk.length
            if (received >= bytes) finish(report())
          })
          res.on('end', () => finish(received >= MIN_BYTES ? report() : 0))
          res.on('error', () => finish(report()))
        },
      )
      request.on('error', () => finish(report()))
      // A stalled socket hits this before the overall timer would.
      request.setTimeout(timeout, () => finish(report()))
    } catch {
      finish(0)
    }
  })
}

module.exports = { measure }
