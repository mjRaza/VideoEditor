function formatBytes(bytes) {
  if (!bytes && bytes !== 0) {
    return "Unknown";
  }

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) {
    return "Unknown";
  }

  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return [hours, minutes, secs]
    .map((part, index) => String(part).padStart(index === 0 ? 1 : 2, "0"))
    .join(":");
}

function VideoSelector({
  videos,
  selectedVideo,
  metadata,
  onSelectVideo,
  onRefresh,
  isLoadingMetadata,
  error,
  currentTime,
  seekToTime,
  onPreviewTimeChange
}) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (!videoRef.current || typeof seekToTime !== "number") {
      return;
    }

    if (Math.abs(videoRef.current.currentTime - seekToTime) > 0.2) {
      videoRef.current.currentTime = seekToTime;
    }
  }, [seekToTime, selectedVideo]);

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Video Selection</h2>
          <p>Pick a source file from the local input folder and inspect its metadata before you cut.</p>
        </div>
        <button type="button" className="secondary-button" onClick={onRefresh}>
          Refresh Videos
        </button>
      </div>

      <div className="form-grid two-column">
        <label className="field">
          <span>Input video</span>
          <select value={selectedVideo} onChange={(event) => onSelectVideo(event.target.value)}>
            <option value="">Select a video...</option>
            {videos.map((video) => (
              <option key={video.filename} value={video.filename}>
                {video.filename}
              </option>
            ))}
          </select>
          <small>Files are loaded from the backend input folder.</small>
        </label>

        <div className="info-card">
          <h3>Input Folder Snapshot</h3>
          <p>{videos.length} supported video file(s) detected.</p>
          {selectedVideo ? <p>Currently selected: {selectedVideo}</p> : <p>No video selected yet.</p>}
        </div>
      </div>

      {error ? <div className="alert error">{error}</div> : null}

      <div className="card-grid">
        <div className="panel inset">
          <h3>Metadata</h3>
          {isLoadingMetadata ? <p>Loading metadata...</p> : null}
          {!isLoadingMetadata && metadata ? (
            <dl className="meta-grid">
              <div>
                <dt>Filename</dt>
                <dd>{metadata.filename}</dd>
              </div>
              <div>
                <dt>Duration</dt>
                <dd>{formatDuration(metadata.duration)}</dd>
              </div>
              <div>
                <dt>Resolution</dt>
                <dd>
                  {metadata.width} x {metadata.height}
                </dd>
              </div>
              <div>
                <dt>FPS</dt>
                <dd>{metadata.fps ? metadata.fps.toFixed(2) : "Unknown"}</dd>
              </div>
              <div>
                <dt>Video codec</dt>
                <dd>{metadata.videoCodec || "Unknown"}</dd>
              </div>
              <div>
                <dt>Audio codec</dt>
                <dd>{metadata.audioCodec || "No audio track"}</dd>
              </div>
              <div>
                <dt>File size</dt>
                <dd>{formatBytes(metadata.sizeBytes)}</dd>
              </div>
            </dl>
          ) : null}
          {!isLoadingMetadata && !metadata ? <p>Select a video to load metadata.</p> : null}
        </div>

        <div className="panel inset">
          <h3>Preview Original</h3>
          {selectedVideo ? (
            <video
              ref={videoRef}
              key={selectedVideo}
              className="video-player"
              controls
              src={`/api/videos/${encodeURIComponent(selectedVideo)}/stream`}
              onTimeUpdate={(event) => onPreviewTimeChange?.(event.currentTarget.currentTime)}
            />
          ) : (
            <p>The original video preview will appear here.</p>
          )}
          {selectedVideo ? <p className="muted">Current preview position: {formatDuration(currentTime || 0)}</p> : null}
        </div>
      </div>
    </section>
  );
}

export default VideoSelector;
import { useEffect, useRef } from "react";
