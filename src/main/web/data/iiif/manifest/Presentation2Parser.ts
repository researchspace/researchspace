import { JsonObject, ManifestSequence } from './ManifestModel';
import { object, Reader } from './Reader';

export function readPresentation2(raw: JsonObject, reader: Reader): ManifestSequence[] {
  return reader.list(raw.sequences, '/sequences', 'document', true).map((value, i) => {
    const path = `/sequences/${i}`;
    const sequence = object(value) ? value : Object.create(null) as JsonObject;
    if (!object(value)) { reader.issue('INVALID_SEQUENCE', path, 'error'); }
    const canvases = reader.list(sequence.canvases, `${path}/canvases`, 'document', true)
      .map((canvas, n) => reader.canvas(canvas, `${path}/canvases/${n}`));
    reader.duplicateCanvases(canvases);
    return { raw: value, path, id: reader.nodeId(sequence, path),
      label: reader.language(sequence.label, `${path}/label`), canvases };
  });
}
