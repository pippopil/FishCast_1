import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Layers, Maximize2, Minus, Plus, RotateCcw } from 'lucide-react';
import type { BathymetryIntelligence, BathymetryPoint, WaterBody } from '../lib/types';
import {
  buildDepthSlicePresets,
  buildThermocline3dGrid,
  depthToWorldY,
  formatDepthRu,
  interpolateLayerAtDepth,
  temperatureToHex,
  temperatureToRgb,
  type Thermocline3dGrid,
} from '../lib/thermocline3d';

export type ThermoclineCameraPreset = 'iso' | 'side' | 'top';

export interface ThermoclineSeasonBadge {
  label: string;
  phaseShort: string;
  tempText: string;
  hex: string;
}

interface Thermocline3DViewerProps {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  intel: BathymetryIntelligence;
  selectedDepthM: number | null; // null = show full water column
  onSelectDepthM: (depthM: number | null) => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
  heightClassName?: string;
  tempScaleOverride?: { minTempC: number; maxTempC: number } | null;
  seasonBadge?: ThermoclineSeasonBadge | null;
}

interface ThemeVisuals {
  bgHex: number;
  fogHex: number;
  strutHex: number;
  gridHex: number;
  labelColor: string;
  subLabelColor: string;
}

function readThemeVisuals(): ThemeVisuals {
  if (typeof document === 'undefined') {
    return {
      bgHex: 0xf1f5f9,
      fogHex: 0xf1f5f9,
      strutHex: 0x334155,
      gridHex: 0x94a3b8,
      labelColor: '#0f172a',
      subLabelColor: '#475569',
    };
  }
  const root = document.documentElement;
  const isDark = root.classList.contains('dark');
  const isGlare = root.classList.contains('glare');
  if (isDark) {
    return {
      bgHex: 0x0b1220,
      fogHex: 0x0b1220,
      strutHex: 0x64748b,
      gridHex: 0x334155,
      labelColor: '#f1f5f9',
      subLabelColor: '#94a3b8',
    };
  }
  if (isGlare) {
    return {
      bgHex: 0xffffff,
      fogHex: 0xffffff,
      strutHex: 0x0f172a,
      gridHex: 0x64748b,
      labelColor: '#020617',
      subLabelColor: '#1e293b',
    };
  }
  return {
    bgHex: 0xf1f5f9,
    fogHex: 0xf1f5f9,
    strutHex: 0x334155,
    gridHex: 0x94a3b8,
    labelColor: '#0f172a',
    subLabelColor: '#475569',
  };
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getCameraPose(
  preset: ThermoclineCameraPreset,
  aspect = 1.4
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  // Expand distance smoothly when container is narrower (e.g. 360px side card) so labels never clip
  const narrowFactor = Math.max(1, Math.min(1.62, 1.38 / Math.max(0.75, aspect)));
  if (preset === 'side') {
    return {
      pos: new THREE.Vector3(-0.75, 0.65, 16.8 * narrowFactor),
      target: new THREE.Vector3(-0.75, -0.15, 0),
    };
  }
  if (preset === 'top') {
    return {
      pos: new THREE.Vector3(-0.15, 15.6 * narrowFactor, 2.2),
      target: new THREE.Vector3(-0.15, -0.2, 0),
    };
  }
  return {
    pos: new THREE.Vector3(10.6 * narrowFactor, 6.2 * narrowFactor, 11.4 * narrowFactor),
    target: new THREE.Vector3(-0.4, -0.2, 0),
  };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.49);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
    grad.addColorStop(0.6, 'rgba(15, 23, 42, 0.14)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSedimentBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const wave = Math.sin(x * 0.12 + y * 0.05) * 14 + Math.cos(y * 0.18) * 10;
        const grain = (rand() - 0.5) * 34;
        const v = Math.max(0, Math.min(255, Math.round(128 + wave + grain)));
        const i = (y * size + x) * 4;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createSliceGridTexture(strokeHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = strokeHex;
    ctx.globalAlpha = 0.24;
    ctx.fillRect(0, 0, size, size);

    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    const step = size / 8;
    for (let i = 1; i < 8; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(size, i * step);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 5;
    ctx.strokeRect(2.5, 2.5, size - 5, size - 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCompassFloorTexture(labelColor: string, gridColor: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = gridColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.5;
    const step = size / 8;
    for (let i = 0; i <= 8; i += 1) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 24);
      ctx.lineTo(p, size - 24);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(24, p);
      ctx.lineTo(size - 24, p);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.85;
    ctx.fillStyle = labelColor;
    ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('С', size / 2, 18);
    ctx.fillText('Ю', size / 2, size - 18);
    ctx.fillText('З', 18, size / 2);
    ctx.fillText('В', size - 18, size / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTextSprite(text: string, color: string, bgColor?: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bgColor) {
      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 10);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.38, 0.48, 1);
  sprite.renderOrder = 22;
  return sprite;
}

function disposeGroup(group: THREE.Group, preserveTextures?: Set<THREE.Texture>) {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.Line | THREE.Sprite | THREE.InstancedMesh;
    if ('geometry' in mesh && mesh.geometry) {
      mesh.geometry.dispose();
    }
    if ('material' in mesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial & { map?: THREE.Texture | null; bumpMap?: THREE.Texture | null };
        if (std.map && !preserveTextures?.has(std.map)) std.map.dispose();
        if (std.bumpMap && !preserveTextures?.has(std.bumpMap)) std.bumpMap.dispose();
        m.dispose();
      }
    }
  });
  group.clear();
}

function buildClippedHorizontalSliceGeometry(
  grid: Thermocline3dGrid,
  sliceDepthM: number,
  yLevel: number
): THREE.BufferGeometry {
  const { gridSize, halfSpan, depths } = grid;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cellSpan = (halfSpan * 2) / (gridSize - 1);

  let vertIdx = 0;
  for (let iz = 0; iz < gridSize - 1; iz += 1) {
    for (let ix = 0; ix < gridSize - 1; ix += 1) {
      const d00 = depths[iz * gridSize + ix];
      const d10 = depths[iz * gridSize + ix + 1];
      const d01 = depths[(iz + 1) * gridSize + ix];
      const d11 = depths[(iz + 1) * gridSize + ix + 1];
      // Include cell whenever at least one corner is deeper than (or near) sliceDepthM
      const maxCorner = Math.max(d00, d10, d01, d11);
      if (maxCorner + 0.08 < sliceDepthM) continue;

      const x0 = -halfSpan + ix * cellSpan;
      const x1 = x0 + cellSpan;
      const z0 = -halfSpan + iz * cellSpan;
      const z1 = z0 + cellSpan;
      const u0 = ix / (gridSize - 1);
      const u1 = (ix + 1) / (gridSize - 1);
      const v0 = iz / (gridSize - 1);
      const v1 = (iz + 1) / (gridSize - 1);

      positions.push(x0, yLevel, z0, x1, yLevel, z0, x0, yLevel, z1, x1, yLevel, z1);
      uvs.push(u0, v0, u1, v0, u0, v1, u1, v1);
      indices.push(vertIdx, vertIdx + 2, vertIdx + 1, vertIdx + 1, vertIdx + 2, vertIdx + 3);
      vertIdx += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildThermalSideWallGeometry(
  grid: Thermocline3dGrid,
  profile: BathymetryIntelligence['thermocline_profile'],
  side: 'front' | 'back' | 'left' | 'right',
  verticalSegs: number
): THREE.BufferGeometry {
  const { gridSize, halfSpan, waterHeight, maxDepthM, minTempC, maxTempC } = grid;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= verticalSegs; iv += 1) {
    const tv = iv / verticalSegs; // 0 = water surface (0 m), 1 = full basin depth (maxDepthM)
    const d = tv * maxDepthM;
    const y = depthToWorldY(d, maxDepthM, waterHeight);
    const sample = interpolateLayerAtDepth(profile, d);
    const rgb = temperatureToRgb(sample.tempC, minTempC, maxTempC);

    for (let i = 0; i < gridSize; i += 1) {
      const s = -halfSpan + (i / (gridSize - 1)) * halfSpan * 2;
      let x = 0;
      let z = 0;
      if (side === 'front') {
        x = s;
        z = halfSpan;
      } else if (side === 'back') {
        x = s;
        z = -halfSpan;
      } else if (side === 'left') {
        x = -halfSpan;
        z = s;
      } else {
        x = halfSpan;
        z = s;
      }

      positions.push(x, y, z);
      colors.push(rgb.r, rgb.g, rgb.b);
    }
  }

  for (let iv = 0; iv < verticalSegs; iv += 1) {
    for (let i = 0; i < gridSize - 1; i += 1) {
      const a = iv * gridSize + i;
      const b = a + 1;
      const c = (iv + 1) * gridSize + i;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export const Thermocline3DViewer: React.FC<Thermocline3DViewerProps> = ({
  waterBody,
  depthPoints,
  intel,
  selectedDepthM,
  onSelectDepthM,
  expanded = false,
  onToggleExpand,
  heightClassName = 'h-[268px]',
  tempScaleOverride = null,
  seasonBadge = null,
}) => {
  const profile = intel.thermocline_profile;
  const [cameraPreset, setCameraPreset] = useState<ThermoclineCameraPreset>('iso');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [webglReady, setWebglReady] = useState(false);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const selectedDepthRef = useRef<number | null>(selectedDepthM);
  const cameraPresetTargetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const rebuildDataRef = useRef<(() => void) | null>(null);

  const grid = useMemo(
    () =>
      buildThermocline3dGrid({
        waterBody,
        depthPoints,
        profile,
        tempScaleOverride,
      }),
    [waterBody, depthPoints, profile, tempScaleOverride]
  );

  const gridRef = useRef<Thermocline3dGrid>(grid);
  const profileRef = useRef(profile);
  const intelRef = useRef(intel);

  useEffect(() => {
    gridRef.current = grid;
    profileRef.current = profile;
    intelRef.current = intel;
    rebuildDataRef.current?.();
    requestRenderRef.current?.();
  }, [grid, profile, intel]);

  useEffect(() => {
    selectedDepthRef.current = selectedDepthM;
    requestRenderRef.current?.();
  }, [selectedDepthM]);

  const rawDepths = useMemo(
    () => depthPoints.map((p) => p.depth_m).filter((d) => Number.isFinite(d) && d > 0),
    [depthPoints]
  );

  const activeSample = useMemo(
    () =>
      selectedDepthM !== null
        ? interpolateLayerAtDepth(profile, selectedDepthM, rawDepths)
        : null,
    [profile, selectedDepthM, rawDepths]
  );

  const slicePresets = useMemo(
    () => buildDepthSlicePresets(profile, intel.target_depth_band_m),
    [profile, intel.target_depth_band_m]
  );

  const sliderDepthValue = selectedDepthM ?? profile.thermocline_depth_m ?? Number((profile.max_depth_m * 0.5).toFixed(1));
  const sliceAccentHex = activeSample
    ? temperatureToHex(activeSample.tempC, grid.minTempC, grid.maxTempC)
    : '#D97706';

  const triggerCameraPreset = (preset: ThermoclineCameraPreset) => {
    setCameraPreset(preset);
    const el = canvasMountRef.current;
    const aspect = el && el.clientHeight > 0 ? el.clientWidth / el.clientHeight : 1.4;
    cameraPresetTargetRef.current = getCameraPose(preset, aspect);
    requestRenderRef.current?.();
  };

  // Mount Three.js scene once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError('WebGL недоступен в этом браузере. Используйте 2D-профиль термоклина.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initWidth = Math.max(240, container.clientWidth || 340);
    const initHeight = Math.max(200, container.clientHeight || 268);
    renderer.setSize(initWidth, initHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('aria-label', 'Интерактивный 3D-график распределения температурных слоёв и термоклина');
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Контекст 3D-графики временно прерван.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const theme0 = readThemeVisuals();
    scene.background = new THREE.Color(theme0.bgHex);
    scene.fog = new THREE.Fog(theme0.fogHex, 18, 38);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const initAspect = initWidth / initHeight;
    const camera = new THREE.PerspectiveCamera(36, initAspect, 0.1, 100);
    const initialPose = getCameraPose('iso', initAspect);
    camera.position.copy(initialPose.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialPose.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 5.4;
    controls.maxDistance = 30;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minPolarAngle = 0.16;
    controls.enablePan = false;
    controls.update();

    // 3-point warm/cool scientific studio lighting
    const hemi = new THREE.HemisphereLight(0xc8e1ff, 0x1e3a5f, 1.15);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.65);
    keyLight.position.set(8, 12, 7);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -8;
      keyLight.shadow.camera.right = 8;
      keyLight.shadow.camera.top = 8;
      keyLight.shadow.camera.bottom = -8;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
    rimLight.position.set(-7, 6, -8);
    scene.add(rimLight);

    // Reusable procedural textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const shadowTex = createContactShadowTexture();
    const sedimentBumpTex = createSedimentBumpTexture();
    sedimentBumpTex.anisotropy = maxAniso;

    // Grounded contact shadow & compass base grid
    const contactShadowGeo = new THREE.PlaneGeometry(11.6, 11.6);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -2.06;
    scene.add(contactShadow);

    const compassTexRef = { current: createCompassFloorTexture(theme0.subLabelColor, `#${theme0.gridHex.toString(16).padStart(6, '0')}`) };
    compassTexRef.current.anisotropy = maxAniso;
    const compassMat = new THREE.MeshBasicMaterial({
      map: compassTexRef.current,
      transparent: true,
      depthWrite: false,
    });
    const compassPlane = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 10.4), compassMat);
    compassPlane.rotation.x = -Math.PI / 2;
    compassPlane.position.y = -2.02;
    scene.add(compassPlane);

    // Dynamic groups
    const basinGroup = new THREE.Group();
    const frameGroup = new THREE.Group();
    const sliceLayersGroup = new THREE.Group();
    const sideWallsGroup = new THREE.Group();
    const soundingsGroup = new THREE.Group();
    const labelsGroup = new THREE.Group();
    scene.add(basinGroup, frameGroup, sliceLayersGroup, sideWallsGroup, soundingsGroup, labelsGroup);

    // Animated active depth slice indicator group
    const activeSliceGroup = new THREE.Group();
    activeSliceGroup.visible = false;
    const activeSliceMat = new THREE.MeshBasicMaterial({
      map: createSliceGridTexture('#F59E0B'),
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const activeSliceMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.56, 8.56), activeSliceMat);
    activeSliceMesh.rotation.x = -Math.PI / 2;
    activeSliceMesh.renderOrder = 14;
    activeSliceGroup.add(activeSliceMesh);

    const activeSliceBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(8.62, 0.04, 8.62)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    activeSliceBorder.renderOrder = 15;
    activeSliceGroup.add(activeSliceBorder);
    scene.add(activeSliceGroup);

    // Track horizontal layer materials for smooth depth-cut opacity fading
    let layerEntries: Array<{
      depthM: number;
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      baseOpacity: number;
      isThermocline: boolean;
    }> = [];
    let soundingEntries: Array<{
      depthM: number;
      head: THREE.Mesh;
      baseScale: number;
    }> = [];
    let activeSliceCurrentY = 0;
    let activeSliceCurrentColorHex = '';

    const rebuildSceneGeometry = () => {
      const g = gridRef.current;
      const p = profileRef.current;
      const theme = readThemeVisuals();
      const sharedTextures = new Set<THREE.Texture>([sedimentBumpTex]);

      disposeGroup(basinGroup, sharedTextures);
      disposeGroup(frameGroup, sharedTextures);
      disposeGroup(sliceLayersGroup, sharedTextures);
      disposeGroup(sideWallsGroup, sharedTextures);
      disposeGroup(soundingsGroup, sharedTextures);
      disposeGroup(labelsGroup, sharedTextures);
      layerEntries = [];
      soundingEntries = [];

      const isIce = p.status === 'winter_inverse' || p.surface_temp_c <= 3.5;
      const thermoPlaneHex = isIce ? 0x3b82f6 : 0xf59e0b;
      const thermoRimHex = isIce ? 0x1d4ed8 : 0xd97706;
      const thermoBadgeBg = isIce ? 'rgba(29, 78, 216, 0.92)' : 'rgba(217, 119, 6, 0.92)';

      const { gridSize, halfSpan, waterHeight, depths, maxDepthM, minTempC, maxTempC } = g;
      const yTop = waterHeight * 0.5;
      const yBottom = -waterHeight * 0.5;
      const baseBottomY = yBottom - 0.36;
      const cellSpan = (halfSpan * 2) / (gridSize - 1);

      // 1. Seabed Terrain Mesh (vertex-colored bathymetric relief with sediment bump texture)
      const bedPositions = new Float32Array(gridSize * gridSize * 3);
      const bedUvs = new Float32Array(gridSize * gridSize * 2);
      const bedColors = new Float32Array(gridSize * gridSize * 3);
      const bedIndices: number[] = [];

      for (let iz = 0; iz < gridSize; iz += 1) {
        for (let ix = 0; ix < gridSize; ix += 1) {
          const idx = iz * gridSize + ix;
          const x = -halfSpan + ix * cellSpan;
          const z = -halfSpan + iz * cellSpan;
          const d = depths[idx];
          const y = depthToWorldY(d, maxDepthM, waterHeight);

          bedPositions[idx * 3] = x;
          bedPositions[idx * 3 + 1] = y;
          bedPositions[idx * 3 + 2] = z;

          bedUvs[idx * 2] = ix / (gridSize - 1);
          bedUvs[idx * 2 + 1] = iz / (gridSize - 1);

          // Rich scientific bathymetric relief shading with crisp isobath contour lines every 2m
          const normD = Math.min(1, d / Math.max(0.5, maxDepthM));
          const isContourLine = Math.abs(d % 2) < 0.09 || Math.abs((d % 2) - 2) < 0.09;
          const r = isContourLine ? 0.72 : 0.46 - normD * 0.34;
          const gr = isContourLine ? 0.84 : 0.56 - normD * 0.32;
          const b = isContourLine ? 0.90 : 0.44 - normD * 0.04 + normD * 0.12;
          bedColors[idx * 3] = r;
          bedColors[idx * 3 + 1] = gr;
          bedColors[idx * 3 + 2] = b;
        }
      }
      for (let iz = 0; iz < gridSize - 1; iz += 1) {
        for (let ix = 0; ix < gridSize - 1; ix += 1) {
          const a = iz * gridSize + ix;
          const b = a + 1;
          const c = (iz + 1) * gridSize + ix;
          const d = c + 1;
          bedIndices.push(a, c, b, b, c, d);
        }
      }
      const bedGeo = new THREE.BufferGeometry();
      bedGeo.setAttribute('position', new THREE.BufferAttribute(bedPositions, 3));
      bedGeo.setAttribute('uv', new THREE.BufferAttribute(bedUvs, 2));
      bedGeo.setAttribute('color', new THREE.BufferAttribute(bedColors, 3));
      bedGeo.setIndex(bedIndices);
      bedGeo.computeVertexNormals();

      const bedMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.06,
        bumpMap: sedimentBumpTex,
        bumpScale: 0.08,
        side: THREE.DoubleSide,
      });
      const bedMesh = new THREE.Mesh(bedGeo, bedMat);
      if (!isSoftwareGl) {
        bedMesh.receiveShadow = true;
      }
      basinGroup.add(bedMesh);

      // 2. Crisp thin bottom pedestal baseplate (keeps cutaway grounded without hiding deep cold water)
      const bottomCap = new THREE.Mesh(
        new THREE.BoxGeometry(halfSpan * 2 + 0.08, 0.14, halfSpan * 2 + 0.08),
        new THREE.MeshStandardMaterial({
          color: theme.bgHex === 0x0b1220 ? 0x1e293b : 0x334155,
          roughness: 0.52,
          metalness: 0.38,
        })
      );
      bottomCap.position.y = baseBottomY + 0.22;
      basinGroup.add(bottomCap);

      // 3. Full-Height Translucent Vertical Thermal Stratification Walls
      const wallOpacity = theme.bgHex === 0x0b1220 ? 0.38 : 0.34;
      const wallMat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: wallOpacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      (['front', 'back', 'left', 'right'] as const).forEach((side) => {
        const wg = buildThermalSideWallGeometry(g, p, side, 20);
        const wm = new THREE.Mesh(wg, wallMat);
        wm.renderOrder = 3;
        sideWallsGroup.add(wm);
      });

      // 4. Stacked Horizontal Thermal Strata Planes (clipped to basin footprint)
      const sliceCount = 6;
      const sliceDepths: number[] = [];
      for (let i = 0; i < sliceCount; i += 1) {
        sliceDepths.push(Math.round((maxDepthM * (i / (sliceCount - 0.6))) * 10) / 10);
      }
      if (p.thermocline_depth_m !== null) {
        const filtered = sliceDepths.filter((sd) => Math.abs(sd - p.thermocline_depth_m!) > 0.45);
        filtered.push(p.thermocline_depth_m);
        filtered.sort((a, b) => a - b);
        sliceDepths.length = 0;
        sliceDepths.push(...filtered);
      }

      sliceDepths.forEach((d, idx) => {
        const isThermo = p.thermocline_depth_m !== null && Math.abs(d - p.thermocline_depth_m) < 0.05;
        const y = depthToWorldY(d, maxDepthM, waterHeight);
        const sample = interpolateLayerAtDepth(p, d);
        const rgb = temperatureToRgb(sample.tempC, minTempC, maxTempC);
        const color = isThermo ? new THREE.Color(thermoPlaneHex) : new THREE.Color(rgb.r, rgb.g, rgb.b);
        const baseOpacity = isThermo ? (isIce ? 0.36 : 0.52) : d < 0.2 ? 0.18 : 0.24;
        const geo = buildClippedHorizontalSliceGeometry(g, d, y);
        const mat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: baseOpacity,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = isThermo ? 10 : 4 + idx;
        sliceLayersGroup.add(mesh);
        layerEntries.push({ depthM: d, mesh, mat, baseOpacity, isThermocline: isThermo });

        // Crisp glowing perimeter rim for the thermocline core (amber in summer, sapphire in winter)
        if (isThermo) {
          const rimGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(halfSpan * 2 + 0.05, 0.03, halfSpan * 2 + 0.05));
          const rimMat = new THREE.LineBasicMaterial({ color: thermoRimHex, transparent: true, opacity: 0.92 });
          const rim = new THREE.LineSegments(rimGeo, rimMat);
          rim.position.y = y;
          rim.renderOrder = 11;
          sliceLayersGroup.add(rim);
        }
      });

      // 5. Glass Frame Corner Struts & Depth Graduation Ticks
      const frameMat = new THREE.MeshStandardMaterial({
        color: theme.strutHex,
        roughness: 0.35,
        metalness: 0.55,
      });
      const colHeight = yTop - (baseBottomY + 0.22);
      const colY = (yTop + (baseBottomY + 0.22)) * 0.5;
      const corners = [
        [-halfSpan, -halfSpan],
        [halfSpan, -halfSpan],
        [-halfSpan, halfSpan],
        [halfSpan, halfSpan],
      ];
      corners.forEach(([cx, cz]) => {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.06, colHeight, 0.06), frameMat);
        col.position.set(cx, colY, cz);
        frameGroup.add(col);
      });

      // Hairline top surface rim (icy crystalline tint during winter freeze-up)
      const topRim = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(halfSpan * 2 + 0.04, 0.02, halfSpan * 2 + 0.04)),
        new THREE.LineBasicMaterial({
          color: isIce ? 0x60a5fa : 0x0ea5e9,
          transparent: true,
          opacity: isIce ? 0.92 : 0.65,
        })
      );
      topRim.position.y = yTop;
      frameGroup.add(topRim);

      if (isIce) {
        const iceSheetGeo = new THREE.PlaneGeometry(halfSpan * 2, halfSpan * 2);
        const iceSheetMat = new THREE.MeshBasicMaterial({
          color: theme.bgHex === 0x0b1220 ? 0xbfdbfe : 0xe0f2fe,
          transparent: true,
          opacity: theme.bgHex === 0x0b1220 ? 0.24 : 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const iceSheet = new THREE.Mesh(iceSheetGeo, iceSheetMat);
        iceSheet.rotation.x = -Math.PI / 2;
        iceSheet.position.y = yTop + 0.015;
        iceSheet.renderOrder = 11;
        sliceLayersGroup.add(iceSheet);
      }

      // Vertical depth ticks & text sprites along front-left corner
      const tickValues = [0, Math.round((maxDepthM * 0.5) * 10) / 10, maxDepthM];
      if (p.thermocline_depth_m !== null) {
        const t = p.thermocline_depth_m;
        if (!tickValues.some((v) => Math.abs(v - t) < maxDepthM * 0.14)) {
          tickValues.push(t);
        }
      }
      tickValues.forEach((tv) => {
        const ty = depthToWorldY(tv, maxDepthM, waterHeight);
        const isThermoTick = p.thermocline_depth_m !== null && Math.abs(tv - p.thermocline_depth_m) < 0.05;
        const tickLine = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.03, 0.03),
          new THREE.MeshBasicMaterial({ color: isThermoTick ? thermoRimHex : theme.strutHex })
        );
        tickLine.position.set(-halfSpan - 0.14, ty, halfSpan);
        frameGroup.add(tickLine);

        const label = createTextSprite(
          isThermoTick ? `~${formatDepthRu(tv)}` : formatDepthRu(tv),
          isThermoTick ? '#ffffff' : theme.labelColor,
          isThermoTick ? thermoBadgeBg : theme.bgHex === 0x0b1220 ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.85)'
        );
        label.position.set(-halfSpan - 0.95, ty, halfSpan);
        labelsGroup.add(label);
      });

      // 6. Real Bathymetry Sounding Pins inside the 3D water column
      const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 8);
      const headGeo = new THREE.SphereGeometry(0.14, 14, 12);
      g.soundings.forEach((s) => {
        const stemLen = Math.max(0.08, yTop - s.y);
        const stemMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.45,
        });
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.scale.y = stemLen;
        stem.position.set(s.x, (yTop + s.y) * 0.5, s.z);
        stem.renderOrder = 12;
        soundingsGroup.add(stem);

        const pinHex =
          s.zone === 'thermocline' ? 0xf59e0b : s.zone === 'epilimnion' ? 0x0d9488 : 0x3b82f6;
        const headMat = new THREE.MeshStandardMaterial({
          color: pinHex,
          roughness: 0.25,
          metalness: 0.2,
          emissive: pinHex,
          emissiveIntensity: 0.28,
        });
        const head = new THREE.Mesh(headGeo, headMat);
        head.position.set(s.x, s.y + 0.05, s.z);
        head.renderOrder = 13;
        soundingsGroup.add(head);
        soundingEntries.push({ depthM: s.depthM, head, baseScale: 1 });
      });
    };

    const applyThemeColors = () => {
      const t = readThemeVisuals();
      scene.background = new THREE.Color(t.bgHex);
      scene.fog = new THREE.Fog(t.fogHex, 18, 38);
      const oldTex = compassTexRef.current;
      const newTex = createCompassFloorTexture(
        t.subLabelColor,
        `#${t.gridHex.toString(16).padStart(6, '0')}`
      );
      newTex.anisotropy = maxAniso;
      compassMat.map = newTex;
      compassMat.needsUpdate = true;
      compassTexRef.current = newTex;
      oldTex.dispose();
      rebuildSceneGeometry();
      requestRender();
    };

    rebuildSceneGeometry();
    rebuildDataRef.current = rebuildSceneGeometry;

    // On-demand coalesced rendering + software-GL fence sync
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 16);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateDynamicSliceState(dt: number): boolean {
      let needsAnotherFrame = false;
      const targetDepth = selectedDepthRef.current;
      const g = gridRef.current;
      const p = profileRef.current;

      // Smooth active depth slice plane glide & recolor
      if (targetDepth !== null) {
        activeSliceGroup.visible = true;
        const targetY = depthToWorldY(targetDepth, g.maxDepthM, g.waterHeight);
        if (Math.abs(activeSliceCurrentY - targetY) < 0.008 || isSoftwareGl) {
          activeSliceCurrentY = targetY;
        } else {
          activeSliceCurrentY = THREE.MathUtils.damp(activeSliceCurrentY, targetY, 10, dt);
          needsAnotherFrame = true;
        }
        activeSliceGroup.position.y = activeSliceCurrentY;

        const sample = interpolateLayerAtDepth(p, targetDepth);
        const hex = temperatureToHex(sample.tempC, g.minTempC, g.maxTempC);
        if (hex !== activeSliceCurrentColorHex) {
          activeSliceCurrentColorHex = hex;
          const oldMap = activeSliceMat.map;
          const newMap = createSliceGridTexture(hex);
          newMap.anisotropy = maxAniso;
          activeSliceMat.map = newMap;
          activeSliceMat.needsUpdate = true;
          oldMap?.dispose();
        }
      } else {
        activeSliceGroup.visible = false;
      }

      // Gently fade layers above the selected depth so interior strata read clearly
      layerEntries.forEach((entry) => {
        let targetOpacity = entry.baseOpacity;
        if (targetDepth !== null) {
          if (entry.depthM < targetDepth - 0.18) {
            targetOpacity = entry.isThermocline ? 0.14 : 0.05;
          } else if (Math.abs(entry.depthM - targetDepth) <= 0.35) {
            targetOpacity = Math.min(0.65, entry.baseOpacity + 0.2);
          } else {
            targetOpacity = entry.baseOpacity * 0.72;
          }
        }
        if (Math.abs(entry.mat.opacity - targetOpacity) < 0.008 || isSoftwareGl) {
          entry.mat.opacity = targetOpacity;
        } else {
          entry.mat.opacity = THREE.MathUtils.damp(entry.mat.opacity, targetOpacity, 9, dt);
          needsAnotherFrame = true;
        }
        entry.mesh.visible = entry.mat.opacity > 0.015;
      });

      // Emphasize measured bathymetry sounding points near selected slice depth
      soundingEntries.forEach((se) => {
        const isNear = targetDepth !== null && Math.abs(se.depthM - targetDepth) <= 0.65;
        const targetScale = isNear ? 1.65 : se.baseScale;
        if (Math.abs(se.head.scale.x - targetScale) < 0.02 || isSoftwareGl) {
          se.head.scale.setScalar(targetScale);
        } else {
          const next = THREE.MathUtils.damp(se.head.scale.x, targetScale, 10, dt);
          se.head.scale.setScalar(next);
          needsAnotherFrame = true;
        }
      });

      // Smooth scripted camera preset interpolation
      const pose = cameraPresetTargetRef.current;
      if (pose) {
        if (isSoftwareGl) {
          camera.position.copy(pose.pos);
          controls.target.copy(pose.target);
          cameraPresetTargetRef.current = null;
        } else {
          camera.position.lerp(pose.pos, 1 - Math.exp(-7 * dt));
          controls.target.lerp(pose.target, 1 - Math.exp(-7 * dt));
          if (camera.position.distanceTo(pose.pos) < 0.05) {
            camera.position.copy(pose.pos);
            controls.target.copy(pose.target);
            cameraPresetTargetRef.current = null;
          } else {
            needsAnotherFrame = true;
          }
        }
      }

      return needsAnotherFrame;
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.08, Math.max(0.008, (now - lastTime) / 1000));
        lastTime = now;

        renderDirty = false;
        const animMore = updateDynamicSliceState(dt);
        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || animMore)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    requestRenderRef.current = requestRender;

    const handleControlStart = () => {
      cameraPresetTargetRef.current = null;
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', requestRender);

    // Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, Math.round(entry.contentRect.width));
        const h = Math.max(180, Math.round(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    // Watch theme switches (.dark / .glare on <html>)
    const themeObserver = new MutationObserver(() => {
      applyThemeColors();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    setWebglReady(true);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      disposeGroup(basinGroup);
      disposeGroup(frameGroup);
      disposeGroup(sliceLayersGroup);
      disposeGroup(sideWallsGroup);
      disposeGroup(soundingsGroup);
      disposeGroup(labelsGroup);
      activeSliceMesh.geometry.dispose();
      activeSliceMat.map?.dispose();
      activeSliceMat.dispose();
      activeSliceBorder.geometry.dispose();
      (activeSliceBorder.material as THREE.Material).dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      compassPlane.geometry.dispose();
      compassMat.dispose();
      compassTexRef.current.dispose();
      shadowTex.dispose();
      sedimentBumpTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      requestRenderRef.current = null;
      rebuildDataRef.current = null;
    };
  }, []);

  const stepDepth = (deltaM: number) => {
    const base = selectedDepthM ?? profile.thermocline_depth_m ?? profile.max_depth_m * 0.5;
    const next = Math.max(0, Math.min(profile.max_depth_m, Math.round((base + deltaM) * 2) / 2));
    onSelectDepthM(next);
  };

  return (
    <div
      data-testid="thermocline-3d-panel"
      data-webgl-ready={webglReady ? 'true' : 'false'}
      data-selected-depth={selectedDepthM === null ? 'all' : String(selectedDepthM)}
      data-camera-preset={cameraPreset}
      className={expanded ? 'flex h-full w-full flex-col gap-2.5' : 'space-y-2.5'}
    >
      {/* Top 3D Canvas Viewport */}
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950 ${
          expanded ? 'flex-1 min-h-[340px]' : heightClassName
        }`}
      >
        <div ref={canvasMountRef} className="h-full w-full" data-testid="thermocline-3d-canvas" />

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-4 text-center text-xs font-medium text-slate-700 dark:bg-slate-950 dark:text-slate-300">
            {webglError}
          </div>
        )}

        {/* Top-left crisp semantic title overlay (solid translucent, zero backdrop-blur over WebGL) */}
        <div
          data-testid="thermocline-3d-hud"
          className="pointer-events-none absolute top-2 left-2 rounded-lg border border-slate-200/90 bg-white/92 px-2.5 py-1 text-[10px] font-mono text-slate-800 shadow-xs dark:border-slate-700/80 dark:bg-slate-900/92 dark:text-slate-100 tabular-nums"
        >
          {seasonBadge ? (
            <>
              <div className="flex items-center gap-1.5 font-sans font-bold">
                <span
                  className="h-2 w-2 rounded-sm shrink-0"
                  style={{ backgroundColor: seasonBadge.hex }}
                  aria-hidden="true"
                />
                <span>{seasonBadge.label}</span>
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-300">
                {seasonBadge.phaseShort} · {seasonBadge.tempText}
              </div>
            </>
          ) : (
            <>
              <div className="font-bold">
                {activeSample ? `Срез ${activeSample.depthLabel}` : 'Полный столб воды'}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-300">
                {activeSample
                  ? `${activeSample.tempC.toFixed(1)}°C · O₂ ${activeSample.oxygenMgL.toFixed(1)} мг/л`
                  : `${profile.surface_temp_c.toFixed(1)}° → ${profile.bottom_temp_c.toFixed(1)}° · ${grid.spanEW_m}×${grid.spanNS_m} м`}
              </div>
            </>
          )}
        </div>

        {/* Top-right compact camera & expand controls (no backdrop-filter over WebGL) */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <div className="flex items-center rounded-lg border border-slate-200/90 bg-white/92 p-0.5 dark:border-slate-700/80 dark:bg-slate-900/92">
            {(['iso', 'side', 'top'] as ThermoclineCameraPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                data-testid={`thermocline-cam-${preset}`}
                onClick={() => triggerCameraPreset(preset)}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                  cameraPreset === preset
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {preset === 'iso' ? '3D' : preset === 'side' ? 'Сбоку' : 'Сверху'}
              </button>
            ))}
          </div>
          {onToggleExpand && !expanded && (
            <button
              type="button"
              data-testid="expand-3d-thermocline-btn"
              aria-label="Развернуть 3D-вид"
              title="Развернуть на весь экран"
              onClick={onToggleExpand}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/90 bg-white/92 text-slate-700 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900/92 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Bottom-left thermal scale bar */}
        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md border border-slate-200/90 bg-white/90 px-2 py-1 font-mono text-[9px] font-semibold text-slate-700 dark:border-slate-700/80 dark:bg-slate-900/90 dark:text-slate-200 tabular-nums">
          <span>{grid.minTempC.toFixed(0)}°</span>
          <span
            className="h-2 w-16 rounded-sm"
            style={{
              background: 'linear-gradient(90deg, #1C4ED8 0%, #06A6D9 25%, #14B88C 50%, #F59E0B 75%, #EA580C 100%)',
            }}
          />
          <span>{grid.maxTempC.toFixed(0)}°C</span>
        </div>

        {/* Bottom-right gesture hint */}
        <div className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-slate-900/68 px-1.5 py-0.5 text-[9px] font-medium text-white/95">
          Вращайте и масштабируйте
        </div>
      </div>

      {/* Depth Layer Switcher Controls */}
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/90 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-800/50">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
            <Layers className="h-3.5 w-3.5 text-sky-700 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Срез глубины:</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
              {selectedDepthM === null ? 'Все слои' : formatDepthRu(selectedDepthM)}
            </span>
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="depth-slice-minus-btn"
              aria-label="Уменьшить глубину среза на 0,5 м"
              onClick={() => stepDepth(-0.5)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="depth-slice-plus-btn"
              aria-label="Увеличить глубину среза на 0,5 м"
              onClick={() => stepDepth(0.5)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {selectedDepthM !== null && (
              <button
                type="button"
                data-testid="depth-slice-reset-btn"
                aria-label="Показать все температурные слои"
                onClick={() => onSelectDepthM(null)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Сброс</span>
              </button>
            )}
          </div>
        </div>

        {/* Continuous depth slider */}
        <input
          type="range"
          aria-label="Выбор глубины температурного среза"
          data-testid="depth-slice-slider"
          min={0}
          max={profile.max_depth_m}
          step={0.1}
          value={sliderDepthValue}
          onChange={(e) => onSelectDepthM(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer accent-sky-700"
        />

        {/* Quick depth preset buttons */}
        <div className="flex flex-wrap gap-1.5">
          {slicePresets.map((preset) => {
            const isActive =
              (preset.depthM === null && selectedDepthM === null) ||
              (preset.depthM !== null && selectedDepthM !== null && Math.abs(preset.depthM - selectedDepthM) < 0.15);
            const isThermo = preset.kind === 'thermocline';
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`depth-preset-${preset.id}`}
                onClick={() => onSelectDepthM(preset.depthM)}
                className={`rounded-md px-2.5 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? isThermo
                      ? 'bg-amber-600 text-white'
                      : 'bg-sky-700 text-white'
                    : isThermo
                      ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Live Telemetry Readout for the Selected Depth Slice */}
        {activeSample ? (
          <div
            data-testid="depth-slice-readout"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-[11px] dark:border-slate-700/80"
          >
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <span
                className="h-2.5 w-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: sliceAccentHex }}
                aria-hidden="true"
              />
              <span>{activeSample.zoneLabel}</span>
            </span>
            <span className="font-mono text-[10px] text-slate-700 dark:text-slate-300 tabular-nums">
              {activeSample.tempC.toFixed(1)}°C · O₂ {activeSample.oxygenMgL.toFixed(1)} мг/л · ΔT{' '}
              {activeSample.gradientCPerM.toFixed(1)}°/м
              {activeSample.measuredPointsNear > 0 ? ` · промеров: ${activeSample.measuredPointsNear}` : ''}
            </span>
          </div>
        ) : (
          <div className="border-t border-slate-200/80 pt-2 text-[10px] text-slate-600 dark:border-slate-700/80 dark:text-slate-400">
            {grid.hasMeasuredPoints
              ? `Рельеф построен по ${depthPoints.length} промерам батиметрии. Выберите глубину, чтобы увидеть срез температуры и кислорода.`
              : 'Параметрическая 3D-чаша по типу водоёма. Выберите глубину для послойного просмотра термоклина.'}
          </div>
        )}
      </div>
    </div>
  );
};
