
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const required = ['M3U8_URL', 'FB_RTMP_URL', 'FB_STREAM_KEY'];

for (const name of required) {
  if (!process.env[name]) {
    console.error(`Missing secret: ${name}`);
    process.exit(1);
  }
}

const is720 = process.env.OUTPUT_RESOLUTION === '720p';

const width = is720 ? 1280 : 1920;
const height = is720 ? 720 : 1080;
const fps = 30;
const bitrate = is720 ? '2500k' : '4000k';

const htmlPath = path.resolve(__dirname, '../graphics/overlay.html');
const overlayPath = path.resolve(__dirname, '../overlay.png');

const outputUrl =
  process.env.FB_RTMP_URL.replace(/\/+$/, '') +
  '/' +
  process.env.FB_STREAM_KEY;

let browser;
let ffmpeg;
let stopping = false;

function shutdown() {
  if (stopping) return;
  stopping = true;

  if (ffmpeg && ffmpeg.exitCode === null) {
    ffmpeg.kill('SIGTERM');
  }

  if (browser) {
    browser.close().catch(() => {});
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function createOverlay() {
  console.log('Rendering transparent CSS overlay...');

  browser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  });

  const page = await browser.newPage({
    viewport: {
      width,
      height
    },
    deviceScaleFactor: 1
  });

  await page.goto(`file://${htmlPath}`, {
    waitUntil: 'load'
  });

  await page.waitForTimeout(2000);

  const image = await page.screenshot({
    type: 'png',
    omitBackground: true
  });

  fs.writeFileSync(overlayPath, image);

  await browser.close();
  browser = null;

  console.log('Transparent overlay created.');
}

async function startStream() {
  const args = [
    '-hide_banner',
    '-loglevel', 'warning',

    '-fflags', '+discardcorrupt+genpts',
    '-thread_queue_size', '512',
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '10',

    '-i', process.env.M3U8_URL,

    '-thread_queue_size', '64',
    '-loop', '1',
    '-framerate', String(fps),
    '-i', overlayPath,

    '-filter_complex',
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black[base];[1:v]format=rgba[ov];[base][ov]overlay=0:0:format=auto:shortest=0:eof_action=repeat[v]`,

    '-map', '[v]',
    '-map', '0:a?',

    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-threads', '2',
    '-pix_fmt', 'yuv420p',
    '-r', String(fps),

    '-g', '60',
    '-keyint_min', '60',
    '-b:v', bitrate,
    '-maxrate', bitrate,
    '-bufsize', is720 ? '5000k' : '8000k',

    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '44100',
    '-ac', '2',

    '-af',
    'highpass=f=70,lowpass=f=15500,equalizer=f=180:t=q:w=1:g=-1.5,equalizer=f=3200:t=q:w=1:g=1.2,acompressor=threshold=0.12:ratio=2:attack=20:release=250,alimiter=limit=0.95',

    '-flvflags', 'no_duration_filesize',
    '-f', 'flv',
    outputUrl
  ];

  console.log(`Starting ${width}x${height} Facebook Live stream...`);

  ffmpeg = spawn('ffmpeg', args, {
    stdio: ['ignore', 'inherit', 'inherit']
  });

  ffmpeg.on('error', (error) => {
    console.error('FFmpeg error:', error.message);
    shutdown();
  });

  ffmpeg.on('exit', (code, signal) => {
    console.log(`FFmpeg stopped. Code: ${code}, Signal: ${signal}`);
    process.exitCode = code === 0 ? 0 : 1;
    shutdown();
  });
}

(async () => {
  if (!fs.existsSync(htmlPath)) {
    throw new Error('graphics/overlay.html not found');
  }

  await createOverlay();

  if (stopping) return;

  await startStream();
})().catch((error) => {
  console.error(error);
  shutdown();
  process.exitCode = 1;
});
