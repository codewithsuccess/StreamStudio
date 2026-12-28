const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const required = ['M3U8_URL', 'FB_RTMP_URL', 'FB_STREAM_KEY'];
for (const name of required) {
  if (!process.env[name]) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
}

const resolution = process.env.OUTPUT_RESOLUTION === '720p'
  ? { width: 1280, height: 720, fps: 30, gop: 60 }
  : { width: 1920, height: 1080, fps: 30, gop: 60 };
const overlayFps = Math.max(5, Math.min(30, Number(process.env.OVERLAY_FPS || 15)));
const bitrate = process.env.VIDEO_BITRATE || (resolution.width === 1280 ? '2500k' : '4000k');
const playlist = process.env.M3U8_URL;
const rtmpBase = process.env.FB_RTMP_URL.replace(/\/+$/, '');
const streamKey = process.env.FB_STREAM_KEY;
const outputUrl = `${rtmpBase}/${streamKey}`;
const htmlPath = path.resolve(__dirname, '../graphics/overlay.html');

let browser;
let ffmpeg;
let stopping = false;

function shutdown(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  console.log(`Stopping StreamStudio (${signal})...`);
  if (ffmpeg && !ffmpeg.killed) ffmpeg.kill('SIGTERM');
  if (browser) browser.close().catch(() => {});
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

(async () => {
  if (!fs.existsSync(htmlPath)) throw new Error(`Overlay HTML not found: ${htmlPath}`);

  const ffmpegArgs = [
    '-hide_banner', '-loglevel', 'info',
    '-thread_queue_size', '512',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '10',
    '-i', playlist,
    '-thread_queue_size', '512',
    '-f', 'image2pipe', '-framerate', String(overlayFps), '-vcodec', 'png', '-i', 'pipe:0',
    '-filter_complex',
    `[0:v]scale=${resolution.width}:${resolution.height}:force_original_aspect_ratio=decrease,pad=${resolution.width}:${resolution.height}:(ow-iw)/2:(oh-ih)/2:color=black[base];[1:v]scale=${resolution.width}:${resolution.height}[ov];[base][ov]overlay=0:0:format=auto:eof_action=repeat[v]`,
    '-map', '[v]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-pix_fmt', 'yuv420p', '-r', String(resolution.fps),
    '-g', String(resolution.gop), '-keyint_min', String(resolution.gop),
    '-b:v', bitrate, '-maxrate', bitrate, '-bufsize', resolution.width === 1280 ? '5000k' : '8000k',
    '-af', 'highpass=f=70,lowpass=f=15500,equalizer=f=180:t=q:w=1:g=-1.5,equalizer=f=3200:t=q:w=1:g=1.2,acompressor=threshold=0.12:ratio=2:attack=20:release=250,alimiter=limit=0.95',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-flvflags', 'no_duration_filesize', '-f', 'flv', outputUrl
  ];

  console.log(`Starting ${resolution.width}x${resolution.height} output at ${resolution.fps} fps.`);
  console.log(`CSS overlay render rate: ${overlayFps} fps.`);
  console.log('Connecting to M3U8 source and Facebook RTMP...');

  ffmpeg = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
  ffmpeg.on('error', (err) => {
    console.error('Could not start FFmpeg:', err.message);
    shutdown('FFMPEG_ERROR');
  });
  ffmpeg.on('exit', (code, signal) => {
    console.log(`FFmpeg exited (code=${code}, signal=${signal}).`);
    shutdown('FFMPEG_EXIT');
    process.exitCode = code === 0 ? 0 : 1;
  });

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference'
  });
  await page.goto(`file://${htmlPath}`, { waitUntil: 'load' });
  await page.waitForTimeout(500);

  const frameInterval = 1000 / overlayFps;
  let nextFrameAt = Date.now();
  let frames = 0;
  console.log('Transparent CSS overlay is running.');

  while (!stopping && ffmpeg && ffmpeg.exitCode === null && !ffmpeg.stdin.destroyed) {
    const png = await page.screenshot({ type: 'png', omitBackground: true, animations: 'allow' });
    if (stopping || ffmpeg.stdin.destroyed) break;
    if (!ffmpeg.stdin.write(png)) {
      await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
    }
    frames++;
    if (frames % (overlayFps * 30) === 0) {
      console.log(`Overlay renderer active: ${frames} frames generated.`);
    }
    nextFrameAt += frameInterval;
    const wait = nextFrameAt - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    else nextFrameAt = Date.now();
  }

  if (ffmpeg && !ffmpeg.killed) ffmpeg.kill('SIGTERM');
  if (browser) await browser.close();
})().catch((err) => {
  console.error(err.stack || err.message || err);
  shutdown('ERROR');
  process.exitCode = 1;
});
