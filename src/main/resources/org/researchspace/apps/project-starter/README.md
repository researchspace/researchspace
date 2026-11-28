# Project starter

Building blocks for a project's public face: a header, a footer, a start page
and placeholder information pages. The app is registered before `default`, so
it only adds files under its own names and changes nothing until a custom app
switches it on.

## Switching it on in a custom app

| File in the custom app | Content |
| --- | --- |
| `config/ui.prop` | `enableHeaderFooterLayout = true` |
| `config/global.prop` | `homePage = rsp:ProjectStart` |
| `config/page-layout/header.hbs` | `{{> project-header}}` |
| `config/page-layout/footer.hbs` | `{{> project-footer}}` |
| `config/page-layout/html-head.hbs` | `<title>{{deploymentTitle}}</title>` followed by `{{> project-head}}` |
| `data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FStart.html` | `[[> rsp:ProjectHome]]` |

`enableHeaderFooterLayout` places the header and footer around the page and
lets Thinking Frames fill the space between them.

## The home page

`rsp:ProjectHome` introduces the project: a short statement, a button to
explore the collections, and three ways in (the project, getting started, the
workspace). It serves both audiences:

- **In the workspace**, it is the Home frame. Thinking Frames opens its first
  frame and every new frame with the `dashboard` view (`initial-view`,
  `default-view-id`), and that view renders `rsp:Start`. Overriding `rsp:Start`
  in the custom app, as in the table above, changes Home without copying
  Thinking Frames. This app cannot ship that override itself, because it is
  registered before `default`, whose `rsp:Start` would win.
- **For visitors**, `rsp:ProjectLanding` includes it.

Its links open frames for signed-in users and plain pages for visitors. It uses
the platform's existing styles only (help page layout, `btn-action`,
`rs-doc_2columns`, `text-link-action`), so it follows the theme. Override
`rsp:ProjectHome` in the custom app to change the wording, or to add an image
the project may publish in the empty column of its first section.

## Making it your own

Override the content partials in the custom app's `config/page-layout/`,
keeping their names. The structural partials (`project-header`,
`project-footer`, `project-brand`, `project-link`) do not need changes.

| Partial | Content |
| --- | --- |
| `project-brand-name.hbs` | Name, subtitle, logo |
| `project-about.hbs` | The project menu, next to the brand (About, Team and credits, Access) |
| `project-nav.hbs` | Main navigation, at the right: search and the workspace |
| `project-help.hbs` | Help menu |
| `project-account.hbs` | Sign in, or the signed-in user's menu (default: `mp-nav-account`) |
| `project-strip.hbs` | Optional strip below the header, such as an access notice (empty by default) |
| `project-footer-about.hbs` | Upper part of the footer, on public pages only: description, link groups, credits (empty it for none) |
| `project-footer-links.hbs` | Footer links, in the compact row shown everywhere |

Override the templates (`rsp:ProjectLanding`, `rsp:ProjectAbout`, ...) the same
way, in the custom app's `data/templates/`. Override the `--rs-project-*` CSS
variables in your own stylesheet to change colours.

The header adapts to the screen. Up to 1500px wide, the labels marked
`class="rs-project-label"` in the utilities (Help, a settings link, the user
name) show as icons only. Up to 1280px, everything after the brand folds into a
panel behind a Menu button, with one item per line and menus opening in place.

Page-layout files are rendered on the server without the ResearchSpace
template helpers. Use components for anything that depends on the user:
`mp-anonymous-hidden`, `mp-has-permission`, `mp-nav-account`.

## Links

In headers and footers, use `{{> project-link iri="..." label="..."}}` for
project pages. Visitors open the page itself. Signed-in users open it as a
frame in the workspace, so work in other frames stays open.

Add `page=true` for pages that should not open as a frame, such as the About
pages. Signed-in users then get the page in a new browser tab: the dashboard
does not keep its frames when you leave it, so the workspace tab is the way
back.

## Images for anonymous visitors

Images are served through the platform's proxy, which needs a `proxy:<id>`
permission per proxy. To show them to anonymous visitors, give the guest role
the image proxies only, for example `proxy:iiif-server, proxy:IIIF`.

## The workspace and anonymous visitors

The Workspace link and the start page both depend on the permission to view
Thinking Frames: `pages:view:<http://www.researchspace.org/resource/ThinkingFrames>`.
Users who have it start in the workspace; everyone else gets
`rsp:ProjectLanding`.

The default `guest` role in `shiro.ini`, used for anonymous access, can view
every page outside `/admin/`, including Thinking Frames. To keep anonymous
visitors out of the workspace, exclude it in the guest role's `pages:view`
rule, for example:

```
pages:view:regex(<((?!(http://www.researchspace.org/resource/admin/|http://www.researchspace.org/resource/ThinkingFrames>)).)*>)
```

This also makes the server refuse the page, not only hide the link.
`shiro.ini` belongs to each installation, so an app cannot ship this change.
