/**
 * Farm Time — Custom GLSL ES 3.00 Shader Suite
 * Physically-inspired golden-hour sky, PCF soft shadows, GPU terrain splatting,
 * camera-snapped instanced crops, PBR-lite machinery, botanical foliage,
 * reflective farm pond water, backlit chaff particles, and ACES HDR + FXAA post-process.
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  const COMMON_ATMOS = /* glsl */ `
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyZenith;
    uniform vec3 uSkyHorizon;
    uniform vec3 uFogColor;
    uniform float uFogDensity;

    vec3 evalSkyColor(vec3 rd) {
      float y = clamp(rd.y, -0.08, 1.0);
      float hFactor = pow(1.0 - max(y, 0.0), 3.6);
      vec3 sky = mix(uSkyZenith, uSkyHorizon, hFactor);
      // Warm Mie golden glow around sun direction
      float sunCos = max(dot(rd, uSunDir), 0.0);
      vec3 mie = uSunColor * (pow(sunCos, 7.0) * 0.28 + pow(sunCos, 48.0) * 0.55);
      sky += mie * mix(0.35, 1.0, hFactor);
      // Subtle grounded bounce below horizon
      if (y < 0.0) {
        sky = mix(uSkyHorizon * 0.68, uFogColor * 0.42, clamp(-y * 8.0, 0.0, 1.0));
      }
      return sky;
    }

    vec3 applyAerialFog(vec3 color, vec3 worldPos, vec3 camPos) {
      vec3 diff = worldPos - camPos;
      float dist = length(diff);
      vec3 rd = diff / max(dist, 0.0001);
      // Keep foreground & mid-ground crystal clear, gently veil distant hills
      float fogDist = max(dist - 38.0, 0.0);
      float fogFactor = 1.0 - exp(-fogDist * uFogDensity);
      fogFactor = clamp(fogFactor * 0.88, 0.0, 0.90);
      float sunAmt = max(dot(rd, uSunDir), 0.0);
      vec3 hazeCol = mix(uFogColor, uSunColor * 0.85, pow(sunAmt, 6.0) * 0.36);
      return mix(color, hazeCol, fogFactor);
    }
  `;

  const COMMON_SHADOW = /* glsl */ `
    uniform sampler2D uShadowMap;
    uniform mat4 uLightVP;
    uniform float uShadowEnabled;

    float sampleShadowPCF(vec3 worldPos, vec3 normal, vec3 sunDir) {
      if (uShadowEnabled < 0.5) return 1.0;
      float ndl = max(dot(normal, sunDir), 0.0);
      // Generous normal-offset bias eliminates stair-stepped self-shadow acne on combine panels & cab pillars
      vec3 biasedPos = worldPos + normal * (0.14 + 0.24 * (1.0 - ndl));
      vec4 lp = uLightVP * vec4(biasedPos, 1.0);
      vec3 proj = lp.xyz / lp.w * 0.5 + 0.5;
      if (proj.x <= 0.01 || proj.x >= 0.99 || proj.y <= 0.01 || proj.y >= 0.99 || proj.z > 0.998) {
        return 1.0;
      }
      // Smooth wide edge fade prevents hard horizontal shadow-box cutoffs on distant grain bins!
      float edgeDist = min(min(proj.x, 1.0 - proj.x), min(proj.y, 1.0 - proj.y));
      float edgeFade = smoothstep(0.01, 0.16, edgeDist);
      float bias = max(0.0010, 0.0032 * (1.0 - ndl));

      // 12-tap Poisson-disk rotated PCF kernel (silky soft shadows, zero blocky checkerboard squares!)
      vec2 poisson[12];
      poisson[0]  = vec2(-0.326, -0.406);
      poisson[1]  = vec2(-0.840, -0.074);
      poisson[2]  = vec2(-0.696,  0.457);
      poisson[3]  = vec2(-0.203,  0.621);
      poisson[4]  = vec2( 0.962, -0.195);
      poisson[5]  = vec2( 0.473, -0.480);
      poisson[6]  = vec2( 0.519,  0.767);
      poisson[7]  = vec2( 0.185, -0.893);
      poisson[8]  = vec2( 0.507,  0.064);
      poisson[9]  = vec2( 0.896,  0.412);
      poisson[10] = vec2(-0.322, -0.933);
      poisson[11] = vec2(-0.792, -0.598);

      float ang = fract(sin(dot(floor(worldPos.xz * 20.0), vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
      float ca = cos(ang), sa = sin(ang);
      mat2 rot = mat2(ca, -sa, sa, ca);
      float radius = 2.15 / 2048.0;
      float sum = 0.0;
      for (int i = 0; i < 12; i++) {
        vec2 off = rot * poisson[i] * radius;
        float d = texture(uShadowMap, proj.xy + off).r;
        sum += (proj.z - bias <= d) ? 1.0 : 0.0;
      }
      float lit = sum / 12.0;
      return mix(1.0, lit, edgeFade);
    }
  `;

  // =========================================================================
  // 1. SKY DOME + DRIFTING GOLDEN-HOUR CLOUDS
  // =========================================================================
  const SKY_VS = `#version 300 es
    layout(location = 0) in vec2 aPos;
    out vec2 vNdc;
    void main() {
      vNdc = aPos;
      gl_Position = vec4(aPos, 0.9999, 1.0);
    }
  `;

  const SKY_FS = `#version 300 es
    precision highp float;
    in vec2 vNdc;
    out vec4 fragColor;

    uniform mat4 uInvVP;
    uniform vec3 uCamPos;
    uniform float uTime;
    ${COMMON_ATMOS}

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * vnoise(p);
        p = rot * p * 2.04;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec4 pNear = uInvVP * vec4(vNdc, -1.0, 1.0);
      vec4 pFar = uInvVP * vec4(vNdc, 1.0, 1.0);
      vec3 rd = normalize(pFar.xyz / pFar.w - pNear.xyz / pNear.w);

      vec3 col = evalSkyColor(rd);

      // Crisp solar disc with warm bloom core
      float sunDot = dot(rd, uSunDir);
      float sunDisc = smoothstep(0.99935, 0.99975, sunDot);
      col += uSunColor * sunDisc * 4.5;

      // Sweeping sculpted prairie fair-weather cumulus & sunlit high cirrus clouds!
      if (rd.y > 0.018) {
        vec2 cloudUV = rd.xz / (rd.y + 0.16) * 0.52 + vec2(uTime * 0.004, uTime * 0.0016);
        float cBase = fbm(cloudUV * 1.25);
        float cDetail = fbm(cloudUV * 2.95 + vec2(3.7, -2.4));
        float cWisps = fbm(cloudUV * 5.2 + vec2(-1.8, 5.1));
        float shape = cBase * 0.62 + cDetail * 0.28 + cWisps * 0.14;
        float density = smoothstep(0.45, 0.72, shape);
        float horizonFade = smoothstep(0.018, 0.16, rd.y) * (1.0 - smoothstep(0.68, 0.96, rd.y) * 0.35);
        density *= horizonFade * 0.88;

        // Directional silver/gold sun-lining vs sculpted shadowed cloud underside!
        float cLit = fbm(cloudUV * 1.25 + uSunDir.xz * 0.16);
        float edgeGlow = clamp((cBase - cLit) * 3.4 + 0.52, 0.0, 1.0);
        float sunForward = pow(max(sunDot, 0.0), 4.0);
        vec3 cloudShadow = mix(uSkyZenith * 0.72 + vec3(0.14, 0.12, 0.16), uFogColor * 0.72, 0.45);
        vec3 cloudBright = mix(vec3(1.02, 0.97, 0.90), uSunColor * 1.45, 0.42 + sunForward * 0.58);
        vec3 cloudCol = mix(cloudShadow, cloudBright, edgeGlow);
        col = mix(col, cloudCol, density);
      }

      fragColor = vec4(col, 1.0);
    }
  `;

  // =========================================================================
  // 2. SHADOW MAP DEPTH PASS (Solid & Alpha-Cutout Foliage)
  // =========================================================================
  const SHADOW_VS = `#version 300 es
    layout(location = 0) in vec3 aPos;
    layout(location = 2) in vec2 aUV;
    layout(location = 4) in vec3 aMat;
    uniform mat4 uLightVP;
    uniform mat4 uModel;
    uniform float uTime;
    uniform float uIsFoliage;
    out vec2 vUV;
    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      if (uIsFoliage > 0.5) {
        float w = aMat.x;
        wp.x += sin(uTime * 1.8 + wp.x * 0.4 + wp.z * 0.3) * 0.12 * w;
        wp.z += cos(uTime * 1.4 + wp.z * 0.4) * 0.09 * w;
      }
      vUV = aUV;
      gl_Position = uLightVP * wp;
    }
  `;

  const SHADOW_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    uniform sampler2D uAlphaTex;
    uniform float uIsFoliage;
    void main() {
      if (uIsFoliage > 0.5) {
        float a = texture(uAlphaTex, vUV).a;
        if (a < 0.42) discard;
      }
    }
  `;

  // =========================================================================
  // 3. TERRAIN SHADER (Field Stubble, Tire Ruts, Straw Windrow, Road, Shore, Distant Patchwork)
  // =========================================================================
  const TERRAIN_VS = `#version 300 es
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec3 aNormal;
    layout(location = 2) in vec3 aMeta; // fieldSDF, roadDist, pondDist
    uniform mat4 uVP;
    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec3 vMeta;
    void main() {
      vWorldPos = aPos;
      vNormal = aNormal;
      vMeta = aMeta;
      gl_Position = uVP * vec4(aPos, 1.0);
    }
  `;

  const TERRAIN_FS = `#version 300 es
    precision highp float;
    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec3 vMeta;
    out vec4 fragColor;

    uniform vec3 uCamPos;
    uniform sampler2D uFieldTex;
    uniform sampler2D uGroundNoise;
    uniform float uFieldHalfExtent;
    uniform vec3 uStubbleColor;
    uniform vec3 uChaffColor;
    uniform float uWaterLevel;
    ${COMMON_ATMOS}
    ${COMMON_SHADOW}

    void main() {
      vec3 N = normalize(vNormal);
      vec2 xz = vWorldPos.xz;

      // Multi-scale rotated ground micro-detail (eliminates ALL checkerboard grass tiling!)
      mat2 rot1 = mat2(0.80, 0.60, -0.60, 0.80);
      mat2 rot2 = mat2(-0.54, 0.84, -0.84, -0.54);
      vec3 gNear = texture(uGroundNoise, xz * 0.11).rgb;
      vec3 gMid  = texture(uGroundNoise, (rot1 * xz) * 0.027 + vec2(0.37, 0.71)).rgb;
      vec3 gFar  = texture(uGroundNoise, (rot2 * xz) * 0.0082 + vec2(0.19, 0.43)).rgb;
      float soilNoise = gNear.r * 0.38 + gMid.r * 0.38 + gFar.r * 0.24;
      float grit = gNear.g * 0.55 + gMid.g * 0.45;
      float drillRow = gNear.b;

      // Base Midwestern late-summer pasture meadow (smooth organic mottling + fine blade grit, ZERO blur!)
      vec3 gFine = texture(uGroundNoise, xz * 0.36 + vec2(0.11, 0.27)).rgb;
      vec3 lushGrass = vec3(0.21, 0.31, 0.11);
      vec3 dryGrass  = vec3(0.45, 0.41, 0.19);
      vec3 albedo = mix(lushGrass, dryGrass, smoothstep(0.22, 0.78, gMid.r * 0.56 + gFar.r * 0.44));
      albedo *= (0.82 + grit * 0.22 + (gFine.g - 0.5) * 0.22);
      float rough = 0.90;

      // Distant patchwork rolling hills beyond playable farm (soft organic warped field boundaries + texture!)
      float distOrigin = length(xz);
      if (distOrigin > 118.0) {
        float patchMask = smoothstep(118.0, 168.0, distOrigin);
        // Domain-warp field borders gently so no razor-sharp straight diagonal seam cuts across hills!
        vec2 warped = xz + vec2(gFar.r - 0.5, gMid.r - 0.5) * 28.0;
        vec2 cell = floor(warped / 145.0);
        vec2 cellFrac = fract(warped / 145.0);
        float cid = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
        vec3 patchCol;
        if (cid < 0.30) patchCol = vec3(0.56, 0.45, 0.20);      // golden wheat field
        else if (cid < 0.56) patchCol = vec3(0.35, 0.31, 0.18); // harvested stubble
        else if (cid < 0.80) patchCol = vec3(0.20, 0.29, 0.13); // lush green corn/pasture
        else patchCol = vec3(0.28, 0.22, 0.15);                 // tilled loam
        // Subtle dark hedgerow border along distant field edges!
        float border = smoothstep(0.04, 0.0, min(min(cellFrac.x, 1.0 - cellFrac.x), min(cellFrac.y, 1.0 - cellFrac.y)));
        patchCol = mix(patchCol, vec3(0.14, 0.20, 0.10), border * 0.65);
        float stripe = 0.93 + 0.07 * sin((cid > 0.5 ? xz.x : xz.y) * 0.18);
        albedo = mix(albedo, patchCol * stripe * (0.84 + soilNoise * 0.32), patchMask);
      }

      // ---- HARVESTABLE FIELD SOIL / STUBBLE / TIRE RUTS / STRAW WINDROW ----
      vec2 fieldUV = (xz + uFieldHalfExtent) / (uFieldHalfExtent * 2.0);
      if (fieldUV.x > 0.0 && fieldUV.x < 1.0 && fieldUV.y > 0.0 && fieldUV.y < 1.0) {
        vec4 fData = texture(uFieldTex, fieldUV);
        float inField = smoothstep(0.35, 0.75, fData.a);
        if (inField > 0.005) {
          float standing = fData.r;
          float straw = fData.g;
          float rut = fData.b;

          // Rich dark Midwestern loam soil underneath crops
          vec3 darkSoil = vec3(0.22, 0.16, 0.10) * (0.82 + soilNoise * 0.36);
          // Warm golden-amber cut stubble carpet (matches 3D stubble color seamlessly so stubble never vanishes!)
          vec3 cutStubble = mix(darkSoil * 1.15, uStubbleColor * (0.94 + grit * 0.28), 0.74 + drillRow * 0.20);
          // Warm golden-ochre shadowed understory under standing crop
          vec3 underStanding = mix(darkSoil * 0.85, uStubbleColor * 0.92, 0.72);
          vec3 fieldCol = mix(cutStubble, underStanding, smoothstep(0.10, 0.55, standing));

          // Spread chopped chaff / raised golden straw windrow ribbon
          vec3 strawCol = uChaffColor * (0.88 + grit * 0.24);
          float strawVis = smoothstep(0.08, 0.85, straw) * (1.0 - smoothstep(0.15, 0.5, standing));
          fieldCol = mix(fieldCol, strawCol, strawVis * 0.78);

          // Crisp twin wheel/tire track ruts in the stubble
          vec3 rutCol = darkSoil * 0.90;
          fieldCol = mix(fieldCol, rutCol, rut * 0.66);

          albedo = mix(albedo, fieldCol, inField);
        }
      }

      // ---- WARM LIMESTONE GRAVEL ROAD & FARMSTEAD YARD APRON (Textured aggregate, wheel tracks & feathered ditch!) ----
      float dRoad = vMeta.y;
      float roadHorizFade = 1.0 - smoothstep(145.0, 215.0, abs(xz.x));
      if (dRoad < 9.5 && roadHorizFade > 0.01) {
        float edgeBreak = (soilNoise - 0.5) * 2.0 + (grit - 0.5) * 0.85;
        float roadMask = (1.0 - smoothstep(3.1, 5.8, dRoad + edgeBreak)) * roadHorizFade;
        // Warm dusty crushed-limestone aggregate with dual darker compacted tire wheel-track bands!
        float pebble = texture(uGroundNoise, xz * 0.78).g;
        float pebbleFine = texture(uGroundNoise, xz * 1.95).r;
        vec3 gravel = vec3(0.56, 0.51, 0.42) * (0.72 + pebble * 0.32 + pebbleFine * 0.16 + soilNoise * 0.10);
        float trackPair = exp(-pow(abs(dRoad - 1.20) * 2.2, 2.0));
        gravel = mix(gravel, vec3(0.44, 0.39, 0.31) * (0.85 + pebble * 0.25), trackPair * 0.46);
        // Subtle grassy roadside ditch dip shading right outside the gravel shoulder
        float ditchBand = exp(-pow((dRoad - 6.6) * 0.55, 2.0)) * roadHorizFade;
        albedo *= (1.0 - ditchBand * 0.18);
        float verge = (1.0 - smoothstep(2.9, 6.8, dRoad + edgeBreak * 0.5)) * roadHorizFade;
        albedo = mix(albedo, mix(albedo, vec3(0.40, 0.37, 0.22), 0.48), verge * (1.0 - roadMask));
        albedo = mix(albedo, gravel, roadMask);
        rough = mix(rough, 0.94, roadMask);
      }

      // ---- FARM POND WET SHORELINE & SUBMERGED BED ----
      float heightAboveWater = vWorldPos.y - uWaterLevel;
      if (vMeta.z < 1.55 && heightAboveWater < 0.85) {
        float wetMask = 1.0 - smoothstep(-0.15, 0.72, heightAboveWater + (soilNoise - 0.5) * 0.26);
        vec3 wetMud = vec3(0.11, 0.095, 0.065) * (0.78 + grit * 0.36);
        vec3 pondSilt = vec3(0.18, 0.16, 0.10) * (0.82 + grit * 0.3);
        vec3 bankCol = mix(pondSilt, wetMud, smoothstep(-0.35, 0.15, heightAboveWater));
        albedo = mix(albedo, bankCol, wetMask);
        rough = mix(rough, 0.26, wetMask * smoothstep(-0.4, 0.3, heightAboveWater));
      }

      // ---- LIGHTING + PCF SOFT SHADOWS (Warm natural shadow fill — NEVER purple-lavender!) ----
      float ndl = max(dot(N, uSunDir), 0.0);
      float shadow = sampleShadowPCF(vWorldPos, N, uSunDir);
      vec3 direct = uSunColor * ndl * shadow * 1.52;

      float hemi = N.y * 0.5 + 0.5;
      vec3 shadowSky = mix(uSkyZenith * 0.58 + vec3(0.14, 0.13, 0.11), uSkyHorizon * 0.74, 0.48);
      vec3 ambient = mix(vec3(0.16, 0.14, 0.10), shadowSky * 0.52, hemi);

      vec3 col = albedo * (direct + ambient);

      // Subtle wet specular sheen on damp pond mud bank
      if (rough < 0.6) {
        vec3 V = normalize(uCamPos - vWorldPos);
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 42.0) * (1.0 - rough) * shadow;
        col += uSunColor * spec * 0.38;
      }

      col = applyAerialFog(col, vWorldPos, uCamPos);
      fragColor = vec4(col, 1.0);
    }
  `;

  // =========================================================================
  // 4. INSTANCED LIVING CROP FIELD SHADER (Camera-Snapped World Grid!)
  // =========================================================================
  const CROP_VS = `#version 300 es
    layout(location = 0) in vec3 aPos; // local clump (x, yNorm in [0..1], z)
    layout(location = 1) in vec2 aUV;

    uniform mat4 uVP;
    uniform sampler2D uFieldTex;
    uniform sampler2D uHeightTex;
    uniform float uFieldHalfExtent;
    uniform float uTime;
    uniform vec2 uGridOrigin;    // snapped world XZ origin of this LOD grid
    uniform int uGridDim;        // e.g. 140
    uniform float uCellSize;     // e.g. 0.42m for LOD0, 1.35m for LOD1
    uniform float uMinDist;      // inner cutout radius for LOD1 (0 for LOD0)
    uniform float uMaxDist;      // outer fade radius
    uniform vec2 uCamXZ;

    uniform float uCropHeight;
    uniform float uStubbleHeight;
    uniform float uWindBend;
    uniform float uBladeWidth;

    uniform vec3 uHeaderCenter;  // world pos of combine cutter bar center
    uniform vec3 uHeaderRight;   // unit right vector of header
    uniform float uHeaderHalfW;  // 5.3m
    uniform float uHeaderDown;   // 0..1

    out vec2 vUV;
    out vec3 vWorldPos;
    out float vHeightFrac;
    out float vStanding;
    out float vColorVar;
    out float vFade;

    float hash2(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      int ix = gl_InstanceID % uGridDim;
      int iz = gl_InstanceID / uGridDim;

      // Deterministic integer world cell index (NEVER slides when camera moves!)
      vec2 baseXZ = uGridOrigin + vec2(float(ix), float(iz)) * uCellSize;
      vec2 cellId = floor(baseXZ / uCellSize + 0.5);

      float h1 = hash2(cellId);
      float h2 = hash2(cellId + vec2(17.3, 41.7));
      float h3 = hash2(cellId + vec2(83.1, 19.9));

      // Organic jitter within cell (keeps rows subtle yet natural)
      vec2 worldXZ = baseXZ + (vec2(h1, h2) - 0.5) * uCellSize * 0.92;

      // Distance ring culling (LOD0 covers inner ring, LOD1 seamlessly covers outer field!)
      float distCam = length(worldXZ - uCamXZ);
      if (distCam < uMinDist || distCam > uMaxDist) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      vec2 fieldUV = (worldXZ + uFieldHalfExtent) / (uFieldHalfExtent * 2.0);
      if (fieldUV.x <= 0.004 || fieldUV.x >= 0.996 || fieldUV.y <= 0.004 || fieldUV.y >= 0.996) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      vec4 fData = texture(uFieldTex, fieldUV);
      if (fData.a < 0.55) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      float standing = smoothstep(0.12, 0.52, fData.r);
      // In LOD1 (far distance), skip tiny stubble so far GPU work stays ultra fast!
      if (uMinDist > 1.0 && standing < 0.25) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      // Sample exact terrain height from prebaked R16F heightmap texture
      float groundY = texture(uHeightTex, fieldUV).r;

      // Target stalk height: full lush crop vs crisp sheared stubble (crushed further in tire ruts!)
      float rutCrush = 1.0 - fData.b * 0.55;
      float targetH = mix(uStubbleHeight * rutCrush, uCropHeight * (0.86 + h3 * 0.28), standing);

      // Random rotation per clump
      float yaw = h3 * 6.2831853;
      float cy = cos(yaw), sy = sin(yaw);
      float widthScale = uBladeWidth * (uMinDist > 1.0 ? 2.45 : 1.08) * (0.88 + h1 * 0.32);

      vec3 local = vec3(
        (aPos.x * cy - aPos.z * sy) * widthScale,
        aPos.y * targetH,
        (aPos.x * sy + aPos.z * cy) * widthScale
      );

      // Traveling golden prairie wind waves!
      float yBend = aPos.y * aPos.y;
      float gust = sin(worldXZ.x * 0.085 + worldXZ.y * 0.055 - uTime * 2.05) * 0.55
                 + sin(worldXZ.x * 0.19 - worldXZ.y * 0.13 - uTime * 3.15) * 0.28
                 + 0.22;
      float bendAmt = uWindBend * standing * yBend;
      local.x += gust * bendAmt * 0.92;
      local.z += gust * bendAmt * 0.45;
      local.y -= abs(gust) * bendAmt * 0.18;

      // Interactive bending right in front of the combine's reel & cutter bar!
      if (standing > 0.3 && uHeaderDown > 0.2) {
        vec2 toStalk = worldXZ - uHeaderCenter.xz;
        float alongBar = clamp(dot(toStalk, uHeaderRight.xz), -uHeaderHalfW, uHeaderHalfW);
        vec2 nearestOnBar = uHeaderCenter.xz + uHeaderRight.xz * alongBar;
        vec2 pushVec = worldXZ - nearestOnBar;
        float dBar = length(pushVec);
        if (dBar < 1.85 && dBar > 0.01) {
          float push = smoothstep(1.85, 0.25, dBar) * yBend * 0.55 * uHeaderDown;
          vec2 dir = pushVec / dBar;
          local.x += dir.x * push;
          local.z += dir.y * push;
          local.y -= push * 0.32;
        }
      }

      vec3 wp = vec3(worldXZ.x + local.x, groundY + local.y - 0.04, worldXZ.y + local.z);
      vWorldPos = wp;
      vUV = vec2(aUV.x, mix(aUV.y * 0.34, aUV.y, standing)); // stubble shows lower cut stem!
      vHeightFrac = aPos.y;
      vStanding = standing;
      vColorVar = h2;
      // Soft cross-fade at both inner & outer LOD boundaries so LOD0 -> LOD1 is completely seamless!
      float inFade = (uMinDist > 0.5) ? smoothstep(uMinDist, uMinDist + 6.5, distCam) : 1.0;
      float outFade = 1.0 - smoothstep(uMaxDist * 0.78, uMaxDist, distCam);
      vFade = inFade * outFade;

      gl_Position = uVP * vec4(wp, 1.0);
    }
  `;

  const CROP_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    in vec3 vWorldPos;
    in float vHeightFrac;
    in float vStanding;
    in float vColorVar;
    in float vFade;
    out vec4 fragColor;

    uniform sampler2D uCropTex;
    uniform vec3 uCamPos;
    uniform vec3 uBaseColor;
    uniform vec3 uTipColor;
    uniform vec3 uStubbleColor;
    ${COMMON_ATMOS}
    ${COMMON_SHADOW}

    void main() {
      vec4 tex = texture(uCropTex, vUV);
      if (tex.a * vFade < 0.36) discard;

      // Rich base-to-tip shading with organic field color variation
      vec3 cropTint = mix(uBaseColor, uTipColor, pow(vHeightFrac, 0.72));
      cropTint = mix(uStubbleColor, cropTint, vStanding);
      cropTint *= (0.86 + vColorVar * 0.28);
      vec3 albedo = mix(cropTint, tex.rgb * cropTint * 1.38, 0.58);

      // Base ambient occlusion (dense stalks shade their roots deeply for rich golden contrast!)
      float rootAO = mix(0.28, 1.0, pow(vHeightFrac, 0.72));

      // Upward-tilted soft foliage normal for lush sunlit sheen
      vec3 N = normalize(vec3(0.18 * (vColorVar - 0.5), 0.90, 0.18 * (0.5 - vColorVar)));
      float ndl = max(dot(N, uSunDir), 0.0) * 0.76 + 0.24;
      float rawShadow = sampleShadowPCF(vWorldPos, vec3(0.0, 1.0, 0.0), uSunDir);
      // Translucent golden wheat stalks retain warm scattered bounce in shadow instead of turning muddy brown!
      float shadow = mix(0.36, 1.0, rawShadow);

      // Warm golden-hour backlit translucency through wheat awns & ears!
      vec3 V = normalize(uCamPos - vWorldPos);
      float backLight = pow(max(dot(-V, uSunDir), 0.0), 3.4) * vHeightFrac * vStanding;
      vec3 sss = uSunColor * uTipColor * backLight * rawShadow * 0.92;

      vec3 direct = uSunColor * ndl * shadow * 1.28;
      vec3 ambient = mix(uSkyZenith * 0.95, uSkyHorizon * 0.82, 0.45) * 0.44;
      vec3 col = albedo * rootAO * (direct + ambient) + sss;

      col = applyAerialFog(col, vWorldPos, uCamPos);
      fragColor = vec4(col, 1.0);
    }
  `;

  // =========================================================================
  // 5. PBR-LITE SOLID MESH SHADER (Combine, Grain Cart, Buildings, Bark, Fences)
  // =========================================================================
  const SOLID_VS = `#version 300 es
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec3 aNormal;
    layout(location = 2) in vec2 aUV;
    layout(location = 3) in vec3 aColor;
    layout(location = 4) in vec3 aMat; // rough, metal, extra

    uniform mat4 uVP;
    uniform mat4 uModel;
    uniform mat3 uNormalMat;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec2 vUV;
    out vec3 vColor;
    out vec3 vMat;
    out float vLocalY;

    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      vWorldPos = wp.xyz;
      vNormal = normalize(uNormalMat * aNormal);
      vUV = aUV;
      vColor = aColor;
      vMat = aMat;
      vLocalY = aPos.y;
      gl_Position = uVP * wp;
    }
  `;

  const SOLID_FS = `#version 300 es
    precision highp float;
    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec2 vUV;
    in vec3 vColor;
    in vec3 vMat;
    in float vLocalY;
    out vec4 fragColor;

    uniform vec3 uCamPos;
    uniform sampler2D uBarkTex;
    uniform sampler2D uCorrugatedTex;
    uniform sampler2D uBarnWoodTex;
    uniform float uDustAmount;     // 0 for buildings, 0.18 for dusty lower combine
    uniform float uDustBaseY;      // world ground Y under vehicle (so wheels & lower chassis dust accurately!)
    uniform float uEmissiveBoost;  // LED work lights & beacons intensity
    uniform float uAlphaOverride;  // 1.0 opaque, <1.0 for tinted cab glass
    ${COMMON_ATMOS}
    ${COMMON_SHADOW}

    void main() {
      vec3 N = normalize(vNormal);
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 albedo = vColor;
      float rough = clamp(vMat.x, 0.05, 0.98);
      float metal = clamp(vMat.y, 0.0, 1.0);
      float extra = vMat.z;

      // Emissive LED work lights / amber beacons / cab yield monitor
      if (extra > 2.5 && extra < 3.5) {
        vec3 em = albedo * (1.2 + uEmissiveBoost * 2.8);
        em = applyAerialFog(em, vWorldPos, uCamPos);
        fragColor = vec4(em, 1.0);
        return;
      }

      // Furrowed bark texture for trees & wooden posts
      if (extra > 0.5 && extra < 1.5) {
        vec3 bark = texture(uBarkTex, vUV).rgb;
        albedo *= bark * 1.75;
      }

      // High-contrast corrugated galvanized steel for grain bins & barn roofs
      if (extra > 1.5 && extra < 2.5) {
        vec3 cor = texture(uCorrugatedTex, vUV * vec2(1.0, 2.8)).rgb;
        albedo *= (0.36 + cor * 0.88);
        // Subtle normal ripple highlight feel via roughness modulation
        rough = clamp(rough + (0.5 - cor.r) * 0.18, 0.14, 0.65);
      }

      // Weathered vertical barn plank siding (extra == 5)
      if (extra > 4.5 && extra < 5.5) {
        vec3 wood = texture(uBarnWoodTex, vUV * vec2(0.85, 0.45)).rgb;
        albedo *= (0.38 + wood * 0.78);
      }

      // Subtle authentic harvest dust clinging ONLY to bottom ~0.85m above ground (never washing out dark tires!)
      if (uDustAmount > 0.01) {
        float hAbove = vWorldPos.y - uDustBaseY;
        float lowDust = (1.0 - smoothstep(0.05, 0.85, hAbove)) * uDustAmount;
        float upDust = max(N.y, 0.0) * 0.10 * uDustAmount;
        vec3 dustCol = vec3(0.54, 0.44, 0.28);
        albedo = mix(albedo, dustCol, clamp(lowDust + upDust, 0.0, 0.26));
        rough = mix(rough, 0.92, clamp(lowDust, 0.0, 0.35));
      }

      // Direct Sun + PCF Soft Shadow
      float ndl = max(dot(N, uSunDir), 0.0);
      float shadow = sampleShadowPCF(vWorldPos, N, uSunDir);

      // Physically-based GGX-inspired specular highlight (properly normalized — zero blown-out beige panels!)
      vec3 H = normalize(uSunDir + V);
      float ndh = max(dot(N, H), 0.0);
      float ndv = max(dot(N, V), 0.001);
      float shininess = mix(160.0, 12.0, rough * rough);
      float normSpec = (shininess + 8.0) / 25.1327;
      float specPow = pow(ndh, shininess) * normSpec * 0.24 * ndl;
      vec3 F0 = mix(vec3(0.04), albedo, metal);
      vec3 fresnel = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);

      // Hemisphere ambient (grounded shadows, cool blue sky top, warm golden wheat ground bounce)
      float hemi = N.y * 0.5 + 0.5;
      vec3 ambSky = mix(uSkyZenith * 0.95, uSkyHorizon * 0.78, 0.42) * 0.48;
      vec3 ambGround = vec3(0.24, 0.18, 0.10);
      vec3 ambient = mix(ambGround, ambSky, hemi);

      // Roughness-blurred environment reflection (rough tin & painted panels NEVER turn mirror-blue!)
      vec3 R = reflect(-V, N);
      vec3 rawEnv = evalSkyColor(R);
      // Desaturate & soften environment reflection as roughness increases
      float envLum = dot(rawEnv, vec3(0.299, 0.587, 0.114));
      vec3 softEnv = mix(rawEnv, vec3(envLum) * 0.95 + ambSky * 0.25, clamp(rough * 1.15, 0.0, 0.92));
      float envStrength = pow(1.0 - rough, 2.4) * 0.52;

      vec3 diffuse = albedo * (1.0 - metal * 0.78) * (uSunColor * ndl * shadow * 1.48 + ambient);
      vec3 specular = uSunColor * fresnel * specPow * shadow * 2.2 + softEnv * fresnel * envStrength;
      vec3 col = diffuse + specular;

      // Reflective tinted panoramic cab glass (extra == 4) — sleek dark automotive smoke glass!
      float alpha = uAlphaOverride;
      if (extra > 3.5 && extra < 4.5) {
        float glassFres = 0.12 + 0.68 * pow(1.0 - ndv, 3.0);
        vec3 darkGlass = vec3(0.018, 0.028, 0.042);
        vec3 coolEnv = mix(rawEnv * vec3(0.55, 0.68, 0.82), uSkyZenith * 0.9, 0.35);
        col = mix(darkGlass, coolEnv * 0.52 + uSunColor * specPow * shadow * 3.0, glassFres);
        alpha = mix(0.62, 0.94, glassFres);
      }

      col = applyAerialFog(col, vWorldPos, uCamPos);
      fragColor = vec4(col, alpha);
    }
  `;

  // =========================================================================
  // 6. BOTANICAL TREE FOLIAGE SHADER (Alpha Cutout + Wind Flutter + Backlit Translucency)
  // =========================================================================
  const FOLIAGE_VS = `#version 300 es
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec3 aNormal;
    layout(location = 2) in vec2 aUV;
    layout(location = 3) in vec3 aColor;
    layout(location = 4) in vec3 aMat; // x = windWeight, y = canopyAO

    uniform mat4 uVP;
    uniform float uTime;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec2 vUV;
    out vec3 vColor;
    out float vAO;

    void main() {
      vec3 wp = aPos;
      float w = aMat.x;
      // Gentle multi-frequency wind rustle across tree crowns
      float sway1 = sin(uTime * 1.7 + wp.x * 0.35 + wp.z * 0.28) * 0.14 * w;
      float sway2 = cos(uTime * 3.1 + wp.x * 0.9 - wp.y * 0.7) * 0.045 * w;
      wp.x += sway1 + sway2;
      wp.z += sway1 * 0.65 - sway2 * 0.5;
      wp.y += abs(sway2) * 0.35;

      vWorldPos = wp;
      vNormal = normalize(aNormal);
      vUV = aUV;
      vColor = aColor;
      vAO = aMat.y;
      gl_Position = uVP * vec4(wp, 1.0);
    }
  `;

  const FOLIAGE_FS = `#version 300 es
    precision highp float;
    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec2 vUV;
    in vec3 vColor;
    in float vAO;
    out vec4 fragColor;

    uniform sampler2D uLeafTex;
    uniform vec3 uCamPos;
    ${COMMON_ATMOS}
    ${COMMON_SHADOW}

    void main() {
      vec4 tex = texture(uLeafTex, vUV);
      if (tex.a < 0.42) discard;

      vec3 N = normalize(vNormal);
      if (!gl_FrontFacing) N = -N;
      // Blend card normal softly toward upward-outward crown dome so edge-on leaf cards NEVER turn dark black!
      N = normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.58));
      vec3 V = normalize(uCamPos - vWorldPos);

      vec3 albedo = tex.rgb * vColor;

      // Wrapped diffuse with rich plush rounded-crown lighting!
      float ndl = clamp((dot(N, uSunDir) + 0.42) / 1.42, 0.0, 1.0);
      float shadow = sampleShadowPCF(vWorldPos, vec3(0.0, 1.0, 0.0), uSunDir);
      float lit = mix(0.38, 1.0, shadow);

      // Warm backlit leaf translucency when looking toward the golden sun through the crown!
      float trans = pow(max(dot(-V, uSunDir), 0.0), 3.2) * vAO * lit;
      vec3 sss = albedo * uSunColor * trans * 1.05;

      float hemi = N.y * 0.5 + 0.5;
      vec3 ambient = mix(vec3(0.10, 0.11, 0.07), mix(uSkyZenith * 1.1, uSkyHorizon * 0.72, 0.35) * 0.46, hemi);
      vec3 col = albedo * (0.36 + 0.64 * vAO) * (uSunColor * ndl * lit * 1.38 + ambient) + sss;

      col = applyAerialFog(col, vWorldPos, uCamPos);
      fragColor = vec4(col, 1.0);
    }
  `;

  // =========================================================================
  // 7. REALISTIC FARM POND WATER SHADER (Dual-Layer Normal-Map Ripples, Glassy Sky Refl, Deep Olive Water)
  // =========================================================================
  const WATER_VS = `#version 300 es
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec2 aDepthShore; // x = water depth, y = normalized radial dist
    uniform mat4 uVP;
    out vec3 vWorldPos;
    out float vDepth;
    out float vRadial;
    void main() {
      vWorldPos = aPos;
      vDepth = aDepthShore.x;
      vRadial = aDepthShore.y;
      gl_Position = uVP * vec4(aPos, 1.0);
    }
  `;

  const WATER_FS = `#version 300 es
    precision highp float;
    in vec3 vWorldPos;
    in float vDepth;
    in float vRadial;
    out vec4 fragColor;

    uniform sampler2D uWaterNormal;
    uniform vec3 uCamPos;
    uniform float uTime;
    ${COMMON_ATMOS}

    void main() {
      if (vDepth <= 0.0) discard;

      vec3 V = normalize(uCamPos - vWorldPos);
      float dist = length(uCamPos - vWorldPos);
      float detailFade = 1.0 / (1.0 + dist * 0.012);

      // 3-layer rotated normal-map ripples (organic liquid pond surface, ZERO parallel plastic stripes!)
      mat2 rotA = mat2(0.47, 0.88, -0.88, 0.47);
      mat2 rotB = mat2(-0.78, 0.62, -0.62, -0.78);
      vec2 uv1 = vWorldPos.xz * 0.072 + vec2(uTime * 0.011, uTime * 0.007);
      vec2 uv2 = (rotA * vWorldPos.xz) * 0.165 + vec2(-uTime * 0.014, uTime * 0.010);
      vec2 uv3 = (rotB * vWorldPos.xz) * 0.340 + vec2(uTime * 0.018, -uTime * 0.015);
      vec3 n1 = texture(uWaterNormal, uv1).rgb * 2.0 - 1.0;
      vec3 n2 = texture(uWaterNormal, uv2).rgb * 2.0 - 1.0;
      vec3 n3 = texture(uWaterNormal, uv3).rgb * 2.0 - 1.0;
      vec2 tilt = (n1.xy * 0.55 + n2.xy * 0.42 + n3.xy * 0.25) * 0.068 * detailFade;
      vec3 N = normalize(vec3(tilt.x, 1.0, tilt.y));

      float ndv = clamp(dot(N, V), 0.001, 1.0);
      float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.4);

      // Rich sky reflection + convincing dark mirrored shoreline treeline & grassy bank reflection!
      vec3 R = reflect(-V, N);
      R.y = max(R.y, 0.015);
      vec3 skyRefl = evalSkyColor(R) * 0.82;
      // Opposite bank & lush green tree canopy silhouette reflected across the upper third of the pond!
      float bankNoise = sin(vWorldPos.x * 0.22 + n1.x * 1.4) * 0.5 + sin(vWorldPos.z * 0.31 - n2.y * 1.1) * 0.5;
      float treeReach = 0.18 + 0.14 * (bankNoise * 0.5 + 0.5);
      float treeSilhouette = (1.0 - smoothstep(0.03, treeReach, R.y)) * smoothstep(0.18, 0.88, vRadial);
      vec3 treelineRefl = mix(vec3(0.06, 0.11, 0.045), vec3(0.12, 0.16, 0.06), bankNoise * 0.5 + 0.5);
      vec3 reflCol = mix(skyRefl, treelineRefl, treeSilhouette * 0.86);

      // Deep realistic Midwestern farm pond body (translucent dark olive shallows -> deep emerald-slate!)
      vec3 shallowCol = vec3(0.10, 0.11, 0.065);
      vec3 deepCol    = vec3(0.024, 0.062, 0.058);
      float depthT = 1.0 - exp(-vDepth * 2.2);
      vec3 waterBody = mix(shallowCol, deepCol, depthT) * (0.58 + 0.62 * max(uSunDir.y, 0.18));

      // Dampen Fresnel right at the very shallow shore rim (eliminates the glowing white shoreline halo completely!)
      float shoreWetFactor = smoothstep(0.02, 0.42, vDepth);
      float reflWeight = clamp((fresnel * 0.84 + 0.05) * shoreWetFactor, 0.02, 0.84);

      // Crisp micro-sparkle sun glitter
      vec3 H = normalize(uSunDir + V);
      float ndh = max(dot(N, H), 0.0);
      float specSparkle = pow(ndh, 480.0) * 4.2 + pow(ndh, 72.0) * 0.28;
      vec3 sunGlint = uSunColor * specSparkle * smoothstep(0.10, 0.50, vDepth);

      vec3 col = mix(waterBody, reflCol, reflWeight) + sunGlint;
      float shoreAlpha = smoothstep(0.0, 0.14, vDepth);

      col = applyAerialFog(col, vWorldPos, uCamPos);
      fragColor = vec4(col, shoreAlpha * 0.96);
    }
  `;

  // =========================================================================
  // 8. BACKLIT CHAFF, DUST PLUME & FLUTTERING STRAW PARTICLES (Instanced)
  // Instance attributes: aInstPosSize(vec4: xyz, size), aInstColorAlpha(vec4: rgb, alpha), aInstRotKind(vec2: angle, kind)
  // =========================================================================
  const PARTICLE_VS = `#version 300 es
    layout(location = 0) in vec2 aQuad;           // [-0.5..0.5]
    layout(location = 1) in vec4 aInstPosSize;    // world xyz, size
    layout(location = 2) in vec4 aInstColorAlpha; // tint rgb, alpha
    layout(location = 3) in vec2 aInstRotKind;    // rot angle, kind (0=dust cloud, 1=straw bit, 2=grain kernel stream)

    uniform mat4 uVP;
    uniform vec3 uCamRight;
    uniform vec3 uCamUp;

    out vec2 vUV;
    out vec4 vColAlpha;
    out float vKind;
    out vec3 vWorldPos;

    void main() {
      float c = cos(aInstRotKind.x), s = sin(aInstRotKind.x);
      vec2 q = aQuad;
      // Elongate straw bits & falling grain streaks!
      if (aInstRotKind.y > 0.5 && aInstRotKind.y < 1.5) {
        q.x *= 2.4;
        q.y *= 0.28;
      } else if (aInstRotKind.y > 1.5) {
        q.x *= 0.45;
        q.y *= 2.2;
      }
      vec2 rq = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * aInstPosSize.w;
      vec3 wp = aInstPosSize.xyz + uCamRight * rq.x + uCamUp * rq.y;

      vUV = aQuad + 0.5;
      vColAlpha = aInstColorAlpha;
      vKind = aInstRotKind.y;
      vWorldPos = wp;
      gl_Position = uVP * vec4(wp, 1.0);
    }
  `;

  const PARTICLE_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    in vec4 vColAlpha;
    in float vKind;
    in vec3 vWorldPos;
    out vec4 fragColor;

    uniform sampler2D uDustTex;
    uniform vec3 uCamPos;
    ${COMMON_ATMOS}

    void main() {
      float mask;
      if (vKind < 0.5) {
        // Soft wispy backlit dust & chaff cloud
        mask = texture(uDustTex, vUV).a * 2.1;
      } else {
        // Crisp oval straw shred or pouring grain kernel stream
        vec2 d = (vUV - 0.5) * 2.0;
        mask = smoothstep(1.0, 0.35, dot(d, d));
      }

      float alpha = clamp(mask * vColAlpha.a, 0.0, 1.0);
      if (alpha < 0.01) discard;

      // Iconic Mie forward scattering: golden halo when low sun backlights the harvest dust!
      vec3 V = normalize(vWorldPos - uCamPos);
      float sunScatter = pow(max(dot(V, uSunDir), 0.0), 3.0);
      vec3 lit = vColAlpha.rgb * (uSunColor * (0.82 + sunScatter * 1.35) + uSkyHorizon * 0.42);
      lit = applyAerialFog(lit, vWorldPos, uCamPos);

      fragColor = vec4(lit, alpha);
    }
  `;

  // =========================================================================
  // 9. HDR POST-PROCESS (Bloom Extract + Separable Blur + ACES Tone Mapping + FXAA)
  // =========================================================================
  const POST_VS = `#version 300 es
    layout(location = 0) in vec2 aPos;
    out vec2 vUV;
    void main() {
      vUV = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const BLOOM_EXTRACT_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    out vec4 fragColor;
    uniform sampler2D uSceneTex;
    void main() {
      vec3 c = texture(uSceneTex, vUV).rgb;
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float soft = smoothstep(0.92, 1.75, lum);
      fragColor = vec4(c * soft, 1.0);
    }
  `;

  const BLUR_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    out vec4 fragColor;
    uniform sampler2D uTex;
    uniform vec2 uDir;
    void main() {
      vec3 sum = texture(uTex, vUV).rgb * 0.227027;
      sum += texture(uTex, vUV + uDir * 1.3846).rgb * 0.316216;
      sum += texture(uTex, vUV - uDir * 1.3846).rgb * 0.316216;
      sum += texture(uTex, vUV + uDir * 3.2307).rgb * 0.070270;
      sum += texture(uTex, vUV - uDir * 3.2307).rgb * 0.070270;
      fragColor = vec4(sum, 1.0);
    }
  `;

  const COMPOSITE_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;
    out vec4 fragColor;

    uniform sampler2D uSceneTex;
    uniform sampler2D uBloomTex;
    uniform vec2 uInvRes;
    uniform float uExposure;

    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec3 sampleTonemapped(vec2 uv) {
      vec3 hdr = texture(uSceneTex, uv).rgb + texture(uBloomTex, uv).rgb * 0.26;
      vec3 mapped = acesFilm(hdr * uExposure);
      return pow(mapped, vec3(1.0 / 2.2));
    }

    void main() {
      // Lightweight FXAA in LDR space for crisp anti-aliased silhouettes & wheat awns
      vec3 cM = sampleTonemapped(vUV);
      vec3 cNW = sampleTonemapped(vUV + vec2(-1.0, -1.0) * uInvRes);
      vec3 cNE = sampleTonemapped(vUV + vec2( 1.0, -1.0) * uInvRes);
      vec3 cSW = sampleTonemapped(vUV + vec2(-1.0,  1.0) * uInvRes);
      vec3 cSE = sampleTonemapped(vUV + vec2( 1.0,  1.0) * uInvRes);

      float lM = luma(cM);
      float lNW = luma(cNW), lNE = luma(cNE), lSW = luma(cSW), lSE = luma(cSE);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
      float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));

      vec2 dir;
      dir.x = -((lNW + lNE) - (lSW + lSE));
      dir.y =  ((lNW + lSW) - (lNE + lSE));
      float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-4.0), vec2(4.0)) * uInvRes;

      vec3 rgbA = 0.5 * (sampleTonemapped(vUV + dir * (1.0 / 3.0 - 0.5)) + sampleTonemapped(vUV + dir * (2.0 / 3.0 - 0.5)));
      vec3 rgbB = rgbA * 0.5 + 0.25 * (sampleTonemapped(vUV + dir * -0.5) + sampleTonemapped(vUV + dir * 0.5));
      float lB = luma(rgbB);
      vec3 col = (lB < lMin || lB > lMax) ? rgbA : rgbB;

      // Subtle cinematic vignette (keeps focus naturally on the combine & harvest horizon)
      vec2 vigUV = vUV * 2.0 - 1.0;
      float vig = 1.0 - dot(vigUV * vec2(0.75, 0.9), vigUV * vec2(0.75, 0.9)) * 0.14;
      col *= clamp(vig, 0.78, 1.0);

      fragColor = vec4(col, 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      console.error('Shader compile error:\n', log);
      throw new Error('Shader compile error: ' + log);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      console.error('Program link error:\n', log);
      throw new Error('Program link error: ' + log);
    }
    // Cache all active uniform locations automatically
    const uniforms = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return { program: prog, u: uniforms };
  }

  function createAllPrograms(gl) {
    return {
      sky: createProgram(gl, SKY_VS, SKY_FS),
      shadow: createProgram(gl, SHADOW_VS, SHADOW_FS),
      terrain: createProgram(gl, TERRAIN_VS, TERRAIN_FS),
      crop: createProgram(gl, CROP_VS, CROP_FS),
      solid: createProgram(gl, SOLID_VS, SOLID_FS),
      foliage: createProgram(gl, FOLIAGE_VS, FOLIAGE_FS),
      water: createProgram(gl, WATER_VS, WATER_FS),
      particles: createProgram(gl, PARTICLE_VS, PARTICLE_FS),
      bloomExtract: createProgram(gl, POST_VS, BLOOM_EXTRACT_FS),
      blur: createProgram(gl, POST_VS, BLUR_FS),
      composite: createProgram(gl, POST_VS, COMPOSITE_FS),
    };
  }

  FT.Shaders = { createAllPrograms };
})();
