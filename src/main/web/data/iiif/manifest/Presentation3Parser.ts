import { JsonObject, ManifestCanvas } from './ManifestModel';
import { Reader } from './Reader';

export function readPresentation3(raw: JsonObject, reader: Reader): ManifestCanvas[] {
  const canvases = reader.list(raw.items, '/items', 'document', true)
    .map((canvas, i) => reader.canvas(canvas, `/items/${i}`));
  reader.duplicateCanvases(canvases);
  return canvases;
}
