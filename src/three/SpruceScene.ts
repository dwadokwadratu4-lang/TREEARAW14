import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { THREEx } from '@ar-js-org/ar.js-threejs';
import {
  CHANNEL_ORDER,
  CHANNELS,
  CameraPresetId,
  ChannelId,
  SoilControls,
  TelemetryState,
  ViewMode,
} from '../types/telemetry';
import {
  createAuthorPlaqueTexture,
  createBarkTexture,
  createContactShadowTexture,
  createEsp32FaceplateTexture,
  createForestFloorTexture,
  createSoilCrossSectionTexture,
  drawStatusBoardCanvas,
  drawTelemetryBoardCanvas,
} from './proceduralTextures';

const _vec3 = new THREE.Vector3();
const _vec3b = new THREE.Vector3();
const _vec3c = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _trunkFocusVec = new THREE.Vector3(0, 1.5, 0);
const _gnomeStartPos = new THREE.Vector3(-2.15, 0.03, 1.85);
const _gnomePourPos = new THREE.Vector3(-0.54, 0.03, 0.50);
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _euler = new THREE.Euler();

export type ArTrackingStatus =
  | 'idle'
  | 'initializing'
  | 'searching'
  | 'tracking'
  | 'locked'
  | 'error';

interface CrownTier {
  group: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  heightRatio: number;
  baseRotationY: number;
}

interface NeedleParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  vz: number;
  rotSpeed: number;
  angle: number;
}

interface BeetleAgent {
  y: number;
  theta: number;
  speedY: number;
  speedTheta: number;
  phase: number;
}

interface TrapSwarmAgent {
  angle: number;
  radius: number;
  yOffset: number;
  angularSpeed: number;
  bobSpeed: number;
  phase: number;
}

interface SawdustParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  life: number;
}

interface BoardEntry {
  channelId: ChannelId;
  group: THREE.Group;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  frameMat: THREE.MeshStandardMaterial;
  worldPos: THREE.Vector3;
  normalDir: THREE.Vector3;
}

const TRAP_POS = new THREE.Vector3(1.95, 0, 1.65);

export const CAMERA_PRESETS: Record<
  CameraPresetId,
  { position: [number, number, number]; target: [number, number, number]; label: string }
> = {
  overview: {
    position: [0.35, 5.1, 13.2],
    target: [0, 2.05, 0],
    label: 'Widok ogólny',
  },
  crown: {
    position: [2.7, 5.4, 5.8],
    target: [0, 4.1, 0],
    label: 'Korona świerku',
  },
  trunk: {
    position: [1.7, 1.95, 2.75],
    target: [0, 1.35, 0],
    label: 'Pień i kora',
  },
  roots: {
    position: [0.75, 1.3, 4.45],
    target: [0.0, -0.58, 0.85],
    label: 'Przekrój gleby',
  },
  trap: {
    position: [3.65, 2.05, 3.85],
    target: [1.95, 1.08, 1.65],
    label: 'Pułapka feromonowa',
  },
  esp32: {
    position: [4.65, 2.35, 3.85],
    target: [3.08, 1.48, 0.28],
    label: 'ESP32 i kable',
  },
  meteo5m: {
    position: [-2.2, 2.1, 3.55],
    target: [-3.35, 1.45, 0.25],
    label: 'Stacja 5m',
  },
};

function createEmptyChannelMap<T>(): Record<ChannelId, T[]> {
  return {
    twd_pnia: [],
    dendrometr_korzenia: [],
    biopotencjal: [],
    bioimpedancja: [],
    kawitacja: [],
    vwc_10: [],
    vwc_60: [],
    tensiometr: [],
    temp_kory: [],
    vpd: [],
    opad_podkoronowy: [],
    voc_glebowy: [],
    suma_temp: [],
    pulapka_feromonowa: [],
  };
}

export class SpruceSceneManager {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;

  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();

  // Główna zwarta wyspa (osadzana w 3D lub na znaczniku HIRO w AR)
  private islandRoot = new THREE.Group();

  // Światło i atmosfera
  private sunLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private sunOrb!: THREE.Mesh;
  private skyBgColor = new THREE.Color('#6ba3d6');
  private fog!: THREE.FogExp2;

  // Świerk i czujniki
  private trunkMesh!: THREE.Mesh;
  private barkNormalTex!: THREE.CanvasTexture;
  private barkBeetleTex!: THREE.CanvasTexture;
  private trunkMaterial!: THREE.MeshStandardMaterial;
  private crownGroup = new THREE.Group();
  private crownTiers: CrownTier[] = [];
  private dendrometerGroup = new THREE.Group();
  private dendroPlunger!: THREE.Mesh;
  private dendroLedMat!: THREE.MeshStandardMaterial;

  // Pułapka feromonowa na korniki (Kanał 14)
  private trapGroup = new THREE.Group();
  private trapHighlightMat!: THREE.MeshStandardMaterial;
  private trapLureMat!: THREE.MeshStandardMaterial;
  private trapBeaconMat!: THREE.MeshStandardMaterial;
  private trapCapturedMesh!: THREE.Mesh;
  private trapSwarmMesh!: THREE.InstancedMesh;
  private trapSwarmAgents: TrapSwarmAgent[] = [];

  // Laserowa linia podświetlenia z tablicy telemetrycznej do wybranego czujnika / pułapki
  private laserBeamMesh!: THREE.Mesh;
  private laserGlowMesh!: THREE.Mesh;
  private laserBeamMat!: THREE.MeshBasicMaterial;
  private laserGlowMat!: THREE.MeshBasicMaterial;
  private channelAnchorPositions: Partial<Record<ChannelId, THREE.Vector3>> = {};

  // Zasilanie / ESP32
  private espLedMat!: THREE.MeshStandardMaterial;

  // Pierścień 15 lewitujących tablic 3D ("NASA dla drzewa": 14 kanałów + 15. tablica statusowa)
  private boardsRingGroup = new THREE.Group();
  private boardsVisibleTarget = true;
  private boardsRingScale = 1;
  private boards: Record<ChannelId, BoardEntry> = {} as Record<ChannelId, BoardEntry>;
  private statusBoard: {
    group: THREE.Group;
    canvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
    frameMat: THREE.MeshStandardMaterial;
    worldPos: THREE.Vector3;
  } | null = null;
  private lastBoardRenderTime = -1;
  private forceBoardsRefresh = true;

  // Kanałowe materiały kabli i czujników
  private channelCableMats: Record<ChannelId, THREE.MeshStandardMaterial[]> =
    createEmptyChannelMap();
  private channelSensorMats: Record<ChannelId, THREE.MeshStandardMaterial[]> =
    createEmptyChannelMap();
  private selectedChannel: ChannelId | null = null;

  // Efekty chorobowe i kornik na pniu
  private fallingNeedlesMesh!: THREE.InstancedMesh;
  private needleParticles: NeedleParticle[] = [];
  private beetlesMesh!: THREE.InstancedMesh;
  private beetleAgents: BeetleAgent[] = [];
  private sawdustMesh!: THREE.InstancedMesh;
  private sawdustParticles: SawdustParticle[] = [];

  // Dzięcioł czerwonoczuby (widoczny także w AR)
  private woodpeckerGroup = new THREE.Group();
  private woodpeckerBodyPivot = new THREE.Group();
  private woodpeckerLeftWing = new THREE.Group();
  private woodpeckerRightWing = new THREE.Group();
  private woodpeckerPhase: 'idle' | 'fly_in' | 'perched' | 'fly_out' = 'idle';
  private woodpeckerTimer = 0;
  private woodpeckerCooldown = 4.2;
  private woodpeckerLastTapIndex = -1;

  // Jeż na polanie (widoczny także w AR)
  private hedgehogGroup = new THREE.Group();
  private hedgehogLegs: THREE.Mesh[] = [];
  private hedgehogPhase: 'idle' | 'walk_forward' | 'sniff' | 'walk_back' = 'idle';
  private hedgehogTimer = 0;
  private hedgehogCooldown = 6.5;

  // Krasnal z wiadrem wody podczas suszy (widoczny także w AR)
  private gnomeGroup = new THREE.Group();
  private gnomeArmPivot = new THREE.Group();
  private gnomeLeftLeg!: THREE.Mesh;
  private gnomeRightLeg!: THREE.Mesh;
  private gnomeWaterStream!: THREE.Mesh;
  private gnomeSplashDrops: Array<{ mesh: THREE.Mesh; phase: number; angle: number }> = [];
  private gnomePhase: 'idle' | 'walk_in' | 'pour' | 'walk_out' = 'idle';
  private gnomeTimer = 0;
  private gnomeCooldown = 2.4;
  private gnomeSplashPlayed = false;

  // Post-processing (subtelna głębia ostrości DoF / Bokeh wyłącznie w trybie 3D)
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bokehPass: BokehPass | null = null;
  private outputPass: OutputPass | null = null;
  private dofEnabled = false;

  // Przejście kamery
  private cameraAnimating = false;
  private targetCamPos = new THREE.Vector3(...CAMERA_PRESETS.overview.position);
  private targetOrbit = new THREE.Vector3(...CAMERA_PRESETS.overview.target);

  // Stan symulacji i callbacki
  private telemetryRef: TelemetryState;
  private soilControlsRef: SoilControls = {
    soilTemp10: 14.5,
    soilMoisture10: 62,
    soilTemp60: 11.2,
    soilMoisture60: 68,
  };
  private onSelectChannel?: (channelId: ChannelId | null) => void;
  private onArStatusChange?: (status: ArTrackingStatus, message?: string) => void;
  private onWoodpeckerTap?: () => void;
  private onGnomeSplash?: () => void;

  // Tryb WebAR HIRO + blokada na stole + obracanie palcami wokół osi Y
  private viewMode: ViewMode = '3d';
  private arToolkitSource: any = null;
  private arToolkitContext: any = null;
  private arMarkerControls: any = null;
  private arSmoothedControls: any = null;
  private arRawMarkerGroup = new THREE.Group();
  private arSmoothedGroup = new THREE.Group();
  private arMediaStream: MediaStream | null = null;
  private arReady = false;
  private arWasMarkerVisible = false;
  private arLocked = false;
  private arTargetYaw = 0;
  private arCurrentYaw = 0;
  private isArDragging = false;
  private arDragLastX = 0;
  private arDragDistance = 0;
  private savedCamPos = new THREE.Vector3(...CAMERA_PRESETS.overview.position);
  private savedOrbitTarget = new THREE.Vector3(...CAMERA_PRESETS.overview.target);

  private disposables: Array<{ dispose: () => void }> = [];

  constructor(
    container: HTMLElement,
    initialTelemetry: TelemetryState,
    callbacks?: {
      onSelectChannel?: (channelId: ChannelId | null) => void;
      onArStatusChange?: (status: ArTrackingStatus, message?: string) => void;
      onWoodpeckerTap?: () => void;
      onGnomeSplash?: () => void;
    }
  ) {
    this.container = container;
    this.telemetryRef = initialTelemetry;
    this.onSelectChannel = callbacks?.onSelectChannel;
    this.onArStatusChange = callbacks?.onArStatusChange;
    this.onWoodpeckerTap = callbacks?.onWoodpeckerTap;
    this.onGnomeSplash = callbacks?.onGnomeSplash;

    this.isSoftwareGl = this.detectSoftwareWebGL();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.setClearAlpha(1);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this.skyBgColor;
    this.fog = new THREE.FogExp2('#6ba3d6', 0.02);
    this.scene.fog = this.fog;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.disposables.push(envTex);
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 140);
    this.camera.position.set(...CAMERA_PRESETS.overview.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...CAMERA_PRESETS.overview.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 24;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.addEventListener('start', () => {
      this.cameraAnimating = false;
    });

    this.scene.add(this.islandRoot);
    this.scene.add(this.arRawMarkerGroup);
    this.scene.add(this.arSmoothedGroup);
    this.arRawMarkerGroup.visible = false;
    this.arSmoothedGroup.visible = false;

    this.setupLighting();
    this.buildCompactIsland();
    this.buildSoilCutaway();
    this.buildSpruceTree();
    this.buildTreeAndSoilSensors();
    this.buildMeteoStation5m();
    this.buildEsp32AndImgw();
    this.buildPheromoneTrap();
    this.buildTelemetryWires();
    this.buildAuthorPlaque();
    this.buildBioEffects();
    this.buildWoodpecker();
    this.buildHedgehog();
    this.buildDroughtGnome();
    this.buildFloatingTelemetryRing();
    this.buildLaserBeam();

    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.bokehPass = new BokehPass(this.scene, this.camera, {
        focus: this.camera.position.distanceTo(_trunkFocusVec),
        aperture: 0.00055,
        maxblur: 0.004,
      });
      this.outputPass = new OutputPass();
      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.bokehPass);
      this.composer.addPass(this.outputPass);
      this.composer.setSize(width, height);
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.applyTelemetryVisuals(this.telemetryRef, 0);
    this.startLoop();
  }

  private detectSoftwareWebGL(): boolean {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private tagInteractive(
    obj: THREE.Object3D,
    channelId: ChannelId,
    kind: 'board' | 'sensor' | 'cable' | 'trap'
  ) {
    obj.userData.channelId = channelId;
    obj.userData.kind = kind;
    obj.traverse((child) => {
      child.userData.channelId = channelId;
      child.userData.kind = kind;
    });
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight('#b6dcff', '#3a2e22', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff4df', 2.0);
    this.sunLight.position.set(10, 12, 8);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 36;
    const d = 7.5;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight('#8bb8e8', 0.6);
    this.fillLight.position.set(-9, 6, -7);
    this.scene.add(this.fillLight);

    const sunGeo = this.track(new THREE.SphereGeometry(0.65, 20, 20));
    const sunMat = this.track(
      new THREE.MeshBasicMaterial({ color: '#fde68a', fog: false })
    );
    this.sunOrb = new THREE.Mesh(sunGeo, sunMat);
    this.scene.add(this.sunOrb);
  }

  private buildCompactIsland(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const floorTex = this.track(createForestFloorTexture(maxAniso));
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.92,
        metalness: 0.02,
      })
    );

    const islandRadius = 4.35;
    const halfCutRad = THREE.MathUtils.degToRad(40);
    const alphaLeft = Math.PI * 0.5 + halfCutRad;
    const alphaRight = Math.PI * 0.5 - halfCutRad;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(
      islandRadius * Math.cos(alphaLeft),
      islandRadius * Math.sin(alphaLeft)
    );
    shape.absarc(0, 0, islandRadius, alphaLeft, alphaRight + Math.PI * 2, false);
    shape.lineTo(0, 0);

    const topGeo = this.track(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.05,
        bevelSegments: 2,
        curveSegments: 52,
      })
    );
    topGeo.rotateX(Math.PI / 2);

    const uvAttr = topGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * 0.18, uvAttr.getY(i) * 0.18);
    }

    const islandTop = new THREE.Mesh(topGeo, floorMat);
    islandTop.position.y = 0.02;
    islandTop.receiveShadow = true;
    this.islandRoot.add(islandTop);

    const skirtMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#34261b',
        roughness: 0.95,
        metalness: 0.02,
      })
    );
    const skirtGeo = this.track(
      new THREE.CylinderGeometry(
        islandRadius - 0.06,
        islandRadius - 0.06,
        1.56,
        48,
        1,
        false,
        halfCutRad,
        Math.PI * 2 - halfCutRad * 2
      )
    );
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.position.y = -0.78;
    skirtMesh.receiveShadow = true;
    this.islandRoot.add(skirtMesh);

    const bgTrunkGeo = this.track(new THREE.CylinderGeometry(0.08, 0.14, 1.15, 8));
    const bgTrunkMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#3b2b20', roughness: 0.9 })
    );
    const bgCrownGeo = this.track(new THREE.ConeGeometry(0.64, 1.85, 8));
    const bgCrownMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#1b472b', roughness: 0.85 })
    );

    const bgTrees: Array<[number, number, number]> = [
      [-2.35, -2.55, 0.78],
      [-0.85, -3.15, 0.84],
      [1.05, -3.05, 0.74],
      [2.45, -2.4, 0.8],
    ];
    bgTrees.forEach(([tx, tz, sc]) => {
      const g = new THREE.Group();
      const tr = new THREE.Mesh(bgTrunkGeo, bgTrunkMat);
      tr.position.y = 0.56 * sc;
      tr.scale.setScalar(sc);
      tr.castShadow = true;

      const cr = new THREE.Mesh(bgCrownGeo, bgCrownMat);
      cr.position.y = 1.65 * sc;
      cr.scale.setScalar(sc);
      cr.castShadow = true;

      g.add(tr, cr);
      g.position.set(tx, 0, tz);
      this.islandRoot.add(g);
    });

    const shadowTex = this.track(createContactShadowTexture());
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      })
    );
    const addContactShadow = (x: number, z: number, r: number) => {
      const plane = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(r, r)),
        shadowMat
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(x, 0.032, z);
      this.islandRoot.add(plane);
    };
    addContactShadow(-3.35, 0.25, 1.2);
    addContactShadow(3.08, 0.28, 1.15);
    addContactShadow(-2.35, 0.95, 0.95);
    addContactShadow(TRAP_POS.x, TRAP_POS.z, 0.9);
    addContactShadow(-1.25, 0.82, 0.7);
  }

  private buildSoilCutaway(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const soilTex = this.track(createSoilCrossSectionTexture(maxAniso));
    const pitGroup = new THREE.Group();

    const halfCutRad = THREE.MathUtils.degToRad(40);
    const wallRadius = 4.28;
    const wallHeight = 1.56;
    const alphaLeft = Math.PI * 0.5 + halfCutRad;
    const alphaRight = Math.PI * 0.5 - halfCutRad;

    const wallMat = this.track(
      new THREE.MeshStandardMaterial({
        map: soilTex,
        roughness: 0.88,
        metalness: 0.03,
        side: THREE.DoubleSide,
      })
    );
    const wallGeo = this.track(new THREE.PlaneGeometry(wallRadius, wallHeight));

    const rightWall = new THREE.Mesh(wallGeo, wallMat);
    rightWall.position.set(
      wallRadius * 0.5 * Math.sin(halfCutRad),
      -wallHeight * 0.5,
      wallRadius * 0.5 * Math.cos(halfCutRad)
    );
    rightWall.rotation.y = halfCutRad - Math.PI * 0.5;
    rightWall.receiveShadow = true;
    pitGroup.add(rightWall);

    const leftWall = new THREE.Mesh(wallGeo, wallMat);
    leftWall.position.set(
      wallRadius * 0.5 * Math.sin(-halfCutRad),
      -wallHeight * 0.5,
      wallRadius * 0.5 * Math.cos(-halfCutRad)
    );
    leftWall.rotation.y = -halfCutRad - Math.PI * 0.5;
    leftWall.receiveShadow = true;
    pitGroup.add(leftWall);

    const makeWedgeShape = (r: number) => {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.lineTo(r * Math.cos(alphaRight), r * Math.sin(alphaRight));
      s.absarc(0, 0, r, alphaRight, alphaLeft, false);
      s.lineTo(0, 0);
      return s;
    };

    const floorGeo = this.track(
      new THREE.ShapeGeometry(makeWedgeShape(wallRadius))
    );
    floorGeo.rotateX(Math.PI / 2);
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#241911',
        roughness: 0.96,
        side: THREE.DoubleSide,
      })
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = -wallHeight;
    floorMesh.receiveShadow = true;
    pitGroup.add(floorMesh);

    const strataGeo = this.track(new THREE.ShapeGeometry(makeWedgeShape(2.45)));
    strataGeo.rotateX(Math.PI / 2);

    const layer10Mat = this.track(
      new THREE.MeshBasicMaterial({
        color: CHANNELS.vwc_10.color,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const layer60Mat = this.track(
      new THREE.MeshBasicMaterial({
        color: CHANNELS.vwc_60.color,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );

    const plane10 = new THREE.Mesh(strataGeo, layer10Mat);
    plane10.position.y = -0.28;
    plane10.renderOrder = 2;

    const plane60 = new THREE.Mesh(strataGeo, layer60Mat);
    plane60.position.y = -1.12;
    plane60.renderOrder = 2;

    pitGroup.add(plane10, plane60);

    const addDepthEdgeLine = (yDepth: number, colorHex: string) => {
      const pts = [
        new THREE.Vector3(
          wallRadius * Math.sin(-halfCutRad),
          yDepth,
          wallRadius * Math.cos(-halfCutRad)
        ),
        new THREE.Vector3(0, yDepth, 0),
        new THREE.Vector3(
          wallRadius * Math.sin(halfCutRad),
          yDepth,
          wallRadius * Math.cos(halfCutRad)
        ),
      ];
      const lineGeo = this.track(new THREE.BufferGeometry().setFromPoints(pts));
      const lineMat = this.track(
        new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.72,
        })
      );
      pitGroup.add(new THREE.Line(lineGeo, lineMat));
    };
    addDepthEdgeLine(-0.28, CHANNELS.vwc_10.color);
    addDepthEdgeLine(-1.12, CHANNELS.vwc_60.color);

    this.islandRoot.add(pitGroup);
  }

  private buildSpruceTree(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.barkNormalTex = this.track(createBarkTexture(maxAniso, false));
    this.barkBeetleTex = this.track(createBarkTexture(maxAniso, true));

    const trunkProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.4, -0.15),
      new THREE.Vector2(0.31, 0.15),
      new THREE.Vector2(0.25, 0.8),
      new THREE.Vector2(0.22, 1.5),
      new THREE.Vector2(0.18, 2.8),
      new THREE.Vector2(0.13, 4.2),
      new THREE.Vector2(0.08, 5.4),
      new THREE.Vector2(0.025, 6.25),
      new THREE.Vector2(0.0, 6.35),
    ];
    const trunkGeo = this.track(new THREE.LatheGeometry(trunkProfile, 24));
    this.trunkMaterial = this.track(
      new THREE.MeshStandardMaterial({
        map: this.barkNormalTex,
        roughness: 0.88,
        metalness: 0.02,
      })
    );
    this.trunkMesh = new THREE.Mesh(trunkGeo, this.trunkMaterial);
    this.trunkMesh.castShadow = true;
    this.trunkMesh.receiveShadow = true;
    this.islandRoot.add(this.trunkMesh);

    const rootMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#5a3d28',
        roughness: 0.85,
        metalness: 0.02,
      })
    );

    const rootPaths: Array<[number, number, number][][]> = [
      [
        [
          [0.08, 0.04, 0.12],
          [0.34, -0.14, 0.48],
          [0.62, -0.28, 0.92],
          [0.88, -0.44, 1.38],
        ],
        [
          [-0.08, 0.04, 0.12],
          [-0.32, -0.16, 0.52],
          [-0.58, -0.32, 0.96],
          [-0.84, -0.48, 1.42],
        ],
        [
          [0.02, 0.02, 0.14],
          [0.08, -0.2, 0.62],
          [0.14, -0.42, 1.12],
          [0.2, -0.68, 1.56],
        ],
        [
          [-0.14, 0.02, 0.04],
          [-0.36, -0.24, 0.34],
          [-0.64, -0.46, 0.68],
          [-0.88, -0.68, 0.98],
        ],
      ],
      [
        [
          [0.06, -0.06, 0.12],
          [0.2, -0.48, 0.46],
          [0.34, -0.96, 0.82],
          [0.48, -1.36, 1.15],
        ],
        [
          [-0.06, -0.06, 0.1],
          [-0.18, -0.52, 0.44],
          [-0.3, -1.04, 0.78],
          [-0.42, -1.4, 1.08],
        ],
        [
          [0.0, -0.08, 0.08],
          [0.02, -0.6, 0.28],
          [0.05, -1.14, 0.48],
          [0.08, -1.46, 0.68],
        ],
        [
          [0.12, -0.18, 0.14],
          [0.36, -0.64, 0.55],
          [0.54, -1.12, 0.92],
          [0.68, -1.38, 1.24],
        ],
        [
          [-0.04, -0.12, -0.04],
          [-0.1, -0.58, 0.12],
          [-0.14, -1.12, 0.36],
          [-0.18, -1.44, 0.54],
        ],
      ],
    ];

    rootPaths.forEach((groupPaths, groupIdx) => {
      groupPaths.forEach((pts) => {
        const curve = new THREE.CatmullRomCurve3(
          pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
        );
        const radius = groupIdx === 0 ? 0.052 : 0.042;
        const tubeGeo = this.track(
          new THREE.TubeGeometry(curve, 18, radius, 8, false)
        );

        const pos = tubeGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const v = new THREE.Vector3().fromBufferAttribute(pos, i);
          const tApprox = Math.min(1, v.length() / 1.5);
          const centerOnCurve = curve.getPoint(Math.min(1, tApprox));
          v.sub(centerOnCurve)
            .multiplyScalar(1 - tApprox * 0.72)
            .add(centerOnCurve);
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        tubeGeo.computeVertexNormals();

        const rootMesh = new THREE.Mesh(tubeGeo, rootMat);
        this.islandRoot.add(rootMesh);
      });
    });

    const tierCount = 11;
    for (let i = 0; i < tierCount; i++) {
      const ratio = i / (tierCount - 1);
      const y = 1.95 + ratio * 4.35;
      const radius = THREE.MathUtils.lerp(1.52, 0.22, Math.pow(ratio, 0.85));
      const height = THREE.MathUtils.lerp(1.02, 0.56, ratio);

      const tierGroup = new THREE.Group();
      tierGroup.position.set(0, y, 0);

      const mainMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#1e5b34',
          roughness: 0.78,
          metalness: 0.02,
          flatShading: true,
        })
      );
      const outerMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#256c3f',
          roughness: 0.74,
          metalness: 0.02,
          flatShading: true,
        })
      );

      const cone = new THREE.Mesh(
        this.track(new THREE.ConeGeometry(radius, height, 9, 1)),
        mainMat
      );
      cone.castShadow = true;
      cone.receiveShadow = true;
      tierGroup.add(cone);

      const branchCount = Math.max(
        4,
        Math.round(THREE.MathUtils.lerp(8, 4, ratio))
      );
      for (let b = 0; b < branchCount; b++) {
        const ang = (b / branchCount) * Math.PI * 2 + i * 0.55;
        const bRadius = radius * 0.42;
        const bLen = radius * 0.6;
        const branch = new THREE.Mesh(
          this.track(new THREE.ConeGeometry(bRadius, bLen, 6)),
          outerMat
        );
        branch.position.set(
          Math.cos(ang) * radius * 0.62,
          -height * 0.28,
          Math.sin(ang) * radius * 0.62
        );
        branch.rotation.z = -Math.cos(ang) * 1.15;
        branch.rotation.x = Math.sin(ang) * 1.15;
        branch.castShadow = true;
        tierGroup.add(branch);
      }

      this.crownGroup.add(tierGroup);
      this.crownTiers.push({
        group: tierGroup,
        materials: [mainMat, outerMat],
        heightRatio: ratio,
        baseRotationY: i * 0.45,
      });
    }

    this.islandRoot.add(this.crownGroup);
  }

  private createChannelSensorMat(
    channelId: ChannelId,
    metalness = 0.48
  ): THREE.MeshStandardMaterial {
    const color = CHANNELS[channelId].color;
    const mat = this.track(
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.24,
        roughness: 0.3,
        metalness,
      })
    );
    this.channelSensorMats[channelId].push(mat);
    return mat;
  }

  private buildTreeAndSoilSensors(): void {
    const steelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        roughness: 0.24,
        metalness: 0.88,
      })
    );
    const ceramicMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f1f5f9',
        roughness: 0.55,
        metalness: 0.05,
      })
    );

    // 1. TWD/MDS – DENDROMETR PNIA (#f59e0b)
    const dendroMat = this.createChannelSensorMat('twd_pnia', 0.68);
    const band = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.248, 0.02, 12, 36)),
      dendroMat
    );
    band.rotation.x = Math.PI / 2;
    this.dendrometerGroup.add(band);

    const housing = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.11, 0.14, 0.09)),
      dendroMat
    );
    housing.position.set(0.27, 0, 0.06);
    this.dendrometerGroup.add(housing);

    this.dendroPlunger = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 10)),
      steelMat
    );
    this.dendroPlunger.rotation.z = Math.PI / 2;
    this.dendroPlunger.position.set(0.23, 0, 0.06);
    this.dendrometerGroup.add(this.dendroPlunger);

    this.dendroLedMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 1.4,
      })
    );
    const led = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.016, 10, 10)),
      this.dendroLedMat
    );
    led.position.set(0.33, 0.04, 0.08);
    this.dendrometerGroup.add(led);

    this.dendrometerGroup.position.set(0, 1.38, 0);
    this.tagInteractive(this.dendrometerGroup, 'twd_pnia', 'sensor');
    this.islandRoot.add(this.dendrometerGroup);
    this.channelAnchorPositions.twd_pnia = new THREE.Vector3(0.27, 1.38, 0.06);

    // 2. DENDROMETR KORZENIA (#facc15) na głównym korzeniu w przekroju
    const rootDendroMat = this.createChannelSensorMat('dendrometr_korzenia', 0.6);
    const rootDendroGroup = new THREE.Group();
    const rdBand = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.056, 0.013, 10, 24)),
      rootDendroMat
    );
    const rdBox = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.075, 0.075, 0.06)),
      rootDendroMat
    );
    rdBox.position.set(0.07, 0.02, 0);
    rootDendroGroup.add(rdBand, rdBox);
    rootDendroGroup.position.set(0.14, -0.38, 1.02);
    this.tagInteractive(rootDendroGroup, 'dendrometr_korzenia', 'sensor');
    this.islandRoot.add(rootDendroGroup);
    this.channelAnchorPositions.dendrometr_korzenia = new THREE.Vector3(0.14, -0.38, 1.02);

    // 3. BIOPOTENCJAŁ PNIA/KORZENIA (#ec4899) – elektrody na szyi korzeniowej
    const bioPotMat = this.createChannelSensorMat('biopotencjal', 0.55);
    const bioPotGroup = new THREE.Group();
    const bpRing = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.325, 0.014, 10, 32)),
      bioPotMat
    );
    bpRing.rotation.x = Math.PI / 2;
    bioPotGroup.add(bpRing);
    [0.35, -0.65].forEach((ang) => {
      const elec = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.018, 0.012, 0.08, 10)),
        bioPotMat
      );
      elec.rotation.z = Math.PI / 2;
      elec.position.set(Math.cos(ang) * 0.33, 0, Math.sin(ang) * 0.33);
      elec.rotation.y = -ang;
      bioPotGroup.add(elec);
    });
    bioPotGroup.position.set(0, 0.16, 0);
    this.tagInteractive(bioPotGroup, 'biopotencjal', 'sensor');
    this.islandRoot.add(bioPotGroup);
    this.channelAnchorPositions.biopotencjal = new THREE.Vector3(0.31, 0.16, 0.11);

    // 4. BIOIMPEDANCJA PNIA (#a855f7) – czujnik na pniu (r = 0,88 z TWD)
    const bioImpMat = this.createChannelSensorMat('bioimpedancja', 0.5);
    const bioImpGroup = new THREE.Group();
    const biPlate = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.05, 0.11, 0.08)),
      bioImpMat
    );
    const biPin1 = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.007, 0.007, 0.06, 8)),
      steelMat
    );
    biPin1.rotation.z = Math.PI / 2;
    biPin1.position.set(-0.04, 0.025, 0);
    const biPin2 = biPin1.clone();
    biPin2.position.set(-0.04, -0.025, 0);
    bioImpGroup.add(biPlate, biPin1, biPin2);
    bioImpGroup.position.set(0.24, 1.72, 0.06);
    this.tagInteractive(bioImpGroup, 'bioimpedancja', 'sensor');
    this.islandRoot.add(bioImpGroup);
    this.channelAnchorPositions.bioimpedancja = new THREE.Vector3(0.24, 1.72, 0.06);

    // 5. KAWITACJA – KLIK/H (#f43f5e) – czujnik akustyczny na pniu
    const cavMat = this.createChannelSensorMat('kawitacja', 0.55);
    const cavGroup = new THREE.Group();
    const cavTransducer = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.042, 0.046, 0.06, 16)),
      cavMat
    );
    cavTransducer.rotation.z = Math.PI / 2;
    const cavWaveRing = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.052, 0.008, 8, 20)),
      cavMat
    );
    cavWaveRing.rotation.y = Math.PI / 2;
    cavWaveRing.position.x = 0.032;
    cavGroup.add(cavTransducer, cavWaveRing);
    cavGroup.position.set(0.275, 0.72, 0.09);
    cavGroup.rotation.y = -0.32;
    this.tagInteractive(cavGroup, 'kawitacja', 'sensor');
    this.islandRoot.add(cavGroup);
    this.channelAnchorPositions.kawitacja = new THREE.Vector3(0.275, 0.72, 0.09);

    // 9. TEMPERATURA KORY – PIEŃ N/S (#f97316)
    const barkMat = this.createChannelSensorMat('temp_kory', 0.42);
    const createBarkProbe = (angleRad: number) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.026, 0.026, 0.095, 14)),
        barkMat
      );
      body.rotation.z = Math.PI / 2;
      const tip = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 10)),
        steelMat
      );
      tip.rotation.z = Math.PI / 2;
      tip.position.x = -0.06;
      g.add(body, tip);

      const r = 0.265;
      g.position.set(Math.cos(angleRad) * r, 1.02, Math.sin(angleRad) * r);
      g.rotation.y = -angleRad;
      this.tagInteractive(g, 'temp_kory', 'sensor');
      this.islandRoot.add(g);
    };
    createBarkProbe(Math.PI * 0.22); // Południowa (S)
    createBarkProbe(Math.PI * 1.18); // Północna (N)
    this.channelAnchorPositions.temp_kory = new THREE.Vector3(
      Math.cos(Math.PI * 0.22) * 0.265,
      1.02,
      Math.sin(Math.PI * 0.22) * 0.265
    );

    // 10. VPD – TEMP. / WILG. POWIETRZA (#10b981) na wysokości korony / pnia
    const vpdMat = this.createChannelSensorMat('vpd', 0.4);
    const vpdGroup = new THREE.Group();
    const vpdShield = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 14)),
      vpdMat
    );
    const vpdCap = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.072, 0.04, 14)),
      ceramicMat
    );
    vpdCap.position.y = 0.075;
    vpdGroup.add(vpdShield, vpdCap);
    vpdGroup.position.set(-0.24, 2.02, 0.12);
    this.tagInteractive(vpdGroup, 'vpd', 'sensor');
    this.islandRoot.add(vpdGroup);
    this.channelAnchorPositions.vpd = new THREE.Vector3(-0.24, 2.02, 0.12);

    // 11. OPAD PODKORONOWY (#2dd4bf) – deszczomierz pod gałęziami świerka
    const rainMat = this.createChannelSensorMat('opad_podkoronowy', 0.45);
    const rainGroup = new THREE.Group();
    const rainStand = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.025, 0.032, 0.36, 10)),
      steelMat
    );
    rainStand.position.y = 0.18;
    const rainBucket = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.11, 0.095, 0.24, 16)),
      rainMat
    );
    rainBucket.position.y = 0.42;
    rainBucket.castShadow = true;
    const rainFunnel = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.118, 0.06, 16, 1, true)),
      steelMat
    );
    rainFunnel.rotation.x = Math.PI;
    rainFunnel.position.y = 0.56;
    rainGroup.add(rainStand, rainBucket, rainFunnel);
    rainGroup.position.set(-1.25, 0, 0.82);
    this.tagInteractive(rainGroup, 'opad_podkoronowy', 'sensor');
    this.islandRoot.add(rainGroup);
    this.channelAnchorPositions.opad_podkoronowy = new THREE.Vector3(-1.25, 0.48, 0.82);

    // 6. VWC GLEBY 10 CM (#06b6d4) & 7. VWC GLEBY 60 CM (#3b82f6)
    const moist10Mat = this.createChannelSensorMat('vwc_10', 0.45);
    const moist60Mat = this.createChannelSensorMat('vwc_60', 0.45);

    const createSoilMoistureFork = (
      x: number,
      y: number,
      z: number,
      mat: THREE.MeshStandardMaterial,
      channelId: ChannelId
    ) => {
      const g = new THREE.Group();
      const head = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.09, 0.06, 0.07)),
        mat
      );
      const prong1 = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8)),
        steelMat
      );
      prong1.rotation.z = Math.PI / 2;
      prong1.position.set(-0.09, 0, 0.017);
      const prong2 = prong1.clone();
      prong2.position.set(-0.09, 0, -0.017);
      g.add(head, prong1, prong2);
      g.position.set(x, y, z);
      this.tagInteractive(g, channelId, 'sensor');
      this.islandRoot.add(g);
    };

    createSoilMoistureFork(-0.34, -0.30, 0.98, moist10Mat, 'vwc_10');
    this.channelAnchorPositions.vwc_10 = new THREE.Vector3(-0.34, -0.30, 0.98);

    createSoilMoistureFork(-0.26, -1.14, 0.92, moist60Mat, 'vwc_60');
    this.channelAnchorPositions.vwc_60 = new THREE.Vector3(-0.26, -1.14, 0.92);

    // 8. TENSIOMETR GLEBY (#38bdf8) w strefie korzeniowej
    const tensioMat = this.createChannelSensorMat('tensiometr', 0.5);
    const tensioGroup = new THREE.Group();
    const tensioTube = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.022, 0.022, 0.42, 12)),
      steelMat
    );
    const tensioTip = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.02, 0.012, 0.08, 12)),
      ceramicMat
    );
    tensioTip.position.y = -0.24;
    const tensioGauge = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.048, 0.048, 0.032, 16)),
      tensioMat
    );
    tensioGauge.rotation.x = Math.PI / 2;
    tensioGauge.position.y = 0.22;
    tensioGroup.add(tensioTube, tensioTip, tensioGauge);
    tensioGroup.position.set(0.42, -0.52, 0.94);
    this.tagInteractive(tensioGroup, 'tensiometr', 'sensor');
    this.islandRoot.add(tensioGroup);
    this.channelAnchorPositions.tensiometr = new THREE.Vector3(0.42, -0.32, 0.94);

    // 12. VOC GLEBOWY – ETYLEN/CO2 (#84cc16) w strefie korzeniowej
    const vocMat = this.createChannelSensorMat('voc_glebowy', 0.45);
    const vocGroup = new THREE.Group();
    const vocChamber = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.042, 0.042, 0.13, 14)),
      vocMat
    );
    const vocRing = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.046, 0.008, 8, 18)),
      steelMat
    );
    vocRing.rotation.x = Math.PI / 2;
    vocRing.position.y = -0.04;
    vocGroup.add(vocChamber, vocRing);
    vocGroup.position.set(-0.46, -0.74, 0.88);
    this.tagInteractive(vocGroup, 'voc_glebowy', 'sensor');
    this.islandRoot.add(vocGroup);
    this.channelAnchorPositions.voc_glebowy = new THREE.Vector3(-0.46, -0.74, 0.88);
  }

  private buildMeteoStation5m(): void {
    const group = new THREE.Group();
    group.position.set(-3.35, 0, 0.25);

    const postMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#64748b',
        roughness: 0.4,
        metalness: 0.75,
      })
    );
    const boxMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.4,
        metalness: 0.28,
      })
    );

    const post = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.048, 0.058, 1.5, 14)),
      postMat
    );
    post.position.y = 0.75;
    post.castShadow = true;
    group.add(post);

    const housing = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.72, 0.68, 0.42)),
      boxMat
    );
    housing.position.y = 1.5;
    housing.castShadow = true;
    group.add(housing);

    // 13. SUMA TEMP. EFEKTYWNYCH (#ef4444) + VPD (#10b981) na stacji 5m
    const sumaTempMat = this.createChannelSensorMat('suma_temp', 0.35);
    const vpdStationMat = this.createChannelSensorMat('vpd', 0.35);

    const sumaNode = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.06, 16, 16)),
      sumaTempMat
    );
    sumaNode.position.set(0.18, 1.65, 0.235);
    this.tagInteractive(sumaNode, 'suma_temp', 'sensor');
    group.add(sumaNode);
    this.channelAnchorPositions.suma_temp = new THREE.Vector3(-3.17, 1.65, 0.485);

    const vpdNode = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.054, 16, 16)),
      vpdStationMat
    );
    vpdNode.position.set(0.18, 1.42, 0.235);
    this.tagInteractive(vpdNode, 'vpd', 'sensor');
    group.add(vpdNode);

    const roof = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.86, 0.05, 0.54)),
      postMat
    );
    roof.position.y = 1.88;
    roof.castShadow = true;
    group.add(roof);

    this.islandRoot.add(group);

    const lineMat = this.track(
      new THREE.LineDashedMaterial({
        color: CHANNELS.vpd.color,
        dashSize: 0.2,
        gapSize: 0.14,
        transparent: true,
        opacity: 0.65,
      })
    );
    const lineGeo = this.track(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-3.2, 0.04, 0.25),
        new THREE.Vector3(-1.45, 0.04, 0.25),
      ])
    );
    const distLine = new THREE.Line(lineGeo, lineMat);
    distLine.computeLineDistances();
    this.islandRoot.add(distLine);
  }

  private buildEsp32AndImgw(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const espGroup = new THREE.Group();
    espGroup.position.set(3.08, 0, 0.28);

    const poleMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#64748b',
        roughness: 0.35,
        metalness: 0.8,
      })
    );
    const bodyMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.42,
        metalness: 0.35,
      })
    );
    const faceplateTex = this.track(createEsp32FaceplateTexture(maxAniso));
    const faceplateMat = this.track(
      new THREE.MeshStandardMaterial({
        map: faceplateTex,
        roughness: 0.4,
        metalness: 0.15,
      })
    );

    const pole = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.052, 0.062, 1.4, 14)),
      poleMat
    );
    pole.position.y = 0.7;
    pole.castShadow = true;
    espGroup.add(pole);

    const box = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.06, 0.78, 0.38)),
      bodyMat
    );
    box.position.y = 1.48;
    box.castShadow = true;
    espGroup.add(box);

    const front = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(0.96, 0.68)),
      faceplateMat
    );
    front.position.set(0, 1.48, 0.195);
    espGroup.add(front);

    const antenna = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.015, 0.022, 0.42, 10)),
      poleMat
    );
    antenna.position.set(-0.38, 2.06, 0);
    espGroup.add(antenna);

    // Odbiornik danych regionalnych / kontekstowych na maszcie ESP32
    const loraMat = this.createChannelSensorMat('pulapka_feromonowa', 0.35);
    const loraPod = new THREE.Group();
    const podBody = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.052, 0.066, 0.12, 14)),
      loraMat
    );
    const podTip = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.044, 12, 12)),
      loraMat
    );
    podTip.position.y = 0.09;
    loraPod.add(podBody, podTip);
    loraPod.position.set(0.36, 1.94, 0);
    espGroup.add(loraPod);

    this.espLedMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 1.5,
      })
    );
    const led = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.024, 12, 12)),
      this.espLedMat
    );
    led.position.set(0.4, 1.78, 0.2);
    espGroup.add(led);

    this.islandRoot.add(espGroup);
  }

  /**
   * NOWY OBIEKT 3D: Leśna pułapka feromonowa na kornika drukarza (Kanał 14)
   * Złożona z drewnianego palika, ramienia, daszku przeciwdeszczowego, 4 segmentów lejków z otworami wlotowymi,
   * dyspensera feromonu, dolnego pojemnika zbiorczego oraz roju krążących chrząszczy kornika.
   */
  private buildPheromoneTrap(): void {
    this.trapGroup.position.copy(TRAP_POS);

    const woodMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#6b4a2f',
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    const steelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        roughness: 0.28,
        metalness: 0.85,
      })
    );
    const roofMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1b3d29',
        roughness: 0.55,
        metalness: 0.12,
      })
    );
    const funnelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#181f24',
        roughness: 0.42,
        metalness: 0.25,
      })
    );

    this.trapHighlightMat = this.createChannelSensorMat('pulapka_feromonowa', 0.35);
    this.trapHighlightMat.color.set('#223328');
    this.trapHighlightMat.emissive.set('#e879f9');
    this.trapHighlightMat.emissiveIntensity = 0.22;

    this.trapLureMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#f97316',
        emissiveIntensity: 0.45,
        roughness: 0.3,
      })
    );
    this.trapBeaconMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 0.9,
        roughness: 0.2,
      })
    );

    // 1. Drewniany palik osadzony w gruncie (bottom-center y=0)
    const stake = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.04, 0.048, 1.56, 10)),
      woodMat
    );
    stake.position.set(-0.2, 0.78, 0);
    stake.castShadow = true;
    stake.receiveShadow = true;
    this.trapGroup.add(stake);

    // Poziome ramię nośne
    const arm = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.38, 0.045, 0.05)),
      woodMat
    );
    arm.position.set(-0.04, 1.5, 0);
    arm.castShadow = true;
    this.trapGroup.add(arm);

    // Stalowy hak zawieszenia
    const hook = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.028, 0.006, 8, 16)),
      steelMat
    );
    hook.position.set(0.1, 1.44, 0);
    this.trapGroup.add(hook);

    // Zespół korpusu pułapki zawieszony na x = 0.1, z = 0
    const trapBody = new THREE.Group();
    trapBody.position.set(0.1, 1.08, 0);

    // Daszek ochronny (ciemnozielony)
    const cap = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.165, 0.095, 16)),
      roofMat
    );
    cap.position.y = 0.31;
    cap.castShadow = true;
    trapBody.add(cap);

    // Pierścień statusowy na szczycie pułapki (zmienia barwę przy wzroście P(atak))
    const beaconRing = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.145, 0.012, 8, 24)),
      this.trapBeaconMat
    );
    beaconRing.rotation.x = Math.PI / 2;
    beaconRing.position.y = 0.258;
    trapBody.add(beaconRing);

    // 4 segmenty lejkowe z wyraźnymi otworami wlotowymi pomiędzy nimi
    for (let s = 0; s < 4; s++) {
      const sy = 0.18 - s * 0.115;
      const funnel = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.125, 0.082, 0.075, 16, 1, true)),
        funnelMat
      );
      funnel.material.side = THREE.DoubleSide;
      funnel.position.y = sy;
      funnel.castShadow = true;
      trapBody.add(funnel);

      const rim = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(0.125, 0.009, 6, 18)),
        this.trapHighlightMat
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = sy + 0.036;
      trapBody.add(rim);
    }

    // 3 pionowe pręty nośne łączące segmenty (pozostawiają szczeliny wlotowe dla korników)
    for (let p = 0; p < 3; p++) {
      const ang = (p / 3) * Math.PI * 2;
      const rod = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.006, 0.006, 0.48, 8)),
        steelMat
      );
      rod.position.set(Math.cos(ang) * 0.118, 0.02, Math.sin(ang) * 0.118);
      trapBody.add(rod);
    }

    // Wewnętrzny dyspenser feromonowy
    const lureVial = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.018, 0.018, 0.13, 10)),
      this.trapLureMat
    );
    lureVial.position.y = 0.07;
    trapBody.add(lureVial);

    // Dolny półprzezroczysty pojemnik zbiorczy na odłowione korniki
    const cupMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#94a3b8',
        transparent: true,
        opacity: 0.42,
        roughness: 0.2,
        metalness: 0.1,
      })
    );
    const cup = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.084, 0.068, 0.19, 16)),
      cupMat
    );
    cup.position.y = -0.29;
    cup.castShadow = true;
    trapBody.add(cup);

    const cupBase = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16)),
      this.trapHighlightMat
    );
    cupBase.position.y = -0.39;
    trapBody.add(cupBase);

    // Masa odłowionych chrząszczy na dnie pojemnika
    const capturedMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1b110d',
        roughness: 0.7,
      })
    );
    this.trapCapturedMesh = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.066, 0.06, 0.08, 14)),
      capturedMat
    );
    this.trapCapturedMesh.position.y = -0.34;
    trapBody.add(this.trapCapturedMesh);

    this.trapGroup.add(trapBody);
    this.tagInteractive(this.trapGroup, 'pulapka_feromonowa', 'trap');
    this.islandRoot.add(this.trapGroup);
    this.channelAnchorPositions.pulapka_feromonowa = new THREE.Vector3(
      TRAP_POS.x + 0.1,
      1.15,
      TRAP_POS.z
    );

    // Rój ciemnych punktów (chrząszczy kornika drukarza) krążących wokół pułapki feromonowej
    const swarmCount = 42;
    const swarmGeo = this.track(new THREE.CapsuleGeometry(0.013, 0.022, 4, 6));
    const swarmMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#140c08',
        roughness: 0.3,
        metalness: 0.25,
      })
    );
    this.trapSwarmMesh = new THREE.InstancedMesh(swarmGeo, swarmMat, swarmCount);
    this.trapSwarmMesh.frustumCulled = false;
    this.trapSwarmMesh.visible = false;

    for (let i = 0; i < swarmCount; i++) {
      this.trapSwarmAgents.push({
        angle: Math.random() * Math.PI * 2,
        radius: 0.17 + Math.random() * 0.26,
        yOffset: -0.25 + Math.random() * 0.62,
        angularSpeed: (Math.random() > 0.2 ? 1 : -1) * (1.8 + Math.random() * 2.4),
        bobSpeed: 1.5 + Math.random() * 2.5,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.islandRoot.add(this.trapSwarmMesh);
  }

  private buildTelemetryWires(): void {
    const addCable = (
      points: [number, number, number][],
      channelId: ChannelId,
      radius = 0.013
    ) => {
      const colorHex = CHANNELS[channelId].color;
      const curve = new THREE.CatmullRomCurve3(
        points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
      );
      const geo = this.track(new THREE.TubeGeometry(curve, 28, radius, 7, false));
      const mat = this.track(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.22,
          roughness: 0.35,
          metalness: 0.25,
        })
      );
      this.channelCableMats[channelId].push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      this.tagInteractive(mesh, channelId, 'cable');
      this.islandRoot.add(mesh);
    };

    // 1. TWD/MDS pnia -> ESP32
    addCable(
      [
        [0.33, 1.38, 0.06],
        [1.25, 1.16, 0.22],
        [2.05, 1.32, 0.28],
        [2.55, 1.56, 0.24],
      ],
      'twd_pnia',
      0.015
    );

    // 2. Dendrometr korzenia -> ESP32
    addCable(
      [
        [0.21, -0.38, 1.02],
        [1.1, 0.1, 0.8],
        [2.05, 0.72, 0.45],
        [2.82, 1.1, 0.24],
      ],
      'dendrometr_korzenia'
    );

    // 3. Biopotencjał szyi korzeniowej -> ESP32
    addCable(
      [
        [0.33, 0.16, 0.11],
        [1.2, 0.35, 0.18],
        [2.1, 0.85, 0.24],
        [2.68, 1.22, 0.24],
      ],
      'biopotencjal'
    );

    // 4. Bioimpedancja pnia -> ESP32
    addCable(
      [
        [0.27, 1.72, 0.06],
        [1.3, 1.5, 0.18],
        [2.1, 1.52, 0.22],
        [2.55, 1.64, 0.22],
      ],
      'bioimpedancja'
    );

    // 5. Kawitacja – klik/h -> ESP32
    addCable(
      [
        [0.31, 0.72, 0.09],
        [1.25, 0.65, 0.2],
        [2.1, 0.98, 0.24],
        [2.64, 1.16, 0.24],
      ],
      'kawitacja'
    );

    // 6. VWC gleby 10 cm -> ESP32
    addCable(
      [
        [-0.3, -0.3, 0.98],
        [0.65, -0.04, 0.84],
        [1.85, 0.64, 0.46],
        [2.92, 1.1, 0.26],
      ],
      'vwc_10'
    );

    // 7. VWC gleby 60 cm -> ESP32
    addCable(
      [
        [-0.22, -1.14, 0.92],
        [0.72, -0.52, 0.78],
        [1.92, 0.56, 0.42],
        [3.04, 1.1, 0.28],
      ],
      'vwc_60'
    );

    // 8. Tensiometr gleby -> ESP32
    addCable(
      [
        [0.45, -0.32, 0.94],
        [1.42, 0.06, 0.72],
        [2.25, 0.68, 0.42],
        [3.16, 1.1, 0.26],
      ],
      'tensiometr'
    );

    // 9. Temperatura kory N/S -> ESP32
    addCable(
      [
        [0.23, 1.02, 0.17],
        [1.2, 0.88, 0.26],
        [2.05, 1.04, 0.28],
        [2.68, 1.1, 0.24],
      ],
      'temp_kory'
    );

    // 10. VPD (korona/pień i stacja 5m) -> ESP32
    addCable(
      [
        [-3.15, 1.42, 0.48],
        [-1.4, 1.24, 0.66],
        [0.6, 1.24, 0.88],
        [2.55, 1.48, 0.32],
      ],
      'vpd'
    );

    // 11. Opad podkoronowy -> ESP32
    addCable(
      [
        [-1.25, 0.28, 0.82],
        [-0.35, 0.15, 0.5],
        [1.4, 0.45, 0.34],
        [2.78, 1.1, 0.22],
      ],
      'opad_podkoronowy'
    );

    // 12. VOC glebowy -> ESP32
    addCable(
      [
        [-0.44, -0.74, 0.88],
        [0.62, -0.35, 0.72],
        [1.82, 0.5, 0.42],
        [3.24, 1.1, 0.26],
      ],
      'voc_glebowy'
    );

    // 13. Suma temp. efektywnych (stacja 5m) -> ESP32
    addCable(
      [
        [-3.15, 1.65, 0.48],
        [-1.4, 1.38, 0.62],
        [0.6, 1.36, 0.85],
        [2.55, 1.62, 0.32],
      ],
      'suma_temp'
    );

    // 14. Przewód łączący pułapkę feromonową -> ESP32
    addCable(
      [
        [TRAP_POS.x - 0.18, 0.14, TRAP_POS.z],
        [2.35, 0.12, 1.15],
        [2.85, 0.45, 0.58],
        [3.12, 1.1, 0.32],
      ],
      'pulapka_feromonowa',
      0.014
    );
  }

  private buildAuthorPlaque(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const plaqueTex = this.track(createAuthorPlaqueTexture(maxAniso));
    const group = new THREE.Group();
    group.position.set(-2.35, 0, 0.95);
    group.rotation.y = 0.44;

    const legMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.45,
        metalness: 0.7,
      })
    );
    const boardMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.4,
        metalness: 0.5,
      })
    );
    const faceMat = this.track(
      new THREE.MeshStandardMaterial({
        map: plaqueTex,
        roughness: 0.35,
        metalness: 0.15,
      })
    );

    [-0.48, 0.48].forEach((lx) => {
      const leg = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.024, 0.024, 0.68, 10)),
        legMat
      );
      leg.position.set(lx, 0.32, 0);
      leg.castShadow = true;
      group.add(leg);
    });

    const board = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.26, 0.54, 0.05)),
      boardMat
    );
    board.position.set(0, 0.68, 0.03);
    board.rotation.x = -0.32;
    board.castShadow = true;

    const face = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(1.22, 0.5)),
      faceMat
    );
    face.position.set(0, 0, 0.028);
    board.add(face);

    group.add(board);
    this.islandRoot.add(group);
  }

  private buildBioEffects(): void {
    const needleCount = 160;
    const needleGeo = this.track(new THREE.BoxGeometry(0.015, 0.09, 0.015));
    const needleMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#8c6239', roughness: 0.85 })
    );
    this.fallingNeedlesMesh = new THREE.InstancedMesh(
      needleGeo,
      needleMat,
      needleCount
    );
    this.fallingNeedlesMesh.frustumCulled = false;
    this.fallingNeedlesMesh.visible = false;

    for (let i = 0; i < needleCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const rad = 0.25 + Math.random() * 1.25;
      this.needleParticles.push({
        x: Math.cos(angle) * rad,
        y: 1.8 + Math.random() * 4.2,
        z: Math.sin(angle) * rad,
        vy: 0.45 + Math.random() * 0.75,
        vx: (Math.random() - 0.5) * 0.25,
        vz: (Math.random() - 0.5) * 0.25,
        rotSpeed: (Math.random() - 0.5) * 4,
        angle: Math.random() * Math.PI * 2,
      });
    }
    this.islandRoot.add(this.fallingNeedlesMesh);

    const beetleCount = 46;
    const beetleGeo = this.track(new THREE.CapsuleGeometry(0.018, 0.028, 4, 6));
    const beetleMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1b110d',
        roughness: 0.35,
        metalness: 0.2,
      })
    );
    this.beetlesMesh = new THREE.InstancedMesh(beetleGeo, beetleMat, beetleCount);
    this.beetlesMesh.frustumCulled = false;
    this.beetlesMesh.visible = false;

    for (let i = 0; i < beetleCount; i++) {
      this.beetleAgents.push({
        y: 0.2 + Math.random() * 2.5,
        theta: Math.random() * Math.PI * 2,
        speedY: (Math.random() > 0.3 ? 1 : -1) * (0.12 + Math.random() * 0.22),
        speedTheta: (Math.random() - 0.5) * 0.9,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.islandRoot.add(this.beetlesMesh);

    const sawdustCount = 90;
    const dustGeo = this.track(new THREE.DodecahedronGeometry(0.016, 0));
    const dustMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#d4a36a', roughness: 0.95 })
    );
    this.sawdustMesh = new THREE.InstancedMesh(dustGeo, dustMat, sawdustCount);
    this.sawdustMesh.frustumCulled = false;
    this.sawdustMesh.visible = false;

    for (let i = 0; i < sawdustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      this.sawdustParticles.push({
        x: Math.cos(a) * 0.28,
        y: 0.2 + Math.random() * 2.1,
        z: Math.sin(a) * 0.28,
        vy: 0.35 + Math.random() * 0.5,
        life: Math.random(),
      });
    }
    this.islandRoot.add(this.sawdustMesh);
  }

  /**
   * DZIĘCIOŁ CZERWONOCZUBY 3D (podpięty do islandRoot, widoczny także w AR)
   */
  private buildWoodpecker(): void {
    const blackMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.55 })
    );
    const whiteMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 })
    );
    const crestMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e11d48',
        emissive: '#be123c',
        emissiveIntensity: 0.18,
        roughness: 0.4,
      })
    );
    const beakMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.3, metalness: 0.35 })
    );

    // Korpus
    const torso = new THREE.Mesh(
      this.track(new THREE.CapsuleGeometry(0.062, 0.13, 6, 12)),
      blackMat
    );
    torso.rotation.x = Math.PI * 0.42;
    torso.castShadow = true;
    this.woodpeckerBodyPivot.add(torso);

    // Biały brzuch
    const chest = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.056, 12, 10)),
      whiteMat
    );
    chest.scale.set(0.88, 0.72, 1.35);
    chest.position.set(0, -0.024, 0.015);
    this.woodpeckerBodyPivot.add(chest);

    // Głowa + biały pas policzkowy
    const head = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.048, 12, 12)),
      blackMat
    );
    head.position.set(0, 0.055, 0.105);
    head.castShadow = true;
    this.woodpeckerBodyPivot.add(head);

    [-1, 1].forEach((side) => {
      const cheek = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(0.022, 8, 8)),
        whiteMat
      );
      cheek.scale.set(0.55, 0.75, 1.25);
      cheek.position.set(side * 0.036, 0.044, 0.112);
      this.woodpeckerBodyPivot.add(cheek);
    });

    // Wyraźny czerwony czubek na głowie
    const crestMain = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.026, 0.09, 8)),
      crestMat
    );
    crestMain.position.set(0, 0.105, 0.09);
    crestMain.rotation.x = -0.58;
    this.woodpeckerBodyPivot.add(crestMain);

    const crestTip = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.022, 8, 8)),
      crestMat
    );
    crestTip.position.set(0, 0.092, 0.108);
    this.woodpeckerBodyPivot.add(crestTip);

    // Dziób skierowany wzdłuż +Z
    const beak = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.014, 0.088, 8)),
      beakMat
    );
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.05, 0.175);
    this.woodpeckerBodyPivot.add(beak);

    // Sztywny ogon
    const tail = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.055, 0.014, 0.14)),
      blackMat
    );
    tail.position.set(0, -0.025, -0.145);
    tail.rotation.x = 0.25;
    this.woodpeckerBodyPivot.add(tail);

    // Skrzydła (lewe i prawe) z czarno-białymi prążkami
    const wingGeo = this.track(new THREE.BoxGeometry(0.18, 0.014, 0.11));
    const wingBarGeo = this.track(new THREE.BoxGeometry(0.11, 0.016, 0.042));

    const buildWing = (pivot: THREE.Group, sign: number) => {
      const feather = new THREE.Mesh(wingGeo, blackMat);
      feather.position.set(sign * 0.09, 0, -0.01);
      feather.castShadow = true;
      const bar = new THREE.Mesh(wingBarGeo, whiteMat);
      bar.position.set(sign * 0.085, 0.002, -0.005);
      pivot.add(feather, bar);
      pivot.position.set(sign * 0.042, 0.025, 0.01);
      this.woodpeckerBodyPivot.add(pivot);
    };
    buildWing(this.woodpeckerLeftWing, -1);
    buildWing(this.woodpeckerRightWing, 1);

    this.woodpeckerGroup.add(this.woodpeckerBodyPivot);
    this.woodpeckerGroup.visible = false;
    this.islandRoot.add(this.woodpeckerGroup);
  }

  /**
   * JEŻ NA POLANIE 3D (podpięty do islandRoot, widoczny także w AR)
   */
  private buildHedgehog(): void {
    const bodyMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#c4a484', roughness: 0.85 })
    );
    const spineMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.82 })
    );
    const darkMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.35 })
    );

    // Zaokrąglony tułów i jasny pyszczek (+Z)
    const belly = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.088, 14, 12)),
      bodyMat
    );
    belly.scale.set(0.95, 0.78, 1.32);
    belly.position.set(0, 0.068, 0);
    belly.castShadow = true;
    this.hedgehogGroup.add(belly);

    const snout = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.048, 0.1, 12)),
      bodyMat
    );
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.056, 0.13);
    this.hedgehogGroup.add(snout);

    const nose = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.015, 8, 8)),
      darkMat
    );
    nose.position.set(0, 0.056, 0.18);
    this.hedgehogGroup.add(nose);

    [-1, 1].forEach((side) => {
      const eye = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(0.011, 8, 8)),
        darkMat
      );
      eye.position.set(side * 0.026, 0.076, 0.112);
      this.hedgehogGroup.add(eye);
    });

    // Kolczasty pancerz z gęstych kolców skierowanych ku tyłowi
    const dome = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.092, 14, 10)),
      spineMat
    );
    dome.scale.set(0.98, 0.82, 1.24);
    dome.position.set(0, 0.082, -0.02);
    dome.castShadow = true;
    this.hedgehogGroup.add(dome);

    const quillGeo = this.track(new THREE.ConeGeometry(0.013, 0.058, 5));
    const quillRows = 4;
    for (let r = 0; r < quillRows; r++) {
      const lat = 0.28 + r * 0.32;
      const count = 7 + r * 2;
      for (let c = 0; c < count; c++) {
        const lon = ((c / count) - 0.5) * Math.PI * 1.45;
        const q = new THREE.Mesh(quillGeo, spineMat);
        const qx = Math.sin(lon) * Math.cos(lat) * 0.084;
        const qy = 0.082 + Math.sin(lat) * 0.072;
        const qz = -0.02 - Math.cos(lon) * Math.cos(lat) * 0.095;
        q.position.set(qx, qy, qz);
        q.rotation.x = -0.75 + lat * 0.35;
        q.rotation.z = -lon * 0.55;
        this.hedgehogGroup.add(q);
      }
    }

    // 4 małe łapki
    const legGeo = this.track(new THREE.CylinderGeometry(0.013, 0.011, 0.042, 8));
    const legCoords: Array<[number, number]> = [
      [-0.045, 0.055],
      [0.045, 0.055],
      [-0.048, -0.055],
      [0.048, -0.055],
    ];
    legCoords.forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, darkMat);
      leg.position.set(lx, 0.022, lz);
      this.hedgehogGroup.add(leg);
      this.hedgehogLegs.push(leg);
    });

    this.hedgehogGroup.visible = false;
    this.islandRoot.add(this.hedgehogGroup);
  }

  /**
   * HUMORYSTYCZNY KRASNAL Z WIADREM WODY PODCZAS SUSZY (podpięty do islandRoot, widoczny także w AR)
   */
  private buildDroughtGnome(): void {
    const tunicMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.72 })
    );
    const pantsMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.8 })
    );
    const bootMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#1f1612', roughness: 0.75 })
    );
    const skinMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f3c6a5', roughness: 0.65 })
    );
    const beardMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.85 })
    );
    const capMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.55 })
    );
    const beltMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.65 })
    );
    const woodBucketMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#854d0e', roughness: 0.78 })
    );
    const ironMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.35, metalness: 0.75 })
    );
    const waterMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.82,
        roughness: 0.15,
      })
    );

    // Nogi i buty
    const legGeo = this.track(new THREE.CylinderGeometry(0.036, 0.032, 0.15, 10));
    const bootGeo = this.track(new THREE.BoxGeometry(0.07, 0.048, 0.11));

    this.gnomeLeftLeg = new THREE.Mesh(legGeo, pantsMat);
    this.gnomeLeftLeg.position.set(-0.052, 0.11, 0);
    const leftBoot = new THREE.Mesh(bootGeo, bootMat);
    leftBoot.position.set(0, -0.075, 0.02);
    this.gnomeLeftLeg.add(leftBoot);

    this.gnomeRightLeg = new THREE.Mesh(legGeo, pantsMat);
    this.gnomeRightLeg.position.set(0.052, 0.11, 0);
    const rightBoot = new THREE.Mesh(bootGeo, bootMat);
    rightBoot.position.set(0, -0.075, 0.02);
    this.gnomeRightLeg.add(rightBoot);

    this.gnomeGroup.add(this.gnomeLeftLeg, this.gnomeRightLeg);

    // Tunika i pasek
    const tunic = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.095, 0.125, 0.24, 14)),
      tunicMat
    );
    tunic.position.y = 0.28;
    tunic.castShadow = true;
    this.gnomeGroup.add(tunic);

    const belt = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.114, 0.116, 0.036, 14)),
      beltMat
    );
    belt.position.y = 0.24;
    this.gnomeGroup.add(belt);

    // Głowa, nos i biała broda
    const head = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.085, 14, 12)),
      skinMat
    );
    head.position.set(0, 0.45, 0);
    head.castShadow = true;
    this.gnomeGroup.add(head);

    const nose = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.024, 10, 10)),
      skinMat
    );
    nose.position.set(0, 0.445, 0.082);
    this.gnomeGroup.add(nose);

    const beard = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.078, 0.16, 12)),
      beardMat
    );
    beard.rotation.x = Math.PI;
    beard.position.set(0, 0.36, 0.058);
    this.gnomeGroup.add(beard);

    // Charakterystyczna wysoka czerwona czapeczka
    const capBrim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.084, 0.018, 8, 18)),
      capMat
    );
    capBrim.rotation.x = Math.PI / 2;
    capBrim.position.set(0, 0.5, -0.005);
    this.gnomeGroup.add(capBrim);

    const capCone = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.088, 0.26, 14)),
      capMat
    );
    capCone.position.set(0, 0.62, -0.02);
    capCone.rotation.x = -0.18;
    capCone.castShadow = true;
    this.gnomeGroup.add(capCone);

    // Lewe ramię
    const leftArm = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.028, 0.025, 0.17, 10)),
      tunicMat
    );
    leftArm.position.set(-0.125, 0.31, 0.02);
    leftArm.rotation.z = 0.25;
    this.gnomeGroup.add(leftArm);

    // Prawe ramię + drewniane wiadro z wodą (pivot do przechylania)
    this.gnomeArmPivot.position.set(0.11, 0.36, 0.03);
    const rightArm = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.028, 0.025, 0.17, 10)),
      tunicMat
    );
    rightArm.position.set(0.02, -0.06, 0.04);
    rightArm.rotation.x = -0.55;
    this.gnomeArmPivot.add(rightArm);

    const bucketGroup = new THREE.Group();
    bucketGroup.position.set(0.03, -0.15, 0.12);

    const bucketBody = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.082, 0.062, 0.145, 14)),
      woodBucketMat
    );
    bucketBody.castShadow = true;
    bucketGroup.add(bucketBody);

    const hoop = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(0.076, 0.007, 8, 18)),
      ironMat
    );
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = 0.035;
    bucketGroup.add(hoop);

    const waterDisc = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.074, 0.074, 0.015, 14)),
      waterMat
    );
    waterDisc.position.y = 0.056;
    bucketGroup.add(waterDisc);

    this.gnomeArmPivot.add(bucketGroup);
    this.gnomeGroup.add(this.gnomeArmPivot);

    // Struga błękitnej wody wylewana na korzenie świerka
    const streamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.14, 0.26, 0.24),
      new THREE.Vector3(0.12, 0.2, 0.38),
      new THREE.Vector3(0.08, 0.08, 0.48),
      new THREE.Vector3(0.04, 0.01, 0.54),
    ]);
    this.gnomeWaterStream = new THREE.Mesh(
      this.track(new THREE.TubeGeometry(streamCurve, 16, 0.024, 8, false)),
      waterMat
    );
    this.gnomeWaterStream.visible = false;
    this.gnomeGroup.add(this.gnomeWaterStream);

    // Kropelki rozpryskującej się wody przy korzeniach
    const dropGeo = this.track(new THREE.SphereGeometry(0.016, 6, 6));
    for (let i = 0; i < 12; i++) {
      const drop = new THREE.Mesh(dropGeo, waterMat);
      drop.visible = false;
      this.gnomeGroup.add(drop);
      this.gnomeSplashDrops.push({
        mesh: drop,
        phase: (i / 12) * Math.PI * 2,
        angle: (i / 12) * Math.PI * 2,
      });
    }

    this.gnomeGroup.visible = false;
    this.islandRoot.add(this.gnomeGroup);
  }

  /**
   * Pierścień 15 lewitujących tablic telemetrycznych 3D (14 kanałów badawczych + 15. tablica statusowa)
   */
  private buildFloatingTelemetryRing(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const ringRadius = 5.05;

    this.islandRoot.add(this.boardsRingGroup);

    // 15 tablic co 24° (12°..348°), bez kolizji i z otwartym oknem frontowym na przekrój gleby
    const anglesDeg: Record<ChannelId, number> = {
      twd_pnia: 12,
      pulapka_feromonowa: 36, // Nad pułapką feromonową (ok. 49°) dla czytelnej linii laserowej
      dendrometr_korzenia: 60,
      biopotencjal: 84,
      bioimpedancja: 108,
      kawitacja: 132,
      vwc_10: 156,
      vwc_60: 180,
      tensiometr: 204,
      temp_kory: 228,
      vpd: 252,
      opad_podkoronowy: 276,
      voc_glebowy: 300,
      suma_temp: 324,
    };

    const boardGeo = this.track(new THREE.PlaneGeometry(1.38, 0.92));
    const backingGeo = this.track(new THREE.BoxGeometry(1.42, 0.96, 0.03));

    CHANNEL_ORDER.forEach((channelId, idx) => {
      const rad = THREE.MathUtils.degToRad(anglesDeg[channelId]);
      const bx = Math.sin(rad) * ringRadius;
      const bz = Math.cos(rad) * ringRadius;
      const boardY = idx % 2 === 0 ? 3.45 : 3.92;

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 336;
      drawTelemetryBoardCanvas(
        canvas,
        channelId,
        this.telemetryRef,
        this.soilControlsRef,
        false
      );

      const texture = this.track(new THREE.CanvasTexture(canvas));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.max(1, maxAniso);

      const group = new THREE.Group();
      group.position.set(bx, boardY, bz);

      const lookOutTarget = new THREE.Vector3(bx * 2.1, boardY - 0.35, bz * 2.1);
      group.lookAt(lookOutTarget);

      const frameMat = this.track(
        new THREE.MeshStandardMaterial({
          color: CHANNELS[channelId].color,
          emissive: CHANNELS[channelId].color,
          emissiveIntensity: 0.25,
          transparent: true,
          opacity: 0.22,
          roughness: 0.2,
          metalness: 0.6,
        })
      );

      const backing = new THREE.Mesh(backingGeo, frameMat);
      backing.position.z = -0.02;

      const faceMat = this.track(
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          opacity: 0.96,
          side: THREE.DoubleSide,
        })
      );
      const face = new THREE.Mesh(boardGeo, faceMat);

      group.add(backing, face);
      this.tagInteractive(group, channelId, 'board');
      this.boardsRingGroup.add(group);

      const worldPos = new THREE.Vector3(bx, boardY, bz);
      const normalDir = new THREE.Vector3(bx, 0, bz).normalize();

      this.boards[channelId] = {
        channelId,
        group,
        canvas,
        texture,
        frameMat,
        worldPos,
        normalDir,
      };
    });

    // 15. Tablica statusowa (348°)
    const statusRad = THREE.MathUtils.degToRad(348);
    const sbx = Math.sin(statusRad) * ringRadius;
    const sbz = Math.cos(statusRad) * ringRadius;
    const statusY = 3.68;

    const statusCanvas = document.createElement('canvas');
    statusCanvas.width = 512;
    statusCanvas.height = 336;
    drawStatusBoardCanvas(statusCanvas, this.telemetryRef);

    const statusTexture = this.track(new THREE.CanvasTexture(statusCanvas));
    statusTexture.colorSpace = THREE.SRGBColorSpace;
    statusTexture.anisotropy = Math.max(1, maxAniso);

    const statusGroup = new THREE.Group();
    statusGroup.position.set(sbx, statusY, sbz);
    statusGroup.lookAt(new THREE.Vector3(sbx * 2.1, statusY - 0.35, sbz * 2.1));

    const statusFrameMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#10b981',
        emissive: '#f59e0b',
        emissiveIntensity: 0.32,
        transparent: true,
        opacity: 0.32,
        roughness: 0.2,
        metalness: 0.65,
      })
    );

    const statusBacking = new THREE.Mesh(backingGeo, statusFrameMat);
    statusBacking.position.z = -0.02;

    const statusFaceMat = this.track(
      new THREE.MeshBasicMaterial({
        map: statusTexture,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
      })
    );
    const statusFace = new THREE.Mesh(boardGeo, statusFaceMat);
    statusGroup.add(statusBacking, statusFace);
    this.boardsRingGroup.add(statusGroup);

    this.statusBoard = {
      group: statusGroup,
      canvas: statusCanvas,
      texture: statusTexture,
      frameMat: statusFrameMat,
      worldPos: new THREE.Vector3(sbx, statusY, sbz),
    };
  }

  private buildLaserBeam(): void {
    const beamGeo = this.track(new THREE.CylinderGeometry(0.011, 0.011, 1, 8));
    this.laserBeamMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#e879f9',
        transparent: true,
        opacity: 0.95,
      })
    );
    this.laserBeamMesh = new THREE.Mesh(beamGeo, this.laserBeamMat);
    this.laserBeamMesh.visible = false;
    this.islandRoot.add(this.laserBeamMesh);

    const glowGeo = this.track(new THREE.CylinderGeometry(0.032, 0.032, 1, 8));
    this.laserGlowMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#e879f9',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    this.laserGlowMesh = new THREE.Mesh(glowGeo, this.laserGlowMat);
    this.laserGlowMesh.visible = false;
    this.islandRoot.add(this.laserGlowMesh);
  }

  public setBoardsVisible(visible: boolean): void {
    this.boardsVisibleTarget = visible;
  }

  public setDofEnabled(enabled: boolean): void {
    this.dofEnabled = enabled;
  }

  public setTelemetry(state: TelemetryState): void {
    this.telemetryRef = state;
  }

  public setSoilControls(soil: SoilControls): void {
    this.soilControlsRef = soil;
    this.forceBoardsRefresh = true;
  }

  public setSelectedChannel(channelId: ChannelId | null): void {
    this.selectedChannel = channelId;
    this.forceBoardsRefresh = true;
  }

  public focusBoard(channelId: ChannelId): void {
    if (this.viewMode === 'ar') return;
    if (channelId === 'pulapka_feromonowa') {
      // Kadrowanie obejmujące jednocześnie pułapkę feromonową, linię laserową i ekran kanału 14
      this.targetOrbit.set(2.35, 2.15, 2.45);
      this.targetCamPos.set(5.4, 3.6, 6.4);
      this.cameraAnimating = true;
      return;
    }

    const entry = this.boards[channelId];
    if (!entry) return;

    const camDist = 2.4;
    this.targetOrbit.copy(entry.worldPos);
    this.targetCamPos
      .copy(entry.worldPos)
      .addScaledVector(entry.normalDir, camDist);
    this.targetCamPos.y = entry.worldPos.y + 0.12;
    this.cameraAnimating = true;
  }

  public focusPreset(presetId: CameraPresetId): void {
    if (this.viewMode === 'ar') return;
    const p = CAMERA_PRESETS[presetId];
    this.targetCamPos.set(...p.position);
    this.targetOrbit.set(...p.target);
    this.cameraAnimating = true;
  }

  public setArLocked(locked: boolean): boolean {
    if (this.viewMode !== 'ar') return false;
    if (locked) {
      if (!this.arSmoothedGroup.visible && !this.arWasMarkerVisible) {
        return false;
      }
      this.arLocked = true;
      this.arSmoothedGroup.visible = true;
      this.onArStatusChange?.(
        'locked',
        'Zablokowano na stole — przesuwaj palcem poziomo, aby obracać świerk'
      );
      return true;
    } else {
      this.arLocked = false;
      this.onArStatusChange?.(
        this.arWasMarkerVisible ? 'tracking' : 'searching',
        this.arWasMarkerVisible
          ? 'Znacznik HIRO wykryty — przesuwaj palcem, aby obracać świerk'
          : 'Skieruj kamerę na czarny znacznik HIRO'
      );
      return false;
    }
  }

  public async setViewMode(mode: ViewMode): Promise<void> {
    if (this.viewMode === mode) return;
    this.viewMode = mode;

    if (mode === 'ar') {
      this.savedCamPos.copy(this.camera.position);
      this.savedOrbitTarget.copy(this.controls.target);

      this.cameraAnimating = false;
      this.isArDragging = false;
      this.arDragDistance = 0;
      this.controls.enabled = false;

      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.camera.position.set(0, 0, 0);
      this.camera.quaternion.identity();
      this.camera.scale.set(1, 1, 1);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);

      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearAlpha(0);

      const canvas = this.renderer.domElement;
      canvas.style.position = 'fixed';
      canvas.style.inset = '0';
      canvas.style.width = '100vw';
      canvas.style.height = '100vh';
      canvas.style.margin = '0';
      canvas.style.objectFit = 'cover';
      canvas.style.pointerEvents = 'auto';
      canvas.style.touchAction = 'none';
      this.renderer.setSize(w, h, false);

      this.arLocked = false;
      this.arTargetYaw = 0;
      this.arCurrentYaw = 0;

      this.arSmoothedGroup.add(this.islandRoot);
      this.arSmoothedGroup.position.set(0, 0, 0);
      this.arSmoothedGroup.quaternion.identity();
      this.arSmoothedGroup.scale.set(1, 1, 1);
      this.islandRoot.position.set(0, 0.24, 0);
      this.islandRoot.rotation.set(0, 0, 0);
      this.islandRoot.scale.setScalar(0.155);
      this.arSmoothedGroup.visible = false;
      this.arRawMarkerGroup.visible = false;

      this.initArTracking();
    } else {
      this.teardownArTracking();
      this.arLocked = false;
      this.arTargetYaw = 0;
      this.arCurrentYaw = 0;
      this.isArDragging = false;
      this.arDragDistance = 0;
      this.cameraAnimating = false;

      this.scene.add(this.islandRoot);
      this.islandRoot.position.set(0, 0, 0);
      this.islandRoot.rotation.set(0, 0, 0);
      this.islandRoot.scale.set(1, 1, 1);
      this.islandRoot.visible = true;

      this.scene.background = this.skyBgColor;
      this.scene.fog = this.fog;
      this.renderer.setClearAlpha(1);

      const canvas = this.renderer.domElement;
      canvas.style.position = 'static';
      canvas.style.inset = 'auto';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.margin = '0';
      canvas.style.objectFit = '';
      canvas.style.pointerEvents = 'auto';
      canvas.style.touchAction = 'none';

      const w = Math.max(1, this.container.clientWidth || window.innerWidth);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      this.renderer.setSize(w, h);
      this.composer?.setSize(w, h);
      if (this.bokehPass) {
        (this.bokehPass.uniforms as Record<string, THREE.IUniform>).aspect.value = w / h;
      }
      this.camera.position.set(...CAMERA_PRESETS.overview.position);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();

      this.controls.enabled = true;
      this.controls.target.set(0, 1.5, 0);
      this.controls.update();
    }
  }

  private handleVideoMetadata = (): void => {
    this.syncArResize();
  };

  private initArTracking(): void {
    this.teardownArTracking();
    this.arReady = false;
    this.arWasMarkerVisible = false;
    this.onArStatusChange?.(
      'initializing',
      'Uruchamianie tylnej kamery telefonu...'
    );

    const sourceWidth = 640;
    const sourceHeight = 480;

    const arSource = new THREEx.ArToolkitSource({
      sourceType: 'webcam',
      sourceWidth,
      sourceHeight,
    });
    this.arToolkitSource = arSource;

    const onCameraInit = (e: Event) => {
      const detail = (e as CustomEvent<{ stream: MediaStream }>).detail;
      if (detail?.stream) {
        if (this.viewMode !== 'ar' || this.disposed) {
          detail.stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.arMediaStream = detail.stream;
      }
    };
    window.addEventListener('camera-init', onCameraInit, { once: true });

    arSource.init(
      () => {
        if (this.viewMode !== 'ar' || this.disposed) {
          this.teardownArTracking();
          return;
        }

        const videoEl = arSource.domElement as HTMLVideoElement;
        if (videoEl) {
          videoEl.style.position = 'fixed';
          videoEl.style.inset = '0';
          videoEl.style.width = '100vw';
          videoEl.style.height = '100vh';
          videoEl.style.maxWidth = 'none';
          videoEl.style.maxHeight = 'none';
          videoEl.style.margin = '0';
          videoEl.style.objectFit = 'cover';
          videoEl.style.zIndex = '1';
          videoEl.style.pointerEvents = 'none';
          videoEl.style.display = 'block';
          videoEl.setAttribute('playsinline', 'true');
          videoEl.addEventListener('loadedmetadata', this.handleVideoMetadata, {
            once: true,
          });
        }

        const arContext = new THREEx.ArToolkitContext({
          cameraParametersUrl: '/ar/camera_para.dat',
          detectionMode: 'mono',
        });
        this.arToolkitContext = arContext;

        arContext.init(() => {
          if (this.viewMode !== 'ar' || this.disposed) return;
          this.arReady = true;
          this.onArStatusChange?.(
            'searching',
            'Skieruj kamerę na czarny znacznik HIRO'
          );
          this.syncArResize();
        });

        this.arMarkerControls = new THREEx.ArMarkerControls(
          arContext,
          this.arRawMarkerGroup,
          {
            type: 'pattern',
            patternUrl: '/ar/patt.hiro',
            changeMatrixMode: 'modelViewMatrix',
            smooth: true,
            smoothCount: 5,
            smoothTolerance: 0.01,
            smoothThreshold: 2,
          }
        );

        this.arSmoothedControls = new THREEx.ArSmoothedControls(
          this.arSmoothedGroup,
          {
            lerpPosition: 0.45,
            lerpQuaternion: 0.32,
            lerpScale: 0.5,
            lerpStepDelay: 1 / 60,
            minVisibleDelay: 0.0,
            minUnvisibleDelay: 0.35,
          }
        );

        this.syncArResize();
        setTimeout(() => this.syncArResize(), 300);
      },
      (err: { name?: string; message?: string }) => {
        this.onArStatusChange?.(
          'error',
          err?.message ||
            'Brak dostępu do kamery. Zezwól na dostęp do aparatu lub przetestuj na urządzeniu z kamerą.'
        );
      }
    );
  }

  private syncArResize(): void {
    if (this.viewMode !== 'ar') return;
    try {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);

      const videoEl =
        (this.arToolkitSource?.domElement as HTMLVideoElement | undefined) ||
        (document.getElementById('arjs-video') as HTMLVideoElement | null);
      if (videoEl) {
        videoEl.style.position = 'fixed';
        videoEl.style.inset = '0';
        videoEl.style.width = '100vw';
        videoEl.style.height = '100vh';
        videoEl.style.maxWidth = 'none';
        videoEl.style.maxHeight = 'none';
        videoEl.style.margin = '0';
        videoEl.style.objectFit = 'cover';
        videoEl.style.zIndex = '1';
        videoEl.style.pointerEvents = 'none';
        videoEl.style.display = 'block';
      }

      const canvas = this.renderer.domElement;
      canvas.style.position = 'fixed';
      canvas.style.inset = '0';
      canvas.style.width = '100vw';
      canvas.style.height = '100vh';
      canvas.style.margin = '0';
      canvas.style.objectFit = 'cover';
      canvas.style.pointerEvents = 'auto';
      canvas.style.touchAction = 'none';

      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;

      if (this.arToolkitContext?.arController) {
        this.camera.projectionMatrix.copy(
          this.arToolkitContext.getProjectionMatrix()
        );
        const videoAspect =
          videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0
            ? videoEl.videoWidth / videoEl.videoHeight
            : 4 / 3;
        const screenAspect = w / h;
        if (screenAspect < videoAspect) {
          this.camera.projectionMatrix.elements[0] *= videoAspect / screenAspect;
        } else if (screenAspect > videoAspect) {
          this.camera.projectionMatrix.elements[5] *= screenAspect / videoAspect;
        }
      } else {
        this.camera.updateProjectionMatrix();
      }
    } catch {
      // ignore if video metadata not yet ready
    }
  }

  private teardownArTracking(): void {
    this.arReady = false;
    this.arWasMarkerVisible = false;

    if (this.arMediaStream) {
      this.arMediaStream.getTracks().forEach((track) => track.stop());
      this.arMediaStream = null;
    }

    const videos = new Set<HTMLVideoElement>();
    const byId = document.getElementById('arjs-video') as HTMLVideoElement | null;
    if (byId) videos.add(byId);
    if (this.arToolkitSource?.domElement instanceof HTMLVideoElement) {
      videos.add(this.arToolkitSource.domElement);
    }
    document.querySelectorAll('video').forEach((v) => videos.add(v));

    videos.forEach((videoEl) => {
      videoEl.removeEventListener('loadedmetadata', this.handleVideoMetadata);
      const stream = videoEl.srcObject as MediaStream | null;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      videoEl.pause();
      videoEl.srcObject = null;
      videoEl.style.pointerEvents = 'none';
      videoEl.style.display = 'none';
      videoEl.remove();
    });

    const errorPopup = document.getElementById('error-popup');
    errorPopup?.remove();

    if (this.arMarkerControls) {
      try {
        this.arMarkerControls.dispose();
      } catch {
        // ignore
      }
      this.arMarkerControls = null;
    }

    this.arToolkitContext = null;
    this.arToolkitSource = null;
    this.arSmoothedControls = null;
    this.arRawMarkerGroup.visible = false;
    this.arSmoothedGroup.visible = false;
    this.onArStatusChange?.('idle');
  }

  private applyTelemetryVisuals(state: TelemetryState, dt: number): void {
    const elapsed = this.clock.elapsedTime;

    // 1. Cykl dnia i nocy
    const dayBlend = THREE.MathUtils.clamp((state.sunElevation + 0.18) / 0.65, 0, 1);

    const nightSky = _colorA.set('#0b1322');
    const dawnSky = _colorB.set('#d98a5f');
    const noonSky = new THREE.Color('#6ca8de');

    if (state.sunElevation > 0 && state.sunElevation < 0.32) {
      const goldenT = state.sunElevation / 0.32;
      this.skyBgColor
        .copy(nightSky)
        .lerp(dawnSky, 0.6)
        .lerp(noonSky, goldenT * 0.75);
    } else if (state.sunElevation >= 0.32) {
      this.skyBgColor
        .copy(dawnSky)
        .lerp(noonSky, Math.min(1, (state.sunElevation - 0.15) / 0.5));
    } else {
      this.skyBgColor.copy(nightSky);
    }

    if (this.viewMode === '3d') {
      this.scene.background = this.skyBgColor;
      this.fog.color.copy(this.skyBgColor);
    }

    const sunDist = 18;
    const sunElevAngle = Math.max(-0.25, state.sunElevation) * (Math.PI * 0.42);
    const sunX =
      Math.cos(state.sunAzimuthRad) * Math.cos(sunElevAngle) * sunDist * 0.75 + 4;
    const sunY = Math.sin(sunElevAngle) * sunDist + 1.5;
    const sunZ =
      Math.sin(state.sunAzimuthRad * 0.5 + 0.85) *
      Math.cos(sunElevAngle) *
      sunDist *
      0.65;

    this.sunLight.position.set(sunX, Math.max(2.5, sunY), sunZ);
    this.sunOrb.position.set(sunX * 2.2, Math.max(-4, sunY * 2.2), sunZ * 2.2);
    this.sunOrb.visible = this.viewMode === '3d' && state.sunElevation > -0.15;

    const sunWarmColor = _colorA
      .set('#ffaa66')
      .lerp(_colorB.set('#fff5e4'), dayBlend);
    this.sunLight.color.copy(sunWarmColor);
    this.sunLight.intensity =
      state.sunElevation > -0.05 ? 0.65 + dayBlend * 1.65 : 0.4;
    this.hemiLight.intensity = 0.36 + dayBlend * 0.52;
    this.fillLight.intensity = 0.28 + dayBlend * 0.35;

    // 2. Praca dendrometru i oddychanie pnia
    const trunkRadialScale = 1 + state.trunkScaleDelta;
    this.trunkMesh.scale.set(trunkRadialScale, 1, trunkRadialScale);
    const bandScale = 1 + state.trunkScaleDelta * 1.1;
    this.dendrometerGroup.scale.set(bandScale, 1, bandScale);
    this.dendroPlunger.position.x = 0.215 + state.trunkScaleDelta * 1.6;
    this.dendroLedMat.emissive.set(
      state.treeState === 'DOBRY'
        ? '#10b981'
        : state.treeState === 'ZŁY'
          ? '#f59e0b'
          : '#ef4444'
    );

    // 3. Kolorowanie korony wg zdrowia drzewa
    const healthNorm = state.health / 100;
    const healthyInner = _colorA.set('#1a5632');
    const healthyOuter = _colorB.set('#277443');
    const stressedYellow = new THREE.Color('#a38c34');
    const dyingBrown = new THREE.Color('#744729');
    const deadGrey = new THREE.Color('#5b4c42');

    const windSway = Math.sin(elapsed * 1.15) * 0.018;

    this.crownTiers.forEach((tier) => {
      const damageProgress = THREE.MathUtils.clamp(
        (1 - healthNorm) * 1.35 + tier.heightRatio * 0.25 * (1 - healthNorm),
        0,
        1
      );

      tier.materials.forEach((mat, matIdx) => {
        const baseGreen = matIdx === 0 ? healthyInner : healthyOuter;
        if (damageProgress < 0.45) {
          const t = damageProgress / 0.45;
          mat.color.copy(baseGreen).lerp(stressedYellow, t);
        } else if (damageProgress < 0.78) {
          const t = (damageProgress - 0.45) / 0.33;
          mat.color.copy(stressedYellow).lerp(dyingBrown, t);
        } else {
          const t = (damageProgress - 0.78) / 0.22;
          mat.color.copy(dyingBrown).lerp(deadGrey, t);
        }
      });

      tier.group.rotation.z = windSway * (0.4 + tier.heightRatio * 0.9);
      tier.group.rotation.y =
        tier.baseRotationY + Math.cos(elapsed * 0.8 + tier.heightRatio) * 0.012;
    });

    // 4. Tekstura pnia i dioda ESP32
    const targetBark = state.beetleInfestation
      ? this.barkBeetleTex
      : this.barkNormalTex;
    if (this.trunkMaterial.map !== targetBark) {
      this.trunkMaterial.map = targetBark;
      this.trunkMaterial.needsUpdate = true;
    }

    this.espLedMat.emissive.set(
      state.beetleInfestation || state.treeState === 'FATALNY'
        ? Math.sin(elapsed * 6) > 0
          ? '#ef4444'
          : '#7f1d1d'
        : '#10b981'
    );

    // 5. Pierścień 15 lewitujących tablic telemetrycznych
    const shouldRefreshBoards =
      this.forceBoardsRefresh || elapsed - this.lastBoardRenderTime >= 0.5;
    if (shouldRefreshBoards) {
      this.lastBoardRenderTime = elapsed;
      this.forceBoardsRefresh = false;
      CHANNEL_ORDER.forEach((cid) => {
        const entry = this.boards[cid];
        if (!entry) return;
        const isSel = this.selectedChannel === cid;
        drawTelemetryBoardCanvas(
          entry.canvas,
          cid,
          state,
          this.soilControlsRef,
          isSel
        );
        entry.texture.needsUpdate = true;
      });
      if (this.statusBoard) {
        drawStatusBoardCanvas(this.statusBoard.canvas, state);
        this.statusBoard.texture.needsUpdate = true;
      }
    }

    this.boardsRingScale = THREE.MathUtils.damp(
      this.boardsRingScale,
      this.boardsVisibleTarget ? 1 : 0.001,
      12,
      dt || 0.016
    );
    this.boardsRingGroup.scale.setScalar(this.boardsRingScale);
    this.boardsRingGroup.visible = this.boardsRingScale > 0.025;

    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 6.5);
    CHANNEL_ORDER.forEach((cid, idx) => {
      const isSel = this.selectedChannel === cid;
      const entry = this.boards[cid];
      if (entry) {
        entry.group.position.y =
          entry.worldPos.y + Math.sin(elapsed * 1.4 + idx * 0.9) * 0.045;
        entry.frameMat.emissiveIntensity = isSel ? 0.95 + pulse * 0.9 : 0.25;
        entry.frameMat.opacity = isSel ? 0.55 : 0.2;
      }

      this.channelCableMats[cid].forEach((m) => {
        m.emissiveIntensity = isSel ? 1.15 + pulse * 1.35 : 0.2;
      });
      this.channelSensorMats[cid].forEach((m) => {
        m.emissiveIntensity = isSel ? 1.1 + pulse * 1.1 : 0.22;
      });
    });

    if (this.statusBoard) {
      this.statusBoard.group.position.y =
        this.statusBoard.worldPos.y + Math.sin(elapsed * 1.4 + 14 * 0.9) * 0.045;
      this.statusBoard.frameMat.emissiveIntensity =
        state.beetleInfestation || state.treeState === 'FATALNY'
          ? 0.55 + pulse * 0.5
          : 0.32;
    }

    // 6. Pułapka feromonowa na korniki (Kanał 14): podświetlenie P(atak) + rój chrząszczy + pojemnik
    const pAttackNorm = THREE.MathUtils.clamp(
      state.beetleAttackProbPct / 100,
      0,
      1
    );
    const trapSelected = this.selectedChannel === 'pulapka_feromonowa';

    // Podświetlenie pułapki na pomarańczowo/czerwono przy wzroście P(atak)
    if (pAttackNorm >= 0.6) {
      this.trapHighlightMat.emissive.set('#ef4444');
      this.trapBeaconMat.emissive.set('#ef4444');
      this.trapHighlightMat.emissiveIntensity =
        (trapSelected ? 1.25 : 0.65) + pulse * 0.65;
    } else if (pAttackNorm >= 0.32) {
      this.trapHighlightMat.emissive.set('#f97316');
      this.trapBeaconMat.emissive.set('#f97316');
      this.trapHighlightMat.emissiveIntensity =
        (trapSelected ? 1.05 : 0.42) + pulse * 0.35;
    } else {
      this.trapHighlightMat.emissive.set('#e879f9');
      this.trapBeaconMat.emissive.set('#10b981');
      this.trapHighlightMat.emissiveIntensity = trapSelected
        ? 0.95 + pulse * 0.6
        : 0.22;
    }
    this.trapLureMat.emissiveIntensity = 0.35 + pAttackNorm * 1.15;

    // Wysokość masy odłowionych osobników w dolnym pojemniku
    const fillScale = THREE.MathUtils.clamp(state.beetleTrapCount / 220, 0.15, 1.8);
    this.trapCapturedMesh.scale.set(1, fillScale, 1);

    // Rój chrząszczy wokół pułapki feromonowej
    const swarmIntensity = THREE.MathUtils.clamp(
      (state.beetleAttackProbPct - 14) / 70,
      0,
      1
    );
    const activeSwarmCount = Math.round(
      swarmIntensity * this.trapSwarmAgents.length
    );
    this.trapSwarmMesh.visible = activeSwarmCount > 0;
    if (activeSwarmCount > 0) {
      const speedMul = 0.7 + swarmIntensity * 1.45;
      for (let i = 0; i < this.trapSwarmAgents.length; i++) {
        if (i >= activeSwarmCount) {
          _scale.setScalar(0);
          _mat4.compose(_vec3.set(0, -10, 0), _quat, _scale);
          this.trapSwarmMesh.setMatrixAt(i, _mat4);
          continue;
        }
        const a = this.trapSwarmAgents[i];
        a.angle += a.angularSpeed * speedMul * dt;
        const r = a.radius + Math.sin(elapsed * 2.4 + a.phase) * 0.04;
        const bx = TRAP_POS.x + 0.1 + Math.cos(a.angle) * r;
        const by = 1.08 + a.yOffset + Math.sin(elapsed * a.bobSpeed + a.phase) * 0.06;
        const bz = TRAP_POS.z + Math.sin(a.angle) * r;
        _vec3.set(bx, by, bz);
        _quat.setFromEuler(
          _euler.set(Math.PI * 0.35, -a.angle, Math.sin(elapsed * 6 + a.phase) * 0.25)
        );
        _scale.setScalar(1);
        _mat4.compose(_vec3, _quat, _scale);
        this.trapSwarmMesh.setMatrixAt(i, _mat4);
      }
      this.trapSwarmMesh.instanceMatrix.needsUpdate = true;
    }

    // 7. Laserowa linia podświetlenia od wybranej tablicy 3D do jej czujnika / pułapki
    const showLaser =
      this.selectedChannel !== null &&
      this.boardsVisibleTarget &&
      Boolean(this.boards[this.selectedChannel]) &&
      Boolean(this.channelAnchorPositions[this.selectedChannel]);

    this.laserBeamMesh.visible = showLaser;
    this.laserGlowMesh.visible = showLaser;

    if (showLaser && this.selectedChannel) {
      const boardEntry = this.boards[this.selectedChannel];
      const targetAnchor = this.channelAnchorPositions[this.selectedChannel]!;
      const boardPos = boardEntry.group.position;

      _vec3.copy(boardPos);
      _vec3b.copy(targetAnchor);
      const dist = _vec3.distanceTo(_vec3b);
      _vec3c.copy(_vec3).add(_vec3b).multiplyScalar(0.5);

      const dir = _vec3b.sub(_vec3).normalize();
      _quat.setFromUnitVectors(_upVec, dir);

      this.laserBeamMesh.position.copy(_vec3c);
      this.laserBeamMesh.quaternion.copy(_quat);
      this.laserBeamMesh.scale.set(1, dist, 1);

      this.laserGlowMesh.position.copy(_vec3c);
      this.laserGlowMesh.quaternion.copy(_quat);
      this.laserGlowMesh.scale.set(1, dist, 1);

      const beamColor =
        this.selectedChannel === 'pulapka_feromonowa' && pAttackNorm >= 0.45
          ? '#ef4444'
          : CHANNELS[this.selectedChannel].color;
      this.laserBeamMat.color.set(beamColor);
      this.laserGlowMat.color.set(beamColor);
      this.laserBeamMat.opacity = 0.72 + pulse * 0.28;
      this.laserGlowMat.opacity = 0.16 + pulse * 0.2;
    }

    // 8. Opadanie igieł
    const showNeedles = state.treeState === 'FATALNY' || state.health < 45;
    this.fallingNeedlesMesh.visible = showNeedles;
    if (showNeedles) {
      const count =
        state.treeState === 'FATALNY'
          ? this.needleParticles.length
          : Math.floor(this.needleParticles.length * 0.3);
      for (let i = 0; i < this.needleParticles.length; i++) {
        const p = this.needleParticles[i];
        if (i >= count) {
          _scale.setScalar(0);
          _mat4.compose(_vec3.set(0, -10, 0), _quat, _scale);
          this.fallingNeedlesMesh.setMatrixAt(i, _mat4);
          continue;
        }
        p.y -= p.vy * dt;
        p.x += (p.vx + Math.sin(elapsed + i) * 0.15) * dt;
        p.z += p.vz * dt;
        p.angle += p.rotSpeed * dt;
        if (p.y < 0.04) {
          const ang = Math.random() * Math.PI * 2;
          const rad = 0.25 + Math.random() * 1.25;
          p.x = Math.cos(ang) * rad;
          p.y = 2.4 + Math.random() * 3.6;
          p.z = Math.sin(ang) * rad;
        }
        _vec3.set(p.x, p.y, p.z);
        _quat.setFromEuler(_euler.set(p.angle, p.angle * 0.7, p.angle * 0.5));
        _scale.setScalar(1);
        _mat4.compose(_vec3, _quat, _scale);
        this.fallingNeedlesMesh.setMatrixAt(i, _mat4);
      }
      this.fallingNeedlesMesh.instanceMatrix.needsUpdate = true;
    }

    // 9. Kornik drukarz na pniu + trociny
    this.beetlesMesh.visible = state.beetleInfestation;
    this.sawdustMesh.visible = state.beetleInfestation;

    if (state.beetleInfestation) {
      for (let i = 0; i < this.beetleAgents.length; i++) {
        const b = this.beetleAgents[i];
        b.y += b.speedY * dt;
        b.theta += b.speedTheta * dt;
        if (b.y > 2.8) b.y = 0.2;
        if (b.y < 0.2) b.y = 2.8;

        const r =
          THREE.MathUtils.lerp(0.3, 0.18, b.y / 2.8) * trunkRadialScale + 0.01;
        _vec3.set(Math.cos(b.theta) * r, b.y, Math.sin(b.theta) * r);
        _quat.setFromEuler(
          _euler.set(
            Math.sin(elapsed * 8 + b.phase) * 0.15,
            -b.theta,
            b.speedY > 0 ? 0.2 : Math.PI - 0.2
          )
        );
        _scale.setScalar(1);
        _mat4.compose(_vec3, _quat, _scale);
        this.beetlesMesh.setMatrixAt(i, _mat4);
      }
      this.beetlesMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.sawdustParticles.length; i++) {
        const s = this.sawdustParticles[i];
        s.y -= s.vy * dt;
        if (s.y < 0.03) {
          const a = Math.random() * Math.PI * 2;
          const h = 0.35 + Math.random() * 2.1;
          const r = THREE.MathUtils.lerp(0.3, 0.19, h / 2.8) + 0.025;
          s.x = Math.cos(a) * r;
          s.y = h;
          s.z = Math.sin(a) * r;
        }
        _vec3.set(s.x, s.y, s.z);
        _quat.identity();
        _scale.setScalar(0.8 + (i % 3) * 0.25);
        _mat4.compose(_vec3, _quat, _scale);
        this.sawdustMesh.setMatrixAt(i, _mat4);
      }
      this.sawdustMesh.instanceMatrix.needsUpdate = true;
    }

    // 10. Animacja leśnych gości (dzięcioł czerwonoczuby, jeż, krasnal podczas suszy)
    this.updateWoodpecker(dt, elapsed, trunkRadialScale);
    this.updateHedgehog(dt, elapsed);
    this.updateDroughtGnome(dt, state, elapsed);
  }

  private updateWoodpecker(dt: number, elapsed: number, trunkRadialScale: number): void {
    if (this.woodpeckerPhase === 'idle') {
      this.woodpeckerGroup.visible = false;
      this.woodpeckerCooldown -= dt;
      if (this.woodpeckerCooldown <= 0) {
        this.woodpeckerPhase = 'fly_in';
        this.woodpeckerTimer = 0;
        this.woodpeckerLastTapIndex = -1;
      }
      return;
    }

    this.woodpeckerGroup.visible = true;
    this.woodpeckerTimer += dt;

    const perchX = 0.24 * trunkRadialScale + 0.05;
    const perchY = 2.15;
    const perchZ = 0.14 * trunkRadialScale + 0.04;

    if (this.woodpeckerPhase === 'fly_in') {
      const dur = 3.2;
      const t = Math.min(1, this.woodpeckerTimer / dur);
      const ease = 1 - Math.pow(1 - t, 2);

      const angle = THREE.MathUtils.lerp(-Math.PI * 1.15, 0.52, ease);
      const radius = THREE.MathUtils.lerp(2.55, 0.29 * trunkRadialScale + 0.06, ease);
      const y = THREE.MathUtils.lerp(4.1, perchY, ease) + Math.sin(t * Math.PI * 3) * 0.16 * (1 - t);

      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      this.woodpeckerGroup.position.set(x, y, z);

      // Kierunek lotu wzdłuż stycznej spirali
      const nextAngle = angle + 0.05;
      const nextX = Math.cos(nextAngle) * radius;
      const nextZ = Math.sin(nextAngle) * radius;
      _vec3.set(nextX, y, nextZ);
      this.woodpeckerGroup.lookAt(_vec3);

      // Machanie skrzydłami
      const flap = Math.sin(elapsed * 26) * 0.72;
      this.woodpeckerLeftWing.rotation.z = flap;
      this.woodpeckerRightWing.rotation.z = -flap;
      this.woodpeckerBodyPivot.rotation.set(0, 0, Math.sin(elapsed * 8) * 0.08);

      if (t >= 1) {
        this.woodpeckerPhase = 'perched';
        this.woodpeckerTimer = 0;
        this.woodpeckerLastTapIndex = -1;
      }
    } else if (this.woodpeckerPhase === 'perched') {
      const dur = 3.6;
      const t = Math.min(1, this.woodpeckerTimer / dur);

      this.woodpeckerGroup.position.set(perchX, perchY, perchZ);
      _vec3.set(0, perchY + 0.12, 0);
      this.woodpeckerGroup.lookAt(_vec3);

      // Złożone skrzydła na pniu
      this.woodpeckerLeftWing.rotation.z = -0.35;
      this.woodpeckerRightWing.rotation.z = 0.35;

      // Dwie serie stukania dziobem w pień
      const inBurst1 = t > 0.16 && t < 0.42;
      const inBurst2 = t > 0.58 && t < 0.84;
      if (inBurst1 || inBurst2) {
        const tapClock = Math.floor(this.woodpeckerTimer * 12);
        const peck = Math.abs(Math.sin(this.woodpeckerTimer * Math.PI * 12));
        this.woodpeckerBodyPivot.rotation.set(peck * 0.38, 0, 0);
        if (tapClock !== this.woodpeckerLastTapIndex) {
          this.woodpeckerLastTapIndex = tapClock;
          this.onWoodpeckerTap?.();
        }
      } else {
        this.woodpeckerBodyPivot.rotation.set(-0.22, Math.sin(elapsed * 3) * 0.18, 0);
      }

      if (t >= 1) {
        this.woodpeckerPhase = 'fly_out';
        this.woodpeckerTimer = 0;
      }
    } else if (this.woodpeckerPhase === 'fly_out') {
      const dur = 2.6;
      const t = Math.min(1, this.woodpeckerTimer / dur);
      const ease = t * t * (3 - 2 * t);

      const angle = THREE.MathUtils.lerp(0.52, Math.PI * 1.45, ease);
      const radius = THREE.MathUtils.lerp(0.32, 3.9, ease);
      const y = THREE.MathUtils.lerp(perchY, 5.6, ease) + Math.sin(t * Math.PI * 2) * 0.14;

      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      this.woodpeckerGroup.position.set(x, y, z);

      const nextAngle = angle + 0.05;
      _vec3.set(Math.cos(nextAngle) * radius, y + 0.06, Math.sin(nextAngle) * radius);
      this.woodpeckerGroup.lookAt(_vec3);

      const flap = Math.sin(elapsed * 26) * 0.75;
      this.woodpeckerLeftWing.rotation.z = flap;
      this.woodpeckerRightWing.rotation.z = -flap;
      this.woodpeckerBodyPivot.rotation.set(0, 0, 0);

      if (t >= 1) {
        this.woodpeckerPhase = 'idle';
        this.woodpeckerCooldown = 24;
        this.woodpeckerGroup.visible = false;
      }
    }
  }

  private updateHedgehog(dt: number, elapsed: number): void {
    if (this.hedgehogPhase === 'idle') {
      this.hedgehogGroup.visible = false;
      this.hedgehogCooldown -= dt;
      if (this.hedgehogCooldown <= 0) {
        this.hedgehogPhase = 'walk_forward';
        this.hedgehogTimer = 0;
      }
      return;
    }

    this.hedgehogGroup.visible = true;
    this.hedgehogTimer += dt;

    // Trasa po obrzeżu zielonej polany obok pułapki feromonowej (z dala od wykopu -40°..+40°)
    const pathRadius = 2.26;
    const startDeg = 138;
    const stopDeg = 54;

    if (this.hedgehogPhase === 'walk_forward') {
      const dur = 8.5;
      const t = Math.min(1, this.hedgehogTimer / dur);
      const deg = THREE.MathUtils.lerp(startDeg, stopDeg, t);
      const rad = THREE.MathUtils.degToRad(deg);

      const x = Math.sin(rad) * pathRadius;
      const z = Math.cos(rad) * pathRadius;
      this.hedgehogGroup.position.set(x, 0.03, z);

      const aheadRad = THREE.MathUtils.degToRad(deg - 3);
      _vec3.set(Math.sin(aheadRad) * pathRadius, 0.03, Math.cos(aheadRad) * pathRadius);
      this.hedgehogGroup.lookAt(_vec3);
      this.hedgehogGroup.rotation.z = Math.sin(elapsed * 9) * 0.04;

      this.hedgehogLegs.forEach((leg, i) => {
        leg.position.y = 0.022 + Math.max(0, Math.sin(elapsed * 12 + i * Math.PI)) * 0.012;
      });

      if (t >= 1) {
        this.hedgehogPhase = 'sniff';
        this.hedgehogTimer = 0;
      }
    } else if (this.hedgehogPhase === 'sniff') {
      const dur = 2.8;
      const t = Math.min(1, this.hedgehogTimer / dur);
      const rad = THREE.MathUtils.degToRad(stopDeg);
      this.hedgehogGroup.position.set(Math.sin(rad) * pathRadius, 0.03, Math.cos(rad) * pathRadius);
      // Wącha w stronę pułapki feromonowej
      _vec3.set(TRAP_POS.x, 0.03, TRAP_POS.z);
      this.hedgehogGroup.lookAt(_vec3);
      this.hedgehogGroup.rotation.x = Math.sin(elapsed * 7) * 0.08;
      this.hedgehogGroup.rotation.z = 0;

      if (t >= 1) {
        this.hedgehogPhase = 'walk_back';
        this.hedgehogTimer = 0;
      }
    } else if (this.hedgehogPhase === 'walk_back') {
      const dur = 10.5;
      const t = Math.min(1, this.hedgehogTimer / dur);
      const deg = THREE.MathUtils.lerp(stopDeg, 225, t);
      const rad = THREE.MathUtils.degToRad(deg);

      const x = Math.sin(rad) * pathRadius;
      const z = Math.cos(rad) * pathRadius;
      this.hedgehogGroup.position.set(x, 0.03, z);

      const aheadRad = THREE.MathUtils.degToRad(deg + 3);
      _vec3.set(Math.sin(aheadRad) * pathRadius, 0.03, Math.cos(aheadRad) * pathRadius);
      this.hedgehogGroup.lookAt(_vec3);
      this.hedgehogGroup.rotation.z = Math.sin(elapsed * 9) * 0.04;

      this.hedgehogLegs.forEach((leg, i) => {
        leg.position.y = 0.022 + Math.max(0, Math.sin(elapsed * 12 + i * Math.PI)) * 0.012;
      });

      if (t >= 1) {
        this.hedgehogPhase = 'idle';
        this.hedgehogCooldown = 26;
        this.hedgehogGroup.visible = false;
      }
    }
  }

  private updateDroughtGnome(dt: number, state: TelemetryState, elapsed: number): void {
    const crisisActive =
      state.droughtMode ||
      this.soilControlsRef.soilMoisture10 < 30 ||
      this.soilControlsRef.soilMoisture60 < 30;

    if (this.gnomePhase === 'idle') {
      this.gnomeGroup.visible = false;
      this.gnomeWaterStream.visible = false;
      this.gnomeSplashDrops.forEach((d) => {
        d.mesh.visible = false;
      });

      if (!crisisActive) {
        this.gnomeCooldown = 2.0;
        return;
      }

      this.gnomeCooldown -= dt;
      if (this.gnomeCooldown <= 0) {
        this.gnomePhase = 'walk_in';
        this.gnomeTimer = 0;
        this.gnomeSplashPlayed = false;
      }
      return;
    }

    this.gnomeGroup.visible = true;
    this.gnomeTimer += dt;

    if (this.gnomePhase === 'walk_in') {
      const dur = 3.2;
      const t = Math.min(1, this.gnomeTimer / dur);
      const ease = t * t * (3 - 2 * t);

      this.gnomeGroup.position.lerpVectors(_gnomeStartPos, _gnomePourPos, ease);
      _vec3.copy(_gnomePourPos);
      this.gnomeGroup.lookAt(_vec3);

      const stride = Math.sin(elapsed * 9) * 0.35;
      this.gnomeLeftLeg.rotation.x = stride;
      this.gnomeRightLeg.rotation.x = -stride;
      this.gnomeGroup.rotation.z = Math.sin(elapsed * 9) * 0.05;
      this.gnomeArmPivot.rotation.x = 0;
      this.gnomeWaterStream.visible = false;

      if (t >= 1) {
        this.gnomePhase = 'pour';
        this.gnomeTimer = 0;
      }
    } else if (this.gnomePhase === 'pour') {
      const dur = 3.2;
      const t = Math.min(1, this.gnomeTimer / dur);

      this.gnomeGroup.position.copy(_gnomePourPos);
      _vec3.set(0, 0.03, 0);
      this.gnomeGroup.lookAt(_vec3);
      this.gnomeGroup.rotation.z = 0;
      this.gnomeLeftLeg.rotation.x = 0;
      this.gnomeRightLeg.rotation.x = 0;

      // Przechylenie wiadra w stronę korzeni świerka
      const tiltEnv = Math.sin(t * Math.PI);
      this.gnomeArmPivot.rotation.x = -tiltEnv * 1.15;

      const pouring = t > 0.14 && t < 0.86;
      this.gnomeWaterStream.visible = pouring;
      if (pouring && !this.gnomeSplashPlayed) {
        this.gnomeSplashPlayed = true;
        this.onGnomeSplash?.();
      }

      this.gnomeSplashDrops.forEach((d, idx) => {
        d.mesh.visible = pouring;
        if (pouring) {
          const cycle = (elapsed * 3.2 + idx * 0.14) % 1;
          const r = 0.04 + cycle * 0.16;
          d.mesh.position.set(
            0.04 + Math.cos(d.angle) * r,
            0.02 + Math.sin(cycle * Math.PI) * 0.09,
            0.54 + Math.sin(d.angle) * r
          );
          d.mesh.scale.setScalar(1 - cycle * 0.55);
        }
      });

      if (t >= 1) {
        this.gnomePhase = 'walk_out';
        this.gnomeTimer = 0;
        this.gnomeWaterStream.visible = false;
        this.gnomeSplashDrops.forEach((d) => {
          d.mesh.visible = false;
        });
      }
    } else if (this.gnomePhase === 'walk_out') {
      const dur = 3.0;
      const t = Math.min(1, this.gnomeTimer / dur);
      const ease = t * t * (3 - 2 * t);

      this.gnomeGroup.position.lerpVectors(_gnomePourPos, _gnomeStartPos, ease);
      _vec3.copy(_gnomeStartPos);
      this.gnomeGroup.lookAt(_vec3);

      const stride = Math.sin(elapsed * 9) * 0.35;
      this.gnomeLeftLeg.rotation.x = stride;
      this.gnomeRightLeg.rotation.x = -stride;
      this.gnomeGroup.rotation.z = Math.sin(elapsed * 9) * 0.05;
      this.gnomeArmPivot.rotation.x = 0;

      if (t >= 1) {
        this.gnomePhase = 'idle';
        this.gnomeCooldown = 22;
        this.gnomeGroup.visible = false;
      }
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    this.renderer.domElement.addEventListener('click', this.handleCanvasClick);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
  }

  private handlePointerDown = (ev: PointerEvent): void => {
    if (this.viewMode !== 'ar') return;
    this.isArDragging = true;
    this.arDragLastX = ev.clientX;
    this.arDragDistance = 0;
  };

  private handlePointerMove = (ev: PointerEvent): void => {
    if (this.viewMode !== 'ar' || !this.isArDragging) return;
    const dx = ev.clientX - this.arDragLastX;
    this.arDragLastX = ev.clientX;
    this.arDragDistance += Math.abs(dx);
    this.arTargetYaw += dx * 0.011;
  };

  private handlePointerUp = (): void => {
    this.isArDragging = false;
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    if (this.viewMode === 'ar') {
      this.syncArResize();
      return;
    }
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
    if (this.bokehPass) {
      (this.bokehPass.uniforms as Record<string, THREE.IUniform>).aspect.value = width / height;
    }
  };

  private handleCanvasClick = (ev: MouseEvent): void => {
    if (this.viewMode === 'ar' && this.arDragDistance > 6) {
      this.arDragDistance = 0;
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    const mx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const my = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(
      _vec3b.set(mx, my, 0) as unknown as THREE.Vector2,
      this.camera
    );

    const hits = raycaster.intersectObjects(this.islandRoot.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      let insideHiddenRing = false;
      let checkObj: THREE.Object3D | null = obj;
      while (checkObj) {
        if (checkObj === this.boardsRingGroup && !this.boardsVisibleTarget) {
          insideHiddenRing = true;
          break;
        }
        checkObj = checkObj.parent;
      }
      if (insideHiddenRing) continue;

      while (obj) {
        if (obj.userData.channelId) {
          const cid = obj.userData.channelId as ChannelId;
          const kind = obj.userData.kind as 'board' | 'sensor' | 'cable' | 'trap';
          this.setSelectedChannel(cid);
          this.onSelectChannel?.(cid);

          if (kind === 'cable' || kind === 'sensor' || kind === 'trap') {
            this.focusBoard(cid);
          }
          return;
        }
        obj = obj.parent;
      }
    }

    this.setSelectedChannel(null);
    this.onSelectChannel?.(null);
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(0.1, this.clock.getDelta());

      if (this.viewMode === 'ar') {
        this.arCurrentYaw = THREE.MathUtils.damp(
          this.arCurrentYaw,
          this.arTargetYaw,
          11,
          dt || 0.016
        );
        this.islandRoot.rotation.y = this.arCurrentYaw;

        if (
          this.arReady &&
          this.arToolkitContext &&
          this.arToolkitSource?.ready
        ) {
          if (!this.arLocked) {
            this.arToolkitContext.update(this.arToolkitSource.domElement);
            if (this.arSmoothedControls) {
              this.arSmoothedControls.update(this.arRawMarkerGroup);
              const visibleNow = Boolean(this.arSmoothedGroup.visible);
              if (visibleNow !== this.arWasMarkerVisible) {
                this.arWasMarkerVisible = visibleNow;
                this.onArStatusChange?.(
                  visibleNow ? 'tracking' : 'searching',
                  visibleNow
                    ? 'Znacznik HIRO wykryty — przesuwaj palcem, aby obracać świerk'
                    : 'Skieruj kamerę na czarny znacznik HIRO'
                );
              }
            }
          } else {
            this.arSmoothedGroup.visible = true;
          }
        }
      } else {
        if (this.cameraAnimating) {
          this.camera.position.x = THREE.MathUtils.damp(
            this.camera.position.x,
            this.targetCamPos.x,
            5.5,
            dt
          );
          this.camera.position.y = THREE.MathUtils.damp(
            this.camera.position.y,
            this.targetCamPos.y,
            5.5,
            dt
          );
          this.camera.position.z = THREE.MathUtils.damp(
            this.camera.position.z,
            this.targetCamPos.z,
            5.5,
            dt
          );
          this.controls.target.x = THREE.MathUtils.damp(
            this.controls.target.x,
            this.targetOrbit.x,
            5.5,
            dt
          );
          this.controls.target.y = THREE.MathUtils.damp(
            this.controls.target.y,
            this.targetOrbit.y,
            5.5,
            dt
          );
          this.controls.target.z = THREE.MathUtils.damp(
            this.controls.target.z,
            this.targetOrbit.z,
            5.5,
            dt
          );

          if (
            this.camera.position.distanceTo(this.targetCamPos) < 0.04 &&
            this.controls.target.distanceTo(this.targetOrbit) < 0.04
          ) {
            this.cameraAnimating = false;
          }
        }
        this.controls.update();
      }

      this.applyTelemetryVisuals(this.telemetryRef, dt);
      if (
        this.dofEnabled &&
        this.viewMode === '3d' &&
        !this.isSoftwareGl &&
        this.composer &&
        this.bokehPass
      ) {
        (this.bokehPass.uniforms as Record<string, THREE.IUniform>).focus.value =
          this.camera.position.distanceTo(_trunkFocusVec);
        this.composer.render(dt);
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.teardownArTracking();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    this.renderer.domElement.removeEventListener('click', this.handleCanvasClick);
    this.renderer.domElement.removeEventListener(
      'pointerdown',
      this.handlePointerDown
    );
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.controls.dispose();
    this.bokehPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
