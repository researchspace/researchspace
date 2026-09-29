import * as React from 'react';
import { visibleLink } from './ProjectShellConfig';
import { useProjectShell } from './ProjectShellState';
import { ProjectAnchor } from './ProjectShellUI';

/** Reuse a configured shell destination in project content, with the same access and frame policy. */
export default function ProjectConfiguredLink({ configUrl, linkId, label, className = '' }: {
  configUrl: string; linkId: string; label?: string; className?: string;
}) {
  const state = useProjectShell(configUrl);
  const { config } = state;
  if (!config) { return null; }
  // Only search the navigation for the current audience; do not fall back to another audience's link.
  const navigation = state.authenticated ? config.navigation.authenticated : config.navigation.public;
  const groups = [...config.navigation.project, ...config.help, ...config.footer.groups];
  const links = [...navigation, ...(config.account || []), ...config.footer.compact,
    ...groups.reduce((result, group) => result.concat(group.links), [])];
  const link = links.find(candidate => candidate.id === linkId);
  if (!link || !visibleLink(link, config, state)) { return null; }
  return <span className={`rs-project-configured-link ${className}`}>
    <ProjectAnchor link={link} state={state}>{label || link.label}</ProjectAnchor>
  </span>;
}
