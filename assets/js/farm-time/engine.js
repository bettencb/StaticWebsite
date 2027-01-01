/**
 * Farm Time — Core WebGL2 Rendering Engine, Rear-Wheel-Steer Physics,
 * AI Grain Cart Unload-on-the-Go, Particle Plume, Swallows & Input Controller.
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  const TIME_PRESETS = [
    {
      name: 'Golden Hour',
      sunAz: -1.12, // Warm Western-Southwestern Golden Hour sun — lights hero combine, pond glint & wheat ocean!
      sunEl: 0.29,  // ~16.6 deg elevation — rich shadows without burying the field in dark windbreak shadows
      sunColor: [1.62, 1.06, 0.54],
      skyZenith: [0.08, 0.24, 0.60],
      skyHorizon: [1.02, 0.67, 0.36],
      fogColor: [0.80, 0.62, 0.40],
      fogDensity: 0.0012,
      exposure: 1.04,
      lightsDefault: false,
    },
    {
      name: 'Late Afternoon',
      sunAz: -0.78,
      sunEl: 0.52,
      sunColor: [1.50, 1.26, 0.96],
      skyZenith: [0.08, 0.28, 0.72],
      skyHorizon: [0.72, 0.83, 0.94],
      fogColor: [0.72, 0.78, 0.82],
      fogDensity: 0.00105,
      exposure: 0.98,
      lightsDefault: false,
    },
    {
      name: 'Amber Sunset',
      sunAz: -2.42, // Authentic Northern-Hemisphere late-summer WNW sunset dipping over the horizon & grain bins!
      sunEl: 0.135,
      sunColor: [1.72, 0.72, 0.26],
      skyZenith: [0.08, 0.15, 0.40],
      skyHorizon: [1.08, 0.48, 0.20],
      fogColor: [0.76, 0.44, 0.26],
      fogDensity: 0.0014,
      exposure: 1.14,
      lightsDefault: true,
    },
    {
      name: 'Crisp Morning',
      sunAz: 0.72,
      sunEl: 0.30,
      sunColor: [1.44, 1.22, 0.88],
      skyZenith: [0.14, 0.36, 0.70],
      skyHorizon: [0.86, 0.86, 0.78],
      fogColor: [0.78, 0.80, 0.75],
      fogDensity: 0.00145,
      exposure: 1.00,
      lightsDefault: false,
    },
  ];

  const CAM_MODES = ['Chase', 'Cab', 'Header', 'Aerial'];

  class FarmEngine {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        antialias: false, // we do HDR + FXAA post-process
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      if (!gl) {
        throw new Error('WebGL 2 is required for Farm Time.');
      }
      this.gl = gl;
      this.floatExt = gl.getExtension('EXT_color_buffer_float');
      this.halfFloatExt = gl.getExtension('EXT_color_buffer_half_float');

      // Core subsystems
      this.programs = FT.Shaders.createAllPrograms(gl);
      this.textures = FT.Textures.createAllTextures(gl);
      this.field = new FT.FieldSystem(gl);
      this.audio = new FT.HarvestAudio();

      // Build 3D world & machinery geometry
      this.combineMeshes = FT.Geometry.buildCombineMeshes(gl);
      this.cartMeshes = FT.Geometry.buildGrainCartMeshes(gl);
      this.forest = FT.Geometry.buildForestMeshes(gl);
      this.worldProps = FT.Geometry.buildWorldProps(gl);
      this.terrainMesh = FT.Geometry.buildTerrainMesh(gl);
      this.waterMesh = FT.Geometry.buildWaterMesh(gl);
      this.cropMesh = FT.Geometry.buildCropClumpMesh(gl);
      this.fullTri = FT.Geometry.buildFullscreenTri(gl);

      // Bake GPU R16F Terrain Heightmap Texture for instant GPU crop height lookup
      this.heightTex = this.createHeightTexture();

      // Shadow Map (2048x2048) & HDR + Bloom Framebuffers
      this.shadowSize = 2048;
      this.shadowFBO = this.createShadowFBO(this.shadowSize);
      this.hdrFBO = null;
      this.bloomFBOs = [null, null];

      // Instanced Particle System (Chaff clouds + fluttering straw + pouring grain)
      this.maxParticles = 750;
      this.particles = [];
      this.initParticleBuffers();

      // Ambient Barn Swallows
      this.swallows = [];
      this.initSwallows();

      // Simulation State
      this.started = false;
      this.time = 0;
      this.timePresetIdx = 0;
      this.camModeIdx = 0; // 0: Chase, 1: Cab, 2: Header, 3: Aerial
      this.workLights = false;
      this.windrowMode = false; // false = Chopper Spread, true = Straw Windrow
      this.zenMode = false;

      // Combine Harvester State (starts near SW corner of field mid-harvest!)
      this.combine = {
        x: -44.0,
        z: 36.0,
        y: FT.Math.getTerrainHeight(-44.0, 36.0),
        yaw: 0.0, // facing North (+Z is forward? Wait: let's check! South road is at Z=+80, North windbreak is at Z=-85. So facing North is yaw = Math.PI!)
        pitch: 0,
        roll: 0,
        speed: 0,
        steerAngle: 0,
        wheelSpin: 0,
        reelSpin: 0,
        headerTargetDown: true,
        headerPos: 1.0, // 1 = lowered cutting, 0 = raised transport
        augerTargetOut: false,
        augerAngle: 0, // 0 = folded along left side, 1 = swung out 92 deg
        tankBushels: 68,
        tankCapacity: 420,
        totalBushels: 68,
        cropLoad: 0, // 0..1 instantaneous cutting intensity
        rpmNorm: 0.35,
        unloading: false,
      };
      // Point combine North (-Z) along the field edge, with a realistic pre-cut swath behind it!
      this.combine.yaw = Math.PI;
      this.combine.x = -46.0;
      this.combine.z = 24.0;
      this.combine.y = FT.Math.getTerrainHeight(this.combine.x, this.combine.z);
      // Pre-cut opening pass from SW entry (-46, 62) up to combine's current header (-46, 20)
      this.field.precutOpeningSwath(-46.0, 62.0, -46.0, 20.5, 10.4);

      // Grain Cart + Utility Tractor State (parked neatly on SW headland, ready to drive alongside!)
      this.cartHome = { x: -61.0, z: 54.0, yaw: Math.PI };
      this.cart = {
        x: this.cartHome.x,
        z: this.cartHome.z,
        y: FT.Math.getTerrainHeight(this.cartHome.x, this.cartHome.z),
        yaw: this.cartHome.yaw,
        speed: 0,
        called: false,
        fillBushels: 110,
        capacity: 1100,
      };

      // Camera Orbit / Smooth Follow State
      this.cam = {
        pos: [0, 8, 20],
        target: [0, 2, 0],
        orbitYaw: 0.42, // slight heroic rear-3/4 angle
        orbitPitch: 0.24,
        orbitDist: 17.5,
        dragging: false,
        lastX: 0,
        lastY: 0,
        userOrbited: false,
      };
      this.snapCamera();

      // Input state
      this.keys = {};
      this.touchInput = { throttle: 0, steer: 0 };
      this.bindInputs();

      // Matrices
      this.matVP = FT.Math.Mat4.create();
      this.matProj = FT.Math.Mat4.create();
      this.matView = FT.Math.Mat4.create();
      this.matInvVP = FT.Math.Mat4.create();
      this.matLightVP = FT.Math.Mat4.create();

      // HUD DOM references
      this.hud = {};
      this.bindHUD();

      // Resize & initial FBO setup
      this.resize();
      window.addEventListener('resize', () => this.resize());

      // Expose clean debug/verification API for automated visual inspection
      this.exposeDebugAPI();

      // Start render loop
      this.lastFrameTs = performance.now();
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }

    createHeightTexture() {
      const gl = this.gl;
      const N = 512;
      const half = this.field.halfExtent;
      const data = new Float32Array(N * N);
      for (let iz = 0; iz < N; iz++) {
        const wz = -half + ((iz + 0.5) / N) * half * 2;
        for (let ix = 0; ix < N; ix++) {
          const wx = -half + ((ix + 0.5) / N) * half * 2;
          data[iz * N + ix] = FT.Math.getTerrainHeight(wx, wz);
        }
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, N, 0, gl.RED, gl.FLOAT, data);
      return tex;
    }

    createShadowFBO(size) {
      const gl = this.gl;
      const fbo = gl.createFramebuffer();
      const depthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, depthTex, size };
    }

    createColorFBO(w, h, withDepth) {
      const gl = this.gl;
      const fbo = gl.createFramebuffer();
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const useFloat = !!(this.floatExt || this.halfFloatExt);
      const intFmt = useFloat ? gl.RGBA16F : gl.RGBA8;
      const type = useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      gl.texImage2D(gl.TEXTURE_2D, 0, intFmt, w, h, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

      let rbo = null;
      if (withDepth) {
        rbo = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rbo);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbo);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, tex, rbo, w, h };
    }

    destroyFBO(obj) {
      if (!obj) return;
      const gl = this.gl;
      if (obj.fbo) gl.deleteFramebuffer(obj.fbo);
      if (obj.tex) gl.deleteTexture(obj.tex);
      if (obj.rbo) gl.deleteRenderbuffer(obj.rbo);
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(window.innerWidth * dpr));
      const h = Math.max(240, Math.floor(window.innerHeight * dpr));
      if (this.canvas.width === w && this.canvas.height === h && this.hdrFBO) return;
      this.canvas.width = w;
      this.canvas.height = h;
      this.width = w;
      this.height = h;

      this.destroyFBO(this.hdrFBO);
      this.destroyFBO(this.bloomFBOs[0]);
      this.destroyFBO(this.bloomFBOs[1]);

      this.hdrFBO = this.createColorFBO(w, h, true);
      const bw = Math.max(64, w >> 2);
      const bh = Math.max(64, h >> 2);
      this.bloomFBOs[0] = this.createColorFBO(bw, bh, false);
      this.bloomFBOs[1] = this.createColorFBO(bw, bh, false);
    }

    initParticleBuffers() {
      const gl = this.gl;
      this.partVAO = gl.createVertexArray();
      gl.bindVertexArray(this.partVAO);

      const quadVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -0.5, -0.5,  0.5, -0.5,  0.5,  0.5,
        -0.5, -0.5,  0.5,  0.5, -0.5,  0.5,
      ]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // Interleaved instance data: posSize(4), colAlpha(4), rotKind(2) = 10 floats
      this.partData = new Float32Array(this.maxParticles * 10);
      this.partInstVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partInstVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW);

      const stride = 10 * 4;
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
      gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 32);
      gl.vertexAttribDivisor(3, 1);

      gl.bindVertexArray(null);
    }

    initSwallows() {
      const rng = FT.Math.createRNG(777);
      for (let i = 0; i < 12; i++) {
        this.swallows.push({
          angle: rng() * Math.PI * 2,
          radius: 14 + rng() * 24,
          height: 7.5 + rng() * 9.5,
          speed: 0.42 + rng() * 0.25,
          phase: rng() * 10,
          centerOffX: (rng() - 0.5) * 28,
          centerOffZ: (rng() - 0.5) * 28,
        });
      }
      // Build sleek feathered swallow silhouette (warm dark-brown plumage so birds never look like flat black cutouts!)
      const mb = new FT.Geometry.MeshBuilder();
      const PLUMAGE = [0.24, 0.21, 0.18];
      mb.addBox(0, 0, 0, 0.09, 0.055, 0.34, PLUMAGE, 0.85, 0.0, 0);
      mb.addBox( 0.24, 0.035, 0.04, 0.44, 0.018, 0.13, PLUMAGE, 0.85, 0.0, 0, 0, -0.25, 0.22);
      mb.addBox(-0.24, 0.035, 0.04, 0.44, 0.018, 0.13, PLUMAGE, 0.85, 0.0, 0, 0,  0.25,-0.22);
      this.swallowMesh = mb.upload(this.gl);
    }

    spawnParticle(x, y, z, vx, vy, vz, size, maxSize, life, col, alpha, kind) {
      if (this.particles.length >= this.maxParticles) return;
      this.particles.push({
        x, y, z, vx, vy, vz,
        size, maxSize,
        age: 0, life,
        r: col[0], g: col[1], b: col[2],
        alpha,
        rot: Math.random() * Math.PI * 2,
        rotVel: (Math.random() - 0.5) * (kind === 1 ? 6.5 : 1.1),
        kind, // 0 = dust/chaff cloud, 1 = straw shred, 2 = grain kernel pour
      });
    }

    bindInputs() {
      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        const code = e.code;
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
          e.preventDefault();
        }
        if (!this.keys[code]) {
          this.onKeyPress(code);
        }
        this.keys[code] = true;
      });
      window.addEventListener('keyup', (e) => {
        this.keys[e.code] = false;
      });

      // Mouse & Touch Orbit + Two-Finger Pinch Zoom on the open 3D canvas!
      this.canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        this.cam.dragging = true;
        this.cam.lastX = e.clientX;
        this.cam.lastY = e.clientY;
      });
      window.addEventListener('mousemove', (e) => {
        if (!this.cam.dragging) return;
        const dx = e.clientX - this.cam.lastX;
        const dy = e.clientY - this.cam.lastY;
        this.cam.lastX = e.clientX;
        this.cam.lastY = e.clientY;
        this.cam.orbitYaw -= dx * 0.0065;
        this.cam.orbitPitch = FT.Math.clamp(this.cam.orbitPitch + dy * 0.005, 0.04, 1.25);
        this.cam.userOrbited = true;
      });
      window.addEventListener('mouseup', () => {
        this.cam.dragging = false;
      });
      this.canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.cam.orbitDist = FT.Math.clamp(this.cam.orbitDist + e.deltaY * 0.015, 7.5, 48.0);
      }, { passive: false });

      // Multi-touch canvas camera orbit (1 finger) & pinch-zoom (2 fingers) for tablets
      const canvasPointers = new Map();
      let lastPinchDist = 0;
      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
        e.preventDefault();
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        canvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (canvasPointers.size === 2) {
          const pts = Array.from(canvasPointers.values());
          lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        }
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (!canvasPointers.has(e.pointerId)) return;
        const prev = canvasPointers.get(e.pointerId);
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        prev.x = e.clientX;
        prev.y = e.clientY;
        if (canvasPointers.size === 1) {
          this.cam.orbitYaw -= dx * 0.0065;
          this.cam.orbitPitch = FT.Math.clamp(this.cam.orbitPitch + dy * 0.005, 0.04, 1.25);
          this.cam.userOrbited = true;
        } else if (canvasPointers.size === 2) {
          const pts = Array.from(canvasPointers.values());
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (lastPinchDist > 0) {
            this.cam.orbitDist = FT.Math.clamp(this.cam.orbitDist - (d - lastPinchDist) * 0.06, 7.5, 48.0);
          }
          lastPinchDist = d;
        }
      });
      const releaseCanvasPointer = (e) => {
        canvasPointers.delete(e.pointerId);
        if (canvasPointers.size < 2) lastPinchDist = 0;
      };
      this.canvas.addEventListener('pointerup', releaseCanvasPointer);
      this.canvas.addEventListener('pointercancel', releaseCanvasPointer);
      this.canvas.addEventListener('lostpointercapture', releaseCanvasPointer);
    }

    onKeyPress(code) {
      if (!this.started && (code === 'Space' || code === 'Enter')) {
        this.startGame();
        return;
      }
      if (code === 'Space' || code === 'KeyH') {
        this.toggleHeader();
      } else if (code === 'KeyO') {
        this.toggleAuger();
      } else if (code === 'KeyG') {
        this.toggleCallCart();
      } else if (code === 'KeyC') {
        this.cycleCamera();
      } else if (code === 'KeyT') {
        this.cycleTimeOfDay();
      } else if (code === 'KeyM') {
        this.toggleStrawMode();
      } else if (code === 'KeyL') {
        this.workLights = !this.workLights;
        this.showToast(this.workLights ? 'Work Lights & Beacons ON' : 'Work Lights OFF');
      } else if (code === 'KeyF') {
        this.toggleFullscreen();
      } else if (code === 'Digit1') {
        this.switchCrop('wheat');
      } else if (code === 'Digit2') {
        this.switchCrop('barley');
      } else if (code === 'Digit3') {
        this.switchCrop('corn');
      } else if (code === 'KeyR') {
        this.resetCombinePosition();
      } else if (code === 'KeyN') {
        this.freshField();
      }
    }

    startGame() {
      this.started = true;
      this.audio.init();
      const overlay = document.getElementById('start-overlay');
      if (overlay) overlay.classList.add('hidden');
      const hudRoot = document.getElementById('hud-root');
      if (hudRoot) hudRoot.classList.add('visible');
    }

    toggleHeader() {
      this.combine.headerTargetDown = !this.combine.headerTargetDown;
      this.audio.triggerHydraulic(0.45);
      this.showToast(this.combine.headerTargetDown ? 'Header Lowered — Reel Engaged' : 'Header Raised — Transport');
    }

    toggleAuger() {
      this.combine.augerTargetOut = !this.combine.augerTargetOut;
      this.audio.triggerHydraulic(0.65);
      this.showToast(this.combine.augerTargetOut ? 'Unloading Auger Swinging Out' : 'Unloading Auger Folding In');
    }

    toggleCallCart() {
      this.cart.called = !this.cart.called;
      this.showToast(this.cart.called ? 'Grain Cart Rolling Alongside (Left Flank)' : 'Grain Cart Returning to Headland');
    }

    cycleCamera() {
      this.camModeIdx = (this.camModeIdx + 1) % CAM_MODES.length;
      this.cam.userOrbited = false;
      this.showToast('Camera: ' + CAM_MODES[this.camModeIdx]);
    }

    cycleTimeOfDay() {
      this.timePresetIdx = (this.timePresetIdx + 1) % TIME_PRESETS.length;
      const p = TIME_PRESETS[this.timePresetIdx];
      this.workLights = p.lightsDefault;
      this.showToast('Lighting: ' + p.name);
    }

    toggleStrawMode() {
      this.windrowMode = !this.windrowMode;
      this.showToast(this.windrowMode ? 'Straw Mode: Central Windrow Swath' : 'Straw Mode: Chopper Spread');
    }

    switchCrop(cropId) {
      this.field.reset(cropId);
      this.combine.tankBushels = 0;
      this.resetCombinePosition();
      this.field.precutOpeningSwath(-46.0, 62.0, -46.0, 20.5, 10.4);
      this.showToast('Field Planted: ' + this.field.crop.name);
    }

    freshField() {
      this.field.reset(this.field.crop.id);
      this.combine.tankBushels = 0;
      this.resetCombinePosition();
      this.showToast('Fresh Uncut ' + this.field.crop.name + ' Field Ready');
    }

    resetCombinePosition() {
      this.combine.x = -46.0;
      this.combine.z = 24.0;
      this.combine.yaw = Math.PI;
      this.combine.speed = 0;
      this.combine.steerAngle = 0;
      this.combine.y = FT.Math.getTerrainHeight(this.combine.x, this.combine.z);
    }

    showToast(msg) {
      const el = document.getElementById('hud-toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }

    isFullscreen() {
      return !!(document.fullscreenElement || document.webkitFullscreenElement);
    }

    canFullscreen() {
      const root = document.documentElement;
      return !!(root.requestFullscreen || root.webkitRequestFullscreen);
    }

    toggleFullscreen() {
      if (!this.canFullscreen()) return;
      try {
        if (this.isFullscreen()) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) {
            const p = exit.call(document);
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } else {
          const root = document.documentElement;
          const req = root.requestFullscreen || root.webkitRequestFullscreen;
          if (req) {
            const p = req.call(root);
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        }
      } catch (_) {}
    }

    updateFullscreenUI() {
      const btn = this.hud.btnFullscreen;
      if (!btn) return;
      const active = this.isFullscreen();
      btn.classList.toggle('is-fullscreen', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const label = active ? 'Exit Full Screen' : 'Enter Full Screen';
      btn.setAttribute('aria-label', label);
      btn.title = label + ' [F]';
      setTimeout(() => this.resize(), 60);
    }

    updateStartHintForMode() {
      const hint = document.getElementById('start-keys-hint');
      if (!hint) return;
      const isTouch = !!(window.TouchControls && window.TouchControls.isTouch());
      if (isTouch) {
        hint.innerHTML = 'Left stick to drive &nbsp;&middot;&nbsp; Right buttons for Header, Cart &amp; Auger &nbsp;&middot;&nbsp; Drag to orbit';
      } else {
        hint.innerHTML = '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive &nbsp;&middot;&nbsp; <kbd>Space</kbd> Header &nbsp;&middot;&nbsp; <kbd>C</kbd> Camera &nbsp;&middot;&nbsp; <kbd>G</kbd> Grain Cart &nbsp;&middot;&nbsp; <kbd>O</kbd> Auger &nbsp;&middot;&nbsp; <kbd>F</kbd> Fullscreen';
      }
    }

    bindHUD() {
      const $ = (id) => document.getElementById(id);
      this.hud = {
        speed: $('hud-speed'),
        rpm: $('hud-rpm'),
        rpmBar: $('hud-rpm-bar'),
        tankPct: $('hud-tank-pct'),
        tankBu: $('hud-tank-bu'),
        tankBar: $('hud-tank-bar'),
        tankBox: $('hud-tank-box'),
        harvestPct: $('hud-harvest-pct'),
        acres: $('hud-acres'),
        cropName: $('hud-crop-name'),
        headerStatus: $('hud-header-status'),
        strawStatus: $('hud-straw-status'),
        btnHeader: $('btn-header'),
        btnCart: $('btn-cart'),
        btnAuger: $('btn-auger'),
        btnStraw: $('btn-straw'),
        btnFullscreen: $('btn-fullscreen'),
        camLabel: $('btn-cam'),
        timeLabel: $('btn-time'),
        tcHeaderBtn: $('tc-btn-header'),
        tcHeaderVal: $('tc-header-val'),
        tcCartBtn: $('tc-btn-cart'),
        tcCartVal: $('tc-cart-val'),
        tcAugerBtn: $('tc-btn-auger'),
        tcAugerVal: $('tc-auger-val'),
        tcCamVal: $('tc-cam-val'),
        minimap: $('hud-minimap'),
        alert: $('hud-alert'),
      };
      if (this.hud.minimap) {
        this.minimapCtx = this.hud.minimap.getContext('2d');
      }

      // Mount dev-only TouchControls AUTO / TOUCH / KEYBOARD picker on the start screen (null in production!)
      const pickerSlot = $('start-mode-picker');
      if (pickerSlot && window.TouchControls && typeof window.TouchControls.createModePicker === 'function') {
        const picker = window.TouchControls.createModePicker({
          onChange: () => this.updateStartHintForMode(),
        });
        if (picker) pickerSlot.appendChild(picker);
      }
      if (window.TouchControls && typeof window.TouchControls.onModeChange === 'function') {
        window.TouchControls.onModeChange((mode) => {
          this.updateStartHintForMode();
          if (mode !== 'touch') {
            this.touchInput.throttle = 0;
            this.touchInput.steer = 0;
          }
          this.resize();
        });
      }
      this.updateStartHintForMode();

      // Wire clickable UI buttons
      const startBtn = $('start-btn');
      if (startBtn) startBtn.addEventListener('click', () => this.startGame());
      const wire = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
      wire('btn-cam', () => this.cycleCamera());
      wire('btn-time', () => this.cycleTimeOfDay());
      wire('btn-crop', () => {
        const order = ['wheat', 'barley', 'corn'];
        const next = order[(order.indexOf(this.field.crop.id) + 1) % order.length];
        this.switchCrop(next);
      });
      wire('btn-header', () => this.toggleHeader());
      wire('btn-auger', () => this.toggleAuger());
      wire('btn-cart', () => this.toggleCallCart());
      wire('btn-straw', () => this.toggleStrawMode());
      wire('btn-mute', () => {
        this.audio.setMuted(!this.audio.muted);
        const b = $('btn-mute');
        if (b) b.textContent = this.audio.muted ? 'Sound: Off' : 'Sound: On';
      });
      wire('btn-help', () => {
        const panel = $('help-modal');
        if (panel) panel.classList.toggle('open');
      });
      wire('help-close', () => {
        const panel = $('help-modal');
        if (panel) panel.classList.remove('open');
      });

      // Fullscreen toggle button + cross-browser state sync
      const fsBtn = this.hud.btnFullscreen;
      if (fsBtn) {
        if (!this.canFullscreen()) {
          fsBtn.classList.add('hidden-unsupported');
        } else {
          fsBtn.addEventListener('click', () => this.toggleFullscreen());
          document.addEventListener('fullscreenchange', () => this.updateFullscreenUI());
          document.addEventListener('webkitfullscreenchange', () => this.updateFullscreenUI());
          this.updateFullscreenUI();
        }
      }

      // Touch controls binding
      this.bindTouchControls();
    }

    bindTouchControls() {
      const layer = document.getElementById('touch-controls-layer');
      const zone = document.getElementById('touch-zone');
      const base = document.getElementById('touch-base');
      const knob = document.getElementById('touch-knob');
      if (!zone || !base || !knob) return;

      if (layer) {
        layer.addEventListener('contextmenu', (e) => e.preventDefault());
      }

      // Floating thumbstick in lower-left zone (mirrors raycaster's tc-zone UX, with smooth analog combine control!)
      let stickPointer = null;
      let center = { x: 0, y: 0 };
      let travel = 48;
      const DRIVE_DEADZONE = 0.14;
      const STEER_DEADZONE = 0.18;

      const placeBase = (e) => {
        const rect = zone.getBoundingClientRect();
        const radius = base.offsetWidth * 0.5;
        const x = FT.Math.clamp(e.clientX - rect.left, radius, rect.width - radius);
        const y = FT.Math.clamp(e.clientY - rect.top, radius, rect.height - radius);
        base.style.left = (x - radius) + 'px';
        base.style.top = (y - radius) + 'px';
        base.style.bottom = 'auto';
        base.classList.add('tc-live');
        center = { x: rect.left + x, y: rect.top + y };
        travel = Math.max(radius - knob.offsetWidth * 0.5, 1);
      };

      const applyDeadzone = (v, dz) => {
        const a = Math.abs(v);
        if (a <= dz) return 0;
        return Math.sign(v) * ((a - dz) / (1 - dz));
      };

      const moveKnob = (e) => {
        let dx = e.clientX - center.x;
        let dy = e.clientY - center.y;
        const len = Math.hypot(dx, dy);
        if (len > travel) {
          dx = (dx / len) * travel;
          dy = (dy / len) * travel;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.touchInput.steer = applyDeadzone(-dx / travel, STEER_DEADZONE);
        this.touchInput.throttle = applyDeadzone(-dy / travel, DRIVE_DEADZONE);
      };

      const endStick = () => {
        stickPointer = null;
        knob.style.transform = '';
        base.style.left = base.style.top = base.style.bottom = '';
        base.classList.remove('tc-live');
        this.touchInput.steer = 0;
        this.touchInput.throttle = 0;
      };

      zone.addEventListener('pointerdown', (e) => {
        if (stickPointer !== null) return;
        e.preventDefault();
        stickPointer = e.pointerId;
        try { zone.setPointerCapture(e.pointerId); } catch (_) {}
        placeBase(e);
        moveKnob(e);
      });
      zone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== stickPointer) return;
        e.preventDefault();
        moveKnob(e);
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => {
        zone.addEventListener(type, (e) => {
          if (e.pointerId === stickPointer) endStick();
        });
      });

      window.addEventListener('blur', endStick);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) endStick();
      });

      // Right-thumb multi-touch tactile action buttons (independent pointers from left thumbstick!)
      const bindTouchBtn = (id, onTap) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          btn.classList.add('tc-pressed');
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => {
          btn.addEventListener(type, () => btn.classList.remove('tc-pressed'));
        });
        btn.addEventListener('click', () => {
          btn.blur();
          onTap();
        });
      };

      bindTouchBtn('tc-btn-header', () => this.toggleHeader());
      bindTouchBtn('tc-btn-cart', () => this.toggleCallCart());
      bindTouchBtn('tc-btn-auger', () => this.toggleAuger());
      bindTouchBtn('tc-btn-cam', () => this.cycleCamera());
    }

    // =========================================================================
    // PHYSICS & HARVEST SIMULATION UPDATE
    // =========================================================================
    update(dt) {
      this.time += dt;
      const c = this.combine;
      const { clamp, lerp, getTerrainHeight, pondDistNorm, WORLD } = FT.Math;

      // 1. Read Throttle & Rear-Wheel Steering Input
      let throttle = this.touchInput.throttle;
      let steerIn = this.touchInput.steer;
      if (this.started) {
        if (this.keys['KeyW'] || this.keys['ArrowUp']) throttle += 1;
        if (this.keys['KeyS'] || this.keys['ArrowDown']) throttle -= 1;
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) steerIn += 1;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) steerIn -= 1;
      }
      throttle = clamp(throttle, -1, 1);
      steerIn = clamp(steerIn, -1, 1);

      // Smooth header hydraulic raise/lower & auger swing
      const hTarget = c.headerTargetDown ? 1.0 : 0.0;
      c.headerPos += (hTarget - c.headerPos) * Math.min(1, dt * 4.2);

      const aTarget = c.augerTargetOut ? 1.0 : 0.0;
      c.augerAngle += (aTarget - c.augerAngle) * Math.min(1, dt * 2.6);

      // Hydrostatic transmission speed control (authentic combine max cutting speed vs transport)
      const maxFwd = c.headerPos > 0.5 ? 4.8 : 7.6; // ~10.7 mph harvest / ~17 mph road
      const maxRev = -3.4;
      const targetSpeed = throttle >= 0 ? throttle * maxFwd : throttle * (-maxRev);
      const accelRate = Math.abs(targetSpeed) > Math.abs(c.speed) ? 2.8 : 4.2;
      c.speed += (targetSpeed - c.speed) * Math.min(1, dt * accelRate);
      if (Math.abs(c.speed) < 0.02 && Math.abs(throttle) < 0.02) c.speed = 0;

      // Hydraulic Rear-Wheel Steering
      const maxSteer = 0.56;
      const targetSteer = steerIn * maxSteer;
      c.steerAngle += (targetSteer - c.steerAngle) * Math.min(1, dt * 5.8);

      // Rear-Wheel-Steer Kinematics (pivot anchored around front heavy drive axle z=+1.45!)
      const wheelbase = 4.20;
      const frontAxleOffset = 1.45;
      const fwdX = Math.sin(c.yaw);
      const fwdZ = Math.cos(c.yaw);

      // Compute front axle world position, move it forward, rotate body around it (authentic tail-swing!)
      const fx = c.x + fwdX * frontAxleOffset;
      const fz = c.z + fwdZ * frontAxleOffset;
      const dYaw = (c.speed / wheelbase) * Math.tan(c.steerAngle) * dt;
      const nextYaw = c.yaw + dYaw;
      const nfx = fx + fwdX * c.speed * dt;
      const nfz = fz + fwdZ * c.speed * dt;
      let nextX = nfx - Math.sin(nextYaw) * frontAxleOffset;
      let nextZ = nfz - Math.cos(nextYaw) * frontAxleOffset;

      // Keep combine safely out of deep pond water & inside farm boundary
      if (pondDistNorm(nextX, nextZ) < 1.06) {
        nextX = c.x;
        nextZ = c.z;
        c.speed *= 0.2;
      }
      const distOut = Math.hypot(nextX, nextZ);
      if (distOut > WORLD.PLAY_RADIUS) {
        nextX = (nextX / distOut) * WORLD.PLAY_RADIUS;
        nextZ = (nextZ / distOut) * WORLD.PLAY_RADIUS;
      }
      // Keep clear of grain bin & barn footprint
      if (nextX < -94 && nextZ > -56 && nextZ < 10) {
        nextX = Math.max(nextX, -94);
        c.speed *= 0.4;
      }

      c.x = nextX;
      c.z = nextZ;
      c.yaw = nextYaw;

      // Wheel rotation & reel rotation
      c.wheelSpin += (c.speed / 0.98) * dt;
      const tankFull = c.tankBushels >= c.tankCapacity - 0.1;
      const reelEngaged = c.headerPos > 0.65 && !tankFull;
      if (reelEngaged) {
        c.reelSpin += (2.1 + Math.max(0, c.speed) * 0.92) * dt;
      }

      // Terrain Suspension Pitch & Roll (4-corner terrain height sampling)
      const nFwdX = Math.sin(c.yaw), nFwdZ = Math.cos(c.yaw);
      const nLeftX = Math.cos(c.yaw), nLeftZ = -Math.sin(c.yaw);
      const hFL = getTerrainHeight(c.x + nFwdX * 1.5 + nLeftX * 1.9, c.z + nFwdZ * 1.5 + nLeftZ * 1.9);
      const hFR = getTerrainHeight(c.x + nFwdX * 1.5 - nLeftX * 1.9, c.z + nFwdZ * 1.5 - nLeftZ * 1.9);
      const hRL = getTerrainHeight(c.x - nFwdX * 2.7 + nLeftX * 1.4, c.z - nFwdZ * 2.7 + nLeftZ * 1.4);
      const hRR = getTerrainHeight(c.x - nFwdX * 2.7 - nLeftX * 1.4, c.z - nFwdZ * 2.7 - nLeftZ * 1.4);
      const avgY = (hFL + hFR + hRL + hRR) * 0.25;
      const targetPitch = Math.atan2((hRL + hRR) * 0.5 - (hFL + hFR) * 0.5, 4.2);
      const targetRoll = Math.atan2((hFL + hRL) * 0.5 - (hFR + hRR) * 0.5, 3.3);
      c.y = lerp(c.y, avgY, Math.min(1, dt * 12));
      c.pitch = lerp(c.pitch, targetPitch, Math.min(1, dt * 9));
      c.roll = lerp(c.roll, targetRoll, Math.min(1, dt * 9));

      // 2. Cutting Crops, Tire Ruts, Straw Mulch/Windrow & Backlit Chaff Plume!
      let cutArea = 0;
      const cutterCenterX = c.x + nFwdX * 6.08;
      const cutterCenterZ = c.z + nFwdZ * 6.08;
      const halfW = 5.25;

      if (reelEngaged && Math.abs(c.speed) > 0.08) {
        cutArea = this.field.cutHeaderSwath(
          cutterCenterX - nLeftX * halfW,
          cutterCenterZ - nLeftZ * halfW,
          cutterCenterX + nLeftX * halfW,
          cutterCenterZ + nLeftZ * halfW,
          0.78
        );
      }

      // Paint subtle tire ruts whenever rolling
      if (Math.abs(c.speed) > 0.15) {
        const frontL_X = c.x + nFwdX * 1.45 + nLeftX * 1.98;
        const frontL_Z = c.z + nFwdZ * 1.45 + nLeftZ * 1.98;
        const frontR_X = c.x + nFwdX * 1.45 - nLeftX * 1.98;
        const frontR_Z = c.z + nFwdZ * 1.45 - nLeftZ * 1.98;
        this.field.paintWheelRut(frontL_X, frontL_Z, 0.72, 165);
        this.field.paintWheelRut(frontR_X, frontR_Z, 0.72, 165);
      }

      // Smooth crop threshing load (takes ~0.8s to travel from header to rear chopper!)
      const instantLoad = clamp(cutArea / (Math.max(dt, 0.01) * 42.0), 0, 1.0);
      c.cropLoad = lerp(c.cropLoad, instantLoad, Math.min(1, dt * 3.8));
      c.rpmNorm = lerp(c.rpmNorm, clamp(0.28 + (c.headerPos > 0.5 ? 0.36 : 0) + Math.abs(c.speed) * 0.055 + c.cropLoad * 0.18, 0.25, 1.0), Math.min(1, dt * 4.5));

      // Accumulate harvested bushels (scaled nicely so a full tank feels rewarding over ~2.5 min)
      if (cutArea > 0) {
        const bu = (cutArea / 4046.8564) * this.field.crop.yieldBuPerAcre * 11.5;
        c.tankBushels = Math.min(c.tankCapacity, c.tankBushels + bu);
        c.totalBushels += bu;
      }

      // Deposit chopped straw spread OR raised central straw windrow behind rear tailboard!
      const tailX = c.x - nFwdX * 4.45;
      const tailZ = c.z - nFwdZ * 4.45;
      if (c.cropLoad > 0.06 && Math.abs(c.speed) > 0.12) {
        if (this.windrowMode) {
          this.field.paintStraw(tailX, tailZ, 1.45, 245);
        } else {
          this.field.paintStraw(tailX, tailZ, 4.4, 128);
        }
      }

      this.field.uploadDirty();

      // 3. Emit Iconic Golden Backlit Chaff Plume, Straw Bits & Tire Dust!
      const chaffCol = this.field.crop.chaffColor;
      if (c.cropLoad > 0.04) {
        // Rear chopper backlit chaff & dust cloud plume
        const cloudRate = Math.ceil(c.cropLoad * 5.0);
        for (let i = 0; i < cloudRate; i++) {
          if (Math.random() > 0.65) continue;
          const spreadX = (Math.random() - 0.5) * (this.windrowMode ? 1.4 : 4.2);
          const px = tailX + nLeftX * spreadX;
          const pz = tailZ + nLeftZ * spreadX;
          const py = c.y + 1.25 + Math.random() * 0.65;
          const ejectSpeed = 2.6 + Math.random() * 2.4;
          this.spawnParticle(
            px, py, pz,
            -nFwdX * ejectSpeed + nLeftX * spreadX * 0.9 + 1.3, // prevailing gentle east breeze!
            0.55 + Math.random() * 0.95,
            -nFwdZ * ejectSpeed + nLeftZ * spreadX * 0.9 + 0.4,
            1.1 + Math.random() * 0.8,
            4.2 + Math.random() * 2.6,
            2.1 + Math.random() * 1.4,
            chaffCol,
            0.34 * c.cropLoad,
            0
          );
        }
        // Fine fluttering golden straw shreds flying from tailboard discs (crisp realistic 10-14cm chaff bits!)
        const strawRate = Math.ceil(c.cropLoad * 9.0);
        for (let i = 0; i < strawRate; i++) {
          const side = (Math.random() - 0.5) * (this.windrowMode ? 0.9 : 3.4);
          const px = tailX + nLeftX * side * 0.6;
          const pz = tailZ + nLeftZ * side * 0.6;
          const py = c.y + 1.15 + Math.random() * 0.35;
          this.spawnParticle(
            px, py, pz,
            -nFwdX * (2.8 + Math.random() * 2.6) + nLeftX * side * 1.6,
            0.7 + Math.random() * 1.3,
            -nFwdZ * (2.8 + Math.random() * 2.6) + nLeftZ * side * 1.6,
            0.09 + Math.random() * 0.06,
            0.09,
            0.80 + Math.random() * 0.5,
            this.field.crop.tipColor,
            0.88,
            1
          );
        }
        // Delicate translucent golden mist around the rotating header reel (subtle, never orange blobs!)
        if (Math.random() < c.cropLoad * 0.55) {
          const rx = (Math.random() - 0.5) * 9.8;
          this.spawnParticle(
            cutterCenterX + nLeftX * rx,
            c.y + 0.55 + Math.random() * 0.35,
            cutterCenterZ + nLeftZ * rx,
            0.8 + (Math.random() - 0.5) * 0.6,
            0.25 + Math.random() * 0.35,
            0.3 + (Math.random() - 0.5) * 0.6,
            0.65,
            2.1,
            1.25,
            chaffCol,
            0.09 * c.cropLoad,
            0
          );
        }
      }

      // 4. AI Grain Cart Tractor (Unloading-on-the-Go!)
      this.updateGrainCart(dt, nFwdX, nFwdZ, nLeftX, nLeftZ);

      // 5. Unloading Auger Golden Grain Pour Stream!
      // Long-reach 6.45m turret at local (1.55, 3.25, 0.55); spout tip at local auger (0, 0.06, -6.48)
      const augerSwing = -c.augerAngle * (Math.PI * 0.50);
      const tipLocalX = 1.55 - Math.sin(augerSwing) * 6.48;
      const tipLocalY = 3.25 + 0.06;
      const tipLocalZ = 0.55 - Math.cos(augerSwing) * 6.48;
      const spoutX = c.x + nLeftX * tipLocalX + nFwdX * tipLocalZ;
      const spoutY = c.y + tipLocalY;
      const spoutZ = c.z + nLeftZ * tipLocalX + nFwdZ * tipLocalZ;
      this.spoutWorldPos = [spoutX, spoutY, spoutZ];

      const distToCart = Math.hypot(spoutX - this.cart.x, spoutZ - this.cart.z);
      const canUnload = c.augerAngle > 0.85 && c.tankBushels > 0.05 && distToCart < 3.6;
      c.unloading = canUnload;
      if (canUnload) {
        const rate = 42.0 * dt;
        const poured = Math.min(c.tankBushels, rate);
        c.tankBushels -= poured;
        this.cart.fillBushels = Math.min(this.cart.capacity, this.cart.fillBushels + poured);
        // Emit glistening golden pouring kernels + golden splash mist inside the grain cart hopper!
        for (let g = 0; g < 10; g++) {
          this.spawnParticle(
            spoutX + (Math.random() - 0.5) * 0.16,
            spoutY - Math.random() * 0.45,
            spoutZ + (Math.random() - 0.5) * 0.16,
            (Math.random() - 0.5) * 0.35,
            -3.0 - Math.random() * 1.4,
            (Math.random() - 0.5) * 0.35,
            0.22,
            0.26,
            0.48,
            [0.98, 0.78, 0.28],
            0.96,
            2
          );
        }
        if (Math.random() < 0.75) {
          this.spawnParticle(
            spoutX + (Math.random() - 0.5) * 0.45,
            spoutY - 1.25,
            spoutZ + (Math.random() - 0.5) * 0.45,
            0.5 + (Math.random() - 0.5) * 0.6,
            0.65 + Math.random() * 0.45,
            0.2 + (Math.random() - 0.5) * 0.6,
            0.75,
            2.1,
            1.1,
            this.field.crop.chaffColor,
            0.22,
            0
          );
        }
        if (c.tankBushels <= 0.1) {
          c.tankBushels = 0;
          c.augerTargetOut = false;
          if (this.cart.called) {
            this.cart.called = false;
            this.showToast('Grain Tank Empty — Resuming Harvest!');
          }
        }
      }

      // 6. Update Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.rotVel * dt;
        if (p.kind === 0) {
          // Dust cloud expands, slows down, drifts gently upward & downwind
          p.vx *= Math.pow(0.45, dt);
          p.vz *= Math.pow(0.45, dt);
          p.vx += 0.55 * dt;
          p.vy *= Math.pow(0.6, dt);
        } else if (p.kind === 1) {
          // Straw shred falls with air drag
          p.vy -= 4.2 * dt;
          p.vx *= Math.pow(0.35, dt);
          p.vz *= Math.pow(0.35, dt);
        } else {
          // Heavy grain stream accelerates downward into hopper
          p.vy -= 9.8 * dt;
        }
      }

      // 7. Update Camera & Audio & HUD
      this.updateCamera(dt, nFwdX, nFwdZ, nLeftX, nLeftZ);
      this.audio.update({
        rpmNorm: c.rpmNorm,
        cropLoad: c.cropLoad,
        headerDown: c.headerPos > 0.5,
        unloading: c.unloading,
        inCab: this.camModeIdx === 1,
      });
      this.updateHUD();
    }

    updateGrainCart(dt, fwdX, fwdZ, leftX, leftZ) {
      const cart = this.cart;
      const c = this.combine;
      const { getTerrainHeight, clamp, lerp } = FT.Math;

      let targetX, targetZ, targetYaw, ffVx = 0, ffVz = 0;
      if (cart.called) {
        // Target exact dead-center beneath the long-reach 6.45m auger spout (clears 35-ft header by 2.6m!)
        targetX = c.x + leftX * 8.05 + fwdX * 0.55;
        targetZ = c.z + leftZ * 8.05 + fwdZ * 0.55;
        targetYaw = c.yaw;
        // Feedforward velocity matching eliminates steady-state lag while unloading on the go!
        ffVx = fwdX * c.speed;
        ffVz = fwdZ * c.speed;
      } else {
        targetX = this.cartHome.x;
        targetZ = this.cartHome.z;
        targetYaw = this.cartHome.yaw;
      }

      const dx = targetX - cart.x;
      const dz = targetZ - cart.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.15 || Math.hypot(ffVx, ffVz) > 0.1) {
        let vx = ffVx + (dist > 0.05 ? (dx / dist) * clamp(dist * 2.2, 0, 12.0) : 0);
        let vz = ffVz + (dist > 0.05 ? (dz / dist) * clamp(dist * 2.2, 0, 12.0) : 0);
        const maxSpd = cart.called ? 15.0 : 8.5;
        const spd = Math.hypot(vx, vz);
        if (spd > maxSpd) {
          vx = (vx / spd) * maxSpd;
          vz = (vz / spd) * maxSpd;
        }
        cart.x += vx * dt;
        cart.z += vz * dt;
        cart.speed = Math.min(spd, maxSpd);

        const desiredHeading = dist > 5.0 ? Math.atan2(dx, dz) : targetYaw;
        let diff = desiredHeading - cart.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        cart.yaw += clamp(diff, -2.0 * dt, 2.0 * dt);
      } else {
        let diff = targetYaw - cart.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        cart.yaw += diff * Math.min(1, dt * 4.0);
        cart.speed = 0;
      }
      cart.y = lerp(cart.y, getTerrainHeight(cart.x, cart.z), Math.min(1, dt * 10));
    }

    snapCamera() {
      const c = this.combine;
      const fwdX = Math.sin(c.yaw), fwdZ = Math.cos(c.yaw);
      if (!this.started && !this.cam.userOrbited) {
        // Frame the hero combine cleanly in the UPPER 55% so the lower start card never overlaps the header!
        const heroYaw = c.yaw + 0.66;
        const d = 18.6;
        this.cam.target = [c.x + fwdX * 1.8, c.y - 0.15, c.z + fwdZ * 1.8];
        this.cam.pos = [
          this.cam.target[0] + Math.sin(heroYaw) * d,
          this.cam.target[1] + 5.2,
          this.cam.target[2] + Math.cos(heroYaw) * d,
        ];
        return;
      }
      const yaw = c.yaw + Math.PI + this.cam.orbitYaw;
      const d = this.cam.orbitDist;
      const p = this.cam.orbitPitch;
      this.cam.target = [c.x + fwdX * 1.4, c.y + 2.35, c.z + fwdZ * 1.4];
      this.cam.pos = [
        this.cam.target[0] + Math.sin(yaw) * Math.cos(p) * d,
        this.cam.target[1] + Math.sin(p) * d,
        this.cam.target[2] + Math.cos(yaw) * Math.cos(p) * d,
      ];
    }

    updateCamera(dt, fwdX, fwdZ, leftX, leftZ) {
      if (this.freeCamOverride) return;
      const c = this.combine;
      const { lerp, getTerrainHeight } = FT.Math;
      let desPos, desTarget;

      // Before clicking Start, frame the combine cleanly in the upper half so zero text touches the header!
      if (!this.started) {
        const sway = Math.sin(this.time * 0.22) * 0.05;
        const heroYaw = c.yaw + 0.66 + sway;
        const d = 18.6;
        desTarget = [c.x + fwdX * 1.8, c.y - 0.15, c.z + fwdZ * 1.8];
        desPos = [
          desTarget[0] + Math.sin(heroYaw) * d,
          desTarget[1] + 5.2,
          desTarget[2] + Math.cos(heroYaw) * d,
        ];
        const minY = getTerrainHeight(desPos[0], desPos[2]) + 1.4;
        if (desPos[1] < minY) desPos[1] = minY;
        const sm = Math.min(1, dt * 4.5);
        for (let i = 0; i < 3; i++) {
          this.cam.pos[i] = lerp(this.cam.pos[i], desPos[i], sm);
          this.cam.target[i] = lerp(this.cam.target[i], desTarget[i], sm);
        }
        return;
      }

      if (this.camModeIdx === 1) {
        // OPERATOR CAB VIEW (pushed cleanly clear of upper roof visor — zero top-edge polygon clipping!)
        const eyeX = c.x + fwdX * 2.58;
        const eyeY = c.y + 3.44 + Math.sin(this.time * 9.5) * 0.006 * Math.min(1, Math.abs(c.speed));
        const eyeZ = c.z + fwdZ * 2.58;
        desPos = [eyeX, eyeY, eyeZ];
        desTarget = [eyeX + fwdX * 11.4, eyeY - 2.38 - c.pitch * 4.0, eyeZ + fwdZ * 11.4];
        this.cam.pos = desPos;
        this.cam.target = desTarget;
        return;
      } else if (this.camModeIdx === 2) {
        // HEADER CLOSE-UP CAM (cinematic low-angle front-3/4 shot right beside the draper header chewing wheat!)
        desPos = [
          c.x - leftX * 7.4 + fwdX * 10.2,
          c.y + 2.35,
          c.z - leftZ * 7.4 + fwdZ * 10.2,
        ];
        desTarget = [c.x + fwdX * 4.5, c.y + 1.45, c.z + fwdZ * 4.5];
      } else if (this.camModeIdx === 3) {
        // AERIAL / DRONE HARVEST VIEW
        const yaw = c.yaw + Math.PI + this.cam.orbitYaw;
        desTarget = [c.x + fwdX * 4.0, c.y + 1.5, c.z + fwdZ * 4.0];
        desPos = [
          desTarget[0] + Math.sin(yaw) * 34.0,
          desTarget[1] + 29.0,
          desTarget[2] + Math.cos(yaw) * 34.0,
        ];
      } else {
        // HERO CHASE 3/4 VIEW (with optional mouse orbit!)
        if (!this.cam.dragging && !this.cam.userOrbited && Math.abs(c.speed) > 0.3) {
          this.cam.orbitYaw = lerp(this.cam.orbitYaw, 0.38, Math.min(1, dt * 1.2));
        }
        const yaw = c.yaw + Math.PI + this.cam.orbitYaw;
        const d = this.cam.orbitDist;
        const p = this.cam.orbitPitch;
        desTarget = [c.x + fwdX * 1.4, c.y + 2.4, c.z + fwdZ * 1.4];
        desPos = [
          desTarget[0] + Math.sin(yaw) * Math.cos(p) * d,
          desTarget[1] + Math.sin(p) * d,
          desTarget[2] + Math.cos(yaw) * Math.cos(p) * d,
        ];
      }

      // Prevent camera clipping below ground
      const minY = getTerrainHeight(desPos[0], desPos[2]) + 1.25;
      if (desPos[1] < minY) desPos[1] = minY;

      const smooth = Math.min(1, dt * 6.5);
      for (let i = 0; i < 3; i++) {
        this.cam.pos[i] = lerp(this.cam.pos[i], desPos[i], smooth);
        this.cam.target[i] = lerp(this.cam.target[i], desTarget[i], smooth);
      }
    }

    updateHUD() {
      const h = this.hud;
      const c = this.combine;
      if (!h.speed) return;
      const mph = Math.abs(c.speed) * 2.23694;
      h.speed.textContent = mph.toFixed(1);
      const rpm = Math.round(900 + c.rpmNorm * 1350);
      h.rpm.textContent = rpm;
      if (h.rpmBar) h.rpmBar.style.width = Math.round(c.rpmNorm * 100) + '%';

      const pct = Math.round((c.tankBushels / c.tankCapacity) * 100);
      h.tankPct.textContent = pct + '%';
      h.tankBu.textContent = Math.round(c.tankBushels) + ' / ' + c.tankCapacity + ' bu';
      if (h.tankBar) h.tankBar.style.width = pct + '%';
      if (h.tankBox) {
        h.tankBox.classList.toggle('warn', pct >= 85 && pct < 100);
        h.tankBox.classList.toggle('full', pct >= 100);
      }

      h.harvestPct.textContent = this.field.getHarvestPercent().toFixed(1) + '%';
      h.acres.textContent = this.field.getAcresHarvested().toFixed(2) + ' / ' + this.field.getTotalAcres().toFixed(1) + ' ac';
      if (h.cropName) h.cropName.textContent = this.field.crop.name;
      if (h.headerStatus) h.headerStatus.textContent = c.headerTargetDown ? 'CUTTING' : 'RAISED';
      if (h.strawStatus) h.strawStatus.textContent = this.windrowMode ? 'WINDROW' : 'SPREAD';

      // Live stateful active-indicator pills on top-right operator controls
      if (h.btnHeader) {
        h.btnHeader.classList.toggle('active', c.headerTargetDown);
        h.btnHeader.textContent = c.headerTargetDown ? 'Header: ON' : 'Header: UP';
      }
      if (h.btnCart) {
        h.btnCart.classList.toggle('active', this.cart.called);
        h.btnCart.textContent = this.cart.called ? 'Cart: Active' : 'Call Cart';
      }
      if (h.btnAuger) {
        h.btnAuger.classList.toggle('active', c.augerTargetOut);
        h.btnAuger.textContent = c.augerTargetOut ? 'Auger: OUT' : 'Auger';
      }
      if (h.btnStraw) {
        h.btnStraw.classList.toggle('active', this.windrowMode);
        h.btnStraw.textContent = this.windrowMode ? 'Windrow' : 'Spread';
      }
      if (h.camLabel) h.camLabel.textContent = 'Cam: ' + CAM_MODES[this.camModeIdx];
      if (h.timeLabel) h.timeLabel.textContent = TIME_PRESETS[this.timePresetIdx].name;

      // Sync right-thumb tablet touch buttons (active states & full-tank urgency cues!)
      if (h.tcHeaderBtn) {
        h.tcHeaderBtn.classList.toggle('active', c.headerTargetDown);
        if (h.tcHeaderVal) h.tcHeaderVal.textContent = c.headerTargetDown ? 'ON' : 'UP';
      }
      if (h.tcCartBtn) {
        h.tcCartBtn.classList.toggle('active', this.cart.called);
        h.tcCartBtn.classList.toggle('urgent', pct >= 85 && !this.cart.called);
        if (h.tcCartVal) h.tcCartVal.textContent = this.cart.called ? 'Active' : 'Call';
      }
      if (h.tcAugerBtn) {
        h.tcAugerBtn.classList.toggle('active', c.augerTargetOut);
        h.tcAugerBtn.classList.toggle('urgent', pct >= 85 && this.cart.called && !c.augerTargetOut);
        if (h.tcAugerVal) h.tcAugerVal.textContent = c.augerTargetOut ? 'OUT' : 'In';
      }
      if (h.tcCamVal) h.tcCamVal.textContent = CAM_MODES[this.camModeIdx];

      if (h.alert) {
        const isTouch = !!(window.TouchControls && window.TouchControls.isTouch());
        if (pct >= 100) {
          h.alert.textContent = isTouch
            ? 'GRAIN TANK FULL — Tap CART & AUGER to Unload'
            : 'GRAIN TANK FULL — Press [G] to Call Cart & [O] to Unload';
          h.alert.classList.add('show');
        } else if (c.unloading) {
          h.alert.textContent = 'UNLOADING GRAIN INTO CART...';
          h.alert.classList.add('show');
        } else {
          h.alert.classList.remove('show');
        }
      }

      // Refresh minimap every 3rd frame
      if (this.minimapCtx && ((this._frameCount || 0) % 3 === 0)) {
        this.field.renderMinimap(this.minimapCtx, h.minimap.width, h.minimap.height, c, this.cart);
      }
    }

    // =========================================================================
    // RENDER PIPELINE
    // =========================================================================
    getSunDir() {
      const p = TIME_PRESETS[this.timePresetIdx];
      return [
        Math.cos(p.sunEl) * Math.sin(p.sunAz),
        Math.sin(p.sunEl),
        Math.cos(p.sunEl) * Math.cos(p.sunAz),
      ];
    }

    setAtmosUniforms(u, sunDir) {
      const gl = this.gl;
      const p = TIME_PRESETS[this.timePresetIdx];
      if (u.uSunDir) gl.uniform3fv(u.uSunDir, sunDir);
      if (u.uSunColor) gl.uniform3fv(u.uSunColor, p.sunColor);
      if (u.uSkyZenith) gl.uniform3fv(u.uSkyZenith, p.skyZenith);
      if (u.uSkyHorizon) gl.uniform3fv(u.uSkyHorizon, p.skyHorizon);
      if (u.uFogColor) gl.uniform3fv(u.uFogColor, p.fogColor);
      if (u.uFogDensity) gl.uniform1f(u.uFogDensity, p.fogDensity);
      if (u.uCamPos) gl.uniform3fv(u.uCamPos, this.cam.pos);
    }

    buildCombineMatrices() {
      const { Mat4 } = FT.Math;
      const c = this.combine;

      // Base chassis world matrix
      const mBase = Mat4.create();
      Mat4.translate(mBase, mBase, c.x, c.y, c.z);
      Mat4.rotateY(mBase, mBase, c.yaw);
      Mat4.rotateX(mBase, mBase, c.pitch);
      Mat4.rotateZ(mBase, mBase, c.roll);

      // Draper Header (raises smoothly around feeder pivot [0, 1.05, 4.45])
      const mHeader = Mat4.create();
      Mat4.copy(mHeader, mBase);
      Mat4.translate(mHeader, mHeader, 0, 0.85 + (1.0 - c.headerPos) * 1.15, 4.45);
      Mat4.rotateX(mHeader, mHeader, -(1.0 - c.headerPos) * 0.22);

      // Rotating Pickup Reel (mounted inside header at [0, 0.58, 1.48])
      const mReel = Mat4.create();
      Mat4.copy(mReel, mHeader);
      Mat4.translate(mReel, mReel, 0, 0.58, 1.48);
      Mat4.rotateX(mReel, mReel, c.reelSpin);

      // Dual Front Drive Wheels (at [0, 0.98, 1.45])
      const mFrontW = Mat4.create();
      Mat4.copy(mFrontW, mBase);
      Mat4.translate(mFrontW, mFrontW, 0, 0.98, 1.45);
      Mat4.rotateX(mFrontW, mFrontW, c.wheelSpin);

      // Steerable Rear Left & Right Wheels (at [+-1.48, 0.68, -2.75], rear-wheel steer rotates -steerAngle!)
      const mRearL = Mat4.create();
      Mat4.copy(mRearL, mBase);
      Mat4.translate(mRearL, mRearL, 1.48, 0.68, -2.75);
      Mat4.rotateY(mRearL, mRearL, -c.steerAngle);
      Mat4.rotateX(mRearL, mRearL, c.wheelSpin * (0.98 / 0.68));

      const mRearR = Mat4.create();
      Mat4.copy(mRearR, mBase);
      Mat4.translate(mRearR, mRearR, -1.48, 0.68, -2.75);
      Mat4.rotateY(mRearR, mRearR, -c.steerAngle);
      Mat4.rotateX(mRearR, mRearR, c.wheelSpin * (0.98 / 0.68));

      // Articulated Unloading Auger (swivel turret at [1.55, 3.25, 0.55])
      const mAuger = Mat4.create();
      Mat4.copy(mAuger, mBase);
      Mat4.translate(mAuger, mAuger, 1.55, 3.25, 0.55);
      Mat4.rotateY(mAuger, mAuger, -c.augerAngle * (Math.PI * 0.50));

      // Rising Grain Pile inside Hopper
      const fillFrac = c.tankBushels / c.tankCapacity;
      const mGrain = Mat4.create();
      Mat4.copy(mGrain, mBase);
      Mat4.translate(mGrain, mGrain, 0, 3.16 + fillFrac * 0.72, -0.15);
      Mat4.scale(mGrain, mGrain, 0.65 + fillFrac * 0.35, 0.35 + fillFrac * 0.85, 0.65 + fillFrac * 0.35);

      return { mBase, mHeader, mReel, mFrontW, mRearL, mRearR, mAuger, mGrain, fillFrac };
    }

    buildCartMatrices() {
      const { Mat4 } = FT.Math;
      const cart = this.cart;
      const mCart = Mat4.create();
      Mat4.translate(mCart, mCart, cart.x, cart.y, cart.z);
      Mat4.rotateY(mCart, mCart, cart.yaw);

      const fillFrac = cart.fillBushels / cart.capacity;
      const mCartGrain = Mat4.create();
      Mat4.copy(mCartGrain, mCart);
      Mat4.translate(mCartGrain, mCartGrain, 0, 1.92 + fillFrac * 0.92, 0);
      return { mCart, mCartGrain, fillFrac };
    }

    computeNormalMat3(m) {
      // For rigid/uniform-ish transform matrices, upper-left 3x3 inverse-transpose
      const a00 = m[0], a01 = m[1], a02 = m[2];
      const a10 = m[4], a11 = m[5], a12 = m[6];
      const a20 = m[8], a21 = m[9], a22 = m[10];
      const b01 = a22 * a11 - a12 * a21;
      const b11 = -a22 * a10 + a12 * a20;
      const b21 = a21 * a10 - a11 * a20;
      let det = a00 * b01 + a01 * b11 + a02 * b21;
      if (Math.abs(det) < 1e-6) return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      det = 1.0 / det;
      return new Float32Array([
        b01 * det,
        (-a22 * a01 + a02 * a21) * det,
        (a12 * a01 - a02 * a11) * det,
        b11 * det,
        (a22 * a00 - a02 * a20) * det,
        (-a12 * a00 + a02 * a10) * det,
        b21 * det,
        (-a21 * a00 + a01 * a20) * det,
        (a11 * a00 - a01 * a10) * det,
      ]);
    }

    render() {
      const gl = this.gl;
      const { Mat4 } = FT.Math;
      this._frameCount = (this._frameCount || 0) + 1;

      const sunDir = this.getSunDir();
      const aspect = this.width / this.height;
      // Gently widen vertical FOV on portrait tablets/phones so the full 35-ft header stays framed!
      const baseFov = this.camModeIdx === 1 ? 1.02 : 0.78;
      const fov = aspect < 1.0 ? Math.min(1.22, baseFov / Math.sqrt(Math.max(0.55, aspect))) : baseFov;
      Mat4.perspective(this.matProj, fov, aspect, 0.35, 1650.0);
      Mat4.lookAt(this.matView, this.cam.pos, this.cam.target, [0, 1, 0]);
      Mat4.multiply(this.matVP, this.matProj, this.matView);
      Mat4.invert(this.matInvVP, this.matVP);

      const combineMats = this.buildCombineMatrices();
      const cartMats = this.buildCartMatrices();
      const identity = Mat4.create();

      // ---- PASS 1: DIRECTIONAL SHADOW MAP (2048x2048 centered around combine + nearby farmstead!) ----
      const shadowFocus = [
        this.combine.x * 0.65 + this.cam.target[0] * 0.35,
        this.combine.y,
        this.combine.z * 0.65 + this.cam.target[2] * 0.35,
      ];
      // Snap shadow center to texel increments to prevent shadow edge shimmer; wide 108m frustum keeps bins clean!
      const shadowHalf = 108.0;
      const worldUnitsPerTexel = (shadowHalf * 2) / this.shadowSize;
      shadowFocus[0] = Math.round(shadowFocus[0] / worldUnitsPerTexel) * worldUnitsPerTexel;
      shadowFocus[2] = Math.round(shadowFocus[2] / worldUnitsPerTexel) * worldUnitsPerTexel;

      const lightEye = [
        shadowFocus[0] + sunDir[0] * 160,
        shadowFocus[1] + sunDir[1] * 160,
        shadowFocus[2] + sunDir[2] * 160,
      ];
      const lView = Mat4.create();
      const lProj = Mat4.create();
      Mat4.lookAt(lView, lightEye, shadowFocus, [0, 1, 0]);
      Mat4.ortho(lProj, -shadowHalf, shadowHalf, -shadowHalf, shadowHalf, 10, 380);
      Mat4.multiply(this.matLightVP, lProj, lView);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFBO.fbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);

      const sh = this.programs.shadow;
      gl.useProgram(sh.program);
      gl.uniformMatrix4fv(sh.u.uLightVP, false, this.matLightVP);
      gl.uniform1f(sh.u.uTime, this.time);

      const drawShadow = (mesh, model, isFol, tex) => {
        gl.uniformMatrix4fv(sh.u.uModel, false, model);
        gl.uniform1f(sh.u.uIsFoliage, isFol ? 1.0 : 0.0);
        if (isFol) {
          gl.disable(gl.CULL_FACE);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform1i(sh.u.uAlphaTex, 0);
        } else {
          gl.enable(gl.CULL_FACE);
        }
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      };

      // Cast shadows from combine, grain cart, farmstead, trunks & alpha-cutout trees!
      drawShadow(this.combineMeshes.chassis, combineMats.mBase, false);
      drawShadow(this.combineMeshes.headerFrame, combineMats.mHeader, false);
      drawShadow(this.combineMeshes.reel, combineMats.mReel, false);
      drawShadow(this.combineMeshes.frontWheels, combineMats.mFrontW, false);
      drawShadow(this.combineMeshes.rearWheel, combineMats.mRearL, false);
      drawShadow(this.combineMeshes.rearWheel, combineMats.mRearR, false);
      drawShadow(this.combineMeshes.unloadingAuger, combineMats.mAuger, false);
      drawShadow(this.cartMeshes.body, cartMats.mCart, false);
      drawShadow(this.worldProps, identity, false);
      drawShadow(this.forest.wood, identity, false);
      drawShadow(this.forest.broadleaf, identity, true, this.textures.broadleaf);
      drawShadow(this.forest.conifer, identity, true, this.textures.conifer);

      // ---- PASS 2: MAIN HDR SCENE ----
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdrFBO.fbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.clearColor(0.5, 0.4, 0.3, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // 2A. Atmospheric Golden-Hour Sky Dome + Drifting Clouds
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      const skyP = this.programs.sky;
      gl.useProgram(skyP.program);
      gl.uniformMatrix4fv(skyP.u.uInvVP, false, this.matInvVP);
      gl.uniform1f(skyP.u.uTime, this.time);
      this.setAtmosUniforms(skyP.u, sunDir);
      gl.bindVertexArray(this.fullTri.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);

      // Bind shadow map on unit 3 globally
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowFBO.depthTex);

      // 2B. Seamless Terrain (Field, Stubble, Tire Ruts, Straw, Gravel Road, Pond Shore, Rolling Hills)
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      const terP = this.programs.terrain;
      gl.useProgram(terP.program);
      gl.uniformMatrix4fv(terP.u.uVP, false, this.matVP);
      gl.uniformMatrix4fv(terP.u.uLightVP, false, this.matLightVP);
      gl.uniform1f(terP.u.uShadowEnabled, 1.0);
      gl.uniform1i(terP.u.uShadowMap, 3);
      this.setAtmosUniforms(terP.u, sunDir);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.field.texture);
      gl.uniform1i(terP.u.uFieldTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.groundNoise);
      gl.uniform1i(terP.u.uGroundNoise, 1);

      gl.uniform1f(terP.u.uFieldHalfExtent, this.field.halfExtent);
      gl.uniform3fv(terP.u.uStubbleColor, this.field.crop.stubbleColor);
      gl.uniform3fv(terP.u.uChaffColor, this.field.crop.chaffColor);
      gl.uniform1f(terP.u.uWaterLevel, FT.Math.WORLD.WATER_LEVEL);

      gl.bindVertexArray(this.terrainMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.terrainMesh.count, this.terrainMesh.indexType, 0);

      // 2C. Instanced Living 3D Crop Field (LOD0 High-Density Near + LOD1 Full-Field Coverage!)
      gl.disable(gl.CULL_FACE);
      const crP = this.programs.crop;
      gl.useProgram(crP.program);
      gl.uniformMatrix4fv(crP.u.uVP, false, this.matVP);
      gl.uniformMatrix4fv(crP.u.uLightVP, false, this.matLightVP);
      gl.uniform1f(crP.u.uShadowEnabled, 1.0);
      gl.uniform1i(crP.u.uShadowMap, 3);
      this.setAtmosUniforms(crP.u, sunDir);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.field.texture);
      gl.uniform1i(crP.u.uFieldTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
      gl.uniform1i(crP.u.uHeightTex, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.cropStalk);
      gl.uniform1i(crP.u.uCropTex, 2);

      const crop = this.field.crop;
      gl.uniform1f(crP.u.uFieldHalfExtent, this.field.halfExtent);
      gl.uniform1f(crP.u.uTime, this.time);
      gl.uniform1f(crP.u.uCropHeight, crop.stalkHeight);
      gl.uniform1f(crP.u.uStubbleHeight, crop.stubbleHeight);
      gl.uniform1f(crP.u.uWindBend, crop.windBend);
      gl.uniform1f(crP.u.uBladeWidth, crop.bladeWidth);
      gl.uniform3fv(crP.u.uBaseColor, crop.baseColor);
      gl.uniform3fv(crP.u.uTipColor, crop.tipColor);
      gl.uniform3fv(crP.u.uStubbleColor, crop.stubbleColor);

      const cFwdX = Math.sin(this.combine.yaw), cFwdZ = Math.cos(this.combine.yaw);
      const cRightX = -Math.cos(this.combine.yaw), cRightZ = Math.sin(this.combine.yaw);
      gl.uniform3f(crP.u.uHeaderCenter, this.combine.x + cFwdX * 6.0, this.combine.y, this.combine.z + cFwdZ * 6.0);
      gl.uniform3f(crP.u.uHeaderRight, cRightX, 0, cRightZ);
      gl.uniform1f(crP.u.uHeaderHalfW, 5.3);
      gl.uniform1f(crP.u.uHeaderDown, this.combine.headerPos);

      // Anchor LOD0 around midpoint between camera and combine so close-ups & harvest edge are ALWAYS ultra-dense!
      const focusX = this.cam.pos[0] * 0.45 + this.combine.x * 0.55;
      const focusZ = this.cam.pos[2] * 0.45 + this.combine.z * 0.55;
      gl.uniform2f(crP.u.uCamXZ, focusX, focusZ);

      gl.bindVertexArray(this.cropMesh.vao);

      // LOD0: Ultra-dense 136x136 grid @ 0.45m spacing = 61m x 61m (~18,500 multi-stalk clumps)
      const dim0 = 136;
      const cell0 = 0.45;
      const ox0 = Math.floor((focusX - dim0 * cell0 * 0.5) / cell0) * cell0;
      const oz0 = Math.floor((focusZ - dim0 * cell0 * 0.5) / cell0) * cell0;
      gl.uniform2f(crP.u.uGridOrigin, ox0, oz0);
      gl.uniform1i(crP.u.uGridDim, dim0);
      gl.uniform1f(crP.u.uCellSize, cell0);
      gl.uniform1f(crP.u.uMinDist, 0.0);
      gl.uniform1f(crP.u.uMaxDist, 32.0);
      gl.drawElementsInstanced(gl.TRIANGLES, this.cropMesh.count, this.cropMesh.indexType, 0, dim0 * dim0);

      // LOD1: Full-field 146x146 grid @ 1.08m spacing covering the entire 158m x 158m harvestable ocean seamlessly!
      const dim1 = 146;
      const cell1 = 1.08;
      const ox1 = Math.floor((-dim1 * cell1 * 0.5) / cell1) * cell1;
      const oz1 = Math.floor((-dim1 * cell1 * 0.5) / cell1) * cell1;
      gl.uniform2f(crP.u.uGridOrigin, ox1, oz1);
      gl.uniform1i(crP.u.uGridDim, dim1);
      gl.uniform1f(crP.u.uCellSize, cell1);
      gl.uniform1f(crP.u.uMinDist, 23.5);
      gl.uniform1f(crP.u.uMaxDist, 260.0);
      gl.drawElementsInstanced(gl.TRIANGLES, this.cropMesh.count, this.cropMesh.indexType, 0, dim1 * dim1);

      // 2D. Solid PBR-Lite Meshes (Combine, Grain Cart, Buildings, Tree Trunks, Fences, Utility Poles, Swallows)
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      const solP = this.programs.solid;
      gl.useProgram(solP.program);
      gl.uniformMatrix4fv(solP.u.uVP, false, this.matVP);
      gl.uniformMatrix4fv(solP.u.uLightVP, false, this.matLightVP);
      gl.uniform1f(solP.u.uShadowEnabled, 1.0);
      gl.uniform1i(solP.u.uShadowMap, 3);
      this.setAtmosUniforms(solP.u, sunDir);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.bark);
      gl.uniform1i(solP.u.uBarkTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.corrugated);
      gl.uniform1i(solP.u.uCorrugatedTex, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.barnWood);
      gl.uniform1i(solP.u.uBarnWoodTex, 2);

      const drawSolid = (mesh, model, dust, emissive, alpha, baseY) => {
        gl.uniformMatrix4fv(solP.u.uModel, false, model);
        gl.uniformMatrix3fv(solP.u.uNormalMat, false, this.computeNormalMat3(model));
        gl.uniform1f(solP.u.uDustAmount, dust || 0.0);
        gl.uniform1f(solP.u.uDustBaseY, baseY !== undefined ? baseY : this.combine.y);
        gl.uniform1f(solP.u.uEmissiveBoost, emissive || 0.0);
        gl.uniform1f(solP.u.uAlphaOverride, alpha !== undefined ? alpha : 1.0);
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      };

      // World Props & Tree Trunks/Boughs
      drawSolid(this.worldProps, identity, 0.0, 0.0, 1.0, 0);
      drawSolid(this.forest.wood, identity, 0.0, 0.0, 1.0, 0);

      // Grain Cart & Tractor
      drawSolid(this.cartMeshes.body, cartMats.mCart, 0.16, 0.0, 1.0, this.cart.y);
      if (cartMats.fillFrac > 0.02) {
        drawSolid(this.cartMeshes.grain, cartMats.mCartGrain, 0.0, 0.0, 1.0, this.cart.y);
      }

      // Hero Combine Harvester!
      const ledBoost = this.workLights ? 1.8 : 0.35;
      const beaconPulse = (this.workLights || this.combine.tankBushels / this.combine.tankCapacity > 0.85)
        ? (0.6 + 1.8 * Math.pow(Math.sin(this.time * 7.2) * 0.5 + 0.5, 3.0))
        : 0.2;
      drawSolid(this.combineMeshes.chassis, combineMats.mBase, 0.18, ledBoost, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.headerFrame, combineMats.mHeader, 0.16, 0.0, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.reel, combineMats.mReel, 0.06, 0.0, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.frontWheels, combineMats.mFrontW, 0.18, 0.0, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.rearWheel, combineMats.mRearL, 0.18, 0.0, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.rearWheel, combineMats.mRearR, 0.18, 0.0, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.unloadingAuger, combineMats.mAuger, 0.06, 0.0, 1.0, this.combine.y);
      drawSolid(this.combineMeshes.beacons, combineMats.mBase, 0.0, beaconPulse, 1.0, this.combine.y);
      if (combineMats.fillFrac > 0.02) {
        drawSolid(this.combineMeshes.grainPile, combineMats.mGrain, 0.0, 0.0, 1.0, this.combine.y);
      }
      // Continuous glistening 3D golden grain waterfall streaming out of the unloading auger spout!
      if (this.combine.unloading && this.spoutWorldPos) {
        const mPour = Mat4.create();
        Mat4.translate(mPour, mPour, this.spoutWorldPos[0], this.spoutWorldPos[1], this.spoutWorldPos[2]);
        const wobble = 0.94 + Math.sin(this.time * 28.0) * 0.06;
        Mat4.scale(mPour, mPour, wobble, 1.0, wobble);
        drawSolid(this.combineMeshes.pourStream, mPour, 0.0, 0.0, 1.0, this.combine.y);
      }

      // Wheeling Ambient Barn Swallows over the cut field!
      const mBird = Mat4.create();
      for (let i = 0; i < this.swallows.length; i++) {
        const sw = this.swallows[i];
        const a = sw.angle + this.time * sw.speed;
        const bx = this.combine.x + sw.centerOffX + Math.cos(a) * sw.radius;
        const bz = this.combine.z + sw.centerOffZ + Math.sin(a) * sw.radius;
        const by = this.combine.y + sw.height + Math.sin(this.time * 1.4 + sw.phase) * 1.8;
        Mat4.identity(mBird);
        Mat4.translate(mBird, mBird, bx, by, bz);
        Mat4.rotateY(mBird, mBird, -a);
        Mat4.rotateZ(mBird, mBird, 0.35 + Math.sin(this.time * 9.0 + sw.phase) * 0.25);
        drawSolid(this.swallowMesh, mBird, 0.0, 0.0, 1.0);
      }

      // 2E. Botanical Multi-Species Tree Canopies (Two-Sided Alpha Cutout + Wind Flutter + Backlit Translucency!)
      gl.disable(gl.CULL_FACE);
      const folP = this.programs.foliage;
      gl.useProgram(folP.program);
      gl.uniformMatrix4fv(folP.u.uVP, false, this.matVP);
      gl.uniformMatrix4fv(folP.u.uLightVP, false, this.matLightVP);
      gl.uniform1f(folP.u.uShadowEnabled, 1.0);
      gl.uniform1i(folP.u.uShadowMap, 3);
      gl.uniform1f(folP.u.uTime, this.time);
      this.setAtmosUniforms(folP.u, sunDir);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.broadleaf);
      gl.uniform1i(folP.u.uLeafTex, 0);
      gl.bindVertexArray(this.forest.broadleaf.vao);
      gl.drawElements(gl.TRIANGLES, this.forest.broadleaf.count, this.forest.broadleaf.indexType, 0);

      gl.bindTexture(gl.TEXTURE_2D, this.textures.conifer);
      gl.bindVertexArray(this.forest.conifer.vao);
      gl.drawElements(gl.TRIANGLES, this.forest.conifer.count, this.forest.conifer.indexType, 0);

      // 2F. Transparent Passes: Farm Pond Water + Tinted Reflective Cab Glass + Backlit Chaff Plume!
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      // Farm Pond Water (Dual-Layer Normal-Map Ripples, Sky/Treeline Fresnel Reflection, Sun Glitter, Soft Wet Shore)
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      const watP = this.programs.water;
      gl.useProgram(watP.program);
      gl.uniformMatrix4fv(watP.u.uVP, false, this.matVP);
      gl.uniform1f(watP.u.uTime, this.time);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.waterNormal);
      gl.uniform1i(watP.u.uWaterNormal, 0);
      this.setAtmosUniforms(watP.u, sunDir);
      gl.bindVertexArray(this.waterMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.waterMesh.count, this.waterMesh.indexType, 0);

      // Tinted Reflective Cab Glass (skip in Cab FPS mode so view out windshield is crystal clear!)
      if (this.camModeIdx !== 1) {
        gl.useProgram(solP.program);
        drawSolid(this.combineMeshes.cabGlass, combineMats.mBase, 0.0, 0.0, 0.72);
      }

      // Backlit Chaff, Dust & Fluttering Straw Particles
      if (this.particles.length > 0) {
        const count = this.particles.length;
        const d = this.partData;
        for (let i = 0; i < count; i++) {
          const p = this.particles[i];
          const t = p.age / p.life;
          const sz = p.size + (p.maxSize - p.size) * t;
          const fade = Math.sin(Math.min(1, t * 4.0) * Math.PI * 0.5) * (1.0 - t * t);
          const off = i * 10;
          d[off] = p.x;
          d[off + 1] = p.y;
          d[off + 2] = p.z;
          d[off + 3] = sz;
          d[off + 4] = p.r;
          d[off + 5] = p.g;
          d[off + 6] = p.b;
          d[off + 7] = p.alpha * fade;
          d[off + 8] = p.rot;
          d[off + 9] = p.kind;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.partInstVBO);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.subarray(0, count * 10));

        const prtP = this.programs.particles;
        gl.useProgram(prtP.program);
        gl.uniformMatrix4fv(prtP.u.uVP, false, this.matVP);
        this.setAtmosUniforms(prtP.u, sunDir);
        // Camera right & up vectors directly from View matrix rows!
        gl.uniform3f(prtP.u.uCamRight, this.matView[0], this.matView[4], this.matView[8]);
        gl.uniform3f(prtP.u.uCamUp, this.matView[1], this.matView[5], this.matView[9]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures.dust);
        gl.uniform1i(prtP.u.uDustTex, 0);

        gl.bindVertexArray(this.partVAO);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);

      // ---- PASS 3: BLOOM EXTRACT + SEPARABLE GAUSSIAN BLUR + ACES TONE MAP + FXAA ----
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(this.fullTri.vao);

      // 3A. Bloom extract
      const b0 = this.bloomFBOs[0];
      const b1 = this.bloomFBOs[1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, b0.fbo);
      gl.viewport(0, 0, b0.w, b0.h);
      const beP = this.programs.bloomExtract;
      gl.useProgram(beP.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.hdrFBO.tex);
      gl.uniform1i(beP.u.uSceneTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3B. Horizontal & vertical blur passes
      const blP = this.programs.blur;
      gl.useProgram(blP.program);
      gl.uniform1i(blP.u.uTex, 0);
      for (let pass = 0; pass < 2; pass++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b1.fbo);
        gl.bindTexture(gl.TEXTURE_2D, b0.tex);
        gl.uniform2f(blP.u.uDir, 1.5 / b0.w, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, b0.fbo);
        gl.bindTexture(gl.TEXTURE_2D, b1.tex);
        gl.uniform2f(blP.u.uDir, 0.0, 1.5 / b0.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // 3C. Final Composite to Screen (ACES Filmic + Bloom + FXAA + Vignette)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      const compP = this.programs.composite;
      gl.useProgram(compP.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.hdrFBO.tex);
      gl.uniform1i(compP.u.uSceneTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, b0.tex);
      gl.uniform1i(compP.u.uBloomTex, 1);
      gl.uniform2f(compP.u.uInvRes, 1.0 / this.width, 1.0 / this.height);
      gl.uniform1f(compP.u.uExposure, TIME_PRESETS[this.timePresetIdx].exposure);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    loop(ts) {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) * 0.001));
      this.lastFrameTs = ts;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame((t) => this.loop(t));
    }

    exposeDebugAPI() {
      window.FarmTimeDebug = {
        engine: this,
        startImmediate: () => {
          this.startGame();
        },
        setCameraFree: (pos, target) => {
          this.freeCamOverride = true;
          this.camModeIdx = 0;
          this.cam.pos = [pos[0], pos[1], pos[2]];
          this.cam.target = [target[0], target[1], target[2]];
          this.render();
        },
        setCamMode: (idx) => {
          this.freeCamOverride = false;
          this.camModeIdx = idx;
          this.cam.userOrbited = false;
          this.update(0.016);
          this.render();
        },
        setOrbit: (yaw, pitch, dist) => {
          this.freeCamOverride = false;
          this.camModeIdx = 0;
          this.cam.orbitYaw = yaw;
          this.cam.orbitPitch = pitch;
          this.cam.orbitDist = dist;
          this.cam.userOrbited = true;
          this.snapCamera();
          this.render();
        },
        setTimeOfDay: (idx) => {
          this.timePresetIdx = idx % TIME_PRESETS.length;
          this.workLights = TIME_PRESETS[this.timePresetIdx].lightsDefault;
          this.render();
        },
        setCrop: (id) => {
          this.switchCrop(id);
          this.render();
        },
        simulateDrive: (steps, dt, throttle, steer, opts) => {
          this.started = true;
          const overlay = document.getElementById('start-overlay');
          if (overlay) overlay.classList.add('hidden');
          const hudRoot = document.getElementById('hud-root');
          if (hudRoot) hudRoot.classList.add('visible');
          if (opts && opts.callCart !== undefined) this.cart.called = opts.callCart;
          if (opts && opts.augerOut !== undefined) this.combine.augerTargetOut = opts.augerOut;
          if (opts && opts.windrow !== undefined) this.windrowMode = opts.windrow;
          this.keys['KeyW'] = throttle > 0;
          this.keys['KeyS'] = throttle < 0;
          this.keys['KeyA'] = steer > 0;
          this.keys['KeyD'] = steer < 0;
          for (let i = 0; i < steps; i++) {
            this.update(dt || 0.033);
          }
          this.keys['KeyW'] = this.keys['KeyS'] = this.keys['KeyA'] = this.keys['KeyD'] = false;
          this.render();
          return window.FarmTimeDebug.getStats();
        },
        stepOneFrame: (dt) => {
          this.update(dt || 0.0167);
          this.render();
        },
        getStats: () => ({
          combine: {
            x: +this.combine.x.toFixed(2),
            y: +this.combine.y.toFixed(2),
            z: +this.combine.z.toFixed(2),
            yaw: +this.combine.yaw.toFixed(3),
            speed: +this.combine.speed.toFixed(2),
            tankBu: +this.combine.tankBushels.toFixed(1),
            cropLoad: +this.combine.cropLoad.toFixed(2),
            unloading: this.combine.unloading,
          },
          cart: {
            x: +this.cart.x.toFixed(2),
            z: +this.cart.z.toFixed(2),
            called: this.cart.called,
            fillBu: +this.cart.fillBushels.toFixed(1),
          },
          harvestPct: +this.field.getHarvestPercent().toFixed(2),
          particles: this.particles.length,
          trees: this.forest.positions.length,
          camPos: this.cam.pos.map((v) => +v.toFixed(2)),
        }),
      };
    }
  }

  // Auto-boot when DOM ready
  window.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('farm-canvas');
    if (!canvas) return;
    try {
      window._farmEngine = new FarmEngine(canvas);
    } catch (err) {
      console.error(err);
      const errBox = document.getElementById('webgl-error');
      if (errBox) {
        errBox.textContent = err.message || 'WebGL 2 failed to initialize.';
        errBox.style.display = 'flex';
      }
    }
  });
})();
