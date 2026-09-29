import * as React from 'react';
import * as request from 'platform/api/http';
import * as Security from 'platform/api/services/security';
import { isFrameNavigationEnabled, listenToFrameNavigation } from 'platform/api/navigation';
import { allLinks, ProjectShellConfig, ShellSession, validateConfig } from './ProjectShellConfig';

const configs = new Map<string, Promise<ProjectShellConfig>>();
let userRequest: Promise<Security.UserI>;

function loadConfig(url: string): Promise<ProjectShellConfig> {
  if (!/^\/(?!\/)/.test(url)) { return Promise.reject(new Error('Project configuration URL must be root-relative.')); }
  if (!configs.has(url)) {
    const pending = new Promise<ProjectShellConfig>((resolve, reject) => {
      request.get(url).accept('application/json').end((error, response) => {
        if (error) { reject(error); return; }
        try { resolve(validateConfig(response.body || JSON.parse(response.text))); } catch (e) { reject(e); }
      });
    });
    configs.set(url, pending);
    pending.catch(() => configs.delete(url));
  }
  return configs.get(url);
}

export interface ShellState extends ShellSession { config?: ProjectShellConfig; principal?: string; error?: string; }

export function useProjectShell(configUrl: string): ShellState {
  const [state, setState] = React.useState<ShellState>({ authenticated: false, frames: isFrameNavigationEnabled(), permissions: {} });
  React.useEffect(() => listenToFrameNavigation(frames => setState(s => ({ ...s, frames }))), []);
  React.useEffect(() => {
    let active = true;
    if (!userRequest) {
      userRequest = Security.Util.getUser();
      userRequest.catch(() => { userRequest = undefined; });
    }
    Promise.all([loadConfig(configUrl), userRequest]).then(async ([config, user]) => {
      const permissions: { [permission: string]: boolean } = {};
      const required = new Set(allLinks(config).map(link => link.permission).filter(Boolean));
      await Promise.all(Array.from(required).map(permission => new Promise<void>(resolve => {
        Security.Util.isPermitted(permission).take(1).observe({
          value: allowed => { permissions[permission] = allowed; resolve(); },
          error: () => { permissions[permission] = false; resolve(); },
        });
      })));
      if (active) { setState(s => ({ ...s, config, permissions, principal: user.principal,
        authenticated: user.isAuthenticated && !user.isAnonymous, error: undefined })); }
    }).catch(error => { if (active) { setState(s => ({ ...s, error: String(error.message || error) })); } });
    return () => { active = false; };
  }, [configUrl]);
  return state;
}

/** Measure actual chrome, including wrapped text, logos, zoom and the mobile breakpoint. */
export function useChromeSize(ref: React.RefObject<HTMLElement>, part: 'header' | 'footer') {
  React.useLayoutEffect(() => {
    const node = ref.current;
    const layout = node?.closest<HTMLElement>('.rs-project-layout');
    if (!node || !layout) { return; }
    const token = `--rs-project-${part}-height`;
    let lastHeight = -1;
    let resizeFrame: number;
    const measure = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      if (height === lastHeight) { return; }
      lastHeight = height;
      layout.style.setProperty(token, `${height}px`);
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    observer?.observe(node);
    window.addEventListener('resize', measure);
    node.addEventListener('load', measure, true);
    measure();
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure);
      node.removeEventListener('load', measure, true); cancelAnimationFrame(resizeFrame); layout.style.removeProperty(token); };
  }, [ref, part]);
}
