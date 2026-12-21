import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Crosshair, Eye, EyeOff, Maximize2, Mountain } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeCastLineCrossSection,
  getCastLinePresets,
  type CastLineCrossSection,
  type CastLineSpec,
} from '../lib/castLineSlice';
import {
  buildThermocline3dGrid,
  depthToWorldY,
  formatDepthRu,
  temperatureToRgb,
  type Thermocline3dGrid,
} from '../lib/thermocline3d';
import type { BathymetryIntelligence, BathymetryPoint, WaterBody } from '../lib/types';

export type SliceCameraPreset = 'iso' | 'face' | 'top';

interface BathymetrySlice3DViewerProps {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  intel: BathymetryIntelligence;
  expanded?: boolean;
  onToggleExpand?: () => void;
  heightClassName?: string;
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
  const root = document.documentElement;
  if (root.classList.contains('dark')) {
    return {
      bgHex: 0x0b1220,
      fogHex: 0x0b1220,
      strutHex: 0x64748b,
      gridHex: 0x334155,
      labelColor: '#f1f5f9',
      subLabelColor: '#cbd5e1',
    };
  }
  if (root.classList.contains('glare')) {
    return {
      bgHex: 0xffffff,
      fogHex: 0xffffff,
      strutHex: 0x0f172a,
      gridHex: 0x64748b,
      labelColor: '#020617',
      subLabelColor: '#0f172a',
    };
  }
  return {
    bgHex: 0xf4f7fb,
    fogHex: 0xf4f7fb,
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

function createSedimentBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 4200; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2.4;
    const shade = 105 + Math.floor(Math.random() * 52);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createPinLabelSprite(text: string, bgHex: string, fgHex = '#ffffff'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.arc(48, 48, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = fgHex;
  ctx.font = '800 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 48, 50);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.68, 0.68, 1);
  sprite.renderOrder = 22;
  return sprite;
}

function disposeGroup(group: THREE.Group, preserveTextures?: Set<THREE.Texture>) {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.Line | THREE.Sprite;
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

/** Builds the vertical geological earth cross-section slab underneath the cut line A -> B. */
function buildEarthCutWallGeometry(
  section: CastLineCrossSection,
  floorY: number
): THREE.BufferGeometry {
  const { samples } = section;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    // Top edge along actual seabed relief
    positions.push(s.x, s.yBed, s.z);
    // Warm silt-ochre -> dark bedrock gradient
    colors.push(0.56, 0.44, 0.28);

    // Bottom edge along baseplate floor
    positions.push(s.x, floorY, s.z);
    colors.push(0.18, 0.22, 0.28);
  }

  for (let i = 0; i < samples.length - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = (i + 1) * 2;
    const d = c + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds the translucent water column curtain standing between surface yTop and seabed yBed along line A -> B. */
function buildWaterCurtainGeometry(
  section: CastLineCrossSection,
  grid: Thermocline3dGrid,
  yTop: number
): THREE.BufferGeometry {
  const { samples } = section;
  const { minTempC, maxTempC } = grid;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const surfaceTemp = samples.length > 0 ? samples[0].tempCAtBottom : 18;
  const topRgb = temperatureToRgb(Math.max(surfaceTemp, maxTempC * 0.85), minTempC, maxTempC);

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const botRgb = temperatureToRgb(s.tempCAtBottom, minTempC, maxTempC);

    // Top at water surface
    positions.push(s.x, yTop, s.z);
    colors.push(topRgb.r, topRgb.g, topRgb.b);

    // Bottom resting on seabed line
    positions.push(s.x, s.yBed, s.z);
    colors.push(botRgb.r, botRgb.g, botRgb.b);
  }

  for (let i = 0; i < samples.length - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = (i + 1) * 2;
    const d = c + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function getSliceCameraPose(
  preset: SliceCameraPreset,
  section: CastLineCrossSection,
  aspect = 1.4
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const narrowFactor = Math.max(1, Math.min(1.6, 1.38 / Math.max(0.75, aspect)));
  const { nx, nz } = section.cutNormalXZ;
  if (preset === 'top') {
    return {
      pos: new THREE.Vector3(0, 15.2 * narrowFactor, 2.0),
      target: new THREE.Vector3(0, -0.2, 0),
    };
  }
  if (preset === 'face') {
    // Look straight into the exposed cut wall from the clipped foreground side (-normal)
    const dist = 13.8 * narrowFactor;
    return {
      pos: new THREE.Vector3(-nx * dist, 2.2 * narrowFactor, -nz * dist),
      target: new THREE.Vector3(0, -0.25, 0),
    };
  }
  // Balanced isometric cutaway looking from the clipped foreground side at a 35° angle
  const dx = section.endWorld.x - section.startWorld.x;
  const dz = section.endWorld.z - section.startWorld.z;
  const len = Math.max(0.1, Math.hypot(dx, dz));
  const ux = dx / len;
  const uz = dz / len;
  const dist = 12.2 * narrowFactor;
  return {
    pos: new THREE.Vector3(
      (-nx * 0.85 + ux * 0.52) * dist,
      6.4 * narrowFactor,
      (-nz * 0.85 + uz * 0.52) * dist
    ),
    target: new THREE.Vector3(0, -0.2, 0),
  };
}

export const BathymetrySlice3DViewer: React.FC<BathymetrySlice3DViewerProps> = ({
  waterBody,
  depthPoints,
  intel,
  expanded = false,
  onToggleExpand,
  heightClassName = 'h-[268px]',
}) => {
  const profile = intel.thermocline_profile;
  const grid = useMemo(
    () =>
      buildThermocline3dGrid({
        waterBody,
        depthPoints,
        profile,
        gridSize: 28,
      }),
    [waterBody, depthPoints, profile]
  );

  const presets = useMemo(() => getCastLinePresets(grid), [grid]);
  const [castLine, setCastLine] = useState<CastLineSpec>(() => presets[0]?.spec ?? { azimuthDeg: 90, offsetNorm: 0 });
  const [cutawayOpen, setCutawayOpen] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<SliceCameraPreset>('iso');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [webglReady, setWebglReady] = useState(false);

  // Reset cast line cleanly when water body changes
  useEffect(() => {
    const nextPresets = getCastLinePresets(grid);
    if (nextPresets[0]) setCastLine(nextPresets[0].spec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waterBody.id]);

  const section = useMemo(
    () => computeCastLineCrossSection(grid, castLine, profile, 44),
    [grid, castLine, profile]
  );

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef(grid);
  const sectionRef = useRef(section);
  const cutawayOpenRef = useRef(cutawayOpen);
  const cameraPresetTargetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const rebuildDataRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    gridRef.current = grid;
    sectionRef.current = section;
    cutawayOpenRef.current = cutawayOpen;
    rebuildDataRef.current?.();
    requestRenderRef.current?.();
  }, [grid, section, cutawayOpen]);

  const triggerCameraPreset = (preset: SliceCameraPreset) => {
    setCameraPreset(preset);
    const el = canvasMountRef.current;
    const aspect = el && el.clientHeight > 0 ? el.clientWidth / el.clientHeight : 1.4;
    cameraPresetTargetRef.current = getSliceCameraPose(preset, section, aspect);
    requestRenderRef.current?.();
  };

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
      setWebglError('Не удалось запустить 3D-режим WebGL на этом устройстве.');
      return;
    }

    const initWidth = Math.max(220, container.clientWidth || 360);
    const initHeight = Math.max(180, container.clientHeight || 268);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initWidth, initHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.localClippingEnabled = true;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      'Интерактивный 3D-срез рельефа дна по линии заброса'
    );
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Контекст WebGL временно потерян. Попробуйте снова.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
      requestRenderRef.current?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const theme0 = readThemeVisuals();
    scene.background = new THREE.Color(theme0.bgHex);
    scene.fog = new THREE.Fog(theme0.fogHex, 18, 40);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const initAspect = initWidth / initHeight;
    const camera = new THREE.PerspectiveCamera(36, initAspect, 0.1, 100);
    const initialPose = getSliceCameraPose('iso', sectionRef.current, initAspect);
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

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e3a5f, 1.15);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.9);
    keyLight.position.set(10, 14, 9);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.9);
    rimLight.position.set(-9, 8, -10);
    scene.add(rimLight);

    const sedimentBumpTex = createSedimentBumpTexture();
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    sedimentBumpTex.anisotropy = maxAniso;

    const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    const terrainGroup = new THREE.Group();
    const cutGroup = new THREE.Group();
    const frameGroup = new THREE.Group();
    const markersGroup = new THREE.Group();
    scene.add(terrainGroup, cutGroup, frameGroup, markersGroup);

    const rebuildSceneGeometry = () => {
      const g = gridRef.current;
      const s = sectionRef.current;
      const isOpen = cutawayOpenRef.current;
      const theme = readThemeVisuals();
      const sharedTextures = new Set<THREE.Texture>([sedimentBumpTex]);

      disposeGroup(terrainGroup, sharedTextures);
      disposeGroup(cutGroup, sharedTextures);
      disposeGroup(frameGroup, sharedTextures);
      disposeGroup(markersGroup, sharedTextures);

      const { gridSize, halfSpan, waterHeight, depths, maxDepthM } = g;
      const yTop = waterHeight * 0.5;
      const yBottom = -waterHeight * 0.5;
      const floorY = yBottom - 0.16;
      const cellSpan = (halfSpan * 2) / (gridSize - 1);

      // Align local clipping plane directly to the cast line A -> B
      const { nx, nz } = s.cutNormalXZ;
      const midX = (s.startWorld.x + s.endWorld.x) * 0.5;
      const midZ = (s.startWorld.z + s.endWorld.z) * 0.5;
      clipPlane.normal.set(nx, 0, nz);
      clipPlane.constant = -(nx * midX + nz * midZ);

      // Build shared seabed geometry once
      const positions = new Float32Array(gridSize * gridSize * 3);
      const uvs = new Float32Array(gridSize * gridSize * 2);
      const colors = new Float32Array(gridSize * gridSize * 3);
      const indices: number[] = [];

      for (let iz = 0; iz < gridSize; iz += 1) {
        for (let ix = 0; ix < gridSize; ix += 1) {
          const idx = iz * gridSize + ix;
          const x = -halfSpan + ix * cellSpan;
          const z = -halfSpan + iz * cellSpan;
          const d = depths[idx];
          const y = depthToWorldY(d, maxDepthM, waterHeight);

          positions[idx * 3] = x;
          positions[idx * 3 + 1] = y;
          positions[idx * 3 + 2] = z;

          uvs[idx * 2] = ix / (gridSize - 1);
          uvs[idx * 2 + 1] = iz / (gridSize - 1);

          const normD = Math.min(1, d / Math.max(0.5, maxDepthM));
          const isContour = Math.abs(d % 2) < 0.085 || Math.abs((d % 2) - 2) < 0.085;
          colors[idx * 3] = isContour ? 0.78 : 0.49 - normD * 0.35;
          colors[idx * 3 + 1] = isContour ? 0.88 : 0.58 - normD * 0.32;
          colors[idx * 3 + 2] = isContour ? 0.94 : 0.46 + normD * 0.14;
        }
      }
      for (let iz = 0; iz < gridSize - 1; iz += 1) {
        for (let ix = 0; ix < gridSize - 1; ix += 1) {
          const a = iz * gridSize + ix;
          const b = a + 1;
          const c = (iz + 1) * gridSize + ix;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      const bedGeo = new THREE.BufferGeometry();
      bedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      bedGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      bedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      bedGeo.setIndex(indices);
      bedGeo.computeVertexNormals();

      // Solid kept half of seabed (clipped cleanly by cast-line plane when cutaway is open)
      const solidMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.8,
        metalness: 0.06,
        bumpMap: sedimentBumpTex,
        bumpScale: 0.08,
        side: THREE.DoubleSide,
        clippingPlanes: isOpen ? [clipPlane] : [],
      });
      terrainGroup.add(new THREE.Mesh(bedGeo, solidMat));

      // When cutaway is open, show ghosted wireframe outline of the removed half so context stays crystal clear
      if (isOpen) {
        const ghostPlane = new THREE.Plane(new THREE.Vector3(-nx, 0, -nz), -clipPlane.constant);
        const ghostMat = new THREE.MeshBasicMaterial({
          color: 0x64748b,
          wireframe: true,
          transparent: true,
          opacity: 0.13,
          clippingPlanes: [ghostPlane],
          depthWrite: false,
        });
        const ghostMesh = new THREE.Mesh(bedGeo.clone(), ghostMat);
        terrainGroup.add(ghostMesh);
      }

      // Baseplate pedestal
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(halfSpan * 2 + 0.06, 0.14, halfSpan * 2 + 0.06),
        new THREE.MeshStandardMaterial({
          color: theme.bgHex === 0x0b1220 ? 0x1e293b : 0x334155,
          roughness: 0.55,
          metalness: 0.35,
          clippingPlanes: isOpen ? [clipPlane] : [],
        })
      );
      plate.position.y = floorY - 0.07;
      terrainGroup.add(plate);

      // Hairline water surface rim
      const topRim = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(halfSpan * 2 + 0.04, 0.02, halfSpan * 2 + 0.04)),
        new THREE.LineBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.52 })
      );
      topRim.position.y = yTop;
      frameGroup.add(topRim);

      // Exposed Cutaway Geological Slab + Thermal Water Column Curtain along Cast Line A -> B
      const earthGeo = buildEarthCutWallGeometry(s, floorY);
      const earthMat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
      });
      const earthMesh = new THREE.Mesh(earthGeo, earthMat);
      earthMesh.renderOrder = 6;
      cutGroup.add(earthMesh);

      const waterGeo = buildWaterCurtainGeometry(s, g, yTop);
      const waterMat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: isOpen ? 0.44 : 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const waterMesh = new THREE.Mesh(waterGeo, waterMat);
      waterMesh.renderOrder = 8;
      cutGroup.add(waterMesh);

      // Glowing seabed relief trace right along the cut line
      const bedTracePts = s.samples.map((pt) => new THREE.Vector3(pt.x, pt.yBed + 0.03, pt.z));
      const bedTraceGeo = new THREE.BufferGeometry().setFromPoints(bedTracePts);
      const bedTraceMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, linewidth: 2 });
      const bedTrace = new THREE.Line(bedTraceGeo, bedTraceMat);
      bedTrace.renderOrder = 14;
      cutGroup.add(bedTrace);

      // Cast line trajectory glowing on water surface A -> B
      const castLineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(s.startWorld.x, yTop + 0.04, s.startWorld.z),
        new THREE.Vector3(s.endWorld.x, yTop + 0.04, s.endWorld.z),
      ]);
      const castLineMat = new THREE.LineBasicMaterial({ color: 0xea580c });
      const castLineObj = new THREE.Line(castLineGeo, castLineMat);
      castLineObj.renderOrder = 18;
      markersGroup.add(castLineObj);

      // Start pin A (shore/angler cast origin) & End pin B (target side)
      const makePin = (x: number, z: number, label: string, colorHex: number, badgeBg: string) => {
        const yEnd = s.samples[label === 'A' ? 0 : s.samples.length - 1]?.yBed ?? yBottom;
        const len = Math.max(0.2, yTop - yEnd);
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, len, 8),
          new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.78 })
        );
        pole.position.set(x, (yTop + yEnd) * 0.5, z);
        pole.renderOrder = 15;
        markersGroup.add(pole);

        const sprite = createPinLabelSprite(label, badgeBg);
        sprite.position.set(x, yTop + 0.48, z);
        markersGroup.add(sprite);
      };
      makePin(s.startWorld.x, s.startWorld.z, 'A', 0xea580c, '#ea580c');
      makePin(s.endWorld.x, s.endWorld.z, 'B', 0x0284c7, '#0284c7');

      // Highlight primary steepest drop-off ("Бровка") directly along the cast line
      if (s.primaryBreakDistanceM !== null) {
        const brk = s.samples.find((pt) => pt.distanceM === s.primaryBreakDistanceM);
        if (brk) {
          const beacon = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.2, 0),
            new THREE.MeshStandardMaterial({
              color: 0xf59e0b,
              emissive: 0xd97706,
              emissiveIntensity: 0.45,
              roughness: 0.25,
            })
          );
          beacon.position.set(brk.x, brk.yBed + 0.16, brk.z);
          beacon.renderOrder = 20;
          markersGroup.add(beacon);

          const dropLineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(brk.x, brk.yBed + 0.16, brk.z),
            new THREE.Vector3(brk.x, yTop + 0.04, brk.z),
          ]);
          const dropLine = new THREE.Line(
            dropLineGeo,
            new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 })
          );
          dropLine.renderOrder = 17;
          markersGroup.add(dropLine);
        }
      }
    };

    const applyThemeColors = () => {
      const t = readThemeVisuals();
      scene.background = new THREE.Color(t.bgHex);
      scene.fog = new THREE.Fog(t.fogHex, 18, 40);
      rebuildSceneGeometry();
      requestRender();
    };

    rebuildSceneGeometry();
    rebuildDataRef.current = rebuildSceneGeometry;

    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 16);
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

        let animMore = false;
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
              animMore = true;
            }
          }
        }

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
    controls.addEventListener('start', () => {
      cameraPresetTargetRef.current = null;
    });
    controls.addEventListener('change', requestRender);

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

    const themeObserver = new MutationObserver(applyThemeColors);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    setWebglReady(true);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      const shared = new Set<THREE.Texture>([sedimentBumpTex]);
      disposeGroup(terrainGroup, shared);
      disposeGroup(cutGroup, shared);
      disposeGroup(frameGroup, shared);
      disposeGroup(markersGroup, shared);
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

  const primaryBreak =
    section.primaryBreakDistanceM !== null
      ? section.samples.find((s) => s.distanceM === section.primaryBreakDistanceM) ?? null
      : null;

  return (
    <div
      data-testid="bathymetry-slice-3d-panel"
      data-webgl-ready={webglReady ? 'true' : 'false'}
      data-azimuth={Math.round(castLine.azimuthDeg)}
      data-cutaway-open={cutawayOpen ? 'true' : 'false'}
      className={expanded ? 'flex h-full w-full flex-col gap-2.5' : 'space-y-2.5'}
    >
      {/* Inline header bar above canvas so narrow cards never suffer overlapping HUD badges */}
      {!expanded && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="font-mono text-[10px] text-slate-700 dark:text-slate-200 tabular-nums leading-tight">
            <div className="font-sans font-bold text-slate-900 dark:text-slate-100">
              Линия A → B · {section.lengthM} м
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              макс. {formatDepthRu(section.maxDepthM)} · азимут {Math.round(castLine.azimuthDeg)}°
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="toggle-cutaway-btn"
              aria-label={cutawayOpen ? 'Показать весь рельеф' : 'Раскрыть разрез дна'}
              title={cutawayOpen ? 'Показать обе стороны рельефа' : 'Раскрыть разрез по линии заброса'}
              onClick={() => setCutawayOpen((prev) => !prev)}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                cutawayOpen
                  ? 'border-amber-500 bg-amber-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              {cutawayOpen ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}
              <span>{cutawayOpen ? 'Разрез' : 'Весь'}</span>
            </button>

            <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              {(['iso', 'face', 'top'] as SliceCameraPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  data-testid={`slice-cam-${preset}`}
                  onClick={() => triggerCameraPreset(preset)}
                  className={`rounded-md px-1.5 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                    cameraPreset === preset
                      ? 'bg-sky-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset === 'iso' ? '3D' : preset === 'face' ? 'Торец' : 'Сверху'}
                </button>
              ))}
            </div>

            {onToggleExpand && (
              <button
                type="button"
                data-testid="expand-slice-3d-btn"
                aria-label="Развернуть 3D-разрез дна"
                onClick={onToggleExpand}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3D Cutaway Viewport */}
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950 ${
          expanded ? 'flex-1 min-h-[300px]' : heightClassName
        }`}
      >
        <div ref={canvasMountRef} className="h-full w-full" data-testid="bathymetry-slice-3d-canvas" />

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-4 text-center text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
            {webglError}
          </div>
        )}

        {/* Expanded fullscreen modal keeps spacious floating HUD overlays (no backdrop-blur over WebGL) */}
        {expanded && (
          <>
            <div className="pointer-events-none absolute top-2 left-2 rounded-lg border border-slate-200/90 bg-white/92 px-2.5 py-1 font-mono text-[10px] text-slate-800 shadow-xs dark:border-slate-700/80 dark:bg-slate-900/92 dark:text-slate-100 tabular-nums">
              <div className="font-sans font-bold">
                Линия A → B · {section.lengthM} м
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-300">
                макс. {formatDepthRu(section.maxDepthM)} · азимут {Math.round(castLine.azimuthDeg)}°
              </div>
            </div>

            <div className="absolute top-2 right-2 flex items-center gap-1">
              <button
                type="button"
                data-testid="toggle-cutaway-btn"
                aria-label={cutawayOpen ? 'Показать весь рельеф' : 'Раскрыть разрез дна'}
                title={cutawayOpen ? 'Показать обе стороны рельефа' : 'Раскрыть разрез по линии заброса'}
                onClick={() => setCutawayOpen((prev) => !prev)}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                  cutawayOpen
                    ? 'border-amber-500 bg-amber-600 text-white'
                    : 'border-slate-200/90 bg-white/92 text-slate-700 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900/92 dark:text-slate-200'
                }`}
              >
                {cutawayOpen ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}
                <span>{cutawayOpen ? 'Разрез' : 'Весь'}</span>
              </button>

              <div className="flex items-center rounded-lg border border-slate-200/90 bg-white/92 p-0.5 dark:border-slate-700/80 dark:bg-slate-900/92">
                {(['iso', 'face', 'top'] as SliceCameraPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    data-testid={`slice-cam-${preset}`}
                    onClick={() => triggerCameraPreset(preset)}
                    className={`rounded-md px-1.5 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                      cameraPreset === preset
                        ? 'bg-sky-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preset === 'iso' ? '3D' : preset === 'face' ? 'Торец' : 'Сверху'}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Bottom-left quick legend */}
        <div className="pointer-events-none absolute bottom-2 left-2 rounded-md border border-slate-200/90 bg-white/90 px-2 py-0.5 text-[9px] font-medium text-slate-700 dark:border-slate-700/80 dark:bg-slate-900/90 dark:text-slate-200">
          <span className="font-bold text-orange-700 dark:text-orange-300">A</span> заброс →{' '}
          <span className="font-bold text-sky-700 dark:text-sky-300">B</span> цель ·{' '}
          <span className="font-bold text-amber-700 dark:text-amber-300">◆</span> бровка
        </div>
      </div>

      {/* Cast Line Angle & Offset Controls */}
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/90 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-800/50">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-100">
            <Crosshair className="h-3.5 w-3.5 text-orange-600 shrink-0" aria-hidden="true" />
            <span>Линия заброса</span>
          </span>
          <div className="flex flex-wrap gap-1">
            {presets.map((p) => {
              const active =
                Math.abs(castLine.azimuthDeg - p.spec.azimuthDeg) < 2 &&
                Math.abs(castLine.offsetNorm - p.spec.offsetNorm) < 0.08;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`slice-preset-${p.id}`}
                  onClick={() => setCastLine(p.spec)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-orange-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Направление (азимут)</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {Math.round(castLine.azimuthDeg)}°
              </span>
            </div>
            <input
              type="range"
              aria-label="Угол линии заброса"
              data-testid="slice-azimuth-slider"
              min={0}
              max={180}
              step={5}
              value={castLine.azimuthDeg}
              onChange={(e) =>
                setCastLine((prev) => ({ ...prev, azimuthDeg: Number(e.target.value) }))
              }
              className="h-1.5 w-full cursor-pointer accent-orange-600"
            />
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Сдвиг разреза</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {castLine.offsetNorm >= 0 ? '+' : ''}
                {Math.round(castLine.offsetNorm * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Сдвиг линии разреза"
              data-testid="slice-offset-slider"
              min={-0.55}
              max={0.55}
              step={0.05}
              value={castLine.offsetNorm}
              onChange={(e) =>
                setCastLine((prev) => ({ ...prev, offsetNorm: Number(e.target.value) }))
              }
              className="h-1.5 w-full cursor-pointer accent-sky-700"
            />
          </label>
        </div>

        {/* Synced 2D Echo-Sounder Profile along Selected Cast Line A -> B */}
        <div className="border-t border-slate-200/80 pt-2 dark:border-slate-700/80">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
              <Mountain className="h-3 w-3 text-teal-600" aria-hidden="true" />
              Срез эхолота A → B
            </span>
            <span
              data-testid="slice-summary-readout"
              className="font-mono text-slate-600 dark:text-slate-300 tabular-nums"
            >
              {primaryBreak
                ? `бровка ${primaryBreak.distanceM} м (${formatDepthRu(primaryBreak.depthM)}) · `
                : ''}
              груз {section.recommendedJigLabel}
            </span>
          </div>

          <div className="h-[112px] w-full" data-testid="slice-2d-profile-chart">
            <ResponsiveContainer width="100%" height={108}>
              <AreaChart
                data={section.samples}
                margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="castSliceWaterGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="#0C4A6E" stopOpacity={0.72} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.45} />
                <XAxis
                  dataKey="distanceM"
                  type="number"
                  domain={[0, section.lengthM]}
                  tickFormatter={(v) => `${v} м`}
                  tick={{ fontSize: 9, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  reversed
                  domain={[0, Math.ceil(Math.max(2, section.maxDepthM + 0.5))]}
                  tickFormatter={(v) => `${v} м`}
                  tick={{ fontSize: 9, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                {profile.thermocline_depth_m !== null && (
                  <ReferenceLine
                    y={profile.thermocline_depth_m}
                    stroke="#D97706"
                    strokeDasharray="4 3"
                    strokeWidth={1.4}
                  />
                )}
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as CastLineCrossSection['samples'][number];
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[10px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {pt.distanceM} м · глубина {formatDepthRu(pt.depthM)}
                        </div>
                        <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                          у дна: {pt.tempCAtBottom.toFixed(1)}°C · O₂ {pt.oxygenAtBottom.toFixed(1)} мг/л
                        </div>
                        {pt.isBreakEdge && (
                          <div className="font-semibold text-amber-700 dark:text-amber-300">
                            Свал / бровка (уклон {pt.slopeDeg.toFixed(1)}°)
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="depthM"
                  stroke="#0284C7"
                  strokeWidth={2}
                  fill="url(#castSliceWaterGrad)"
                  isAnimationActive={false}
                />
                {primaryBreak && (
                  <ReferenceDot
                    x={primaryBreak.distanceM}
                    y={primaryBreak.depthM}
                    r={4.5}
                    fill="#F59E0B"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
