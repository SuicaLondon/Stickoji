import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { maxFrames } from './media.js'

const decodeSeconds = 15

// Decode only local files in a per-call directory. Reject clips over the frame limit.
export async function ffmpegFrames(
  bytes: Buffer,
  format: 'webm' | 'png',
  positions: number[],
  executable = 'ffmpeg',
) {
  const temp = await mkdtemp(join(tmpdir(), 'stickoji-video-'))
  try {
    const input = join(temp, 'original')
    await writeFile(input, bytes, { mode: 0o600 })
    // The default VP9 decoder in some Linux builds silently drops transparency.
    let decoder = ['-f', 'webm', '-c:v', 'libvpx-vp9']
    let scale = 'scale=512:512:force_original_aspect_ratio=decrease'
    if (format === 'png') {
      decoder = ['-f', 'apng', '-ignore_loop', '1']
      scale = "scale='min(512,iw)':'min(512,ih)':force_original_aspect_ratio=decrease"
    }
    // The bundled Linux decoder is static. Limit its total address space to 512 MiB
    // in addition to FFmpeg's per-allocation limit. All paths stay separate arguments.
    let program = executable
    const prefix: string[] = []
    if (process.platform === 'linux' && executable !== 'ffmpeg') {
      program = '/bin/sh'
      prefix.push('-c', 'ulimit -v 524288 && exec "$@"', 'stickoji-decoder', executable)
    }
    await promisify(execFile)(
      program,
      [
        ...prefix,
        '-nostdin',
        '-loglevel',
        'error',
        '-xerror',
        '-protocol_whitelist',
        'file',
        '-timelimit',
        String(decodeSeconds),
        // FFmpeg probes all streams before selecting the first video track.
        '-max_streams',
        '4',
        '-max_alloc',
        String(32 * 1024 * 1024),
        '-max_pixels',
        String(4 * 1024 * 1024),
        '-threads',
        '1',
        ...decoder,
        '-i',
        input,
        '-map',
        '0:v:0',
        '-frames:v',
        String(maxFrames + 1),
        '-filter_threads',
        '1',
        '-vf',
        scale,
        '-fps_mode',
        'passthrough',
        '-vcodec',
        'png',
        '-threads',
        '1',
        join(temp, '%03d.png'),
      ],
      {
        env: { PATH: process.env.PATH },
        timeout: decodeSeconds * 1000,
        killSignal: 'SIGKILL',
        maxBuffer: 64 * 1024,
      },
    ).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') throw new Error('Animation decoding requires FFmpeg.')
      throw new Error('Failed to decode animation.')
    })
    const files = (await readdir(temp)).filter((file) => /^\d{3}\.png$/.test(file)).sort()
    if (!files.length || files.length > maxFrames || (format === 'png' && files.length < 2))
      throw new Error('Unexpected animation length.')
    return await Promise.all(
      positions.map((position) =>
        readFile(join(temp, files[Math.round(position * (files.length - 1))])),
      ),
    )
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
