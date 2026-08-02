import { TIMELINE_COLORS } from "../constants/timelineColors";

const items = [
  { label: "Kept", color: TIMELINE_COLORS.keep },
  { label: "Removed", color: TIMELINE_COLORS.remove },
  { label: "Transformed", color: TIMELINE_COLORS.transformed },
  { label: "Protected", color: TIMELINE_COLORS.protected },
  { label: "Manual remove", color: TIMELINE_COLORS.manualRemove },
  { label: "Scene marker", color: TIMELINE_COLORS.sceneMarker }
];

function TimelineLegend() {
  return (
    <div className="timeline-legend">
      {items.map((item) => (
        <span key={item.label} className="timeline-legend-item">
          <span className="timeline-legend-swatch" style={{ background: item.color }} />
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );
}

export default TimelineLegend;
