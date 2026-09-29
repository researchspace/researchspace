/** Configurable project navigation. All content is plain text; links use explicit destinations. */
export type Audience = 'all' | 'anonymous' | 'authenticated';
export type Destination =
  | { type: 'resource'; iri: string; params?: { [key: string]: string } }
  | { type: 'frame'; view: string; resource?: string; params?: { [key: string]: string }; fallbackIri?: string }
  | { type: 'url'; href: string; newWindow?: boolean };

export interface ProjectLink {
  id: string;
  label: string;
  destination: Destination;
  audience?: Audience;
  /** Visibility only. The server must continue to enforce permissions. */
  permission?: string;
}
export interface ProjectLinkGroup {
  id: string;
  label: string;
  links: ProjectLink[];
}
export interface ProjectShellConfig {
  version: 1;
  variant: 'project' | 'institutional';
  brand: { name: string; subtitle?: string; logo?: string; institution?: string; home: Destination };
  frames: {
    iri: string;
    pageView: string;
    /** off: public page links; optional: explicit workspace entry; always: all resource links enter frames. */
    anonymous: 'off' | 'optional' | 'always';
    anonymousPresentation?: 'compact' | 'full';
  };
  navigation: { public: ProjectLink[]; authenticated: ProjectLink[]; project: ProjectLinkGroup[] };
  help: ProjectLinkGroup[];
  account?: ProjectLink[];
  footer: {
    description?: string;
    groups: ProjectLinkGroup[];
    compact: ProjectLink[];
    partners?: Array<{ name: string; logo?: string; href?: string }>;
    acknowledgement?: string;
    rights?: string;
  };
  labels?: {
    project?: string; help?: string; menu?: string; signIn?: string; signOut?: string;
    account?: string; partners?: string; close?: string; poweredBy?: string;
  };
  /** Only --rs-project-* tokens are applied; omit to inherit the active ResearchSpace theme. */
  theme?: { [token: string]: string };
}

export interface ShellSession { authenticated: boolean; frames: boolean; permissions: { [permission: string]: boolean }; }

export function compactPresentation(config: ProjectShellConfig, session: ShellSession): boolean {
  return session.authenticated || (session.frames && config.frames.anonymousPresentation !== 'full');
}

export function visibleLink(link: ProjectLink, config: ProjectShellConfig, session: ShellSession): boolean {
  if (link.audience === 'authenticated' && !session.authenticated) { return false; }
  if (link.audience === 'anonymous' && session.authenticated) { return false; }
  if (link.permission && !session.permissions[link.permission]) { return false; }
  return resolveDestination(link.destination, config, session, link.label) !== undefined;
}

/** Resolve to a normal RS resource link; its navigation handler reuses the existing frame workspace. */
export function resolveDestination(
  destination: Destination, config: ProjectShellConfig, session: ShellSession, label: string
): Exclude<Destination, { type: 'frame' }> | undefined {
  if (destination.type === 'url') { return destination; }
  const useFrames = session.authenticated || session.frames || config.frames.anonymous === 'always';
  if (destination.type === 'frame') {
    if (!useFrames && config.frames.anonymous === 'off') {
      return destination.fallbackIri ? { type: 'resource', iri: destination.fallbackIri } : undefined;
    }
    return { type: 'resource', iri: config.frames.iri, params: {
      ...destination.params, view: destination.view, resource: destination.resource, customLabel: label,
    }};
  }
  // Never nest a dashboard inside itself.
  if (!useFrames || destination.iri === config.frames.iri) { return destination; }
  return { type: 'resource', iri: config.frames.iri, params: {
    ...destination.params, view: config.frames.pageView, resource: destination.iri, customLabel: label,
  }};
}

export function allLinks(config: ProjectShellConfig): ProjectLink[] {
  const groups = [...config.navigation.project, ...config.help, ...config.footer.groups];
  return [...config.navigation.public, ...config.navigation.authenticated, ...config.footer.compact,
    ...(config.account || []), ...groups.reduce((links, group) => links.concat(group.links), [] as ProjectLink[])];
}

function safeUrl(value: string, image = false): boolean {
  return typeof value === 'string' && (/^https?:\/\//i.test(value) || /^\/(?!\/)/.test(value) || (!image && /^mailto:/i.test(value)));
}

/** Fail explicitly on malformed project config, instead of silently dropping navigation. */
export function validateConfig(value: any): ProjectShellConfig {
  const fail = (message: string) => { throw new Error(`Project navigation: ${message}`); };
  if (!value || value.version !== 1) { fail('expected configuration version 1.'); }
  if (!['project', 'institutional'].includes(value.variant)) { fail('unknown variant.'); }
  if (!value.brand?.name || !value.frames?.iri || !value.frames?.pageView) { fail('brand and frame settings are required.'); }
  if (!['off', 'optional', 'always'].includes(value.frames.anonymous)) { fail('invalid anonymous frame policy.'); }
  if (value.frames.anonymousPresentation && !['compact', 'full'].includes(value.frames.anonymousPresentation)) { fail('invalid anonymous frame presentation.'); }
  const validateDestination = (target: Destination) => {
    if (!target || !['resource', 'frame', 'url'].includes(target.type)) { fail('each link needs an explicit destination.'); }
    if (target.type === 'resource' && !/^https?:\/\//i.test(target.iri || '')) { fail('resource destinations need full HTTP(S) IRIs.'); }
    if (target.type === 'frame' && (!target.view || (target.resource && !/^https?:\/\//i.test(target.resource)) ||
      (target.fallbackIri && !/^https?:\/\//i.test(target.fallbackIri)))) { fail('invalid frame destination.'); }
    if (target.type === 'url' && !safeUrl(target.href)) { fail('URL destinations must be HTTP(S), root-relative, or mailto.'); }
  };
  if (!/^https?:\/\//i.test(value.frames.iri)) { fail('frame IRI must be a full HTTP(S) IRI.'); }
  const lists = [value.navigation?.public, value.navigation?.authenticated, value.navigation?.project,
    value.help, value.footer?.groups, value.footer?.compact];
  if (lists.some(list => !Array.isArray(list))) { fail('navigation, help and footer arrays are required.'); }
  for (const groups of [value.navigation.project, value.help, value.footer.groups]) {
    if (groups.some(group => !group.id || !group.label || !Array.isArray(group.links))) { fail('groups need id, label and links.'); }
  }
  validateDestination(value.brand.home);
  for (const link of allLinks(value)) {
    if (!link.id || !link.label) { fail('links need id and label.'); }
    if (link.audience && !['all', 'anonymous', 'authenticated'].includes(link.audience)) { fail('invalid link audience.'); }
    validateDestination(link.destination);
  }
  if (value.brand.logo && !safeUrl(value.brand.logo, true)) { fail('invalid brand logo URL.'); }
  for (const partner of value.footer.partners || []) {
    if (!partner.name || (partner.logo && !safeUrl(partner.logo, true)) || (partner.href && !safeUrl(partner.href))) { fail('invalid partner.'); }
  }
  if (Object.keys(value.theme || {}).some(token => !/^--rs-project-[a-z0-9-]+$/.test(token))) { fail('theme tokens must start --rs-project-.'); }
  return value;
}
