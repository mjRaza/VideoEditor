function toNumber(value) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundTime(value) {
  return Number((Number(value) || 0).toFixed(3));
}

function uniqueSortedTimes(values) {
  return [...new Set(values.map((value) => roundTime(value)))].sort((left, right) => left - right);
}

function contains(range, time) {
  return time >= range.start && time < range.end;
}

function shouldTransformSegment(keptIndex, transforms) {
  if (!transforms.enabled || transforms.target === "none") {
    return false;
  }

  if (
    transforms.reversePlayback === "off" &&
    transforms.rotate === "none" &&
    transforms.flip === "none" &&
    !transforms.muteAudioOnTransformedSegments
  ) {
    return false;
  }

  switch (transforms.target) {
    case "every":
      return true;
    case "alternate":
      return keptIndex % 2 === 1;
    case "every-2nd":
      return (keptIndex + 1) % 2 === 0;
    case "every-3rd":
      return (keptIndex + 1) % 3 === 0;
    case "custom": {
      const nth = Math.max(1, toNumber(transforms.customNth) || 1);
      return (keptIndex + 1) % nth === 0;
    }
    default:
      return false;
  }
}

export function buildTransformLabel(transforms) {
  const labels = [];

  if (transforms.flip !== "none") {
    labels.push(transforms.flip === "horizontal" ? "Horizontal flip" : "Vertical flip");
  }

  if (transforms.rotate !== "none") {
    labels.push(
      transforms.rotate === "180"
        ? "Rotate 180"
        : transforms.rotate === "90cw"
          ? "Rotate 90 clockwise"
          : "Rotate 90 counterclockwise"
    );
  }

  if (transforms.reversePlayback !== "off") {
    labels.push(
      transforms.reversePlayback === "video-only"
        ? "Reverse video"
        : transforms.reversePlayback === "video-audio"
          ? "Reverse video + audio"
          : "Reverse video + mute audio"
    );
  }

  if (transforms.muteAudioOnTransformedSegments) {
    labels.push("Mute transformed audio");
  }

  return labels.length ? labels.join(" + ") : "Transformed";
}

function buildFixedKeepRanges({ metadata, form, transforms, sceneData }) {
  const duration = metadata.duration;
  const keepDuration = toNumber(form.keepDuration);
  const removeDuration = toNumber(form.removeDuration);
  const startOffset = Math.max(0, toNumber(form.startOffset) || 0);
  const maxDuration = toNumber(form.maxDuration);
  const processDuration = maxDuration ? Math.min(duration - startOffset, maxDuration) : duration - startOffset;
  const processEnd = startOffset + processDuration;
  const cycleDuration = keepDuration + removeDuration;
  const keepRanges = [];
  let cursor = 0;
  let keptIndex = 0;

  const sceneChanges = sceneData?.sceneChanges || [];
  const snapEnabled =
    form.cuttingMode === "scene-aware-interval" && form.snapToSceneChanges && sceneChanges.length > 0;
  const snapTolerance = Math.max(0, toNumber(form.snapToleranceSeconds) || 1);
  const minKeep = Math.max(0.1, toNumber(form.minimumKeptSegmentDuration) || 1);

  const snapBoundary = (time, min, max) => {
    if (!snapEnabled) {
      return roundTime(Math.min(Math.max(time, min), max));
    }

    let best = null;
    for (const marker of sceneChanges) {
      const markerTime = toNumber(marker.time);
      if (markerTime === null) {
        continue;
      }

      const distance = Math.abs(markerTime - time);
      if (distance <= snapTolerance && (!best || distance < best.distance)) {
        best = { time: markerTime, distance };
      }
    }

    return roundTime(Math.min(Math.max(best ? best.time : time, min), max));
  };

  while (cursor < processDuration - 0.0001) {
    let keepStart = form.patternMode === "remove-first" ? cursor + removeDuration : cursor;
    let keepEnd = keepStart + keepDuration;

    if (keepStart < processDuration) {
      keepStart = startOffset + keepStart;
      keepEnd = Math.min(processEnd, startOffset + keepEnd);

      keepStart = snapBoundary(keepStart, startOffset, processEnd);
      keepEnd = snapBoundary(keepEnd, keepStart, processEnd);

      if (keepEnd - keepStart >= minKeep) {
        keepRanges.push({
          id: `keep_${keptIndex + 1}`,
          start: roundTime(keepStart),
          end: roundTime(keepEnd),
          keptIndex,
          source: form.cuttingMode === "scene-aware-interval" ? "scene-aware-interval" : "interval",
          transform: shouldTransformSegment(keptIndex, transforms) ? buildTransformLabel(transforms) : null
        });
        keptIndex += 1;
      }
    }

    cursor += cycleDuration;
  }

  return {
    effectiveStart: startOffset,
    processDuration: roundTime(processDuration),
    processEnd: roundTime(processEnd),
    keepRanges
  };
}

function buildSceneOnlyKeepRanges({ metadata, form, transforms, sceneData }) {
  const duration = metadata.duration;
  const startOffset = Math.max(0, toNumber(form.startOffset) || 0);
  const maxDuration = toNumber(form.maxDuration);
  const processDuration = maxDuration ? Math.min(duration - startOffset, maxDuration) : duration - startOffset;
  const processEnd = startOffset + processDuration;
  const scenes = sceneData?.scenes || [];
  const keepRanges = [];
  let keptIndex = 0;

  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index];
    if (scene.end <= startOffset || scene.start >= processEnd) {
      continue;
    }

    const clipped = {
      start: Math.max(scene.start, startOffset),
      end: Math.min(scene.end, processEnd)
    };
    const clippedDuration = clipped.end - clipped.start;
    let range = null;

    switch (form.sceneOnlyStrategy) {
      case "keep-alternate":
        if (index % 2 === 0) {
          range = clipped;
        }
        break;
      case "remove-alternate":
        if (index % 2 === 1) {
          range = clipped;
        }
        break;
      case "keep-first-n":
        range = {
          start: clipped.start,
          end: Math.min(clipped.end, clipped.start + (toNumber(form.sceneOnlySeconds) || 3))
        };
        break;
      case "remove-first-n": {
        const start = Math.min(clipped.end, clipped.start + (toNumber(form.sceneOnlySeconds) || 3));
        if (clipped.end - start > 0.0001) {
          range = { start, end: clipped.end };
        }
        break;
      }
      case "keep-longer-than":
        if (clippedDuration >= (toNumber(form.sceneOnlyDurationThreshold) || 3)) {
          range = clipped;
        }
        break;
      case "remove-shorter-than":
        if (clippedDuration >= (toNumber(form.sceneOnlyDurationThreshold) || 3)) {
          range = clipped;
        }
        break;
      case "keep-important":
        if (scene.important) {
          range = clipped;
        }
        break;
      case "remove-manual":
        if (!scene.removed) {
          range = clipped;
        }
        break;
      default:
        if (index % 2 === 0) {
          range = clipped;
        }
        break;
    }

    if (range && range.end - range.start > 0.0001) {
      keepRanges.push({
        id: `scene_keep_${keptIndex + 1}`,
        start: roundTime(range.start),
        end: roundTime(range.end),
        keptIndex,
        source: "scene-only",
        transform: shouldTransformSegment(keptIndex, transforms) ? buildTransformLabel(transforms) : null
      });
      keptIndex += 1;
    }
  }

  return {
    effectiveStart: startOffset,
    processDuration: roundTime(processDuration),
    processEnd: roundTime(processEnd),
    keepRanges
  };
}

export function buildPlanSummary(metadata, form, transforms, sceneData = {}) {
  if (!metadata) {
    return {
      duration: 0,
      estimatedOutputDuration: 0,
      removedDuration: 0,
      keptPercentage: 0,
      sceneChanges: [],
      scenes: [],
      protectedRanges: [],
      manualRemoveRanges: [],
      segments: [],
      plan: [],
      stats: {
        keptSegments: 0,
        removedSegments: 0,
        transformedSegments: 0,
        sceneChanges: 0
      }
    };
  }

  const keepDuration = toNumber(form.keepDuration);
  const removeDuration = toNumber(form.removeDuration);
  if (
    form.cuttingMode !== "scene-only" &&
    (!(keepDuration > 0) || !(removeDuration > 0))
  ) {
    return {
      duration: metadata.duration,
      estimatedOutputDuration: 0,
      removedDuration: 0,
      keptPercentage: 0,
      sceneChanges: sceneData.sceneChanges || [],
      scenes: sceneData.scenes || [],
      protectedRanges: sceneData.protectedRanges || [],
      manualRemoveRanges: sceneData.manualRemoveRanges || [],
      segments: [],
      plan: [],
      stats: {
        keptSegments: 0,
        removedSegments: 0,
        transformedSegments: 0,
        sceneChanges: (sceneData.sceneChanges || []).length
      }
    };
  }

  const base =
    form.cuttingMode === "scene-only"
      ? buildSceneOnlyKeepRanges({ metadata, form, transforms, sceneData })
      : buildFixedKeepRanges({ metadata, form, transforms, sceneData });

  const protectedRanges = sceneData.protectedRanges || [];
  const manualRemoveRanges = sceneData.manualRemoveRanges || [];
  const boundaries = [
    0,
    metadata.duration,
    base.effectiveStart,
    base.processEnd,
    ...base.keepRanges.flatMap((range) => [range.start, range.end]),
    ...protectedRanges.flatMap((range) => [range.start, range.end]),
    ...manualRemoveRanges.flatMap((range) => [range.start, range.end])
  ];
  const times = uniqueSortedTimes(boundaries).filter((value) => value >= 0 && value <= metadata.duration);
  const segments = [];
  const plan = [];

  for (let index = 0; index < times.length - 1; index += 1) {
    const start = times[index];
    const end = times[index + 1];
    const duration = end - start;

    if (duration <= 0.0001) {
      continue;
    }

    const midpoint = start + duration / 2;
    const withinWindow = midpoint >= base.effectiveStart && midpoint < base.processEnd;
    const keepRange = base.keepRanges.find((range) => contains(range, midpoint));
    const protectedRange = protectedRanges.find((range) => contains(range, midpoint));
    const manualRemoveRange = manualRemoveRanges.find((range) => contains(range, midpoint));
    let action = withinWindow && keepRange ? "keep" : "remove";
    let source = withinWindow && keepRange ? keepRange.source : "interval";
    let treatmentLabel = keepRange?.transform || "Normal";

    if (manualRemoveRange) {
      action = "remove";
      source = "manual";
      treatmentLabel = "Manual remove";
    }

    if (protectedRange) {
      action = "keep";
      source = "protected";
      treatmentLabel = keepRange?.transform || "Protected keep";
    }

    const segment = {
      id: `timeline_${index + 1}`,
      start: roundTime(start),
      end: roundTime(end),
      duration: roundTime(duration),
      action,
      source,
      transformed: Boolean(keepRange?.transform),
      treatmentLabel,
      protected: Boolean(protectedRange),
      manualRemove: Boolean(manualRemoveRange),
      transform: keepRange?.transform || null
    };
    segments.push(segment);

    if (segment.action === "keep") {
      plan.push(segment);
    }
  }

  const estimatedOutputDuration = roundTime(plan.reduce((sum, segment) => sum + segment.duration, 0));
  const removedDuration = roundTime(
    segments.filter((segment) => segment.action === "remove").reduce((sum, segment) => sum + segment.duration, 0)
  );

  return {
    duration: metadata.duration,
    estimatedOutputDuration,
    removedDuration,
    keptPercentage:
      base.processDuration > 0 ? roundTime((estimatedOutputDuration / base.processDuration) * 100) : 0,
    sceneChanges: sceneData.sceneChanges || [],
    scenes: sceneData.scenes || [],
    protectedRanges,
    manualRemoveRanges,
    segments,
    plan,
    stats: {
      keptSegments: plan.length,
      removedSegments: segments.filter((segment) => segment.action === "remove").length,
      transformedSegments: plan.filter((segment) => segment.transformed).length,
      sceneChanges: (sceneData.sceneChanges || []).length
    }
  };
}
