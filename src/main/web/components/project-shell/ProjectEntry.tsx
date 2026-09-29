import * as React from 'react';
import { Rdf } from 'platform/api/rdf';
import { PageViewerComponent } from 'platform/app/page/PageViewer';
import { useProjectShell } from './ProjectShellState';

/** Optional home-page gate: authenticated sessions render the real workspace. */
export default function ProjectEntry({ configUrl, publicPageIri }: { configUrl: string; publicPageIri: string }) {
  const state = useProjectShell(configUrl);
  if (!state.config) { return <div role="status">{state.error || 'Loading…'}</div>; }
  const frames = state.authenticated || state.config.frames.anonymous === 'always';
  const iri = frames ? state.config.frames.iri : publicPageIri;
  return <div className={`rs-project-entry ${frames ? 'rs-project-entry--frames' : ''}`}>
    <PageViewerComponent iri={Rdf.iri(iri)} noScroll={true} />
  </div>;
}
