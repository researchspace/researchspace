/**
 * ResearchSpace
 * Copyright (C) 2020, © Trustees of the British Museum
 * Copyright (C) 2015-2019, metaphacts GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

import '../styling/main.scss';

import { initModuleRegistry } from './bootstrap';
initModuleRegistry();
//document.documentElement.setAttribute('data-rs-theme', 'themename');

import { ModuleRegistry, ComponentsLoader } from 'platform/api/module-loader';
import BrowserDetector from './BrowserDetector';

import { Component, ReactNode, createElement, SFC, ComponentClass, cloneElement, ReactElement } from 'react';
import * as D from 'react-dom-factories';
import { render } from 'react-dom';
import * as moment from 'moment';
import * as _ from 'lodash';
import * as Kefir from 'kefir';
import * as maybe from 'data.maybe';

import { SparqlUtil } from 'platform/api/sparql';
import {
  renderNotificationSystem,
  registerNotificationSystem,
  addNotification,
} from 'platform/components/ui/notification';
import { renderOverlaySystem, registerOverlaySystem, getOverlaySystem } from 'platform/components/ui/overlay';
import {
  listen, init as initNavigation, getCurrentUrl, getCurrentResource, listenToFrameNavigation,
} from 'platform/api/navigation';
import { ConfigHolder } from 'platform/api/services/config-holder';
import { getRegisteredPrefixes } from 'platform/api/services/namespace';
import * as TemplateService from 'platform/api/services/template';
import * as SecurityService from 'platform/api/services/security';
import { getLabel } from 'platform/api/services/resource-label';

import { DefaultRepositoryInfo } from 'platform/api/services/repository';

import PageComponent from './page/Page';
import { observeLayoutHeights } from './LayoutHeights';

import { TemplateItemComponent } from 'platform/components/ui/template';
customElements.define('mp-template-item', TemplateItemComponent);

import * as Cookies from 'js-cookie';
import { localeStorageTabs } from 'platform/components/ui/tabs/LocalStorageTab';
import { initResourceConfig } from 'platform/api/services/resource-config';
const WINDOW_SESSION_TIMEOUT = 'sessionTimeout';
const WINDOW_LAST_REQUEST_TIME = 'lastRequestTime';
const WINDOW_ANONYMOUS_WARNING = 'anonymousWarning';
const BROWSER_WARNING = 'browserWarning';

/**
 * Document title that is initially set in the HTML head. It is used as a base title for all pages.
 */
const BASE_TITLE = document.title;

const AsyncSparqlEndpointComponent = (props) =>
  ComponentsLoader.factory({
    componentTagName: 'mp-internal-sparql-endpoint',
    componentProps: props,
  });

export class MainAppComponent extends Component<
  {},
  {
    headerHTML?: Data.Maybe<ReactNode>;
    footerHTML?: Data.Maybe<ReactNode>;
    sidebarHTML?: Data.Maybe<ReactNode>;
    route?: ComponentClass<any> | SFC<any>;
    /** A dashboard (Thinking Frames) is mounted. Only tracked for the header/footer layout. */
    frames?: boolean;
  }
> {
  private sessionIntervalID: number;
  private readonly headerFooterLayout = ConfigHolder.getUIConfig().enableHeaderFooterLayout;
  private layoutRoot: HTMLElement;
  private layoutHeader: HTMLElement;
  private layoutFooter: HTMLElement;
  private stopLayout: Array<() => void> = [];

  constructor(props: {}, context: any) {
    super(props, context);
    this.state = {
      headerHTML: maybe.Nothing<ReactNode>(),
      footerHTML: maybe.Nothing<ReactNode>(),
      sidebarHTML: maybe.Nothing<ReactNode>(),
      route: this.getRoute(getCurrentUrl()),
    };
  }

  private getRoute(location: uri.URI): ComponentClass<any> | SFC<any> {
    if (_.last(location.segment()) === 'sparql') {
      this.updatePageTitle(true);
      return AsyncSparqlEndpointComponent;
    } else {
      this.updatePageTitle(false);
      return PageComponent;
    }
  }

  /**
   * Set HTML header title based on the title of the current resource.
   */
  private updatePageTitle(isSparqlEndpoint: boolean) {
    if (isSparqlEndpoint) {
      document.title = `SPARQL Endpoint [${BASE_TITLE}]`;
    } else {
      try {
        getLabel(getCurrentResource())
          .onValue((label) => (document.title = `${label} [${BASE_TITLE}]`))
          .onError((e) => {
            document.title = BASE_TITLE;
            console.error(e);
          });
      } catch (e) {
        console.error(e);
        document.title = BASE_TITLE;
      }
    }
  }

  public componentDidMount() {

    // remove key used for form default key from localstorage
    localeStorageTabs.removeKey()

    // get sessionTimeout from backend
    this.getSessionTimeout();

    if (this.headerFooterLayout) {
      this.stopLayout = [
        observeLayoutHeights(this.layoutRoot, this.layoutHeader, this.layoutFooter),
        listenToFrameNavigation((frames) => this.setState({ frames })),
      ];
    }

    // get header template
    TemplateService.getHeader((html) =>
      ModuleRegistry.parseHtmlToReact(html).then((components) =>
        this.setState({
          headerHTML: maybe.Just(components),
        })
      )
    );
    // get footer template
    TemplateService.getFooter((html) =>
      ModuleRegistry.parseHtmlToReact(html).then((components) =>
        this.setState({
          footerHTML: maybe.Just(components),
        })
      )
    );

    TemplateService.getSidebar((html) =>
      ModuleRegistry.parseHtmlToReact(html).then((components) =>
        this.setState({
          sidebarHTML: maybe.Just(components),
        })
      )
    );

    this.addLastRequestTimeInterceptorToHttpRequests();
    registerNotificationSystem(this);
    registerOverlaySystem(this);

    // check all 10 seconds whether session is about to expire
    this.setupSessionTimeoutCheck();

    listen({
      eventType: 'NAVIGATED',
      callback: (event) => {
        this.setState({ route: this.getRoute(event.url) });
      },
    });

    const browserWarningShown = Cookies.get(BROWSER_WARNING);
    const supportedBrowsers = ConfigHolder.getUIConfig().supportedBrowsers;
    const browserWarningMessage = ConfigHolder.getUIConfig().unsupportedBrowserMessage;
    let showBrowserWarning = false;

    if (!browserWarningShown && supportedBrowsers && browserWarningMessage) {
      showBrowserWarning =
        supportedBrowsers.some((browserAndMinVersion) => {
          const browserAndVersion = browserAndMinVersion.split(/-\s*([^-]+)$/);
          if (
            BrowserDetector.browserName === browserAndVersion[0] &&
            BrowserDetector.majorVersion < parseInt(browserAndVersion[1], 10)
          ) {
            return true;
          }
        }) ||
        supportedBrowsers.every((browserAndMinVersion) => {
          const browserAndVersion = browserAndMinVersion.split(/-\s*([^-]+)$/);
          if (BrowserDetector.browserName !== browserAndVersion[0]) {
            return true;
          }
        });

      if (showBrowserWarning) {
        addNotification({
          title: 'Browser not supported',
          autoDismiss: 0,
          message: browserWarningMessage,
          level: 'error',
        });
        Cookies.set(BROWSER_WARNING, true);
      }
    }
  }

  /**
   * Adds interceptor to all AJAX requests to track the
   * lastRequest time in Cookies.get(WINDOW_LAST_REQUEST_TIME) variable
   * http://stackoverflow.com/questions/25335648/how-to-intercept-all-ajax-requests-made-by-different-js-libraries
   */
  addLastRequestTimeInterceptorToHttpRequests(): void {
    (function (open) {
      XMLHttpRequest.prototype.open = function (method: any, url: any, async?: any, user?: any, pass?: any) {
        this.addEventListener(
          'readystatechange',
          function () {
            Cookies.set(WINDOW_LAST_REQUEST_TIME, Date.now());
          },
          false
        );
        open.call(this, method, url, async, user, pass);
      };
    })(XMLHttpRequest.prototype.open);
  }

  private getSessionTimeout = (): void => {
    SecurityService.Util.getSessionInfo((sessionObject: SecurityService.SessionInfoI) => {
      Cookies.set(WINDOW_SESSION_TIMEOUT, sessionObject.timout);
    });
  };

  private setupSessionTimeoutCheck = (): void => {
    SecurityService.Util.getUser((user: SecurityService.UserI) => {
      if (user.isAnonymous && !_.isEqual(Cookies.get(WINDOW_ANONYMOUS_WARNING), Cookies.get('JSESSIONID'))) {
        addNotification({
          message: 'Your are authenticated as anonymous "guest" user only',
          level: 'warning',
          autoDismiss: 2,
          action: {
            label: 'Login',
            callback: () => (window.location.href = '/login'),
          },
        });
        Cookies.set(WINDOW_ANONYMOUS_WARNING, Cookies.get('JSESSIONID'));
      } else if (!user.isAnonymous) {
        // check session timeout every minute
        this.sessionIntervalID = window.setInterval(this.checkSessionTimeout.bind(this), 60000);
      }
    });
  };

  /**
   * Checks whether the session is likely about to expire within the next 5minutes
   * and pushes a warning to the notificationSystem. Uses the cached last request
   * time and the session timeout from backend.
   *
   */
  private checkSessionTimeout = (): void => {
    const lastRequestTime = parseInt(Cookies.get(WINDOW_LAST_REQUEST_TIME));
    const sessionTimeout = parseInt(Cookies.get(WINDOW_SESSION_TIMEOUT));

    if (_.isNaN(sessionTimeout) && _.isNaN(lastRequestTime)) {
      return;
    } else if (sessionTimeout < 0) {
      window.clearInterval(this.sessionIntervalID);
      return;
    }

    const timeLeftMinutes = moment(sessionTimeout).diff(moment(Date.now() - lastRequestTime), 'minutes');
    if (timeLeftMinutes > 10) {
      return;
    }

    const timeLeftFormated = moment(Date.now() - lastRequestTime).to(sessionTimeout);

    if (timeLeftMinutes < 0) {
      addNotification({
        title: 'Session Info',
        autoDismiss: 0,
        message: 'Your session is expired.',
        level: 'error',
        action: {
          label: 'Login',
          callback: () => (window.location.href = '/login'),
        },
      });
      window.clearInterval(this.sessionIntervalID);
    }

    addNotification({
      title: 'Session Info',
      autoDismiss: 57,
      message: 'Your session is about to expire ' + timeLeftFormated,
      level: 'warning',
      action: {
        label: 'Extend Session',
        callback: () => SecurityService.Util.touchSession(() => {}), // some succes notificaiton to be shown here ?
      },
    });
  };

  public componentWillUnmount() {
    this.stopLayout.forEach((stop) => stop());
  }

  public render() {
    const footer = this.state.footerHTML.isNothing ? null : this.state.footerHTML.get();
    if (this.headerFooterLayout) {
      // Header and footer take their natural height; LayoutHeights.ts measures them
      // and the page area gets the space between (see _app-layout.scss).
      return D.div(
        {
          className: this.state.frames ? 'rs-app-layout rs-app-layout--frames' : 'rs-app-layout',
          ref: (element) => (this.layoutRoot = element),
        },
        D.div(
          { className: 'rs-app-header', ref: (element) => (this.layoutHeader = element) },
          this.state.headerHTML.isNothing ? null : this.state.headerHTML.get()
        ),
        this.renderPage(),
        D.div({ className: 'rs-app-footer', ref: (element) => (this.layoutFooter = element) }, footer)
      );
    }
    return D.div({}, this.getHeader(), this.renderPage(), footer);
  }

  private renderPage() {
    return D.div({className:'page-container'},
      D.div(
        {className:'pageSidebar-container'},
        this.state.sidebarHTML.isNothing ? null : this.state.sidebarHTML.get(),
      ),
      D.div(
        {
          className: 'page-holder-container',
          // target for a "skip to content" link in the header template
          id: this.headerFooterLayout ? 'main-content' : undefined,
          tabIndex: this.headerFooterLayout ? -1 : undefined,
        },
        renderNotificationSystem(),
        renderOverlaySystem(),
        // we need to assign key to route component here because the component is created
        // when header is loading, in the beginning it is one null element. But after loading
        // we have two header elements, because number of elements changes react can't properly
        // unify components and fully recreate route component.
        createElement(this.state.route, { key: 'page-holder' }),
      )
    );
  }

  private getHeader() {
    if (this.state.headerHTML.isNothing) {
      return [null];
    } else {
      const header = this.state.headerHTML.get() as ReactElement<any>;
      // to make sure that page layout can adapt to header of any height we duplicate the header's
      // dom element and re-insert it as a hidden element with relative position.
      const hiddenHeader = cloneElement(header, {
        style: { visibility: 'hidden', position: 'relative' },
        key: 'hidden-header',
      });
      return [header, hiddenHeader];
    }
  }
}

listen({
  eventType: 'NAVIGATED',
  callback: (event) => {
    if (getOverlaySystem()) {
      getOverlaySystem().hideAll();
    }
  },
});

window.addEventListener('DOMContentLoaded', function () {
  Kefir.combine({
    prefixes: getRegisteredPrefixes(),
    rawConfig: ConfigHolder.fetchConfig(),
    repositories: DefaultRepositoryInfo.init(),
  })
    .flatMap(({ prefixes, rawConfig }) => {
      try {
        SparqlUtil.init(prefixes);
        ConfigHolder.initializeConfig(rawConfig);
        return initNavigation().map((url) => ({ url, prefixes, rawConfig }));
      } catch (e) {
        return Kefir.constantError<any>(e);
      }
    })
    .flatMap(() => {
      return initResourceConfig();
    })
    .onValue(() => {     
      render(createElement(MainAppComponent), document.getElementById('application'));
    })
    .onError((e) => {
      if (e instanceof SecurityService.NotEnoughPermissionsError) {
        TemplateService.getNoPermissionsPage((page) => (document.getElementById('application').innerHTML = page));
      } else {
        const message = `Platform initialization failed: \n
         ${e} \n
         Please contact the system administrator.
        `;
        render(D.div({ style: { color: 'red' } }, message), document.getElementById('application'));
      }
    });
});
window.addEventListener('storage', (event) => {
  if (event.key === 'resourceConfigurations')
    initResourceConfig();
  
  //console.log('Key changed:',    event.key);
  //console.log('Old value:',      event.oldValue);
  //console.log('New value:',      event.newValue);
  //console.log('URL of change:',  event.url);
  //console.log('Storage area:',   event.storageArea); // localStorage or sessionStorage
});
