import { ProjectState } from '../state/ProjectState.js';

/**
 * Export project as a JSON file download.
 * Atlas image is embedded as base64 data URL in the JSON.
 */
export async function exportProject() {
  const project = ProjectState.project;
  const bitmap = ProjectState.atlasBitmap;

  // Convert atlas bitmap to base64 PNG
  let atlasDataUrl = '';
  if (bitmap) {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    atlasDataUrl = canvas.toDataURL('image/png');
  }

  const exportData = {
    ...project,
    _atlasDataUrl: atlasDataUrl,
  };

  const json = JSON.stringify(exportData, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = (project.atlas.filename.replace(/\.[^.]+$/, '') || 'project') + '.mmp.json';
  a.click();
  URL.revokeObjectURL(url);
}
