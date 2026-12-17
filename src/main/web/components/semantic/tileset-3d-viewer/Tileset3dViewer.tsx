/**
 * ResearchSpace
 * Copyright (C) 2020, © Trustees of the British Museum
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
import * as React from 'react';
import { Component } from 'platform/api/components';

export interface Tileset3dViewerConfig {
  /** URL of one 3D Tiles tileset.json. Can also be set later (see `tileset3dviewer:show`). */
  tilesetUrl?: string;
  /** Metres to lift the tileset along the local vertical. The viewer has no terrain: leave it unset for
   *  tiles placed at their real height (a manifest's `height_offset` is meant for a terrain scene). */
  heightOffset?: number;
  /** CSS colour that replaces the models' own colours (flat-shaded, like `tileset-3d-source`). */
  modelColor?: string;
  /** XYZ imagery template with {z}/{x}/{y}; without it the globe is a plain colour. */
  imageryUrl?: string;
  /** Camera tilt in degrees from straight down. Default 55. */
  tilt?: number;
  /** Orbit the camera around the model, in degrees per second (e.g. 6). Stops on mouse, touch or
   *  wheel; starts again with the next tileset. Default 0: no orbit. */
  autoRotate?: number;
  className?: string;
  style?: React.CSSProperties;
}

interface State {
  status: 'loading' | 'ready' | 'empty' | 'error';
}

/**
 * Cesium-only viewer for a single 3D Tiles tileset: no OpenLayers map, no other buildings.
 * The camera frames the tileset, tilted.
 *
 * Pages can switch the tileset without re-rendering by dispatching a DOM event on the
 * component's root (`.tileset-3d-viewer`):
 *   el.dispatchEvent(new CustomEvent('tileset3dviewer:show', { detail: { url, heightOffset, modelColor } }))
 * An empty `url` clears the view. The orbit can be started, changed or stopped the same way:
 *   el.dispatchEvent(new CustomEvent('tileset3dviewer:rotate', { detail: { speed: 6 } }))  // 0 stops
 *
 * **Example**:
 * ```
 * <tileset-3d-viewer tileset-url="/proxy/xdtiler3d/tiles/ifc/LZV/buildings/LZV_BLDG_1/2023/tileset.json"
 *   height-offset="44" model-color="#c8c8c8" style="height: 300px"></tileset-3d-viewer>
 * ```
 */
export class Tileset3dViewer extends Component<Tileset3dViewerConfig, State> {
  private root = React.createRef<HTMLDivElement>();
  private Cesium: any;
  private widget: any;
  private tileset: any;
  private shader: any;
  private shaderColor: string;
  private generation = 0;
  private unmounted = false;
  private current = { url: '', heightOffset: 0, modelColor: '' };
  /** Camera around the shown model: lookAt target and heading/pitch/range; null without a model. */
  private orbit: { center: any; heading: number; pitch: number; range: number } = null;
  private speed = 0; // orbit, degrees per second; 0: still
  private lastTick = 0;

  constructor(props: Tileset3dViewerConfig, context: any) {
    super(props, context);
    this.state = { status: props.tilesetUrl ? 'loading' : 'empty' };
  }

  componentDidMount() {
    const root = this.root.current;
    root.addEventListener('tileset3dviewer:show', this.onShow);
    root.addEventListener('tileset3dviewer:rotate', this.onRotate);
    // Any hand on the camera stops the orbit.
    ['pointerdown', 'wheel', 'touchstart'].forEach((type) => root.addEventListener(type, this.stopOrbit, { passive: true }));
    this.init().catch((err) => {
      console.error('[tileset-3d-viewer] Cesium failed to start:', err);
      if (!this.unmounted) this.setState({ status: 'error' });
    });
  }

  componentDidUpdate(prev: Tileset3dViewerConfig) {
    const p = this.props;
    if (p.tilesetUrl !== prev.tilesetUrl || p.heightOffset !== prev.heightOffset || p.modelColor !== prev.modelColor) {
      this.show(p.tilesetUrl, p.heightOffset, p.modelColor);
    }
  }

  componentWillUnmount() {
    this.unmounted = true;
    const root = this.root.current;
    root.removeEventListener('tileset3dviewer:show', this.onShow);
    root.removeEventListener('tileset3dviewer:rotate', this.onRotate);
    ['pointerdown', 'wheel', 'touchstart'].forEach((type) => root.removeEventListener(type, this.stopOrbit));
    if (this.widget && !this.widget.isDestroyed()) this.widget.destroy();
  }

  render() {
    const { status } = this.state;
    const message =
      status === 'loading' ? 'Loading 3D…' : status === 'empty' ? 'No 3D model' : status === 'error' ? '3D model not available' : '';
    return (
      <div
        ref={this.root}
        className={'tileset-3d-viewer' + (this.props.className ? ' ' + this.props.className : '')}
        style={{ position: 'relative', width: '100%', height: '100%', minHeight: 150, ...this.props.style }}
      >
        {message ? (
          <div
            className="tileset-3d-viewer__message"
            style={{
              position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1, display: 'flex', alignItems: 'center',
              justifyContent: 'center', background: '#eef0f2', color: '#6b7280',
            }}
          >
            {message}
          </div>
        ) : null}
      </div>
    );
  }

  private onShow = (e: Event) => {
    const detail = (e as CustomEvent).detail || {};
    // Unset fields fall back to the component's own attributes.
    this.show(
      detail.url,
      detail.heightOffset === undefined ? this.props.heightOffset : detail.heightOffset,
      detail.modelColor === undefined ? this.props.modelColor : detail.modelColor
    );
  };

  private async init() {
    const Cesium: any = await import('cesium');
    if (this.unmounted) return;
    this.Cesium = Cesium;
    (window as any).CESIUM_BASE_URL = (window as any).CESIUM_BASE_URL || '/assets/no_auth/';
    if (Cesium.ExperimentalFeatures) Cesium.ExperimentalFeatures.enableModelExperimental = true; // CustomShader on b3dm
    const imageryProvider = this.props.imageryUrl
      ? new Cesium.UrlTemplateImageryProvider({ url: this.props.imageryUrl, maximumLevel: 19 })
      : false; // never the default Ion imagery: there is no Ion token in the browser
    this.widget = new Cesium.CesiumWidget(this.root.current, {
      imageryProvider,
      skyBox: false,
      skyAtmosphere: false,
      requestRenderMode: true,
      useBrowserRecommendedResolution: false, // full device pixels: sharp on HiDPI screens
      maximumRenderTimeChange: Infinity,
    });
    const scene = this.widget.scene;
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#e5e7eb');
    scene.globe.showGroundAtmosphere = false;
    scene.backgroundColor = Cesium.Color.fromCssColorString('#eef0f2');
    if (scene.msaaSupported) scene.msaaSamples = 4;
    (this.widget.creditContainer as HTMLElement).style.display = 'none';
    // Cesium's widgets.css is not loaded here: size the widget and its canvas to the root.
    const canvas = this.widget.canvas as HTMLElement; // its parent is Cesium's .cesium-widget div, not our root
    canvas.parentElement.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%';
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    scene.preUpdate.addEventListener(this.onTick);
    // The page may have sent a tileset before Cesium was ready.
    const c = this.current;
    this.show(c.url || this.props.tilesetUrl, c.url ? c.heightOffset : this.props.heightOffset, c.url ? c.modelColor : this.props.modelColor, true);
  }

  private async show(url: string, heightOffset?: number, modelColor?: string, force = false) {
    url = url || '';
    const next = { url, heightOffset: Number(heightOffset) || 0, modelColor: modelColor || '' };
    const c = this.current;
    if (!force && next.url === c.url && next.heightOffset === c.heightOffset && next.modelColor === c.modelColor) return;
    this.current = next;
    if (!this.widget) return; // init() picks this.current up
    const Cesium = this.Cesium, scene = this.widget.scene, generation = ++this.generation;
    if (this.tileset) {
      scene.primitives.remove(this.tileset); // also destroys it
      this.tileset = null;
    }
    this.orbit = null;
    if (!url) {
      this.setState({ status: 'empty' });
      scene.requestRender();
      return;
    }
    this.setState({ status: 'loading' });
    const tileset = new Cesium.Cesium3DTileset({ url, enableModelExperimental: true }); // 1.90: constructor, not fromUrl
    this.tileset = tileset;
    scene.primitives.add(tileset);
    try {
      await tileset.readyPromise;
    } catch (err) {
      if (generation !== this.generation || this.unmounted) return;
      console.error(`[tileset-3d-viewer] Failed to load ${url}:`, err);
      scene.primitives.remove(tileset);
      this.tileset = null;
      this.setState({ status: 'error' });
      return;
    }
    if (generation !== this.generation || this.unmounted) return;
    tileset.shadows = Cesium.ShadowMode.DISABLED;
    tileset.customShader = this.getShader(next.modelColor);
    if (next.heightOffset) {
      const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(tileset.boundingSphere.center, new Cesium.Cartesian3());
      tileset.modelMatrix = Cesium.Matrix4.fromTranslation(Cesium.Cartesian3.multiplyByScalar(up, next.heightOffset, up));
    }
    const sphere = tileset.boundingSphere;
    const tilt = this.props.tilt === undefined ? 55 : Number(this.props.tilt);
    this.orbit = {
      center: Cesium.Cartesian3.clone(sphere.center),
      heading: 0,
      pitch: Cesium.Math.toRadians(tilt - 90), // 0° tilt looks straight down
      range: Math.max(sphere.radius * 2.6, 30),
    };
    this.speed = Number(this.props.autoRotate) || 0;
    this.lastTick = 0;
    this.aim(); // lookAt keeps the camera on the model: the mouse also turns around it
    this.setState({ status: 'ready' });
  }

  private aim() {
    const o = this.orbit;
    this.widget.scene.camera.lookAt(o.center, new this.Cesium.HeadingPitchRange(o.heading, o.pitch, o.range));
    this.widget.scene.requestRender();
  }

  /** Each frame (scene.preUpdate runs even in request-render mode): turn the orbit by speed × elapsed time. */
  private onTick = () => {
    const now = performance.now(), dt = this.lastTick ? (now - this.lastTick) / 1000 : 0;
    this.lastTick = now;
    if (!this.speed || !this.orbit || document.hidden) return;
    const r = this.root.current.getBoundingClientRect(); // off-screen (e.g. parked by the page): don't spend frames
    if (r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) return;
    this.orbit.heading += this.Cesium.Math.toRadians(this.speed) * Math.min(dt, 0.1); // cap: no jump after a pause
    this.aim();
  };

  private stopOrbit = () => {
    this.speed = 0;
  };

  private onRotate = (e: Event) => {
    const detail = (e as CustomEvent).detail || {};
    this.speed = Number(detail.speed) || 0;
    if (this.speed && this.orbit && this.widget) {
      // Carry on from where the mouse left the camera.
      const camera = this.widget.scene.camera;
      this.orbit.heading = camera.heading;
      this.orbit.pitch = camera.pitch;
      this.orbit.range = this.Cesium.Cartesian3.distance(camera.positionWC, this.orbit.center);
    }
  };

  /** Flat shading from screen-space derivatives: IFC-converted tiles have no normals (as tileset-3d-source). */
  private getShader(modelColor: string) {
    const Cesium = this.Cesium;
    if (!Cesium.CustomShader || !Cesium.LightingModel) return undefined;
    if (this.shader && this.shaderColor === modelColor) return this.shader;
    const color = modelColor ? Cesium.Color.fromCssColorString(modelColor) : undefined;
    const base = color ? `material.diffuse = vec3(${color.red}, ${color.green}, ${color.blue});` : '';
    this.shaderColor = modelColor;
    this.shader = new Cesium.CustomShader({
      mode: Cesium.CustomShaderMode ? Cesium.CustomShaderMode.MODIFY_MATERIAL : undefined,
      lightingModel: Cesium.LightingModel.UNLIT,
      fragmentShaderText: `
        void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material)
        {
          vec3 dpdx = dFdx(fsInput.attributes.positionEC);
          vec3 dpdy = dFdy(fsInput.attributes.positionEC);
          vec3 n = normalize(cross(dpdx, dpdy));
          float ndotl = max(dot(n, czm_lightDirectionEC), 0.0);
          ${base}
          material.diffuse *= 0.15 + 0.85 * ndotl;
        }
      `,
    });
    return this.shader;
  }
}

export default Tileset3dViewer;
