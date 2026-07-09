function TransformTab({ transforms, onChange, explanation, planSummary }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Transform Pattern</h2>
          <p>Apply optional transformations only to the kept segments that match your chosen target.</p>
        </div>
      </div>

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={transforms.enabled}
          onChange={(event) => onChange("enabled", event.target.checked)}
        />
        <span>Enable kept-segment transformations</span>
      </label>

      <div className="form-grid three-column">
        <label className="field">
          <span>Transformation target</span>
          <select value={transforms.target} onChange={(event) => onChange("target", event.target.value)}>
            <option value="none">No segments</option>
            <option value="every">Every kept segment</option>
            <option value="alternate">Alternate kept segments (1 normal, 2 transformed, 3 normal)</option>
            <option value="every-2nd">Every 2nd kept segment</option>
            <option value="every-3rd">Every 3rd kept segment</option>
            <option value="custom">Custom N</option>
          </select>
          <small>Select which kept segments should receive the transformation.</small>
        </label>

        <label className="field">
          <span>Custom N</span>
          <input
            type="number"
            min="1"
            step="1"
            value={transforms.customNth}
            onChange={(event) => onChange("customNth", event.target.value)}
            disabled={transforms.target !== "custom"}
          />
          <small>Used only when Transformation target is set to Custom N.</small>
        </label>

        <label className="field">
          <span>Reverse playback</span>
          <select
            value={transforms.reversePlayback}
            onChange={(event) => onChange("reversePlayback", event.target.value)}
          >
            <option value="off">Off</option>
            <option value="video-only">Reverse video only</option>
            <option value="video-audio">Reverse video and audio</option>
            <option value="video-mute-audio">Reverse video and mute audio</option>
          </select>
          <small>Useful when reversed audio would sound unnatural.</small>
        </label>

        <label className="field">
          <span>Rotate</span>
          <select value={transforms.rotate} onChange={(event) => onChange("rotate", event.target.value)}>
            <option value="none">None</option>
            <option value="90cw">90 degrees clockwise</option>
            <option value="90ccw">90 degrees counterclockwise</option>
            <option value="180">180 degrees</option>
          </select>
          <small>Rotation applies only to targeted kept segments.</small>
        </label>

        <label className="field">
          <span>Flip</span>
          <select value={transforms.flip} onChange={(event) => onChange("flip", event.target.value)}>
            <option value="none">None</option>
            <option value="horizontal">Horizontal flip</option>
            <option value="vertical">Vertical flip</option>
          </select>
          <small>Choose a flip mode or leave it disabled.</small>
        </label>

        <label className="checkbox-row dense">
          <input
            type="checkbox"
            checked={transforms.muteAudioOnTransformedSegments}
            onChange={(event) => onChange("muteAudioOnTransformedSegments", event.target.checked)}
          />
          <span>Mute audio on transformed segments</span>
        </label>
      </div>

      <div className="summary-banner">
        <p>{explanation}</p>
      </div>

      <div className="card-grid">
        <div className="panel inset">
          <h3>How it works</h3>
          <p>
            Transformations only apply after a segment is marked as kept by the interval cutter. Removed
            portions never receive transforms because they are excluded from the final output.
          </p>
        </div>
        <div className="panel inset">
          <h3>Pattern Preview</h3>
          {planSummary.plan.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Kept segment</th>
                    <th>Range</th>
                    <th>Treatment</th>
                  </tr>
                </thead>
                <tbody>
                  {planSummary.plan.slice(0, 8).map((segment) => (
                    <tr key={`transform-${segment.index}`}>
                      <td>{segment.index + 1}</td>
                      <td>
                        {segment.start.toFixed(1)}s - {(segment.start + segment.duration).toFixed(1)}s
                      </td>
                      <td>{segment.treatmentLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>
              Once the interval cutter values are valid, you will see the first few kept segments
              here. Example: first kept segment normal, second kept segment horizontal flip, third
              normal, fourth horizontal flip.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export default TransformTab;
