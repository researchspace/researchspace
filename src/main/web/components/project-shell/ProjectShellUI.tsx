import * as React from 'react';
import { uniqueId } from 'lodash';
import { Rdf } from 'platform/api/rdf';
import { constructUrlForResourceSync, navigateToResource, listen } from 'platform/api/navigation';
import Icon from 'platform/components/ui/icon/Icon';
import { ProjectLink, ProjectLinkGroup, ProjectShellConfig, resolveDestination, visibleLink } from './ProjectShellConfig';
import { ShellState } from './ProjectShellState';

export const ShellIcon = ({ name }: { name: string }) => <Icon iconType="rounded" iconName={name} symbol={true} />;

export function ProjectAnchor({ link, state, children }: { link: ProjectLink; state: ShellState; children?: React.ReactNode }) {
  const target = resolveDestination(link.destination, state.config, state, link.label);
  if (!target) { return null; }
  if (target.type === 'url') {
    return <a href={target.href} target={target.newWindow ? '_blank' : undefined}
      rel={target.newWindow ? 'noopener noreferrer' : undefined}>{children || link.label}</a>;
  }
  const resource = Rdf.iri(target.iri);
  const href = constructUrlForResourceSync(resource, target.params).toString();
  return <a href={href} onClick={event => {
    // Preserve normal browser behaviour for modified and middle clicks.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) { return; }
    event.preventDefault();
    navigateToResource(resource, target.params).onValue(() => {});
  }}>{children || link.label}</a>;
}

export function LinkList({ links, state }: { links: ProjectLink[]; state: ShellState }) {
  return <ul className="rs-project-links">{links.filter(link => visibleLink(link, state.config, state)).map(link =>
    <li key={link.id}><ProjectAnchor link={link} state={state} /></li>
  )}</ul>;
}

export function LinkGroups({ groups, state }: { groups: ProjectLinkGroup[]; state: ShellState }) {
  return <div className="rs-project-groups">{groups.filter(group => group.links.some(link => visibleLink(link, state.config, state))).map(group =>
    <section key={group.id}><h3>{group.label}</h3><LinkList links={group.links} state={state} /></section>
  )}</div>;
}

/** Ordinary disclosure navigation: native button/links, Escape, outside click and focus exit. */
export function Disclosure({ label, icon, children, className = '', closeLabel = 'Close' }: {
  label: string; icon?: string; children: React.ReactNode; className?: string; closeLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [id] = React.useState(() => uniqueId('project-disclosure-'));
  const holder = React.useRef<HTMLDivElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  React.useLayoutEffect(() => {
    if (!open) { return; }
    const position = () => {
      if (!button.current || !panel.current) { return; }
      const rect = button.current.getBoundingClientRect();
      const width = Math.min(350, window.innerWidth - 24);
      const above = !!holder.current?.closest('.rs-project-footer');
      const layout = holder.current?.closest<HTMLElement>('.rs-project-layout');
      const headerHeight = layout ? parseFloat(layout.style.getPropertyValue('--rs-project-header-height')) || 0 : 0;
      // Fixed positioning escapes frame scroll containers; clamp both edges to the viewport.
      Object.assign(panel.current.style, {
        position: 'fixed', width: `${width}px`,
        left: `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`, right: 'auto',
        top: above ? 'auto' : `${rect.bottom + 8}px`,
        bottom: above ? `${window.innerHeight - rect.top + 8}px` : 'auto',
        maxHeight: `${Math.max(0, above ? rect.top - headerHeight - 20 : window.innerHeight - rect.bottom - 20)}px`,
      });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => { window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true); };
  }, [open]);
  React.useEffect(() => {
    if (!open) { return; }
    const outside = (event: MouseEvent) => { if (!holder.current?.contains(event.target as Node)) { setOpen(false); } };
    document.addEventListener('mousedown', outside);
    const unsubscribe = listen({ eventType: 'NAVIGATED', callback: () => setOpen(false) });
    return () => { document.removeEventListener('mousedown', outside); unsubscribe(); };
  }, [open]);
  return <div className={`rs-project-disclosure ${className}`} ref={holder}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) { setOpen(false); } }}
    onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); close(); } }}>
    <button type="button" ref={button} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {icon ? <ShellIcon name={icon} /> : null}<span>{label}</span><ShellIcon name="expand_more" />
    </button>
    {open ? <div className="rs-project-disclosure__panel" id={id} ref={panel}>
      <div className="rs-project-disclosure__heading"><h2>{label}</h2><button type="button" aria-label={`${closeLabel} ${label}`} onClick={close}><ShellIcon name="close" /></button></div>
      <div onClick={event => { if ((event.target as Element).closest('a')) { setOpen(false); } }}>{children}</div>
    </div> : <div id={id} hidden />}
  </div>;
}

export function Partners({ config }: { config: ProjectShellConfig }) {
  return <div className="rs-project-partners">
    {config.footer.acknowledgement ? <p>{config.footer.acknowledgement}</p> : null}
    <ul>{(config.footer.partners || []).map((partner, i) => {
      const content = <>{partner.logo ? <img src={partner.logo} alt="" /> : null}<span>{partner.name}</span></>;
      return <li key={i}>{partner.href ? <a href={partner.href} target="_blank" rel="noopener noreferrer">{content}</a> : content}</li>;
    })}</ul>
  </div>;
}
