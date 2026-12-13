# IIIF viewer: architectural changes (branch `iiif-viewer-events`)

This note explains what moved between the layers of the IIIF image annotation code, and why. The changes come from a review of the semantic annotation work on this branch. That review found two problems in the viewer, and data loss when saving.

- **Viewer:** hidden regions came back when you switched tools. The semantic mode shown was not always the one used to save.
- **Saving:** editing a region erased the entities it represents.

## The layers

| Layer | File | Owns |
|---|---|---|
| Mirador (vendored viewer) | `src/main/web/lib/mirador/mirador.js` | windows, toolbar, drawing, shapes, the annotation popup |
| Viewer component | `src/main/web/components/iiif/ImageRegionEditor.ts` | page state, platform events, Mirador's configuration, the proxy between Mirador and the store |
| Data layer | `src/main/web/data/iiif/LDPImageRegionService.ts` | what an annotation means and how it is saved |
| Field definitions | `src/main/web/data/iiif/ImageRegionSchema.ts` | the triples each field writes |

In short:
- Mirador owns what is on screen.
- The component owns the page and the wiring.
- The data layer owns meaning and persistence.
- The schema turns that into triples.

## 1. The semantic mode moved from the component to the data layer

### Before

When an annotation was created, the component's proxy set loose properties on it:
- `representsResourcesOfType`, `representsResourcesOfP2Type` and `semanticMode`;
- `annotationDataContext`, which was the component's props object, shared by every annotation and changed in place.

The data layer then guessed from those properties which field to fill:
- it compared them with each field's `range` list;
- it decided what a measurement measures by looking for "Full" or "Sample" inside the mode id.

### Why that broke

Only *create* goes through that code.
- Mirador passes the proxy a copy of the annotation and keeps the original, which never gets the mode.
- On *update* (moving or relabelling a region), Mirador sends that original, so the mode is gone.
- A region is saved as one LDP container that is replaced as a whole on every save. So the update rewrote the region without its sampling site, sample, measurement or feature.

The component cannot fix this, because an update reaches the data layer without passing through it with that information. The mode has to travel with the region, and the data layer is the only layer that sees every save.

### Now

**The component's proxy only records what was chosen.**
- It sets `annotation.semanticAnnotation = { mode, context }`.
- Both are copies; the proxy no longer changes the props object.
- It decides nothing about what gets created.

**The data layer owns the meaning:**
- **Types:** `SemanticAnnotationMode` moved here from the component, which re-exports it. `SemanticAnnotation` is new.
- **`semanticAnnotationKind`:** the mode's class decides what is created (physical feature, visual item, sampling site or measurement).
- **`measuredByMode`:** what a measurement measures. A new `measures` setting on the mode decides it; without one, the id ending in `Full` or `Sample` does, as existing configurations expect.
- **`mintSemanticEntities`, `entityLabels`, `entityCreationField`, `semanticFieldValue`:** the IRIs and labels of the resources a region creates, which creation field gets which parameters, and how they are encoded.
- **`annotationPlainText`:** labels without the HTML of the annotation body.

**What a region represents is a resource of its own.** A sample, a measurement or a feature is a real thing; the region is one picture of it.
- **Independent IRIs:** a new region mints each resource's IRI once, with the subject template of the resource's form in the apps (`/sampling_site/{{UUID}}`, `/sample_taking/{{UUID}}`, `/sample/{{UUID}}`, `/place/{{UUID}}`, `/physical_feature/{{UUID}}`, `/measurement_site/{{UUID}}`, `/visual_item/{{UUID}}`, `/digital_measurement/{{UUID}}`). Several sampling sites or measurements per object or examination come from several regions, each with its own resources.
- **Saved as the forms save them:** the resources are created once, with SPARQL persistence into `…/resource/g/data` (`ImageRegionCreate*` fields, `entityCreationModel`), as the entity forms of heritage-science and riches do. From then on they are edited in their forms.
- **The region only points at them:** the region's LDP container holds the region, its stored context and its links to what it represents (`ImageRegionRepresents`: `P138_represents` / `PX_main_represents` and the inverses).
  - Editing the region replaces only these.
  - Deleting the region removes the region and its links; the resources stay.

**The mode is stored with the region:**
- Each region saves its `{ mode, context, entities }` as JSON (`ImageRegionSemanticContext`, predicate `rs:PX_semantic_annotation_context`), `entities` being the IRIs of the resources created for it.
- On update, `modelForUpdate` reads it back from the store and links the same resources again.

**Relabelling a region renames its resources** (a requirement for now; it may be revisited).
- When the region's label changes, `renameSemanticEntities` sets the primary appellation of each resource that still exists to the label derived from the new one ("XRF Measurement: …", "… Sampling Site", …), in whichever graph it is.
- The user is told which resources were renamed (`notifyRenamed` in `AnnotationEndpoint.ts`).
- A label given to a resource in its form is overwritten by a later relabelling of the region.

**Regions saved before this change** have no stored mode.
- When one of them is updated, a field (`ImageRegionPreservedEntities`) copies the entities its container already holds into the new version of the container.
- The server evaluates all the CONSTRUCTs before replacing the container, so the copy reads the old content.

**The sampled object is found once, at creation:**
- `withSampledObject` runs two small queries (20–90 ms):
  - the object of the activity that the annotated image shows;
  - otherwise, the activity's only object.
- It records the result in the context, so later edits keep the same object.
- Before, this was a lookup inside the save query. It fanned the sampling site out to every object of the activity (instruments included), and with a fallback it cost seconds per save on large projects.

**Errors reach Mirador.** A failure while converting an annotation, on create or update, now returns an error to Mirador's `onError`. Before, the region stayed on screen without being saved, or the save never finished.

## 2. The field definitions: the region's fields, and the creation fields

- **Region fields** (`ImageRegionFields`, LDP container of the region): the region's own fields, `ImageRegionSemanticContext`, `ImageRegionPreservedEntities` (older regions) and `ImageRegionRepresents`.
- **Creation fields** (`ImageRegionEntityFields`, SPARQL into the data graph, used once):
  - `ImageRegionCreatePhysicalFeature`
  - `ImageRegionCreateVisualItem`
  - `ImageRegionCreateSamplingSite`
  - `ImageRegionCreateDigitalMeasurement`

  The data layer picks the field explicitly from the mode. The old fields matched themselves against `range` lists.
- **No IRIs minted in SPARQL.** The creation patterns take the resources' IRIs and labels as parameters. The old patterns minted them with `STRUUID()` on every save; since the region's container is replaced on every save, each edit of a region created new resources and left links to the old ones dangling.
- **Parameters are read with plain BINDs** (`parameter()` in the schema). The old patterns bound values inside `OPTIONAL` blocks, which works only under Blazegraph's top-down evaluation.
- **Parameter values are percent-encoded** for the characters an IRI cannot hold, plus `&` and `%`. They are decoded in SPARQL with nested `REPLACE`s. Labels with `/`, `&`, quotes or accents come through intact.

## 3. The mode the user sees belongs to Mirador's toolbar

### Before

Two places tracked the mode:
- the toolbar kept one per window;
- the component kept its own copy per image, which reset to the first mode on every new image.

When they disagreed, an annotation was saved with a different mode than the one shown.

### Now

The toolbar is the only place:
- Each Mirador window has its own annotation endpoint, and the endpoint tags a new annotation with its window id (`miradorWindowId`).
- The component reads that window's toolbar for the mode (`getSemanticModeForCanvas`).
- The component keeps only the last mode chosen. New windows and a viewer rendered again start from it (`initialAnnotationModeId`, written into Mirador's live configuration).
- The mode selector is no longer a `.hud-dropdown`, which the annotation state machine disabled in pointer mode. A mode can now be chosen before a drawing tool.

## 4. Hidden regions: the component decides, Mirador re-applies

- The component owns which regions are hidden: one set of region IRIs (`hiddenRegionIris`). It uses region IRIs because the platform events and the list's eye icons are about regions: ShowRegion, HideRegion, ToggleRegion and ToggleRegions.
- Mirador rebuilds every shape whenever the tool changes, an annotation is saved or the list is reloaded.
- Instead of following each of those paths, Mirador asks the component after every render (`isAnnotationHidden`, called from the patched `OsdRegionDrawTool.render`) and hides those shapes again.

## 5. The annotation popup is placed by Mirador

- Mirador opened the popup from its own hover event, not from a mouse event. qTip then placed it at a mouse position it had recorded itself, which was stale over the image.
- The popup is now placed by `AnnotationTooltip.placeViewer`, from the box of the smallest annotation under the pointer. It tries, in order:
  1. above the annotation, aligned with its right edge;
  2. above, aligned with its left edge;
  3. below, on the right;
  4. below, on the left.

  It uses the first position where the popup fits in the viewer.
- For an annotation spanning over 40% of the viewer's width or height (for example the whole image):
  - the popup opens only once the pointer has rested on it for about 0.45 s, so crossing it on the way to a smaller annotation does not cover that one;
  - it uses the same four placements around a small box at the pointer, so it is never under the pointer. Mirador stops updating the popup while the pointer is near it.
- The popup hides at once when the view starts moving. Otherwise it waits 400 ms, and stays while the pointer is on it, so that the pointer can cross the gap (or the empty corner of an ellipse's box) to its links and buttons.
- If the pointer leaves a small annotation for an enclosing one, the popup waits 500 ms before switching, and keeps its content if the pointer reaches it.
- It moves again only when the pointer goes over 150px away from it.
- **Edit and delete buttons** are back in the default popup template (`Mirador.ts`) and in `ImageAnnotation.html`. Mirador binds them: edit opens its editor with the label, delete asks for confirmation.
- **Edited labels:**
  - an open popup compares a signature of the annotations' texts, so it shows an edited label;
  - the editor writes the new label to every text body;
  - the region query builds one body per region. Before, a region with several shapes was loaded with one copy of its text per shape, and only the first copy was edited.

## 6. Smaller ownership fixes

- **Listeners belong to one Mirador instance.** The component's platform event listeners are registered under a cancellation tied to the current instance (`eventsCancellation`), so rendering Mirador again replaces them instead of registering them twice. When the old instance is removed, it is forgotten (`miradorInstance = undefined`).
- **The whole list is no longer rebuilt after each change.** Creating, updating or removing a region no longer sends `IIIFViewer.ManifestUpdated`, which rebuilt the whole annotation list and reset its tabs, scroll and selection. The list's per-resource refresh handles those events, which now carry the regions and their visibility. The bulk "Toggle Annotations" still sends `ManifestUpdated`, because the app templates draw their eye icons from it.
- **Region framing has its own module.** `RegionFraming.ts` is shared by the thumbnail and zoom-to-region, and can be tested on its own. A region gets a margin of its own size, and at least a tenth of the image's shorter side. The result is in whole pixels and clamped to the image.
- **Thumbnails** draw the region outline 2 screen pixels wide, whatever the scale (`vector-effect: non-scaling-stroke`).
- **The selector's styles** moved from an injected `<style>` into `mirador.scss`. They are scoped like the platform's Mirador dropdowns, so Mirador's fixed 160px dropdown width no longer applies to them.

## Knowledge map: image regions saved without their shape

This was found while testing Image Graph Authoring. It is not caused by this branch: master and `hsds_dev` have the same template, unchanged since #387 (March 2025).

**What happens:**
- A region drawn in Image Graph Authoring reaches the knowledge map with its bounding box, SVG value and viewport.
- "Save data" then wrote only the region's type, label and `L49_is_primary_area_of`.

**Cause:** the map's entity metadata for `EX_Digital_Image_Region` (`ontodia-entity-metadata.html`) lists `fields='[]'` and relies on `enable-ontodia-context-fields`. That option adds only IRI-valued (`xsd:anyURI`) fields, so the string-valued coordinate fields were dropped on save.

**Fix:** list the three coordinate fields for `EX_Digital_Image_Region`:
- `image_annotation/boundingBox`
- `image_annotation/value`
- `image_annotation/viewport`

**Still open:**
- Regions already saved this way have no shape. They need to be drawn again, or have the missing triples added.
- "Failed to validate element: Observable ended without producing a value" is logged on every save. It does not stop the save.

## Checks

- **Karma:** 218 tests, including `src/test/web/data/iiif/ImageRegionSemantics.test.ts`:
  - encoding round trip;
  - every pattern parses; the creation patterns use neither the region IRI nor `STRUUID()`; the CONSTRUCTs of the region fields have the region bound;
  - kind and measurement rules; plain-text labels;
  - IRIs minted with the forms' templates, a new set per region; labels derived for creating and renaming;
  - the region model holds only the context and the links; the creation model holds the IRIs, labels and context;
  - the stored round trip (mode, context, resources) and the update path, with and without a stored mode;
  - region framing.
- **Blazegraph, read-only:** each creation pattern was run as a CONSTRUCT (none of its triples mention the region); the rename lookup on an existing measurement; the older-region copy on a real older region; the sampled-object lookup on a project with 10,069 objects.
- **Not run in the browser:** creating a semantic region. The default app configures no semantic modes; this needs one of the apps (heritage-science, riches, circulating-artifacts).
- **Browser:**
  - hidden regions survive tool switches;
  - the mode selector works in pointer mode;
  - zooming hides the popup;
  - popup placement on a small region, a region at the top-right edge and a whole-image annotation;
  - Image Graph Authoring's save request (blocked in the page, so nothing was written).

## Follow-ups

- **A region representing an existing resource**, for example a new region for a sample whose region was deleted: a semantic mode or an action that links a region to a resource chosen by the user.
- **Regions saved before this change** keep their resources inside their own container (the preserved copy), are not renamed, and are deleted with them. A one-off migration could move those resources into the data graph and record their IRIs.
- The heritage-science vocabulary does not define the `sampling_place` and `measurement_mft` terms the patterns use.
- Passing the context as query bindings, instead of inside the field value's IRI, would remove the encoding altogether.
