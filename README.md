# Local Interval Video Cutter

Local Interval Video Cutter is a local desktop-style web application for interval-based video automation. You drop video files into a local input folder, open the React app in your browser, select a source video, define repeating keep/remove intervals, optionally transform kept segments, generate a final output video, and preview or download the result.

The app is fully filesystem-based. It does not use a database by default.

## What the App Does

- Scans a local `server/input-videos` folder for supported video files
- Uses FFprobe to read metadata like duration, resolution, FPS, codec, and file size
- Supports decimal keep/remove durations such as `3.5`
- Supports both `keep-first` and `remove-first` interval patterns
- Uses a fast FFmpeg filter mode when no transforms are needed
- Uses a segment-based FFmpeg workflow when transforms are enabled
- Applies transforms only to kept segments
- Adds a reusable timeline visualizer with kept, removed, transformed, protected, manual-remove, and scene-marker overlays
- Supports fixed interval, scene-aware interval, and scene-only cutting modes
- Runs local scene detection with FFmpeg and caches results as JSON
- Tracks job progress, stages, elapsed time, and ETA
- Streams input and output videos in the browser for preview
- Stores settings and last-used options in `server/config/settings.json`

## Requirements

- Node.js 18+ recommended
- npm 9+ recommended
- FFmpeg installed locally
- FFprobe installed locally

## Project Structure

```txt
local-interval-video-cutter/
  package.json
  README.md
  .gitignore
  server/
    package.json
    src/
      index.js
      ffmpegService.js
      videoScanner.js
      jobManager.js
      utils.js
    input-videos/
    output-videos/
    temp/
    logs/
    config/
      settings.json
  client/
    package.json
    index.html
    vite.config.js
    src/
      main.jsx
      App.jsx
      api.js
      components/
        Layout.jsx
        VideoSelector.jsx
        IntervalCutterTab.jsx
        TransformTab.jsx
        PreviewExportTab.jsx
        SettingsTab.jsx
        JobProgress.jsx
      styles/
        global.css
```

## Supported Input Formats

- `.mp4`
- `.mkv`
- `.mov`
- `.avi`
- `.webm`
- `.m4v`

## How Processing Works

### Mode A: Fast Simple Mode

Used when no kept-segment transformations are enabled.

- Applies the repeating keep/remove pattern directly with FFmpeg filters
- Faster than extracting individual segments
- Best for straightforward interval cutting

### Mode B: Segment-Based Mode

Used when kept-segment transformations are enabled.

- Builds a kept-segment plan in JavaScript
- Extracts each kept segment as a temp file
- Applies reverse, rotate, flip, and mute rules only to targeted kept segments
- Concatenates compatible temp segments into one final output video

### Scene Detection

- Uses local FFmpeg-based scene detection to find visual shot changes
- Saves scene detection cache files to `server/config/scene-cache/`
- Can show scene markers on the timeline without changing the cut plan
- Can enhance interval cutting by snapping nearby boundaries to detected scene changes
- Can drive scene-only cutting, such as keeping alternate scenes

## Install FFmpeg

You need both `ffmpeg` and `ffprobe`.

### Windows

Options:

1. Install with `winget` if available:

```bash
winget install Gyan.FFmpeg
```

2. Or download a Windows build, extract it, and add the `bin` folder to your system `PATH`.

After installation, confirm:

```bash
ffmpeg -version
ffprobe -version
```

If you prefer not to edit your system `PATH`, open the app Settings tab and paste the full paths to `ffmpeg.exe` and `ffprobe.exe`.

### macOS

```bash
brew install ffmpeg
```

### Ubuntu / Debian

```bash
sudo apt update
sudo apt install ffmpeg
```

## Install Dependencies

### Root-level install

From the project root:

```bash
npm install
npm run install:all
```

### Server-only install

```bash
cd server
npm install
```

### Client-only install

```bash
cd client
npm install
```

If PowerShell blocks `npm`, use `npm.cmd` instead.

## Run the App

### Option 1: Run both frontend and backend from the root

```bash
npm run dev
```

This starts:

- Express backend on `http://localhost:4000`
- Vite frontend on `http://localhost:5173`

### Option 2: Run backend and frontend separately

Backend:

```bash
cd server
npm install
npm run dev
```

Frontend:

```bash
cd client
npm install
npm run dev
```

## Where to Put Input Videos

Place your source videos in:

```txt
server/input-videos/
```

The backend automatically creates these folders if they do not exist:

```txt
server/input-videos
server/output-videos
server/temp
server/logs
server/config
```

## Where Output Videos Appear

Processed videos are written to:

```txt
server/output-videos/
```

Temporary segment files are written to:

```txt
server/temp/
```

Job logs are written to:

```txt
server/logs/
```

## Example Workflow

1. Start the backend and frontend.
2. Copy one or more videos into `server/input-videos/`.
3. Open the frontend in your browser.
4. Go to `Video Selection` and pick a source video.
5. Review metadata and preview the original.
6. Go to `Interval Cutter`.
7. Enter values such as:

```txt
Keep duration: 3
Remove duration: 3
Pattern mode: keep-first
Start offset: 0
```

8. Choose an output filename such as `example_processed.mp4`.
9. Optional: open `Transform Pattern` and enable rotation, flipping, reverse playback, or audio muting for targeted kept segments.
10. Optional: open `Scene Detection`, analyze the video, and load scene markers into the timeline.
11. Optional: switch `Cutting mode` to `Scene-aware interval` or `Scene-only`.
12. Open `Preview & Export` and click `Generate Video`.
13. Watch progress update live.
14. Preview the final output in the browser.
15. Download the output or open the output folder.

## API Overview

Main backend routes:

- `GET /api/videos`
- `GET /api/videos/:filename/metadata`
- `GET /api/videos/:filename/stream`
- `POST /api/jobs`
- `GET /api/jobs/:jobId`
- `POST /api/jobs/:jobId/cancel`
- `GET /api/outputs`
- `GET /api/outputs/:filename/stream`
- `DELETE /api/outputs/:filename`
- `GET /api/settings`
- `POST /api/settings`
- `POST /api/settings/test-ffmpeg`
- `POST /api/temp/clean`
- `POST /api/outputs/open-folder`
- `POST /api/scene-detection/analyze`
- `GET /api/scene-detection/:jobId`
- `POST /api/scene-detection/:jobId/cancel`
- `GET /api/scene-detection/cache/:filename`
- `POST /api/scene-detection/cache/:filename/action`
- `DELETE /api/scene-detection/cache/:filename`
- `GET /api/scene-detection/thumbnails/:filename/:thumbName`

## Key Features

### Interval Cutter

- Keep/remove durations support integers and decimals
- `keep-first` and `remove-first` patterns
- Cutting modes:
  - Fixed interval
  - Scene-aware interval
  - Scene-only
- Optional start offset
- Optional max duration
- Overwrite protection
- Output modes:
  - One complete video
  - Separate kept segments only
  - Both complete video and separate kept segments
- Quality presets:
  - High
  - Medium
  - Low
  - Custom CRF

### Timeline Visualizer

- SVG-based reusable timeline component
- Kept, removed, transformed, protected, and manual-remove overlays
- Scene change markers
- Hover details with start, end, duration, action, transform, and source
- Click-to-seek back to the original preview position
- Playhead sync from the original preview player
- Zoom in, zoom out, and reset zoom
- Segment table and timeline selection sync

### Scene Detection

- FFmpeg-based scene detection engine
- Sensitivity presets:
  - High sensitivity: threshold `8`
  - Balanced: threshold `10`
  - Low sensitivity: threshold `14`
  - Custom
- Cache-backed results with scene markers, scene list, and optional thumbnails
- Scene actions:
  - Protect scene
  - Remove scene
  - Mark scene as important
- Scene cache files are stored in:

```txt
server/config/scene-cache/
```

- Scene thumbnails are stored in:

```txt
server/config/scene-cache/thumbnails/
```

### Transform Pattern

- No transform
- Reverse video only
- Reverse video and audio
- Reverse video and mute audio
- Rotate:
  - 90 clockwise
  - 90 counterclockwise
  - 180
- Flip:
  - Horizontal
  - Vertical
- Targets:
  - Every kept segment
  - Alternate kept segments
  - Every 2nd kept segment
  - Every 3rd kept segment
  - Custom N

### Preview & Export

- Generate video
- Cancel job
- Preview output in browser
- Download output
- Delete output
- Open output folder

### Settings

- FFmpeg path
- FFprobe path
- Input folder path
- Output folder path
- Temp folder path
- Default quality preset
- Keep temp files for debugging
- FFmpeg test button
- Temp cleanup button

## Settings Storage

App settings are stored in:

```txt
server/config/settings.json
```

This file also stores the last-used cutter and transform options so the app can restore them on the next run.

## Troubleshooting

### No scenes detected

Try:

- lowering the threshold
- using the `High sensitivity` preset
- reducing the minimum scene length

If the content is visually very static, scene detection may legitimately find few or no cuts.

### Too many scenes detected

Try:

- increasing the threshold
- using the `Low sensitivity` preset
- increasing the minimum scene length

### Scene-aware or scene-only generation fails

Run scene detection first so the app has a valid cached scene result for the selected video.

### Clear scene cache

Use the `Clear cached result` button in the `Scene Detection` tab, or delete the JSON file from:

```txt
server/config/scene-cache/
```

### FFmpeg not found

Symptoms:

- metadata fails
- jobs fail to start
- the FFmpeg test button shows an error

Fix:

- install FFmpeg and FFprobe
- verify `ffmpeg -version` and `ffprobe -version`
- or enter full executable paths in the Settings tab

### No videos appear in the dropdown

Check:

- files are inside `server/input-videos/`
- the extension is supported
- the input folder path in Settings is correct

Click `Refresh Videos` after copying new files.

### Output filename already exists

The app will not overwrite an existing output unless `Overwrite existing file` is checked.

### Browser cannot preview a file

Some containers or codecs are less browser-friendly than others. This app outputs mp4 by default for better compatibility.

### Temp files were left behind

If `Keep temp files after processing` is enabled, temp files are intentionally preserved for debugging. Disable that setting or use `Clean Temp`.

### PowerShell blocks npm

Use:

```bash
npm.cmd install
npm.cmd run dev
```

## Notes

- This app is designed for local video workflows only.
- It assumes you own, licensed, or are otherwise legally allowed to transform the videos you process.
- No database is required.
- Completed job history is kept in memory only while the backend stays running.
- Output videos remain visible because the output folder is scanned directly.
