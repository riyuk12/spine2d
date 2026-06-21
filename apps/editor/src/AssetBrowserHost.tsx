/**
 * Wraps @s2d/editor-ui's AssetBrowser with real document data + drop import.
 */

import { useMemo } from 'react';
import { AssetBrowser, type AssetItem } from '@s2d/editor-ui';
import { useDocument } from './adapters/DocumentContext';
import {
  getAssetBitmapURL,
  makeDropHandlers,
  openAssetPicker,
} from './adapters/assetAdapter';

export function AssetBrowserHost(): JSX.Element {
  const doc = useDocument();

  const items: AssetItem[] = useMemo(() => {
    return Object.values(doc.assets).map((ref) => {
      const thumb = getAssetBitmapURL(ref.id);
      const item: AssetItem = {
        id: ref.id,
        name: ref.name,
        width: ref.width ?? 0,
        height: ref.height ?? 0,
      };
      if (thumb) item.thumb = thumb;
      return item;
    });
  }, [doc.assets]);

  const drop = makeDropHandlers((r) => {
    if (r.errors.length > 0) {
      console.warn('[asset import]', r.errors);
    }
  });

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }} {...drop}>
      <AssetBrowser items={items} onImport={() => openAssetPicker()} />
    </div>
  );
}
