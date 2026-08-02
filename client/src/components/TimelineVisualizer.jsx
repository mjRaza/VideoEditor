import { useMemo, useRef, useState } from "react";

import { TIMELINE_COLORS } from "../constants/timelineColors";
import TimelineLegend from "./TimelineLegend";

function formatClock(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return `${String(hours).padStart(1, "0")}:${String(minutes).padStart(2, "0")}:${secs
    .toFixed(secs % 1 === 0 ? 0 : 1)
    .padStart(2, "0")}`;
}

function TimelineVisualizer({
  duration,
  segments = [],
  protectedRanges = [],
  manualRemoveRanges = [],
  sceneChanges = [],
  currentTime = 0,
  onSeek,
  selectedSegmentId,
  onSelectSegment
}) {
  const [zoom, setZoom] = useState(1);
  const [hovered, setHovered] = useState(null);
  const [visibility, setVisibility] = useState({
    keep: true,
    remove: true,
    transforms: true,
    protected: true,
    manual: true,
    scenes: true,
    playhead: true
  });
  const containerRef = useRef(null);
  const width = Math.max(1000, Math.round(1000 * zoom));
  const height = 96;

  const visibleSegments = useMemo(
    () =>
      segments.filter((segment) => {
        if (segment.action === "keep" && !visibility.keep) {
          return false;
        }
        if (segment.action === "remove" && !visibility.remove) {
          return false;
        }
        if (segment.transformed && !visibility.transforms) {
          return false;
        }
        return true;
      }),
    [segments, visibility]
  );

  const positionOf = (time) => (duration > 0 ? (time / duration) * width : 0);
  const playheadX = positionOf(currentTime);

  const handleSvgClick = (event) => {
    if (!duration || !onSeek || !containerRef.current) {
      return;
    }

    const bounds = containerRef.current.getBoundingClientRect();
    const x = event.clientX - bounds.left + containerRef.current.scrollLeft;
    const ratio = Math.min(1, Math.max(0, x / width));
    onSeek(ratio * duration);
  };

  const summary = useMemo(() => {
    const keptDuration = segments
      .filter((segment) => segment.action === "keep")
      .reduce((sum, segment) => sum + segment.duration, 0);
    const removedDuration = segments
      .filter((segment) => segment.action === "remove")
      .reduce((sum, segment) => sum + segment.duration, 0);
    return {
      keptDuration,
      removedDuration,
      keptPercentage: duration > 0 ? (keptDuration / duration) * 100 : 0
    };
  }, [duration, segments]);

  return (
    <div className="timeline-shell">
      <div className="timeline-toolbar">
        <div className="action-row compact">
          <button type="button" className="ghost-button" onClick={() => setZoom((value) => Math.min(8, value * 1.5))}>
            Zoom in
          </button>
          <button type="button" className="ghost-button" onClick={() => setZoom((value) => Math.max(1, value / 1.5))}>
            Zoom out
          </button>
          <button type="button" className="ghost-button" onClick={() => setZoom(1)}>
            Reset zoom
          </button>
        </div>
        <div className="timeline-checkboxes">
          {[
            ["keep", "Show kept segments"],
            ["remove", "Show removed segments"],
            ["transforms", "Show transforms"],
            ["protected", "Show protected ranges"],
            ["manual", "Show manual remove ranges"],
            ["scenes", "Show scene change markers"],
            ["playhead", "Show playhead"]
          ].map(([key, label]) => (
            <label key={key} className="timeline-toggle">
              <input
                type="checkbox"
                checked={visibility[key]}
                onChange={(event) =>
                  setVisibility((previous) => ({
                    ...previous,
                    [key]: event.target.checked
                  }))
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="timeline-scroll" ref={containerRef}>
        <svg
          className="timeline-svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          onClick={handleSvgClick}
        >
          <rect x="0" y="24" width={width} height="28" rx="12" fill={TIMELINE_COLORS.background} />

          {visibleSegments.map((segment) => {
            const x = positionOf(segment.start);
            const segmentWidth = Math.max(2, positionOf(segment.end) - x);
            let fill =
              segment.action === "keep" ? TIMELINE_COLORS.keep : TIMELINE_COLORS.remove;

            if (segment.transformed) {
              fill = TIMELINE_COLORS.transformed;
            }

            if (segment.protected && visibility.protected) {
              fill = TIMELINE_COLORS.protected;
            }

            if (segment.manualRemove && visibility.manual) {
              fill = TIMELINE_COLORS.manualRemove;
            }

            return (
              <rect
                key={segment.id}
                x={x}
                y="24"
                width={segmentWidth}
                height="28"
                rx="10"
                fill={fill}
                stroke={selectedSegmentId === segment.id ? "#ffffff" : "transparent"}
                strokeWidth={selectedSegmentId === segment.id ? 2 : 0}
                onMouseEnter={() => setHovered(segment)}
                onMouseLeave={() => setHovered(null)}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectSegment?.(segment.id);
                  onSeek?.(segment.start);
                }}
              />
            );
          })}

          {visibility.scenes
            ? sceneChanges.map((marker, index) => (
                <line
                  key={`scene-marker-${index + 1}`}
                  x1={positionOf(marker.time)}
                  x2={positionOf(marker.time)}
                  y1="16"
                  y2="62"
                  stroke={TIMELINE_COLORS.sceneMarker}
                  strokeWidth="2"
                  opacity="0.9"
                  onMouseEnter={() =>
                    setHovered({
                      id: `scene_${index + 1}`,
                      start: marker.time,
                      end: marker.time,
                      duration: 0,
                      action: "scene-marker",
                      transform: `Score ${marker.score}`
                    })
                  }
                  onMouseLeave={() => setHovered(null)}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSeek?.(marker.time);
                  }}
                />
              ))
            : null}

          {visibility.playhead ? (
            <line
              x1={playheadX}
              x2={playheadX}
              y1="8"
              y2="74"
              stroke={TIMELINE_COLORS.playhead}
              strokeWidth="3"
            />
          ) : null}
        </svg>
      </div>

      {hovered ? (
        <div className="timeline-tooltip-card">
          <strong>{hovered.action === "scene-marker" ? "Scene marker" : hovered.treatmentLabel || hovered.action}</strong>
          <p>Start: {formatClock(hovered.start)}</p>
          <p>End: {formatClock(hovered.end)}</p>
          <p>Duration: {formatClock(hovered.duration)}</p>
          <p>Action: {hovered.action}</p>
          <p>Transform: {hovered.transform || "None"}</p>
          <p>Source: {hovered.source || "scene-detection"}</p>
        </div>
      ) : null}

      <TimelineLegend />

      <div className="meta-grid compact timeline-stats">
        <div>
          <dt>Original duration</dt>
          <dd>{formatClock(duration)}</dd>
        </div>
        <div>
          <dt>Estimated output</dt>
          <dd>{formatClock(summary.keptDuration)}</dd>
        </div>
        <div>
          <dt>Removed duration</dt>
          <dd>{formatClock(summary.removedDuration)}</dd>
        </div>
        <div>
          <dt>Kept percentage</dt>
          <dd>{summary.keptPercentage.toFixed(1)}%</dd>
        </div>
        <div>
          <dt>Kept segments</dt>
          <dd>{segments.filter((segment) => segment.action === "keep").length}</dd>
        </div>
        <div>
          <dt>Removed segments</dt>
          <dd>{segments.filter((segment) => segment.action === "remove").length}</dd>
        </div>
        <div>
          <dt>Transformed segments</dt>
          <dd>{segments.filter((segment) => segment.transformed).length}</dd>
        </div>
        <div>
          <dt>Detected scenes</dt>
          <dd>{sceneChanges.length}</dd>
        </div>
      </div>
    </div>
  );
}

export default TimelineVisualizer;
