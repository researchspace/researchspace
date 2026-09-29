import * as React from 'react';
import { compactPresentation } from './ProjectShellConfig';
import { useChromeSize, useProjectShell } from './ProjectShellState';
import { Disclosure, LinkGroups, LinkList, ProjectAnchor } from './ProjectShellUI';

export interface ProjectShellProps { configUrl: string; }

/** Mount once in the global header, outside the Thinking Frames template. */
export default function ProjectHeader({ configUrl }: ProjectShellProps) {
  const state = useProjectShell(configUrl);
  const ref = React.useRef<HTMLElement>(null);
  useChromeSize(ref, 'header');
  const { config } = state;
  const compact = config ? compactPresentation(config, state) : false;
  React.useLayoutEffect(() => {
    const layout = ref.current?.closest<HTMLElement>('.rs-project-layout');
    if (!layout) { return; }
    layout.classList.toggle('rs-project-layout--frames', state.frames);
    layout.classList.toggle('rs-project-layout--compact', compact);
    return () => { layout.classList.remove('rs-project-layout--frames', 'rs-project-layout--compact'); };
  }, [state.frames, compact]);
  // Put theme tokens on the shared layout so both header and footer inherit them.
  React.useLayoutEffect(() => {
    const layout = ref.current?.closest<HTMLElement>('.rs-project-layout');
    if (!layout || !config) { return; }
    Object.keys(config.theme || {}).forEach(token => layout.style.setProperty(token, config.theme[token]));
    return () => Object.keys(config.theme || {}).forEach(token => layout.style.removeProperty(token));
  }, [config]);
  if (!config) {
    return <header ref={ref} className="rs-project-header"><div className="rs-project-header__row" role="status">
      {state.error || 'Loading project navigation…'}
    </div></header>;
  }
  const labels = { project: 'About', help: 'Help', menu: 'Menu', signIn: 'Sign in', signOut: 'Sign out', account: 'Account', close: 'Close', ...config.labels };
  const navigation = state.authenticated ? config.navigation.authenticated : config.navigation.public;
  const account = state.authenticated ? <Disclosure label={labels.account} icon="account_circle" closeLabel={labels.close}>
    <p className="rs-project-account-name">{state.principal}</p>
    <LinkList links={config.account || []} state={state} />
    <a href="/logout">{labels.signOut}</a>
  </Disclosure> : <a className="rs-project-sign-in" href="/login">{labels.signIn}</a>;
  return <header ref={ref} className={`rs-project-header rs-project-header--${config.variant} ${compact ? 'rs-project-header--compact' : ''}`}>
    <a className="rs-project-skip" href="#rs-project-main">Skip to content</a>
    {!compact && config.variant === 'institutional' && config.brand.institution ? <div className="rs-project-institution">{config.brand.institution}</div> : null}
    <div className="rs-project-header__row">
      <div className="rs-project-brand"><ProjectAnchor link={{ id: 'brand', label: config.brand.name, destination: config.brand.home }} state={state}>
        {config.brand.logo ? <img src={config.brand.logo} alt="" /> : null}
        <span><strong>{config.brand.name}</strong>{config.brand.subtitle && !compact ? <small>{config.brand.subtitle}</small> : null}</span>
      </ProjectAnchor></div>
      <nav className="rs-project-navigation" aria-label="Main navigation">
        <LinkList links={navigation} state={state} />
        <Disclosure label={labels.project} closeLabel={labels.close}><LinkGroups groups={config.navigation.project} state={state} /></Disclosure>
      </nav>
      <div className="rs-project-utilities">
        <Disclosure label={labels.help} icon="help" closeLabel={labels.close}><LinkGroups groups={config.help} state={state} /></Disclosure>
        <div className="rs-project-account">{account}</div>
        <Disclosure label={labels.menu} icon="menu" className="rs-project-mobile" closeLabel={labels.close}>
          <nav aria-label="Mobile navigation"><LinkList links={navigation} state={state} /><LinkGroups groups={config.navigation.project} state={state} /></nav>
          <div className="rs-project-mobile-account">{state.authenticated ? <><p>{state.principal}</p><LinkList links={config.account || []} state={state} /><a href="/logout">{labels.signOut}</a></> : <a href="/login">{labels.signIn}</a>}</div>
        </Disclosure>
      </div>
    </div>
  </header>;
}
