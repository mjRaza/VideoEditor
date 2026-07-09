const fs = require("fs");
const path = require("path");

const { isSupportedVideo, safeJoin } = require("./utils");

function sortByName(items) {
  return [...items].sort((left, right) => left.filename.localeCompare(right.filename));
}

function sortByModifiedDesc(items) {
  return [...items].sort(
    (left, right) => new Date(right.modifiedAt).getTime() - new Date(left.modifiedAt).getTime()
  );
}

function listMediaFiles(directoryPath, relativeBase) {
  if (!fs.existsSync(directoryPath)) {
    return [];
  }

  const files = fs
    .readdirSync(directoryPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isSupportedVideo(entry.name))
    .map((entry) => {
      const absolutePath = safeJoin(directoryPath, entry.name);
      const stats = fs.statSync(absolutePath);
      return {
        filename: entry.name,
        path: path.posix.join(relativeBase, entry.name),
        sizeBytes: stats.size,
        modifiedAt: stats.mtime.toISOString()
      };
    });

  return sortByName(files);
}

function listInputVideos(settings) {
  return listMediaFiles(settings.inputDir, "input-videos");
}

function listOutputVideos(settings) {
  return sortByModifiedDesc(listMediaFiles(settings.outputDir, "output-videos"));
}

function getInputVideoPath(settings, filename) {
  return safeJoin(settings.inputDir, filename);
}

function getOutputVideoPath(settings, filename) {
  return safeJoin(settings.outputDir, filename);
}

module.exports = {
  getInputVideoPath,
  getOutputVideoPath,
  listInputVideos,
  listOutputVideos
};
