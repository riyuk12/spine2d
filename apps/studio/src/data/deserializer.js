import { ProjectState } from '../state/ProjectState.js';
import { uploadAtlas } from '../gl/TextureManager.js';

/**
 * Import a .mmp.json project file.
 * @param {File} file
 */
export async function importProject(file) {
  const text = await file.text();
  const data = JSON.parse(text);

  const { _atlasDataUrl, ...project } = data;

  let bitmap = null;
  if (_atlasDataUrl) {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = _atlasDataUrl;
    });
    bitmap = await createImageBitmap(img);
    uploadAtlas(bitmap);
  }

  ProjectState.loadProject(project, bitmap);
}
