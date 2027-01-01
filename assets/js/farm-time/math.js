/**
 * Farm Time — Math, Noise & Shared Terrain Heightfield
 * Shared deterministically across CPU physics, asset placement, and GPU terrain mesh.
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  // Deterministic Mulberry32 PRNG
  function createRNG(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(ix, iz) {
    let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function valueNoise2D(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz);
    const b = hash2(ix + 1, iz);
    const c = hash2(ix, iz + 1);
    const d = hash2(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  }

  function fbm2D(x, z, octaves) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1.0;
    let norm = 0;
    const n = octaves || 4;
    for (let i = 0; i < n; i++) {
      sum += amp * valueNoise2D(x * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }

  // ---- World Layout Constants ----
  // Main playable harvestable field roughly x in [-74, 68], z in [-72, 68]
  // Pond carved naturally on east-southeast edge around (92, 24)
  // Gravel farm road runs along west/south edge (x ~ -86 and z ~ 82)
  // Farmstead yard (grain bins, red machine barn) on northwest-west edge around (-104, -36)
  const WORLD = {
    FIELD_MIN_X: -72,
    FIELD_MAX_X: 66,
    FIELD_MIN_Z: -68,
    FIELD_MAX_Z: 64,
    PLAY_RADIUS: 138,
    POND_X: 92,
    POND_Z: 24,
    POND_RX: 26,
    POND_RZ: 20,
    WATER_LEVEL: -1.15,
    ROAD_Z: 80,
    ROAD_X: -88,
    YARD_X: -108,
    YARD_Z: -32,
  };

  // Rounded-corner signed distance to the harvestable crop field (< 0 inside field)
  function fieldSDF(x, z) {
    const cx = (WORLD.FIELD_MIN_X + WORLD.FIELD_MAX_X) * 0.5;
    const cz = (WORLD.FIELD_MIN_Z + WORLD.FIELD_MAX_Z) * 0.5;
    const hx = (WORLD.FIELD_MAX_X - WORLD.FIELD_MIN_X) * 0.5;
    const hz = (WORLD.FIELD_MAX_Z - WORLD.FIELD_MIN_Z) * 0.5;
    const r = 7.5; // realistic rounded headland corners
    // Slight gentle organic meander on the east edge facing the pond
    const eastCurve =
      x > 35
        ? Math.sin(z * 0.045) * 3.8 + smoothstep(10, 45, z) * -6.5
        : 0;
    const px = Math.abs(x - cx - eastCurve * 0.5) - (hx - r);
    const pz = Math.abs(z - cz) - (hz - r);
    const ox = Math.max(px, 0);
    const oz = Math.max(pz, 0);
    return Math.hypot(ox, oz) + Math.min(Math.max(px, pz), 0) - r;
  }

  // Pond signed normalized distance (< 1 inside water basin)
  function pondDistNorm(x, z) {
    const dx = x - WORLD.POND_X;
    const dz = z - WORLD.POND_Z;
    // Organic kidney-like farm pond shape
    const angle = Math.atan2(dz, dx);
    const wobble =
      1.0 +
      0.16 * Math.sin(angle * 2.0 + 0.6) +
      0.09 * Math.cos(angle * 3.0 - 0.9) +
      0.05 * Math.sin(angle * 5.0 + 1.4);
    const nx = dx / (WORLD.POND_RX * wobble);
    const nz = dz / (WORLD.POND_RZ * wobble);
    return Math.hypot(nx, nz);
  }

  // Distance to gravel farm road centerline (L-shaped country lane + yard apron)
  function roadDistance(x, z) {
    // South country gravel road at z = 80 (curves gently outside playable area)
    const southRoadZ = WORLD.ROAD_Z + Math.sin(x * 0.012) * 3.0;
    const dSouth = Math.abs(z - southRoadZ);
    // West farm lane running north from south road to farmstead yard
    const dWest =
      z < WORLD.ROAD_Z + 4 && z > -130
        ? Math.abs(x - WORLD.ROAD_X)
        : 999;
    // Yard gravel apron around grain bins & barn
    const dxY = Math.max(Math.abs(x - WORLD.YARD_X) - 18, 0);
    const dzY = Math.max(Math.abs(z - WORLD.YARD_Z) - 24, 0);
    const dYard = Math.hypot(dxY, dzY);
    // Short dirt entrance apron into south-west corner of the crop field
    const dxE = Math.max(Math.abs(x - (-64)) - 8, 0);
    const dzE = Math.max(Math.abs(z - 71) - 9, 0);
    const dEntry = Math.hypot(dxE, dzE);
    return Math.min(dSouth, dWest, dYard, dEntry);
  }

  // Shared deterministic terrain height function (in meters)
  function getTerrainHeight(x, z) {
    // Gentle Midwestern rolling prairie swell inside the farm
    const swell1 = (fbm2D(x * 0.0065 + 4.1, z * 0.0065 - 2.3, 3) - 0.5) * 4.6;
    const swell2 = (fbm2D(x * 0.022 - 7.4, z * 0.022 + 5.8, 2) - 0.5) * 0.65;
    let h = swell1 + swell2;

    // Keep farmstead yard relatively graded & level for grain bins and barn
    const yardDist = Math.hypot((x - WORLD.YARD_X) / 28, (z - WORLD.YARD_Z) / 34);
    const yardFlat = 1.0 - smoothstep(0.65, 1.35, yardDist);
    h = lerp(h, 0.55, yardFlat * 0.88);

    // Keep gravel road subtly crowned & smooth
    const dRoad = roadDistance(x, z);
    const roadBlend = 1.0 - smoothstep(3.2, 7.5, dRoad);
    if (roadBlend > 0.001) {
      const crown = (1.0 - smoothstep(0, 3.6, dRoad)) * 0.14;
      h = lerp(h, swell1 * 0.6 + 0.35 + crown, roadBlend * 0.72);
    }

    // Carve natural farm pond basin on east-southeast side
    const pd = pondDistNorm(x, z);
    if (pd < 1.75) {
      // Smooth earthen bank sloping down into -3.3m pond floor
      const basin = 1.0 - smoothstep(0.25, 1.35, pd);
      const deep = 1.0 - smoothstep(0.0, 0.92, pd);
      const targetPondH = WORLD.WATER_LEVEL + 0.25 - basin * 1.45 - deep * 1.35;
      const bankBlend = 1.0 - smoothstep(0.95, 1.72, pd);
      h = lerp(h, targetPondH, bankBlend);
    }

    // Distant rolling hills beyond the farm (r > 135m)
    const r = Math.hypot(x, z);
    if (r > 130) {
      const hillMask = smoothstep(130, 360, r);
      const ridge =
        (fbm2D(x * 0.0028 + 11.2, z * 0.0028 + 3.7, 4) - 0.38) * 38.0 +
        Math.sin(x * 0.0045 + z * 0.0032) * 8.0;
      // Keep north-northwest horizon slightly higher rolling ridges for scenic backdrop
      const directional = smoothstep(-200, 350, -z) * 14.0;
      h += hillMask * (ridge + directional);
    }

    return h;
  }

  function getTerrainNormal(x, z, out) {
    const eps = 0.65;
    const hL = getTerrainHeight(x - eps, z);
    const hR = getTerrainHeight(x + eps, z);
    const hD = getTerrainHeight(x, z - eps);
    const hU = getTerrainHeight(x, z + eps);
    const nx = hL - hR;
    const ny = 2.0 * eps;
    const nz = hD - hU;
    const inv = 1.0 / Math.hypot(nx, ny, nz);
    const res = out || [0, 1, 0];
    res[0] = nx * inv;
    res[1] = ny * inv;
    res[2] = nz * inv;
    return res;
  }

  // ---- Minimal Fast Float32 Mat4 & Vec3 ----
  const Mat4 = {
    create() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },
    identity(out) {
      out.fill(0);
      out[0] = out[5] = out[10] = out[15] = 1;
      return out;
    },
    copy(out, a) {
      out.set(a);
      return out;
    },
    multiply(out, a, b) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

      let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
      out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

      b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
      out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

      b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
      out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

      b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
      out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      return out;
    },
    translate(out, a, x, y, z) {
      if (out !== a) out.set(a);
      out[12] = a[0] * x + a[4] * y + a[8] * z + a[12];
      out[13] = a[1] * x + a[5] * y + a[9] * z + a[13];
      out[14] = a[2] * x + a[6] * y + a[10] * z + a[14];
      out[15] = a[3] * x + a[7] * y + a[11] * z + a[15];
      return out;
    },
    scale(out, a, x, y, z) {
      out[0] = a[0] * x; out[1] = a[1] * x; out[2] = a[2] * x; out[3] = a[3] * x;
      out[4] = a[4] * y; out[5] = a[5] * y; out[6] = a[6] * y; out[7] = a[7] * y;
      out[8] = a[8] * z; out[9] = a[9] * z; out[10] = a[10] * z; out[11] = a[11] * z;
      out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
      return out;
    },
    rotateX(out, a, rad) {
      const s = Math.sin(rad), c = Math.cos(rad);
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      if (out !== a) {
        out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; out[3] = a[3];
        out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
      }
      out[4] = a10 * c + a20 * s; out[5] = a11 * c + a21 * s; out[6] = a12 * c + a22 * s; out[7] = a13 * c + a23 * s;
      out[8] = a20 * c - a10 * s; out[9] = a21 * c - a11 * s; out[10] = a22 * c - a12 * s; out[11] = a23 * c - a13 * s;
      return out;
    },
    rotateY(out, a, rad) {
      const s = Math.sin(rad), c = Math.cos(rad);
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      if (out !== a) {
        out[4] = a[4]; out[5] = a[5]; out[6] = a[6]; out[7] = a[7];
        out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
      }
      out[0] = a00 * c - a20 * s; out[1] = a01 * c - a21 * s; out[2] = a02 * c - a22 * s; out[3] = a03 * c - a23 * s;
      out[8] = a00 * s + a20 * c; out[9] = a01 * s + a21 * c; out[10] = a02 * s + a22 * c; out[11] = a03 * s + a23 * c;
      return out;
    },
    rotateZ(out, a, rad) {
      const s = Math.sin(rad), c = Math.cos(rad);
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      if (out !== a) {
        out[8] = a[8]; out[9] = a[9]; out[10] = a[10]; out[11] = a[11];
        out[12] = a[12]; out[13] = a[13]; out[14] = a[14]; out[15] = a[15];
      }
      out[0] = a00 * c + a10 * s; out[1] = a01 * c + a11 * s; out[2] = a02 * c + a12 * s; out[3] = a03 * c + a13 * s;
      out[4] = a10 * c - a00 * s; out[5] = a11 * c - a01 * s; out[6] = a12 * c - a02 * s; out[7] = a13 * c - a03 * s;
      return out;
    },
    perspective(out, fovy, aspect, near, far) {
      const f = 1.0 / Math.tan(fovy * 0.5);
      const nf = 1.0 / (near - far);
      out.fill(0);
      out[0] = f / aspect;
      out[5] = f;
      out[10] = (far + near) * nf;
      out[11] = -1;
      out[14] = 2 * far * near * nf;
      return out;
    },
    ortho(out, left, right, bottom, top, near, far) {
      const lr = 1 / (left - right);
      const bt = 1 / (bottom - top);
      const nf = 1 / (near - far);
      out.fill(0);
      out[0] = -2 * lr;
      out[5] = -2 * bt;
      out[10] = 2 * nf;
      out[12] = (left + right) * lr;
      out[13] = (top + bottom) * bt;
      out[14] = (far + near) * nf;
      out[15] = 1;
      return out;
    },
    lookAt(out, eye, center, up) {
      let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
      let len = Math.hypot(zx, zy, zz) || 1;
      zx /= len; zy /= len; zz /= len;
      let xx = up[1] * zz - up[2] * zy;
      let xy = up[2] * zx - up[0] * zz;
      let xz = up[0] * zy - up[1] * zx;
      len = Math.hypot(xx, xy, xz) || 1;
      xx /= len; xy /= len; xz /= len;
      const yx = zy * xz - zz * xy;
      const yy = zz * xx - zx * xz;
      const yz = zx * xy - zy * xx;
      out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
      out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
      out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
      out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
      out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
      out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
      out[15] = 1;
      return out;
    },
    invert(out, a) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      const b00 = a00 * a11 - a01 * a10;
      const b01 = a00 * a12 - a02 * a10;
      const b02 = a00 * a13 - a03 * a10;
      const b03 = a01 * a12 - a02 * a11;
      const b04 = a01 * a13 - a03 * a11;
      const b05 = a02 * a13 - a03 * a12;
      const b06 = a20 * a31 - a21 * a30;
      const b07 = a20 * a32 - a22 * a30;
      const b08 = a20 * a33 - a23 * a30;
      const b09 = a21 * a32 - a22 * a31;
      const b10 = a21 * a33 - a23 * a31;
      const b11 = a22 * a33 - a23 * a32;
      let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if (!det) return null;
      det = 1.0 / det;
      out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
      out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
      out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
      out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
      out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
      out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
      out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
      out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
      out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
      out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
      out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
      out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
      out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
      out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
      out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
      out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
      return out;
    },
    transformPoint(m, p, out) {
      const x = p[0], y = p[1], z = p[2];
      const res = out || [0, 0, 0];
      res[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
      res[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      res[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      return res;
    }
  };

  FT.Math = {
    createRNG,
    hash2,
    smoothstep,
    clamp,
    lerp,
    valueNoise2D,
    fbm2D,
    WORLD,
    fieldSDF,
    pondDistNorm,
    roadDistance,
    getTerrainHeight,
    getTerrainNormal,
    Mat4,
  };
})();
