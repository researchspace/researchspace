import * as React from 'react';
import { compactPresentation } from './ProjectShellConfig';
import { useChromeSize, useProjectShell } from './ProjectShellState';
import { Disclosure, LinkGroups, LinkList, Partners } from './ProjectShellUI';
import { ProjectShellProps } from './ProjectHeader';

export default function ProjectFooter({ configUrl }: ProjectShellProps) {
  const state = useProjectShell(configUrl);
  const ref = React.useRef<HTMLElement>(null);
  useChromeSize(ref, 'footer');
  const { config } = state;
  if (!config) { return <footer ref={ref} className="rs-project-footer" />; }
  const compact = compactPresentation(config, state);
  const labels = { partners: 'Partners & credits', poweredBy: 'Powered by ResearchSpace', close: 'Close', ...config.labels };
  const hasCredits = !!(config.footer.partners?.length || config.footer.acknowledgement || config.footer.rights);
  return <footer ref={ref} className={`rs-project-footer rs-project-footer--${config.variant} ${compact ? 'rs-project-footer--compact' : ''}`}>
    {!compact ? <div className="rs-project-footer__expanded">
      <div className="rs-project-footer__introduction"><strong>{config.brand.name}</strong><p>{config.footer.description}</p></div>
      <LinkGroups groups={config.footer.groups} state={state} />
      {hasCredits ? <div className="rs-project-footer__credits"><h2>{labels.partners}</h2><Partners config={config} />{config.footer.rights ? <p>{config.footer.rights}</p> : null}</div> : null}
    </div> : null}
    <div className="rs-project-footer__bar">
      <nav aria-label="Footer"><LinkList links={config.footer.compact} state={state} /></nav>
      {compact ? <Disclosure label={labels.partners} closeLabel={labels.close}>
        <LinkGroups groups={config.footer.groups} state={state} />
        <Partners config={config} />{config.footer.rights ? <p>{config.footer.rights}</p> : null}
      </Disclosure> : null}
      <a className="rs-project-powered" href="https://researchspace.org" target="_blank" rel="noopener noreferrer">{labels.poweredBy}</a>
    </div>
  </footer>;
}
