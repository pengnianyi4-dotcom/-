import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  FACTIONS,
  CROSS_SEA_LINKS,
  POIS,
  JOURNEY_STAGES,
  LI_PER_UNIT
} from '../data/mapData.js?v=globe1';

/**
 * 2:1 等距球面贴图（4096 × 2048）与逻辑全景坐标系（11200 × 7200）的严格 1:4 双射常量：
 *   u = (x + 2592) / 16384    ∈ [0.1582, 0.8418]
 *   v = (y + 496)  / 8192     ∈ [0.0605, 0.9395]
 * 与 Three.js SphereGeometry 默认 UV 完全对齐（v=0 北极 +Y，u=0.5 中央主大陆 +X，u=0.25 乱星海 +Z，u=0.75 五龙/天沙 -Z）。
 */
const GLOBE_RADIUS = 10;
const LOGICAL_EQ_W = 16384;
const LOGICAL_EQ_H = 8192;
const LOGICAL_PAD_X = 2592;
const LOGICAL_PAD_Y = 496;

const GLOBE_TEXTURES = {
  color: './assets/human-realm-globe-2to1.jpg?v=globe2',
  bump: './assets/human-realm-globe-bump.jpg?v=globe2',
  rough: './assets/human-realm-globe-rough.jpg?v=globe2'
};

// 3D 球面精选宏观大域题名（简洁雅致，避免与 214 细部名牌重叠）
const GLOBE_MACRO_TITLES = [
  { text: '亂星海', sub: '一城三十六島 · 外星妖海', x: 1785, y: 1120, kind: 'sea' },
  { text: '陰冥之地', sub: '絕靈異空間 · 鬼霧連通', x: 1390, y: 4540, kind: 'yinming' },
  { text: '無邊海', sub: '神仙難飛 · 魔氣漩渦', x: 6780, y: 1120, kind: 'sea' },
  { text: '天南大陸', sub: '四大聯盟 · 越國故地', x: 6960, y: 2420, kind: 'mainland' },
  { text: '慕蘭·天瀾草原', sub: '千萬里浩瀚古戰場', x: 6960, y: 3420, kind: 'steppe' },
  { text: '大晉皇朝', sub: '三十六郡 · 一百零八州', x: 5490, y: 5200, kind: 'dajin' },
  { text: '天沙大陸', sub: '遠洋庚精產礦大界', x: 9640, y: 1220, kind: 'desert' },
  { text: '五龍海', sub: '霧海空間節點 · 飛升靈界', x: 9640, y: 4280, kind: 'sea' }
];

export function worldToSphere(x, y, radius = GLOBE_RADIUS, out = new THREE.Vector3()) {
  const u = (x + LOGICAL_PAD_X) / LOGICAL_EQ_W;
  const v = (y + LOGICAL_PAD_Y) / LOGICAL_EQ_H;
  const phi = u * Math.PI * 2;
  const theta = v * Math.PI;
  const sinT = Math.sin(theta);
  out.set(
    -radius * Math.cos(phi) * sinT,
    radius * Math.cos(theta),
    radius * Math.sin(phi) * sinT
  );
  return out;
}

export function regionZoomToGlobeDist(zoom2d) {
  if (!zoom2d || zoom2d <= 0.12) return 32.5;
  if (zoom2d <= 0.25) return 22.8;
  if (zoom2d <= 0.38) return 19.2;
  if (zoom2d <= 0.65) return 16.4;
  if (zoom2d <= 0.95) return 14.8;
  return 13.2;
}

function makeStarSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255, 252, 240, 1)');
  g.addColorStop(0.28, 'rgba(235, 248, 250, 0.72)');
  g.addColorStop(0.65, 'rgba(160, 215, 225, 0.18)');
  g.addColorStop(1, 'rgba(160, 215, 225, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGeodesicCurve(p0, p1, baseRadius, liftScale = 0.22, minLift = 0.45, maxLift = 3.5) {
  const chord = p0.distanceTo(p1);
  const mid = new THREE.Vector3().addVectors(p0, p1);
  if (mid.lengthSq() < 1e-4) {
    mid.set(0, 1, 0);
  } else {
    mid.normalize();
  }
  const lift = Math.min(maxLift, Math.max(minLift, minLift + chord * liftScale));
  const ctrl = mid.multiplyScalar(baseRadius + lift);
  return new THREE.QuadraticBezierCurve3(p0.clone(), ctrl, p1.clone());
}

function disposeGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  }
}

export class GlobeView {
  constructor(viewportEl, canvasEl, markersLayerEl, { onSelectPoi, onEmptyClick, onCameraChange }) {
    this.viewportEl = viewportEl;
    this.canvasEl = canvasEl;
    this.markersLayerEl = markersLayerEl;
    this.onSelectPoi = onSelectPoi;
    this.onEmptyClick = onEmptyClick;
    this.onCameraChange = onCameraChange;

    this.poiById = new Map(POIS.map((p) => [p.id, p]));
    this.markerEntries = [];
    this.macroEntries = [];

    // 交互与图层状态
    this.active = false;
    this.autoRotateEnabled = true;
    this.showMarkers = true;
    this.showAllLabels = false;
    this.showMacroLabels = true;
    this.showPortalLinks = true;
    this.showOrnaments = true;
    this.showJourney = false;
    this.activeFaction = 'all';
    this.selectedPoiId = null;
    this.highlightedPoiIds = null;
    this.activeStageId = null;

    // 飞行插值状态
    this.flyAnim = null;
    this.linkPulses = [];
    this.journeyComets = [];

    // 复用临时向量，避免每帧产生 GC
    this._vToCam = new THREE.Vector3();
    this._vProj = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this._lastHudDist = -1;

    this._initScene();
    this._buildStars();
    this._buildPlanet();
    this._buildAtmosphere();
    this._buildArmillary();
    this._buildSurfaceBeacons();
    this._buildCrossSeaArcs();
    this._buildHtmlMarkers();
    this._bindEvents();

    // 默认停泊于人界主大陆（天南/草原/大晋）正面，全景尽览五大界域流转
    this.resetView(false);

    // 供自动化校验与调试访问
    window.__globeDebug = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      controls: this.controls,
      globeView: this
    };
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const w = this.viewportEl.clientWidth || window.innerWidth;
    const h = this.viewportEl.clientHeight || window.innerHeight;
    this.viewW = w;
    this.viewH = h;

    this.camera = new THREE.PerspectiveCamera(42, w / Math.max(h, 1), 0.25, 260);
    this.camera.position.set(26.5, 4.8, 3.2);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvasEl,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    // 柔和明亮的青绿仙侠布光：兼顾球体立体明暗与全境地貌可读性
    const hemi = new THREE.HemisphereLight(0xf4fcfd, 0x4b6e78, 1.48);
    this.scene.add(hemi);

    const ambient = new THREE.AmbientLight(0xeef6f3, 0.72);
    this.scene.add(ambient);

    const keySun = new THREE.DirectionalLight(0xfff4de, 1.52);
    keySun.position.set(24, 18, 14);
    this.scene.add(keySun);

    const rimLight = new THREE.DirectionalLight(0x7fd8e4, 0.68);
    rimLight.position.set(-22, -10, -18);
    this.scene.add(rimLight);

    // 轨道控制器
    this.controls = new OrbitControls(this.camera, this.canvasEl);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = false;
    this.controls.minDistance = 12.1;
    this.controls.maxDistance = 48.0;
    this.controls.rotateSpeed = 0.62;
    this.controls.zoomSpeed = 0.92;
    this.controls.autoRotate = this.autoRotateEnabled;
    this.controls.autoRotateSpeed = 0.35;

    // 球体主分组（方便整体管理）
    this.globeRoot = new THREE.Group();
    this.scene.add(this.globeRoot);

    this.linksGroup = new THREE.Group();
    this.globeRoot.add(this.linksGroup);

    this.journeyGroup = new THREE.Group();
    this.journeyGroup.visible = false;
    this.globeRoot.add(this.journeyGroup);

    this.measureGroup = new THREE.Group();
    this.globeRoot.add(this.measureGroup);

    // Three.js r187 Timer（替代废弃的 Clock）
    this.timer = new THREE.Timer();
    this.timer.connect(document);
  }

  _buildStars() {
    const count = 2400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#fff4d6'),
      new THREE.Color('#e6faf8'),
      new THREE.Color('#b6e4f2'),
      new THREE.Color('#f7d894')
    ];

    let seed = 20261208;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const r = 68 + rand() * 92;
      const u = rand();
      const v = rand();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[Math.floor(rand() * palette.length)];
      const brightness = 0.55 + rand() * 0.45;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 1.05,
      map: makeStarSpriteTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    });

    this.starField = new THREE.Points(geo, mat);
    this.scene.add(this.starField);
  }

  _buildPlanet() {
    const loader = new THREE.TextureLoader();
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const colorTex = loader.load(GLOBE_TEXTURES.color);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.anisotropy = maxAniso;
    colorTex.wrapS = THREE.RepeatWrapping;
    colorTex.wrapT = THREE.ClampToEdgeWrapping;

    const bumpTex = loader.load(GLOBE_TEXTURES.bump);
    bumpTex.anisotropy = maxAniso;
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.ClampToEdgeWrapping;

    const roughTex = loader.load(GLOBE_TEXTURES.rough);
    roughTex.anisotropy = maxAniso;
    roughTex.wrapS = THREE.RepeatWrapping;
    roughTex.wrapT = THREE.ClampToEdgeWrapping;

    const sphereGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 128, 80);
    const sphereMat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: bumpTex,
      bumpScale: 0.16,
      roughnessMap: roughTex,
      roughness: 0.96,
      metalness: 0.04
    });

    this.planetMesh = new THREE.Mesh(sphereGeo, sphereMat);
    this.globeRoot.add(this.planetMesh);
  }

  _buildAtmosphere() {
    this.atmoGroup = new THREE.Group();
    this.globeRoot.add(this.atmoGroup);

    // 外层青玉鎏金灵气光晕（BackSide Fresnel）
    const outerGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.062, 96, 64);
    const outerMat = new THREE.ShaderMaterial({
      uniforms: {
        uInnerColor: { value: new THREE.Color('#6fe2dc') },
        uOuterColor: { value: new THREE.Color('#e6c982') }
      },
      vertexShader: `
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uInnerColor;
        uniform vec3 uOuterColor;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          float rim = clamp(0.68 - dot(-vNormalWorld, vViewDir), 0.0, 1.0);
          float glow = pow(rim, 3.0) * 0.82;
          vec3 col = mix(uInnerColor, uOuterColor, smoothstep(0.15, 0.85, rim));
          gl_FragColor = vec4(col, glow);
        }
      `,
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.atmoGroup.add(new THREE.Mesh(outerGeo, outerMat));

    // 表层极轻薄灵气柔边（FrontSide Rim）
    const innerGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.005, 96, 64);
    const innerMat = new THREE.ShaderMaterial({
      uniforms: {
        uRimColor: { value: new THREE.Color('#9ff0e8') }
      },
      vertexShader: `
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uRimColor;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(1.0 - max(dot(vNormalWorld, vViewDir), 0.0), 3.6);
          gl_FragColor = vec4(uRimColor, fresnel * 0.24);
        }
      `,
      side: THREE.FrontSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.atmoGroup.add(new THREE.Mesh(innerGeo, innerMat));
  }

  _buildArmillary() {
    this.armillaryGroup = new THREE.Group();
    this.globeRoot.add(this.armillaryGroup);

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9b366,
      metalness: 0.68,
      roughness: 0.34,
      transparent: true,
      opacity: 0.72
    });
    const brassSubMat = new THREE.MeshStandardMaterial({
      color: 0xc2994f,
      metalness: 0.62,
      roughness: 0.42,
      transparent: true,
      opacity: 0.46
    });

    // 赤道浑天主环
    const eqRing = new THREE.Mesh(new THREE.TorusGeometry(GLOBE_RADIUS * 1.135, 0.022, 12, 180), brassMat);
    eqRing.rotation.x = Math.PI / 2;
    this.armillaryGroup.add(eqRing);

    // 23.5° 黄道副环
    const eclipticRing = new THREE.Mesh(new THREE.TorusGeometry(GLOBE_RADIUS * 1.182, 0.015, 10, 180), brassSubMat);
    eclipticRing.rotation.x = Math.PI / 2 + THREE.MathUtils.degToRad(23.5);
    eclipticRing.rotation.y = THREE.MathUtils.degToRad(18);
    this.armillaryGroup.add(eclipticRing);

    // 24 节气金刻点（沿赤道环均匀排布）
    const tickGeo = new THREE.BoxGeometry(0.032, 0.032, 0.22);
    const tickInst = new THREE.InstancedMesh(tickGeo, brassMat, 24);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = GLOBE_RADIUS * 1.135;
      dummy.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
      dummy.rotation.set(0, -a + Math.PI / 2, 0);
      dummy.scale.setScalar(i % 6 === 0 ? 1.5 : 0.9);
      dummy.updateMatrix();
      tickInst.setMatrixAt(i, dummy.matrix);
    }
    tickInst.instanceMatrix.needsUpdate = true;
    this.armillaryGroup.add(tickInst);

    // 极细腻球面经纬丝网（强化球体空间感）
    const gridPoints = [];
    const rGrid = GLOBE_RADIUS * 1.003;
    // 纬线（每隔 30°）
    for (let lat = -60; lat <= 60; lat += 30) {
      const theta = THREE.MathUtils.degToRad(90 - lat);
      const segs = 96;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        gridPoints.push(
          -rGrid * Math.cos(a0) * Math.sin(theta),
          rGrid * Math.cos(theta),
          rGrid * Math.sin(a0) * Math.sin(theta),
          -rGrid * Math.cos(a1) * Math.sin(theta),
          rGrid * Math.cos(theta),
          rGrid * Math.sin(a1) * Math.sin(theta)
        );
      }
    }
    // 经线（每隔 30°）
    for (let lon = 0; lon < 360; lon += 30) {
      const phi = THREE.MathUtils.degToRad(lon);
      const segs = 48;
      for (let i = 2; i < segs - 2; i++) {
        const t0 = (i / segs) * Math.PI;
        const t1 = ((i + 1) / segs) * Math.PI;
        gridPoints.push(
          -rGrid * Math.cos(phi) * Math.sin(t0),
          rGrid * Math.cos(t0),
          rGrid * Math.sin(phi) * Math.sin(t0),
          -rGrid * Math.cos(phi) * Math.sin(t1),
          rGrid * Math.cos(t1),
          rGrid * Math.sin(phi) * Math.sin(t1)
        );
      }
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0xf4e3b8,
      transparent: true,
      opacity: 0.11,
      depthWrite: false
    });
    this.armillaryGroup.add(new THREE.LineSegments(gridGeo, gridMat));
  }

  _buildSurfaceBeacons() {
    // 为全部 214 处地标铺设细微鎏金星点，远景可见星罗棋布的宗门格局
    const geo = new THREE.CircleGeometry(0.058, 12);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide
    });
    const inst = new THREE.InstancedMesh(geo, mat, POIS.length);
    const dummy = new THREE.Object3D();
    const pos = new THREE.Vector3();
    const out = new THREE.Vector3();
    const color = new THREE.Color();

    POIS.forEach((poi, idx) => {
      worldToSphere(poi.x, poi.y, GLOBE_RADIUS + 0.028, pos);
      out.copy(pos).multiplyScalar(2);
      dummy.position.copy(pos);
      dummy.lookAt(out);
      const s = poi.tier === 1 ? 1.55 : poi.tier === 2 ? 1.05 : 0.72;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);

      const fac = FACTIONS[poi.faction] || FACTIONS.all;
      color.set(poi.tier === 1 ? '#ffe79e' : fac.color);
      inst.setColorAt(idx, color);
    });

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.beaconsMesh = inst;
    this.globeRoot.add(inst);
  }

  _buildCrossSeaArcs() {
    disposeGroup(this.linksGroup);
    this.linkPulses = [];

    const pulseGeo = new THREE.SphereGeometry(0.085, 10, 10);

    CROSS_SEA_LINKS.forEach((link, idx) => {
      const a = this.poiById.get(link.from);
      const b = this.poiById.get(link.to);
      if (!a || !b) return;

      const p0 = worldToSphere(a.x, a.y, GLOBE_RADIUS + 0.03);
      const p1 = worldToSphere(b.x, b.y, GLOBE_RADIUS + 0.03);
      const curve = buildGeodesicCurve(p0, p1, GLOBE_RADIUS, 0.23, 0.65, 3.6);

      // 主光弧
      const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.028, 7, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(link.color),
        transparent: true,
        opacity: 0.76
      });
      this.linksGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

      // 柔和外辉光
      const haloGeo = new THREE.TubeGeometry(curve, 48, 0.068, 6, false);
      const haloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(link.color),
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.linksGroup.add(new THREE.Mesh(haloGeo, haloMat));

      // 两颗沿光弧穿梭的灵光流梭
      for (let k = 0; k < 2; k++) {
        const pulseMat = new THREE.MeshBasicMaterial({
          color: 0xfff8e1,
          transparent: true,
          opacity: 0.95
        });
        const orb = new THREE.Mesh(pulseGeo, pulseMat);
        this.linksGroup.add(orb);
        this.linkPulses.push({
          curve,
          mesh: orb,
          phase: (idx * 0.17 + k * 0.5) % 1,
          speed: 0.14 + (idx % 3) * 0.025
        });
      }
    });
  }

  _buildHtmlMarkers() {
    this.markersLayerEl.innerHTML = '';
    this.markerEntries = [];
    this.macroEntries = [];

    // 1. 宏观大域球面题名
    for (const m of GLOBE_MACRO_TITLES) {
      const el = document.createElement('div');
      el.className = `globe-macro-label kind-${m.kind}`;
      el.innerHTML = `<span class="gm-main">${m.text}</span><span class="gm-sub">${m.sub}</span>`;
      this.markersLayerEl.appendChild(el);

      const pos = worldToSphere(m.x, m.y, GLOBE_RADIUS + 0.08);
      const normal = pos.clone().normalize();
      this.macroEntries.push({ data: m, el, pos, normal });
    }

    // 2. 全部 214 处可交互古风名牌
    for (const poi of POIS) {
      const fac = FACTIONS[poi.faction] || FACTIONS.all;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = `poi-node globe-poi style-${poi.style} tier-${poi.tier}`;
      node.dataset.id = poi.id;
      node.style.setProperty('--fac-color', poi.badgeBg || fac.color);
      node.style.setProperty('--badge-bg', poi.badgeBg || fac.badgeBg);
      node.style.setProperty('--badge-text', fac.badgeText);

      if (poi.style === 'country') {
        node.innerHTML = `
          <span class="country-dot"></span>
          <span class="country-name">${poi.name}</span>
        `;
      } else if (poi.style === 'portal') {
        node.innerHTML = `<span class="portal-badge">${poi.name}</span>`;
      } else {
        node.innerHTML = `
          <span class="plaque-badge">
            <span class="plaque-dot"></span>
            <span class="plaque-text">${poi.name}</span>
          </span>
        `;
      }

      node.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.onSelectPoi) this.onSelectPoi(poi);
      });

      this.markersLayerEl.appendChild(node);

      const pos = worldToSphere(poi.x, poi.y, GLOBE_RADIUS + 0.05);
      const normal = pos.clone().normalize();
      this.markerEntries.push({
        poi,
        node,
        pos,
        normal,
        lastX: NaN,
        lastY: NaN,
        lastScale: NaN
      });
    }
  }

  _bindEvents() {
    // 拖拽开始时取消飞行动画，避免和用户抢控制权
    this.controls.addEventListener('start', () => {
      this.flyAnim = null;
    });

    // 区分轻点空球面与拖拽旋转
    let downX = 0;
    let downY = 0;
    this.canvasEl.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });
    this.canvasEl.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved < 5 && this.onEmptyClick) {
        this.onEmptyClick();
      }
    });

    // WebGL 上下文恢复保护
    this.canvasEl.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.pause();
    });
    this.canvasEl.addEventListener('webglcontextrestored', () => {
      if (this.active) this.start();
    });

    // 响应容器尺寸变化
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.viewportEl);
    }
  }

  resize() {
    const w = this.viewportEl.clientWidth || window.innerWidth;
    const h = this.viewportEl.clientHeight || window.innerHeight;
    if (w < 2 || h < 2) return;
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  start() {
    this.active = true;
    this.resize();
    this.renderer.setAnimationLoop(() => this._tick());
  }

  pause() {
    this.active = false;
    this.renderer.setAnimationLoop(null);
  }

  setAutoRotate(enabled) {
    this.autoRotateEnabled = Boolean(enabled);
    if (!this.flyAnim) {
      this.controls.autoRotate = this.autoRotateEnabled;
    }
  }

  setLayerVisibility(layerName, visible) {
    if (layerName === 'markers') {
      this.showMarkers = visible;
      if (this.beaconsMesh) this.beaconsMesh.visible = visible;
    } else if (layerName === 'allLabels') {
      this.showAllLabels = visible;
    } else if (layerName === 'macroLabels') {
      this.showMacroLabels = visible;
    } else if (layerName === 'portalLinks') {
      this.showPortalLinks = visible;
      this.linksGroup.visible = visible;
    } else if (layerName === 'ornaments') {
      this.showOrnaments = visible;
      this.armillaryGroup.visible = visible;
      this.atmoGroup.visible = visible;
    } else if (layerName === 'journey') {
      this.showJourney = visible;
      this.journeyGroup.visible = visible;
    }
  }

  setFactionFilter(factionId) {
    this.activeFaction = factionId;
  }

  setSelectedPoi(poiId) {
    this.selectedPoiId = poiId;
  }

  setHighlightedPois(poiIdSet) {
    this.highlightedPoiIds = poiIdSet;
  }

  renderJourneyRoutes(activeStageId = null) {
    this.activeStageId = activeStageId;
    disposeGroup(this.journeyGroup);
    this.journeyComets = [];

    const cometGeo = new THREE.SphereGeometry(0.11, 12, 12);

    for (const stage of JOURNEY_STAGES) {
      const pts = stage.stops.map((id) => this.poiById.get(id)).filter(Boolean);
      if (pts.length < 2) continue;

      const isActive = !activeStageId || activeStageId === stage.id;
      const color = new THREE.Color(stage.color);
      const radius = isActive ? 0.052 : 0.022;
      const opacity = isActive ? 0.94 : 0.28;

      const stageCurves = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = worldToSphere(pts[i].x, pts[i].y, GLOBE_RADIUS + 0.05);
        const p1 = worldToSphere(pts[i + 1].x, pts[i + 1].y, GLOBE_RADIUS + 0.05);
        const curve = buildGeodesicCurve(p0, p1, GLOBE_RADIUS, 0.14, 0.14, 2.2);
        stageCurves.push(curve);

        const tubeGeo = new THREE.TubeGeometry(curve, 32, radius, 6, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity
        });
        this.journeyGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
      }

      if (isActive && stageCurves.length > 0) {
        const cometMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
        const comet = new THREE.Mesh(cometGeo, cometMat);
        this.journeyGroup.add(comet);
        this.journeyComets.push({ curves: stageCurves, mesh: comet, t: 0 });
      }
    }
  }

  renderMeasureLine(poiA, poiB) {
    disposeGroup(this.measureGroup);
    if (!poiA) return;

    const ringGeo = new THREE.RingGeometry(0.12, 0.22, 24);
    const makePin = (poi, hex) => {
      const pos = worldToSphere(poi.x, poi.y, GLOBE_RADIUS + 0.06);
      const mesh = new THREE.Mesh(
        ringGeo.clone(),
        new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide })
      );
      mesh.position.copy(pos);
      mesh.lookAt(pos.clone().multiplyScalar(2));
      this.measureGroup.add(mesh);
      return pos;
    };

    const p0 = makePin(poiA, 0xf59e0b);
    if (!poiB) return;
    const p1 = makePin(poiB, 0xef4444);

    const curve = buildGeodesicCurve(p0, p1, GLOBE_RADIUS, 0.18, 0.35, 2.8);
    const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.048, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.94 });
    this.measureGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }

  flyToWorld(worldX, worldY, targetDist = 17.0, durationMs = 760) {
    const targetDir = worldToSphere(worldX, worldY, 1).normalize();
    const clampedDist = Math.max(this.controls.minDistance, Math.min(this.controls.maxDistance, targetDist));

    if (durationMs <= 0) {
      this.flyAnim = null;
      this.camera.position.copy(targetDir).multiplyScalar(clampedDist);
      this.controls.target.set(0, 0, 0);
      this.controls.update();
      return;
    }

    const startDir = this.camera.position.clone().normalize();
    const startDist = this.camera.position.length();

    this.flyAnim = {
      startDir,
      targetDir,
      startDist,
      targetDist: clampedDist,
      elapsed: 0,
      duration: durationMs / 1000
    };
    this.controls.autoRotate = false;
  }

  zoomByStep(factor) {
    // factor > 1 means zoom IN (smaller camera distance)
    const curDist = this.camera.position.length();
    const targetDist = Math.max(
      this.controls.minDistance,
      Math.min(this.controls.maxDistance, curDist / factor)
    );
    const dir = this.camera.position.clone().normalize();
    this.flyAnim = {
      startDir: dir,
      targetDir: dir.clone(),
      startDist: curDist,
      targetDist,
      elapsed: 0,
      duration: 0.26
    };
  }

  resetView(animate = true) {
    // 完整纳入整颗星球与浑天金环，正面呈现人界主大陆（天南 · 草原 · 大晋），两侧跨海光弧清晰环绕
    this.flyToWorld(5600, 3960, 32.5, animate ? 720 : 0);
  }

  getScaleInfo() {
    const dist = this.camera.position.length();
    // 估算屏幕中心 80px 对应的万里尺度
    const visHeightWorld = 2 * Math.max(dist - GLOBE_RADIUS, 1.5) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const unitsPerPx = visHeightWorld / Math.max(this.viewH, 1);
    const arcFrac = (unitsPerPx * 80) / (2 * Math.PI * GLOBE_RADIUS);
    const logicalUnits = arcFrac * LOGICAL_EQ_W;
    const rawLi = logicalUnits * LI_PER_UNIT;

    const text =
      rawLi >= 10000
        ? `约 ${(rawLi / 10000).toFixed(1)} 万里`
        : `约 ${Math.max(200, Math.round(rawLi / 100) * 100)} 里`;

    let levelText = '3D 星舆 · 域览';
    if (dist > 26.0) levelText = '3D 星舆 · 全景';
    else if (dist <= 17.5) levelText = '3D 星舆 · 详图';
    return { text, levelText, dist };
  }

  _updateFlight(dt) {
    if (!this.flyAnim) return;
    const f = this.flyAnim;
    f.elapsed += dt;
    const rawT = Math.min(1, f.elapsed / Math.max(f.duration, 0.001));
    // 三次平滑缓动
    const t = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

    // 球面大圆插值（避免穿过球体内部）
    const angle = f.startDir.angleTo(f.targetDir);
    let dir;
    if (angle < 1e-4) {
      dir = f.targetDir.clone();
    } else if (angle > Math.PI - 0.02) {
      // 近乎对跖点时绕赤道微偏转
      const axis = new THREE.Vector3(0, 1, 0);
      dir = f.startDir.clone().applyAxisAngle(axis, angle * t).normalize();
    } else {
      const sinA = Math.sin(angle);
      const w0 = Math.sin((1 - t) * angle) / sinA;
      const w1 = Math.sin(t * angle) / sinA;
      dir = new THREE.Vector3()
        .addScaledVector(f.startDir, w0)
        .addScaledVector(f.targetDir, w1)
        .normalize();
    }

    const dist = THREE.MathUtils.lerp(f.startDist, f.targetDist, t);
    this.camera.position.copy(dir).multiplyScalar(dist);
    this.controls.target.set(0, 0, 0);

    if (rawT >= 1) {
      this.flyAnim = null;
      this.controls.autoRotate = this.autoRotateEnabled;
    }
  }

  _updateAnimations(dt) {
    // 星空极缓流转
    if (this.starField) {
      this.starField.rotation.y += dt * 0.006;
    }

    // 跨海古传送阵灵光流梭
    if (this.showPortalLinks) {
      for (const p of this.linkPulses) {
        p.phase = (p.phase + dt * p.speed) % 1;
        p.curve.getPointAt(p.phase, p.mesh.position);
      }
    }

    // 韩立足迹灵光游标
    if (this.showJourney && this.journeyComets.length) {
      for (const c of this.journeyComets) {
        const total = c.curves.length;
        c.t = (c.t + dt * 0.36) % total;
        const segIdx = Math.min(total - 1, Math.floor(c.t));
        const localT = c.t - segIdx;
        c.curves[segIdx].getPointAt(localT, c.mesh.position);
      }
    }
  }

  _projectHtmlOverlays() {
    const camPos = this.camera.position;
    const camDist = camPos.length();
    this._camDir.copy(camPos).divideScalar(camDist);

    // 精确几何地平线判据：dot(N, camDir) > R / camDist 才在可见半球！
    const horizonDot = GLOBE_RADIUS / camDist;
    const minVisibleDot = horizonDot + 0.035;
    const fullVisibleDot = horizonDot + 0.175;
    const halfW = this.viewW * 0.5;
    const halfH = this.viewH * 0.5;

    // 1. 宏观大域球面书法题名
    const macroBaseOpacity = camDist < 15.2 ? 0.34 : camDist < 19.0 ? 0.68 : 0.96;
    for (const m of this.macroEntries) {
      if (!this.showMacroLabels) {
        m.el.style.display = 'none';
        continue;
      }
      const dot = m.normal.dot(this._camDir);
      if (dot <= minVisibleDot + 0.04) {
        m.el.style.display = 'none';
        continue;
      }
      this._vProj.copy(m.pos).project(this.camera);
      if (this._vProj.z > 1) {
        m.el.style.display = 'none';
        continue;
      }
      const sx = (this._vProj.x + 1) * halfW;
      const sy = (-this._vProj.y + 1) * halfH;
      if (sx < -120 || sx > this.viewW + 120 || sy < -60 || sy > this.viewH + 60) {
        m.el.style.display = 'none';
        continue;
      }
      const fade = THREE.MathUtils.clamp((dot - (minVisibleDot + 0.04)) / 0.18, 0, 1);
      m.el.style.display = 'flex';
      m.el.style.opacity = (fade * macroBaseOpacity).toFixed(2);
      m.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }

    // 2. 全部 214 处古风地标标牌（精确地平线遮挡 + 距离 LOD + 远景屏幕防重叠避让）
    const baseScale = THREE.MathUtils.clamp(24.5 / camDist, 0.72, 1.0);
    const enableDeclutter =
      !this.showAllLabels &&
      this.activeFaction === 'all' &&
      !this.highlightedPoiIds &&
      camDist > 18.5;

    const candidates = [];

    for (const entry of this.markerEntries) {
      const { poi, node, pos, normal } = entry;
      if (!this.showMarkers) {
        node.style.display = 'none';
        continue;
      }

      const isSelected = poi.id === this.selectedPoiId;
      const matchesFaction = this.activeFaction === 'all' || poi.faction === this.activeFaction;
      const isHighlighted = !this.highlightedPoiIds || this.highlightedPoiIds.has(poi.id);

      let visibleByLod = true;
      if (!this.showAllLabels && !isSelected && this.activeFaction === 'all' && !this.highlightedPoiIds) {
        if (poi.tier === 3 && camDist > 17.8) visibleByLod = false;
        if (poi.tier === 2 && camDist > 25.0) visibleByLod = false;
      }

      if (!matchesFaction || !visibleByLod) {
        node.style.display = 'none';
        continue;
      }

      const dot = normal.dot(this._camDir);
      if (dot <= minVisibleDot) {
        node.style.display = 'none';
        continue;
      }

      this._vProj.copy(pos).project(this.camera);
      if (this._vProj.z > 1) {
        node.style.display = 'none';
        continue;
      }

      const sx = (this._vProj.x + 1) * halfW;
      const sy = (-this._vProj.y + 1) * halfH;
      if (sx < -100 || sx > this.viewW + 100 || sy < -40 || sy > this.viewH + 40) {
        node.style.display = 'none';
        continue;
      }

      // 排序优先级：选中项 > 高亮项 > tier 1 > 更靠近球心正面
      const prio =
        (isSelected ? 1000 : 0) +
        (this.highlightedPoiIds && isHighlighted ? 400 : 0) +
        (4 - poi.tier) * 60 +
        dot * 30;

      candidates.push({ entry, sx, sy, dot, isSelected, isHighlighted, prio });
    }

    if (enableDeclutter && candidates.length > 1) {
      candidates.sort((a, b) => b.prio - a.prio);
    }

    const placedBoxes = [];
    const padX = camDist > 26 ? 104 : 84;
    const padY = camDist > 26 ? 24 : 21;

    for (const c of candidates) {
      const { entry, sx, sy, dot, isSelected, isHighlighted } = c;
      const { node } = entry;

      if (enableDeclutter && !isSelected) {
        let overlaps = false;
        for (let i = 0; i < placedBoxes.length; i += 2) {
          if (Math.abs(sx - placedBoxes[i]) < padX && Math.abs(sy - placedBoxes[i + 1]) < padY) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) {
          node.style.display = 'none';
          continue;
        }
        placedBoxes.push(sx, sy);
      }

      const edgeFade = THREE.MathUtils.clamp((dot - minVisibleDot) / (fullVisibleDot - minVisibleDot), 0, 1);
      const dimMul = this.highlightedPoiIds && !isHighlighted ? 0.2 : 1;

      node.style.display = 'inline-flex';
      node.style.opacity = (edgeFade * dimMul).toFixed(2);
      node.style.zIndex = isSelected ? '26' : String(5 + Math.round(dot * 12));
      node.classList.toggle('selected', isSelected);
      node.classList.toggle('dimmed', Boolean(this.highlightedPoiIds && !isHighlighted));

      // 静止/微动防抖：坐标变动 >= 0.2px 才写 transform，确保点击任意地标牌百分百响应
      if (
        Number.isNaN(entry.lastX) ||
        Math.abs(sx - entry.lastX) >= 0.2 ||
        Math.abs(sy - entry.lastY) >= 0.2 ||
        Math.abs(baseScale - entry.lastScale) >= 0.004
      ) {
        entry.lastX = sx;
        entry.lastY = sy;
        entry.lastScale = baseScale;
        node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${baseScale.toFixed(3)})`;
      }
    }
  }

  _tick() {
    this.timer.update();
    const dt = Math.min(Math.max(this.timer.getDelta(), 0), 0.1);

    this._updateFlight(dt);
    this.controls.update();
    this._updateAnimations(dt);

    this.renderer.render(this.scene, this.camera);
    this._projectHtmlOverlays();

    const dist = this.camera.position.length();
    if (this.onCameraChange && Math.abs(dist - this._lastHudDist) > 0.08) {
      this._lastHudDist = dist;
      this.onCameraChange(this.getScaleInfo());
    }
  }
}
