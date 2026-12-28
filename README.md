# StreamStudio — GitHub Actions edition

A starter project that reads an authorized HLS/M3U8 source, renders a transparent animated HTML/CSS overlay with Chromium, composites it with FFmpeg, and sends the result to an RTMP destination such as Facebook Live.

## Repository setup

1. Create a GitHub repository named `StreamStudio`.
2. Upload all files and folders from this project, preserving their paths.
3. In the repository, open **Settings → Secrets and variables → Actions → New repository secret**.
4. Add these secrets:
   - `M3U8_URL`: full HLS playlist URL.
   - `FB_RTMP_URL`: Facebook Live server/base URL, without the stream key.
   - `FB_STREAM_KEY`: Facebook Live stream key.
5. Open **Actions → StreamStudio - M3U8 to Facebook Live → Run workflow**.
6. Choose 720p or 1080p and run it. Check the FFmpeg logs and Facebook Live Producer preview, then start the broadcast in Facebook if prompted.

## Customize the overlay

Edit `graphics/overlay.css`. The HTML layer is transparent and is composited over the source video. You can replace `graphics/logo.svg` with your own transparent SVG logo (keep the same filename), or update the `<img>` in `graphics/overlay.html` to use a different repository file.

The included overlay has animated diagonal lines, scanlines, a subtle moving colour wash, film grain, occasional glitch flashes, edge shading, and a small LIVE mark. Change the CSS variables at the top of `overlay.css` to adjust intensity.

## Notes and limitations

- Use only streams you own or are authorized to rebroadcast. CSS overlays do not grant rebroadcast rights or defeat copyright detection.
- GitHub-hosted runners are temporary and this workflow is capped at 350 minutes. It is not a 24/7 streaming host.
- A GitHub Actions run can be stopped from the Actions run page using **Cancel workflow**.
- GitHub-hosted runner availability, outbound network access, source HLS behavior, and Facebook RTMP requirements can affect reliability.
- The source audio is re-encoded to AAC and receives mild EQ, compression, and limiting. This changes its tonal balance and dynamics but does not make copyrighted audio authorized or reliably evade content-matching systems. Separate sound-effect tracks are not included in this starter.
- The overlay renderer produces transparent PNG frames at 15 fps by default. Increase `OVERLAY_FPS` in the workflow for smoother animation at additional CPU cost.
- Some HLS streams require headers, cookies, tokens, or a supported access method. This starter expects a directly accessible HTTP(S) playlist.
- Never commit stream keys or private playlist credentials to the repository.
