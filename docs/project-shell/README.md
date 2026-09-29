# Configurable ResearchSpace project navigation

This is an opt-in implementation for the inspected ResearchSpace checkout (React 17, TypeScript 5.4.5). It supplies two header/footer sets, each with an expanded public presentation and a condensed signed-in presentation:

* **Project:** one navigation row, a project identity and a full public footer.
* **Institutional:** an institutional strip and a larger public masthead, followed by the navigation; the same compact arrangement is used after sign-in.

Both sets share the same React components and configuration model. They are not separate forks of the navigation code. Existing `header.hbs` and `footer.hbs` are deliberately unchanged until you install a set.

## Behaviour

Authentication, frame usage and permissions are independent inputs.

| Session/page | Header and footer | Resource navigation |
| --- | --- | --- |
| Anonymous; ordinary public page; frames `off` | Expanded | Ordinary RS resource pages |
| Anonymous; ordinary public page; frames `optional` | Expanded | Ordinary pages; explicit workspace links can enter frames |
| Anonymous; frames `always` | Condensed by default once mounted | Thinking Frames |
| Anonymous; already inside frames | Condensed by default | Reuse the mounted workspace |
| Signed in, including a read-only account | Condensed | Thinking Frames |

`frames.anonymousPresentation: "full"` retains the expanded presentation for anonymous frame users if a project explicitly needs it. It consumes more workspace height; `"compact"` is recommended.

`frames.anonymous: "off"` controls navigation and the entry page. It is not an access-control rule and does not block a manually entered dashboard URL. Use the existing backend permissions for access enforcement.

## Installation

1. Apply `researchspace-project-shell.patch` to the preceding working revision. Run `git apply --check` first. The patch includes only this feature, not earlier card, form or theme patches.
2. Rebuild the frontend with `npm run prod` in the repository root, and deploy/restart using the normal process for your instance. No dependency or lockfile changes are required by this feature.
3. Choose `docs/project-shell/project` or `docs/project-shell/institutional`. Install its `header.hbs` and `footer.hbs` in your project app's `config/page-layout/` directory. Both must reference the same configuration URL.
4. Copy the corresponding example JSON from `src/main/webapp/assets/project-shell/` into your project app's `assets/project-shell/` directory, using the same filename. ResearchSpace's asset overlay serves app assets before the webapp fallback. Edit the project copy.
5. Replace the example project name, institution and content. Sample informational templates are included at `rsp:ProjectAbout`, `rsp:ProjectCredits`, `rsp:ProjectGuide`, `rsp:ProjectEditingGuide`, `rsp:ProjectAccess`, `rsp:ProjectAccessibility`, `rsp:ProjectPrivacy` and `rsp:ProjectRights`. The legal, funding and institutional text is explicitly placeholder content, not a publication-ready statement.
6. Reload the page after editing the JSON. It is shared by the header, footer and entry component and cached for the current page lifetime.

For development directly in this source checkout, install the chosen header/footer files into:

```
src/main/resources/org/researchspace/apps/default/config/page-layout/
```

Do not copy both variants there. Keep your existing header/footer as a backup. Project-app overrides are preferable for project-specific deployments.

The outer wrapper in the supplied header is required:

```html
<div class="rs-project-shell-header">
  <rs-project-header config-url="/assets/project-shell/project.json"></rs-project-header>
</div>
```

The footer is:

```html
<rs-project-footer config-url="/assets/project-shell/project.json"></rs-project-footer>
```

Do not put either component inside `ThinkingFrames.html`, the homepage content, a frame template, or a nested page loader. They belong to the global application layout and mount only once.

## Enter frames after sign-in

The optional `rs-project-entry` component chooses the initial content after the server has identified the user. Use it if the public homepage should be a conventional page while authenticated users start in frames.

Install the chosen variant's `ProjectStart.html` as this template in your project app:

```
data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FProjectStart.html
```

Then use these settings in the project app's `config/global.prop`:

```properties
homePage = rsp:ProjectStart
dashboard = rsp:ThinkingFrames
```

The entry template contains:

```html
<rs-project-entry
  config-url="/assets/project-shell/project.json"
  public-page-iri="http://www.researchspace.org/resource/Start">
</rs-project-entry>
```

* Signed-in users: renders the configured Thinking Frames template.
* Anonymous + `always`: renders that same frame template.
* Anonymous + `off` or `optional`: renders `public-page-iri`.

This preserves the existing login flow and does not redirect arbitrary deep links or administrator pages. A saved login destination can still open directly; navigation from the new header then uses the configured frame policy. If your existing homepage already handles these states, retain it and omit the entry component.

`public-page-iri` must be an ordinary content page, not `ProjectStart` itself or another template that includes this entry component. The configured `frames.iri` must likewise load a dashboard, not the entry page. The example brand home links to the content page `rsp:Start`, which can safely be opened inside a frame.

For a custom dashboard, set `frames.iri` and the existing global `dashboard` property to the same full resource. `frames.pageView` must name a view that loads an arbitrary resource page; the supplied Thinking Frames template already has the `resource` view. Custom frame views referenced by links must exist in that dashboard.

## Project configuration

Edit the example JSON instead of modifying the components. The full TypeScript model is in `ProjectShellConfig.ts`.

| Property | Customisation |
| --- | --- |
| `variant` | `project` or `institutional` |
| `brand` | Name, subtitle, logo, institution text and home destination |
| `frames` | Dashboard IRI, generic page view, anonymous policy and presentation |
| `navigation.public` | Top-level links for anonymous users |
| `navigation.authenticated` | Top-level links for signed-in users |
| `navigation.project` | Grouped project/about links available from either presentation |
| `help` | Grouped guidance, tutorials and support links |
| `account` | Additional signed-in account/access links |
| `footer.groups` | Public footer columns; retained in the compact credits disclosure |
| `footer.compact` | Always-visible footer links |
| `footer.partners` | Partner names with optional logos and external URLs |
| `footer.acknowledgement`, `footer.rights` | Plain-text statements; retained after condensation |
| `labels` | About, Help, Menu, account, sign-in/out, credits, close and platform credit labels |
| `theme` | Optional `--rs-project-*` CSS tokens shared by header and footer |

Keep link IDs unique within each list and group IDs unique within each group collection. Prefer a few concise top-level links; put longer information hierarchies in the project or Help disclosure.

### A project information page

```json
{
  "id": "about",
  "label": "About the project",
  "destination": {
    "type": "resource",
    "iri": "http://www.researchspace.org/resource/ProjectAbout"
  }
}
```

For ordinary public navigation this opens the resource page. For signed-in or already-framed users it resolves to the configured dashboard, `view=resource`, `resource=<page IRI>` and the link label. The existing `navigateToResource` interception then adds/selects a frame; it does not reload the application or replace the workspace.

### A workspace tool

```json
{
  "id": "search",
  "label": "Search",
  "destination": {
    "type": "frame",
    "view": "simple-search",
    "fallbackIri": "http://www.researchspace.org/resource/SearchContent"
  }
}
```

The fallback is used for anonymous users when frames are `off`. Without a fallback, that frame link is omitted. `resource` and `params` can be added for views that need them. Reserve `view`, `resource` and `customLabel` for the resolver; they are set from the destination and link label.

### A contributor-only link

```json
{
  "id": "editing",
  "label": "Editing guidance",
  "audience": "authenticated",
  "permission": "forms:ldp:*",
  "destination": {
    "type": "resource",
    "iri": "http://www.researchspace.org/resource/ProjectEditingGuide"
  }
}
```

Use the actual permission required by your project. A failed permission lookup hides the restricted link. Link visibility does not grant any permission to edit or read data. Empty groups are omitted.

### External guidance

Use `{"type":"url","href":"https://example.org/guide","newWindow":true}`. External pages are opened as ordinary browser links, never embedded without permission. Resource links preserve Ctrl/Command/Shift-click and middle-click behaviour. All labels are rendered as text, not raw HTML. Configuration is public presentation data: do not put secrets in it.

### Theming

Omit `theme` to inherit ResearchSpace's active colour and font tokens. The example configurations supply small project-specific overrides. Available overrides include:

```
--rs-project-accent
--rs-project-text
--rs-project-surface
--rs-project-subtle
--rs-project-border
--rs-project-footer-bg
--rs-project-footer-text
--rs-project-font
--rs-project-font-size
--rs-project-brand-font
--rs-project-brand-size
```

Alternatively define them in your project/theme SCSS. The selectors are isolated from `.navbar` and `.footer`, so legacy navigation styles do not leak into this component. Use appropriate contrast for your chosen colours and logos.

## Frame geometry and responsive behaviour

The application detects the explicit `.rs-project-shell-header` wrapper and stops cloning that header. It does not change how legacy headers are handled.

`Navigation.ts` exposes subscriptions to its existing frame-navigation flag. This reports a mounted dashboard, rather than guessing from the URL or login state. The feature retains the frame system's existing single-active-dashboard assumption; it does not introduce support for several independent top-level dashboards.

Header and footer heights are measured with `ResizeObserver`, including text wrapping, image loading and breakpoint changes. The actual available frame height is:

```
viewport height − rendered header height − rendered footer height
```

The opt-in root also supplies the resulting combined chrome height to the existing `--nav-height` consumers. Full-height Thinking Frames therefore retain space for the compact footer. On ordinary public pages, the page and expanded footer remain in document flow.

Below 960px the full link row moves into a labelled Menu disclosure. Branding and Help remain visible. Menus overlay the content rather than enlarging the layout; footer disclosures open upward. They are viewport-bounded and scroll when needed. Keyboard Escape and focus exit close disclosures, and Escape returns focus to the triggering button. Pointer-coarse layouts use larger controls. Dynamic viewport units are used where available, with `vh` fallback.

If you change the responsive breakpoint, edit the isolated media query in `_project-shell.scss`; the height measurements continue to work. Do not hard-code new offsets in the Thinking Frames template.

## Validation and limits

The package contains validation results for TypeScript against the repository's actual tsconfig, compiled SCSS, configuration/routing combinations, React lifecycle and disclosure behaviour, permission visibility, and the real `Navigation.ts` interception path. Patch application is checked in an isolated copy of the preceding revision.

HTTP/security responses, page bodies and the dashboard handler are simulated in the component tests. The tests verify that links use the existing frame interception and preserve mounted content; they do not prove live backend authorisation or end-to-end frame behaviour. This environment did not permit rendered-browser validation of local files. No full production build or live deployment was performed.

Before release, verify the chosen project configuration with anonymous and signed-in reader/contributor sessions, a workspace containing unsaved edits, narrow/zoomed layouts, and your actual Help/About templates and institutional logos. Confirm that Help adds/selects a frame while the original workspace remains mounted, and that the footer does not obscure the bottom of the frame canvas.
