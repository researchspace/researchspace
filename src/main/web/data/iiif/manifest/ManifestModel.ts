/** Version-independent, inspection-oriented model. No viewer or persistence assumptions. */
export type JsonObject = { [key: string]: unknown };
export type LanguageMap = { [language: string]: string[] };
export type Scope = 'document' | 'canvas' | 'painting';
export interface Diagnostic {
  code: string;
  path: string;
  severity: 'info' | 'warning' | 'error';
  scope: Scope;
  message: string;
}
export interface ParseOptions {
  mode?: 'strict' | 'compatibility';
  sourceUrl?: string;
  /** This pure parser never resolves references, even if a caller requests it. */
  resolveExternal?: boolean;
  sequenceIndex?: number;
  maxCharacters?: number;
  maxDepth?: number;
  maxNodes?: number;
}
export interface SourceNode { path: string; raw: unknown; }
/** Render every string as TEXT, never innerHTML. Raw HTML stays in the source. */
export interface Description {
  label: LanguageMap;
  metadata: Array<{ label: LanguageMap; value: LanguageMap }>;
  summary: LanguageMap;
  requiredStatement?: { label: LanguageMap; value: LanguageMap };
  rights?: unknown;
}
export interface ImageService extends SourceNode {
  id?: string;
  kind: 'image' | 'authentication' | 'unknown';
  version?: 1 | 2 | 3;
  profile?: unknown;
}
export interface ContentBody extends SourceNode {
  kind: 'image' | 'choice' | 'unsupported';
  id?: string;
  type?: string;
  label: LanguageMap;
  width?: number;
  height?: number;
  format?: string;
  services: ImageService[];
  options: ContentBody[];
  /**
   * Set when the painting body is a SpecificResource (e.g. a cropped image): the body then
   * describes its source, and this holds the SpecificResource's selector as given.
   */
  selector?: unknown;
}
export interface Target extends SourceNode {
  canvasId?: string;
  /** Canvas coordinates; percentage selectors explicitly retain their unit. */
  rectangle?: [number, number, number, number];
  unit?: 'pixel' | 'percent';
  supported: boolean;
  selector?: unknown;
}
export interface Painting extends SourceNode {
  id?: string;
  bodies: ContentBody[];
  targets: Target[];
}
export interface AnnotationPage extends SourceNode {
  id?: string;
  state: 'embedded' | 'reference' | 'invalid';
}
export interface ManifestCanvas extends SourceNode, Description {
  id?: string;
  width?: number;
  height?: number;
  paintings: Painting[];
  paintingPages: AnnotationPage[];
  supplementary: SourceNode[];
  annotationEligibility: 'blocked' | 'requires-viewer-check';
  annotationBlockers: string[];
}
export interface ManifestSequence extends SourceNode {
  id?: string;
  label: LanguageMap;
  canvases: ManifestCanvas[];
}
export interface ParsedManifest extends SourceNode, Description {
  id?: string;
  version: 2 | 3;
  sourceUrl?: string;
  sequences: ManifestSequence[];
  selectedSequence: number;
  /** Alias of selected sequence canvases for v2; ordered manifest items for v3. */
  canvases: ManifestCanvas[];
}
export interface ManifestParseResult {
  status: 'accepted' | 'partial' | 'deferred' | 'rejected' | 'not-manifest';
  presentationVersion?: 2 | 3;
  resourceType?: string;
  manifest?: ParsedManifest;
  diagnostics: Diagnostic[];
  /** Exact supplied text plus parsed source; never merged into configuration objects. */
  rawText: string;
  raw?: unknown;
}
