const { shouldTransformKeptSegment, toNumber } = require("./utils");

function clampTime(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function roundTime(value) {
  return Number((Number(value) || 0).toFixed(3));
}

function uniqueSortedTimes(values) {
  return [...new Set(values.map((value) => roundTime(value)))].sort((left, right) => left - right);
}

function rangeContainsTime(range, time) {
  return time >= range.start && time < range.end;
}

function normalizeOverlayRanges(ranges = [], kind = "range") {
  return ranges
    .map((range, index) => {
      const start = Math.max(0, toNumber(range.start) || 0);
      const end = Math.max(start, toNumber(range.end) || start);
      return {
        id: range.id || `${kind}_${index + 1}`,
        start: roundTime(start),
        end: roundTime(end),
        label: range.label || kind
      };
    })
    .filter((range) => range.end - range.start > 0.0001);
}

function getSceneRanges(sceneData = {}) {
  const scenes = Array.isArray(sceneData.scenes) ? sceneData.scenes : [];
  const protectedRanges = normalizeOverlayRanges(
    sceneData.protectedRanges ||
      scenes.filter((scene) => scene.protected).map((scene) => ({
        start: scene.start,
        end: scene.end,
        label: scene.label || `Scene ${scene.index}`
      })),
    "protected"
  );
  const manualRemoveRanges = normalizeOverlayRanges(
    sceneData.manualRemoveRanges ||
      scenes.filter((scene) => scene.removed).map((scene) => ({
        start: scene.start,
        end: scene.end,
        label: scene.label || `Scene ${scene.index}`
      })),
    "manual_remove"
  );
  const importantRanges = normalizeOverlayRanges(
    scenes.filter((scene) => scene.important).map((scene) => ({
      start: scene.start,
      end: scene.end,
      label: scene.label || `Scene ${scene.index}`
    })),
    "important"
  );

  return {
    protectedRanges,
    manualRemoveRanges,
    importantRanges
  };
}

function snapBoundaryToScene(time, sceneChanges, tolerance, minimum, maximum) {
  if (!sceneChanges.length || !tolerance || tolerance <= 0) {
    return roundTime(clampTime(time, minimum, maximum));
  }

  let best = null;

  for (const marker of sceneChanges) {
    const markerTime = toNumber(marker.time);
    if (markerTime === null) {
      continue;
    }

    const distance = Math.abs(markerTime - time);
    if (distance <= tolerance && (!best || distance < best.distance)) {
      best = {
        time: markerTime,
        distance
      };
    }
  }

  return roundTime(clampTime(best ? best.time : time, minimum, maximum));
}

function buildFixedIntervalKeepRanges(options) {
  const {
    duration,
    keepDuration,
    removeDuration,
    patternMode,
    startOffset = 0,
    maxDuration = null,
    transforms = {},
    sceneChanges = [],
    sceneAwareOptions = {}
  } = options;

  const effectiveStart = Math.max(0, toNumber(startOffset) || 0);
  const availableDuration = Math.max(0, duration - effectiveStart);
  const processDuration = maxDuration ? Math.min(availableDuration, maxDuration) : availableDuration;
  const processEnd = effectiveStart + processDuration;
  const cycleDuration = keepDuration + removeDuration;
  const keepRanges = [];

  let cursor = 0;
  let keptIndex = 0;

  while (cursor < processDuration - 0.0001) {
    let keepStart = patternMode === "remove-first" ? cursor + removeDuration : cursor;
    let keepEnd = keepStart + keepDuration;

    if (keepStart < processDuration) {
      keepStart = effectiveStart + keepStart;
      keepEnd = Math.min(processEnd, effectiveStart + keepEnd);

      if (sceneAwareOptions.enabled) {
        keepStart = snapBoundaryToScene(
          keepStart,
          sceneChanges,
          sceneAwareOptions.snapToleranceSeconds,
          effectiveStart,
          processEnd
        );
        keepEnd = snapBoundaryToScene(
          keepEnd,
          sceneChanges,
          sceneAwareOptions.snapToleranceSeconds,
          keepStart,
          processEnd
        );
      }

      const durationSeconds = keepEnd - keepStart;
      if (durationSeconds >= (sceneAwareOptions.minimumKeptSegmentDuration || 0.1)) {
        keepRanges.push({
          id: `keep_${keptIndex + 1}`,
          start: roundTime(keepStart),
          end: roundTime(keepEnd),
          duration: roundTime(durationSeconds),
          keptIndex,
          action: "keep",
          source: sceneAwareOptions.enabled ? "scene-aware-interval" : "interval",
          transform: shouldTransformKeptSegment(keptIndex, transforms)
            ? {
                rotate: transforms.rotate || "none",
                flip: transforms.flip || "none",
                reversePlayback: transforms.reversePlayback || "off",
                muteAudioOnTransformedSegments: Boolean(
                  transforms.muteAudioOnTransformedSegments
                )
              }
            : null
        });
        keptIndex += 1;
      }
    }

    cursor += cycleDuration;
  }

  return {
    effectiveStart: roundTime(effectiveStart),
    processDuration: roundTime(processDuration),
    processEnd: roundTime(processEnd),
    keepRanges
  };
}

function buildSceneOnlyKeepRanges(options) {
  const {
    duration,
    startOffset = 0,
    maxDuration = null,
    transforms = {},
    scenes = [],
    sceneOnlyOptions = {}
  } = options;

  const effectiveStart = Math.max(0, toNumber(startOffset) || 0);
  const availableDuration = Math.max(0, duration - effectiveStart);
  const processDuration = maxDuration ? Math.min(availableDuration, maxDuration) : availableDuration;
  const processEnd = effectiveStart + processDuration;
  const strategy = sceneOnlyOptions.strategy || "keep-alternate";
  const keepRanges = [];
  let keptIndex = 0;

  const visibleScenes = scenes.filter(
    (scene) => scene.end > effectiveStart && scene.start < processEnd
  );

  for (let index = 0; index < visibleScenes.length; index += 1) {
    const scene = visibleScenes[index];
    const clippedScene = {
      ...scene,
      start: roundTime(Math.max(scene.start, effectiveStart)),
      end: roundTime(Math.min(scene.end, processEnd))
    };
    clippedScene.duration = roundTime(clippedScene.end - clippedScene.start);

    let rangeToKeep = null;

    switch (strategy) {
      case "keep-alternate":
        if (index % 2 === 0) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
      case "remove-alternate":
        if (index % 2 === 1) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
      case "keep-first-n": {
        const seconds = Math.max(0.1, toNumber(sceneOnlyOptions.seconds) || 1);
        rangeToKeep = {
          start: clippedScene.start,
          end: Math.min(clippedScene.end, clippedScene.start + seconds)
        };
        break;
      }
      case "remove-first-n": {
        const seconds = Math.max(0.1, toNumber(sceneOnlyOptions.seconds) || 1);
        const start = Math.min(clippedScene.end, clippedScene.start + seconds);
        if (clippedScene.end - start > 0.0001) {
          rangeToKeep = {
            start,
            end: clippedScene.end
          };
        }
        break;
      }
      case "keep-longer-than": {
        const threshold = Math.max(0.1, toNumber(sceneOnlyOptions.durationThreshold) || 1);
        if (clippedScene.duration >= threshold) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
      }
      case "remove-shorter-than": {
        const threshold = Math.max(0.1, toNumber(sceneOnlyOptions.durationThreshold) || 1);
        if (clippedScene.duration >= threshold) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
      }
      case "keep-important":
        if (scene.important) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
      case "remove-manual":
        if (!scene.removed) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
      default:
        if (index % 2 === 0) {
          rangeToKeep = { start: clippedScene.start, end: clippedScene.end };
        }
        break;
    }

    if (rangeToKeep && rangeToKeep.end - rangeToKeep.start > 0.0001) {
      keepRanges.push({
        id: `scene_keep_${keptIndex + 1}`,
        start: roundTime(rangeToKeep.start),
        end: roundTime(rangeToKeep.end),
        duration: roundTime(rangeToKeep.end - rangeToKeep.start),
        keptIndex,
        action: "keep",
        source: "scene-only",
        sceneIndex: scene.index,
        transform: shouldTransformKeptSegment(keptIndex, transforms)
          ? {
              rotate: transforms.rotate || "none",
              flip: transforms.flip || "none",
              reversePlayback: transforms.reversePlayback || "off",
              muteAudioOnTransformedSegments: Boolean(transforms.muteAudioOnTransformedSegments)
            }
          : null
      });
      keptIndex += 1;
    }
  }

  return {
    effectiveStart: roundTime(effectiveStart),
    processDuration: roundTime(processDuration),
    processEnd: roundTime(processEnd),
    keepRanges
  };
}

function buildTimelineSegments({ duration, effectiveStart, processEnd, keepRanges, overlays }) {
  const boundaries = [0, duration, effectiveStart, processEnd];

  for (const range of keepRanges) {
    boundaries.push(range.start, range.end);
  }

  for (const range of overlays.protectedRanges) {
    boundaries.push(range.start, range.end);
  }

  for (const range of overlays.manualRemoveRanges) {
    boundaries.push(range.start, range.end);
  }

  const orderedTimes = uniqueSortedTimes(boundaries).filter(
    (value) => value >= 0 && value <= duration
  );

  const segments = [];
  let keptCount = 0;
  let removedCount = 0;
  let transformedCount = 0;

  for (let index = 0; index < orderedTimes.length - 1; index += 1) {
    const start = orderedTimes[index];
    const end = orderedTimes[index + 1];
    const span = end - start;

    if (span <= 0.0001) {
      continue;
    }

    const midpoint = start + span / 2;
    const withinWindow = midpoint >= effectiveStart && midpoint < processEnd;
    const keepRange = keepRanges.find((range) => rangeContainsTime(range, midpoint));
    const manualRemove = overlays.manualRemoveRanges.find((range) => rangeContainsTime(range, midpoint));
    const protectedRange = overlays.protectedRanges.find((range) => rangeContainsTime(range, midpoint));

    let action = withinWindow && keepRange ? "keep" : "remove";
    let source = withinWindow && keepRange ? keepRange.source : "interval";
    let transform = keepRange?.transform || null;

    if (!withinWindow) {
      source = "outside-range";
      transform = null;
    }

    if (manualRemove) {
      action = "remove";
      source = "manual";
      transform = null;
    }

    if (protectedRange) {
      action = "keep";
      source = "protected";
    }

    if (action === "keep") {
      keptCount += 1;
      if (transform) {
        transformedCount += 1;
      }
    } else {
      removedCount += 1;
    }

    segments.push({
      id: `timeline_${index + 1}`,
      start: roundTime(start),
      end: roundTime(end),
      duration: roundTime(span),
      action,
      source,
      transform,
      protected: Boolean(protectedRange),
      manualRemove: Boolean(manualRemove),
      originalKeepRangeId: keepRange?.id || null,
      sceneIndex: keepRange?.sceneIndex || null
    });
  }

  return {
    segments,
    keptCount,
    removedCount,
    transformedCount
  };
}

function buildProcessingPlan(options) {
  const {
    duration,
    keepDuration,
    removeDuration,
    patternMode,
    startOffset,
    maxDuration,
    transforms = {},
    cuttingMode = "fixed-interval",
    sceneData = {},
    sceneAwareOptions = {},
    sceneOnlyOptions = {}
  } = options;

  const sceneChanges = Array.isArray(sceneData.sceneChanges) ? sceneData.sceneChanges : [];
  const scenes = Array.isArray(sceneData.scenes) ? sceneData.scenes : [];
  const overlays = getSceneRanges(sceneData);

  const intervalModeResult =
    cuttingMode === "scene-only"
      ? buildSceneOnlyKeepRanges({
          duration,
          startOffset,
          maxDuration,
          transforms,
          scenes,
          sceneOnlyOptions
        })
      : buildFixedIntervalKeepRanges({
          duration,
          keepDuration,
          removeDuration,
          patternMode,
          startOffset,
          maxDuration,
          transforms,
          sceneChanges,
          sceneAwareOptions: {
            enabled: cuttingMode === "scene-aware-interval" && Boolean(sceneChanges.length),
            snapToleranceSeconds: Math.max(0, toNumber(sceneAwareOptions.snapToleranceSeconds) || 0),
            minimumKeptSegmentDuration: Math.max(
              0.1,
              toNumber(sceneAwareOptions.minimumKeptSegmentDuration) || 0.1
            )
          }
        });

  const timeline = buildTimelineSegments({
    duration: roundTime(duration),
    effectiveStart: intervalModeResult.effectiveStart,
    processEnd: intervalModeResult.processEnd,
    keepRanges: intervalModeResult.keepRanges,
    overlays
  });

  const finalKeptSegments = timeline.segments
    .filter((segment) => segment.action === "keep")
    .map((segment, index) => ({
      index,
      keptIndex: index,
      start: segment.start,
      duration: segment.duration,
      transformed: Boolean(segment.transform),
      rotate: segment.transform?.rotate || "none",
      flip: segment.transform?.flip || "none",
      reversePlayback: segment.transform?.reversePlayback || "off",
      muteAudioOnTransformedSegments: Boolean(
        segment.transform?.muteAudioOnTransformedSegments
      ),
      source: segment.source,
      sceneIndex: segment.sceneIndex || null,
      id: segment.id
    }));

  const estimatedOutputDuration = roundTime(
    finalKeptSegments.reduce((sum, segment) => sum + segment.duration, 0)
  );
  const removedDuration = roundTime(
    timeline.segments
      .filter((segment) => segment.action === "remove")
      .reduce((sum, segment) => sum + segment.duration, 0)
  );

  return {
    duration: roundTime(duration),
    cuttingMode,
    effectiveStart: intervalModeResult.effectiveStart,
    processDuration: intervalModeResult.processDuration,
    processEnd: intervalModeResult.processEnd,
    estimatedOutputDuration,
    removedDuration,
    keptPercentage:
      intervalModeResult.processDuration > 0
        ? roundTime((estimatedOutputDuration / intervalModeResult.processDuration) * 100)
        : 0,
    segments: timeline.segments,
    keptSegments: finalKeptSegments,
    protectedRanges: overlays.protectedRanges,
    manualRemoveRanges: overlays.manualRemoveRanges,
    importantRanges: overlays.importantRanges,
    sceneChanges,
    scenes,
    stats: {
      keptSegments: finalKeptSegments.length,
      removedSegments: timeline.removedCount,
      transformedSegments: timeline.transformedCount,
      sceneChanges: sceneChanges.length,
      protectedRanges: overlays.protectedRanges.length,
      manualRemoveRanges: overlays.manualRemoveRanges.length
    }
  };
}

module.exports = {
  buildProcessingPlan,
  getSceneRanges,
  roundTime
};
