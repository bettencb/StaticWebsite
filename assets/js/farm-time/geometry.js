/**
 * Farm Time — Procedural 3D Geometry Builders
 * Vertex layout for solid meshes (interleaved float32, stride = 12 floats = 48 bytes):
 *   pos(3), normal(3), uv(2), color(3), matProps(1: packed metal/roughness/emissive/texId)
 * Actually let's use clean separate or 14-float interleaved format:
 *   0..2: pos (x, y, z)
 *   3..5: normal (nx, ny, nz)
 *   6..7: uv (u, v)
 *   8..10: color (r, g, b)
 *   11: roughness (0..1)
 *   12: metallic (0..1)
 *   13: extra (0 = plain, 1 = bark tex, 2 = corrugated tex, 3 = emissive glow, 4 = glass)
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  const STRIDE_FLOATS = 14;

  class MeshBuilder {
    constructor() {
      this.verts = [];
      this.indices = [];
      this.vCount = 0;
    }

    addVertex(px, py, pz, nx, ny, nz, u, v, r, g, b, rough, metal, extra) {
      this.verts.push(
        px, py, pz,
        nx, ny, nz,
        u, v,
        r, g, b,
        rough !== undefined ? rough : 0.65,
        metal !== undefined ? metal : 0.05,
        extra !== undefined ? extra : 0
      );
      return this.vCount++;
    }

    addTri(a, b, c) {
      this.indices.push(a, b, c);
    }

    addQuad(p0, p1, p2, p3, r, g, b, rough, metal, extra, uvScale) {
      // Compute flat normal from (p1-p0) x (p2-p0)
      const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const us = uvScale ? uvScale[0] : 1;
      const vs = uvScale ? uvScale[1] : 1;
      const i0 = this.addVertex(p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, r, g, b, rough, metal, extra);
      const i1 = this.addVertex(p1[0], p1[1], p1[2], nx, ny, nz, us, 0, r, g, b, rough, metal, extra);
      const i2 = this.addVertex(p2[0], p2[1], p2[2], nx, ny, nz, us, vs, r, g, b, rough, metal, extra);
      const i3 = this.addVertex(p3[0], p3[1], p3[2], nx, ny, nz, 0, vs, r, g, b, rough, metal, extra);
      this.addTri(i0, i1, i2);
      this.addTri(i0, i2, i3);
    }

    // Axis-aligned box centered at (cx, cy, cz) with half-extents (hx, hy, hz) or full sizes (sx, sy, sz)
    addBox(cx, cy, cz, sx, sy, sz, col, rough, metal, extra, rotX, rotY, rotZ) {
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const r = col[0], g = col[1], b = col[2];
      const m = FT.Math.Mat4.create();
      FT.Math.Mat4.translate(m, m, cx, cy, cz);
      if (rotY) FT.Math.Mat4.rotateY(m, m, rotY);
      if (rotX) FT.Math.Mat4.rotateX(m, m, rotX);
      if (rotZ) FT.Math.Mat4.rotateZ(m, m, rotZ);

      const xform = (x, y, z) => FT.Math.Mat4.transformPoint(m, [x, y, z]);
      const corners = [
        xform(-hx, -hy, -hz), // 0
        xform( hx, -hy, -hz), // 1
        xform( hx,  hy, -hz), // 2
        xform(-hx,  hy, -hz), // 3
        xform(-hx, -hy,  hz), // 4
        xform( hx, -hy,  hz), // 5
        xform( hx,  hy,  hz), // 6
        xform(-hx,  hy,  hz), // 7
      ];
      // Outward-facing CCW quads
      this.addQuad(corners[4], corners[5], corners[6], corners[7], r, g, b, rough, metal, extra, [sx * 0.5, sy * 0.5]); // +Z
      this.addQuad(corners[1], corners[0], corners[3], corners[2], r, g, b, rough, metal, extra, [sx * 0.5, sy * 0.5]); // -Z
      this.addQuad(corners[5], corners[1], corners[2], corners[6], r, g, b, rough, metal, extra, [sz * 0.5, sy * 0.5]); // +X
      this.addQuad(corners[0], corners[4], corners[7], corners[3], r, g, b, rough, metal, extra, [sz * 0.5, sy * 0.5]); // -X
      this.addQuad(corners[7], corners[6], corners[2], corners[3], r, g, b, rough, metal, extra, [sx * 0.5, sz * 0.5]); // +Y
      this.addQuad(corners[0], corners[1], corners[5], corners[4], r, g, b, rough, metal, extra, [sx * 0.5, sz * 0.5]); // -Y
    }

    // Tapered frustum / sloped box (top can be narrower & shifted in Z for sleek combine bodywork & cabs)
    addFrustumBox(cx, cy, cz, botSX, botSZ, topSX, topSZ, height, topShiftZ, col, rough, metal, extra) {
      const hy = height * 0.5;
      const b0 = [cx - botSX * 0.5, cy - hy, cz - botSZ * 0.5];
      const b1 = [cx + botSX * 0.5, cy - hy, cz - botSZ * 0.5];
      const b2 = [cx + botSX * 0.5, cy - hy, cz + botSZ * 0.5];
      const b3 = [cx - botSX * 0.5, cy - hy, cz + botSZ * 0.5];
      const t0 = [cx - topSX * 0.5, cy + hy, cz - topSZ * 0.5 + topShiftZ];
      const t1 = [cx + topSX * 0.5, cy + hy, cz - topSZ * 0.5 + topShiftZ];
      const t2 = [cx + topSX * 0.5, cy + hy, cz + topSZ * 0.5 + topShiftZ];
      const t3 = [cx - topSX * 0.5, cy + hy, cz + topSZ * 0.5 + topShiftZ];
      const r = col[0], g = col[1], b = col[2];
      this.addQuad(b3, b2, t2, t3, r, g, b, rough, metal, extra); // +Z front
      this.addQuad(b1, b0, t0, t1, r, g, b, rough, metal, extra); // -Z back
      this.addQuad(b2, b1, t1, t2, r, g, b, rough, metal, extra); // +X left
      this.addQuad(b0, b3, t3, t0, r, g, b, rough, metal, extra); // -X right
      this.addQuad(t3, t2, t1, t0, r, g, b, rough, metal, extra); // +Y top
      this.addQuad(b0, b1, b2, b3, r, g, b, rough, metal, extra); // -Y bottom
    }

    // Cylinder between two arbitrary 3D points p0 -> p1 with radii r0, r1
    addCylinderBetween(p0, p1, r0, r1, segs, col, rough, metal, extra, capped) {
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-5) return;
      const ax = dx / len, ay = dy / len, az = dz / len;
      // Pick perpendicular basis u, v
      let ux, uy, uz;
      if (Math.abs(ay) < 0.92) {
        ux = az; uy = 0; uz = -ax;
      } else {
        ux = 1; uy = 0; uz = 0;
      }
      const ulen = Math.hypot(ux, uy, uz) || 1;
      ux /= ulen; uy /= ulen; uz /= ulen;
      const vx = ay * uz - az * uy;
      const vy = az * ux - ax * uz;
      const vz = ax * uy - ay * ux;

      const r = col[0], g = col[1], b = col[2];
      const ring0 = [];
      const ring1 = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const c = Math.cos(ang), s = Math.sin(ang);
        const nx = ux * c + vx * s;
        const ny = uy * c + vy * s;
        const nz = uz * c + vz * s;
        const uCoord = (i / segs) * Math.max(1, Math.round((r0 + r1) * 1.6));
        const vCoord = len * 0.45;
        ring0.push(this.addVertex(
          p0[0] + nx * r0, p0[1] + ny * r0, p0[2] + nz * r0,
          nx, ny, nz, uCoord, 0, r, g, b, rough, metal, extra
        ));
        ring1.push(this.addVertex(
          p1[0] + nx * r1, p1[1] + ny * r1, p1[2] + nz * r1,
          nx, ny, nz, uCoord, vCoord, r, g, b, rough, metal, extra
        ));
      }
      for (let i = 0; i < segs; i++) {
        this.addTri(ring0[i], ring0[i + 1], ring1[i + 1]);
        this.addTri(ring0[i], ring1[i + 1], ring1[i]);
      }

      if (capped !== false) {
        // Bottom cap
        if (r0 > 1e-4) {
          const c0 = this.addVertex(p0[0], p0[1], p0[2], -ax, -ay, -az, 0.5, 0.5, r, g, b, rough, metal, extra);
          const cap = [];
          for (let i = 0; i <= segs; i++) {
            const ang = (i / segs) * Math.PI * 2;
            const co = Math.cos(ang), si = Math.sin(ang);
            const nx = ux * co + vx * si, ny = uy * co + vy * si, nz = uz * co + vz * si;
            cap.push(this.addVertex(p0[0] + nx * r0, p0[1] + ny * r0, p0[2] + nz * r0, -ax, -ay, -az, 0.5 + co * 0.5, 0.5 + si * 0.5, r, g, b, rough, metal, extra));
          }
          for (let i = 0; i < segs; i++) this.addTri(c0, cap[i + 1], cap[i]);
        }
        // Top cap
        if (r1 > 1e-4) {
          const c1 = this.addVertex(p1[0], p1[1], p1[2], ax, ay, az, 0.5, 0.5, r, g, b, rough, metal, extra);
          const cap = [];
          for (let i = 0; i <= segs; i++) {
            const ang = (i / segs) * Math.PI * 2;
            const co = Math.cos(ang), si = Math.sin(ang);
            const nx = ux * co + vx * si, ny = uy * co + vy * si, nz = uz * co + vz * si;
            cap.push(this.addVertex(p1[0] + nx * r1, p1[1] + ny * r1, p1[2] + nz * r1, ax, ay, az, 0.5 + co * 0.5, 0.5 + si * 0.5, r, g, b, rough, metal, extra));
          }
          for (let i = 0; i < segs; i++) this.addTri(c1, cap[i], cap[i + 1]);
        }
      }
    }

    // Agricultural deep-lugged chevron tire centered at (cx, cy, cz) rotating around X axis
    addAgTire(cx, cy, cz, radius, width, rimCol, lugCount) {
      const tireCol = [0.065, 0.068, 0.072];
      const sideCol = [0.09, 0.092, 0.098];
      const hubCol = [0.16, 0.17, 0.19];
      const hw = width * 0.5;
      const segs = 32;
      // Sculpted rounded tire shoulder profile (beveled outer walls -> wide crown)
      this.addCylinderBetween([cx - hw * 0.96, cy, cz], [cx - hw * 0.78, cy, cz], radius * 0.86, radius * 0.945, segs, sideCol, 0.86, 0.02, 0, true);
      this.addCylinderBetween([cx - hw * 0.78, cy, cz], [cx + hw * 0.78, cy, cz], radius * 0.945, radius * 0.945, segs, tireCol, 0.90, 0.02, 0, false);
      this.addCylinderBetween([cx + hw * 0.78, cy, cz], [cx + hw * 0.96, cy, cz], radius * 0.945, radius * 0.86, segs, sideCol, 0.86, 0.02, 0, true);
      // Recessed heavy painted steel rim dish + inner rim lip
      this.addCylinderBetween([cx - hw * 0.98, cy, cz], [cx + hw * 0.98, cy, cz], radius * 0.56, radius * 0.56, 22, rimCol, 0.36, 0.55, 0, true);
      this.addCylinderBetween([cx - hw * 1.02, cy, cz], [cx + hw * 1.02, cy, cz], radius * 0.48, radius * 0.48, 22, [rimCol[0] * 0.84, rimCol[1] * 0.84, rimCol[2] * 0.84], 0.40, 0.52, 0, true);
      // Planetary final-drive gear hub
      this.addCylinderBetween([cx - hw * 1.10, cy, cz], [cx + hw * 1.10, cy, cz], radius * 0.22, radius * 0.22, 14, hubCol, 0.44, 0.62, 0, true);
      // 10 Lug bolts on outer rim ring
      for (let b = 0; b < 10; b++) {
        const ba = (b / 10) * Math.PI * 2;
        const by = cy + Math.cos(ba) * radius * 0.34;
        const bz = cz + Math.sin(ba) * radius * 0.34;
        this.addCylinderBetween([cx - hw * 1.08, by, bz], [cx + hw * 1.08, by, bz], radius * 0.028, radius * 0.028, 6, [0.58, 0.60, 0.63], 0.32, 0.82, 0, true);
      }

      // Crisp integrated flat-topped agricultural chevron rubber cleats (snug on carcass!)
      const lugs = lugCount || 20;
      const lugCol = [0.055, 0.058, 0.062];
      for (let i = 0; i < lugs; i++) {
        const ang = (i / lugs) * Math.PI * 2;
        for (let side = -1; side <= 1; side += 2) {
          const aMid = side > 0 ? ang : ang + Math.PI / lugs;
          const x0 = cx + side * hw * 0.04;
          const x1 = cx + side * hw * 0.88;
          const radLug = radius * 0.962;
          const y0 = cy + Math.cos(aMid) * radLug;
          const z0 = cz + Math.sin(aMid) * radLug;
          const y1 = cy + Math.cos(aMid - 0.16) * radLug;
          const z1 = cz + Math.sin(aMid - 0.16) * radLug;
          const mx = (x0 + x1) * 0.5;
          const my = (y0 + y1) * 0.5;
          const mz = (z0 + z1) * 0.5;
          const segLen = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
          // Flat-topped radial rubber cleat bar
          this.addBox(mx, my, mz, segLen, radius * 0.075, radius * 0.085, lugCol, 0.92, 0.01, 0, aMid - 0.08, side * 0.18, 0);
        }
      }
    }

    upload(gl) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.verts), gl.STATIC_DRAW);

      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      const use32 = this.vCount > 65535;
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        use32 ? new Uint32Array(this.indices) : new Uint16Array(this.indices),
        gl.STATIC_DRAW
      );

      const stride = STRIDE_FLOATS * 4;
      // 0: pos(3), 1: normal(3), 2: uv(2), 3: color(3), 4: mat(3: rough, metal, extra)
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 32);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 3, gl.FLOAT, false, stride, 44);

      gl.bindVertexArray(null);
      return {
        vao,
        vbo,
        ibo,
        count: this.indices.length,
        indexType: use32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      };
    }
  }

  // =========================================================================
  // 1. HERO CLASS-9 ROTARY COMBINE HARVESTER (Articulated Multi-Part Model)
  // Coordinate system: +Z Forward, +Y Up, +X Left
  // Front drive axle at Z = +1.45, Y = 0.98
  // Rear steering axle at Z = -2.75, Y = 0.68
  // Header mount pivot at Z = +4.45, Y = 1.05
  // =========================================================================
  function buildCombineMeshes(gl) {
    const RED = [0.64, 0.095, 0.085];       // Rich Heritage Harvest Crimson
    const RED_DARK = [0.46, 0.065, 0.060];  // Recessed crimson panels
    const GRAPHITE = [0.16, 0.17, 0.19];    // Matte dark charcoal chassis
    const STEEL = [0.64, 0.66, 0.69];       // Brushed galvanized / chrome
    const CHROME = [0.85, 0.87, 0.90];      // Hydraulic piston rods
    const CREAM = [0.91, 0.89, 0.83];       // Trim stripe & cab roof accent
    const AMBER = [0.96, 0.66, 0.10];       // Safety beacons & hazard decals
    const RIM_COL = [0.42, 0.44, 0.47];     // Sleek metallic gunmetal-steel rims
    const LED_COL = [1.0, 0.97, 0.88];      // Front cab work lights
    const TAIL_COL = [0.95, 0.15, 0.10];    // Rear tail lamps

    // --- A. MAIN CHASSIS, CAB, HOPPER, ENGINE DECK, FEEDER HOUSE ---
    const body = new MeshBuilder();

    // Heavy structural undercarriage & axles
    body.addBox(0, 1.15, -0.45, 2.35, 0.68, 6.9, GRAPHITE, 0.72, 0.35, 0);
    // Front heavy drive axle beam
    body.addCylinderBetween([-2.15, 0.98, 1.45], [2.15, 0.98, 1.45], 0.22, 0.22, 12, GRAPHITE, 0.65, 0.45, 0, true);
    // Rear steering axle beam
    body.addCylinderBetween([-1.45, 0.68, -2.75], [1.45, 0.68, -2.75], 0.16, 0.16, 10, GRAPHITE, 0.65, 0.45, 0, true);
    // Side fuel tank (right) & hydraulic oil tank (left)
    body.addBox(-1.38, 1.25, -0.9, 0.56, 0.65, 1.95, [0.13, 0.14, 0.15], 0.62, 0.25, 0);
    body.addBox( 1.38, 1.25, -0.9, 0.56, 0.65, 1.65, [0.13, 0.14, 0.15], 0.62, 0.25, 0);

    // Sculpted Main Crimson Separator Body (dielectric glossy ag-enamel paint: metal=0.05, rough=0.34!)
    body.addFrustumBox(0, 2.28, -0.75, 2.98, 6.45, 3.16, 6.20, 1.56, -0.06, RED, 0.34, 0.05, 0);
    // Upper sculpted bevel shoulder along both flanks
    body.addFrustumBox(0, 3.16, -0.82, 3.14, 6.18, 2.92, 5.85, 0.32, -0.08, RED_DARK, 0.36, 0.05, 0);
    // Aerodynamic sloped rear engine cowling & curved diffuser tail
    body.addFrustumBox(0, 3.48, -2.62, 2.86, 2.55, 2.48, 1.95, 0.68, -0.18, RED, 0.34, 0.05, 0);
    // Contoured seamless 3-segment curved wheel-arch fenders over the front duals!
    for (let side = -1; side <= 1; side += 2) {
      const fx = side * 1.98;
      body.addBox(fx, 2.08, 1.45, 1.18, 0.08, 1.28, GRAPHITE, 0.68, 0.22, 0, 0, 0, -side * 0.06);
      body.addBox(fx, 1.93, 2.26, 1.18, 0.08, 0.78, GRAPHITE, 0.68, 0.22, 0,  0.44, 0, -side * 0.06);
      body.addBox(fx, 1.93, 0.64, 1.18, 0.08, 0.78, GRAPHITE, 0.68, 0.22, 0, -0.44, 0, -side * 0.06);
    }
    // Iconic circular rotary radiator cooling screen drum with recessed dark mesh & radial guard bars!
    body.addCylinderBetween([-1.52, 2.78, -2.75], [-1.67, 2.78, -2.75], 0.56, 0.54, 20, [0.11, 0.12, 0.13], 0.62, 0.45, 0, true);
    body.addCylinderBetween([-1.67, 2.78, -2.75], [-1.71, 2.78, -2.75], 0.47, 0.47, 18, [0.22, 0.24, 0.26], 0.58, 0.55, 0, true);
    body.addCylinderBetween([-1.71, 2.78, -2.75], [-1.73, 2.78, -2.75], 0.14, 0.14, 12, STEEL, 0.35, 0.75, 0, true);
    for (let sp = 0; sp < 4; sp++) {
      const a = (sp / 4) * Math.PI;
      body.addCylinderBetween(
        [-1.715, 2.78 - Math.cos(a) * 0.45, -2.75 - Math.sin(a) * 0.45],
        [-1.715, 2.78 + Math.cos(a) * 0.45, -2.75 + Math.sin(a) * 0.45],
        0.016, 0.016, 5, STEEL, 0.35, 0.75, 0, false
      );
    }
    // Cream & Charcoal side livery trim stripes
    body.addBox(-1.56, 2.38, -0.75, 0.05, 0.13, 5.55, CREAM, 0.35, 0.15, 0);
    body.addBox( 1.56, 2.38, -0.75, 0.05, 0.13, 5.55, CREAM, 0.35, 0.15, 0);
    body.addBox(-1.56, 2.18, -0.75, 0.05, 0.17, 5.55, GRAPHITE, 0.52, 0.20, 0);
    body.addBox( 1.56, 2.18, -0.75, 0.05, 0.17, 5.55, GRAPHITE, 0.52, 0.20, 0);
    // Side service door panel seam accent ribs
    body.addBox(-1.57, 2.32, 0.45, 0.03, 1.35, 0.04, GRAPHITE, 0.6, 0.2, 0);
    body.addBox( 1.57, 2.32, 0.45, 0.03, 1.35, 0.04, GRAPHITE, 0.6, 0.2, 0);
    body.addBox(-1.57, 2.32, -1.55, 0.03, 1.35, 0.04, GRAPHITE, 0.6, 0.2, 0);
    body.addBox( 1.57, 2.32, -1.55, 0.03, 1.35, 0.04, GRAPHITE, 0.6, 0.2, 0);

    // Louvered Matte-Black Engine Radiator Intake Grilles (both sides)
    body.addBox(-1.55, 2.75, -2.75, 0.08, 0.92, 1.85, [0.09, 0.095, 0.105], 0.78, 0.28, 0);
    body.addBox( 1.55, 2.75, -2.75, 0.08, 0.92, 1.85, [0.09, 0.095, 0.105], 0.78, 0.28, 0);
    for (let lv = 0; lv < 7; lv++) {
      const ly = 2.38 + lv * 0.12;
      body.addBox(-1.59, ly, -2.75, 0.04, 0.04, 1.75, [0.22, 0.23, 0.25], 0.5, 0.5, 0);
      body.addBox( 1.59, ly, -2.75, 0.04, 0.04, 1.75, [0.22, 0.23, 0.25], 0.5, 0.5, 0);
    }

    // Open Power-Folding Grain Tank Hopper Walls (dielectric painted red metal)
    const hopZ = -0.15;
    const hopY = 3.55;
    body.addBox( 1.58, hopY + 0.35, hopZ, 0.10, 0.95, 3.15, RED_DARK, 0.40, 0.05, 0, 0, 0, -0.28);
    body.addBox(-1.58, hopY + 0.35, hopZ, 0.10, 0.95, 3.15, RED_DARK, 0.40, 0.05, 0, 0, 0,  0.28);
    body.addBox(0, hopY + 0.35, hopZ - 1.55, 3.05, 0.95, 0.10, RED_DARK, 0.40, 0.05, 0, -0.25, 0, 0);
    body.addBox(0, hopY + 0.35, hopZ + 1.55, 3.05, 0.95, 0.10, GRAPHITE, 0.58, 0.12, 0, 0.15, 0, 0);
    // Inner hopper dark floor & central bubble-up grain auger column
    body.addBox(0, 3.12, hopZ, 2.75, 0.12, 2.85, [0.12, 0.12, 0.13], 0.72, 0.35, 0);
    body.addCylinderBetween([0, 3.15, hopZ], [0, 4.18, hopZ], 0.16, 0.16, 12, STEEL, 0.42, 0.72, 0, true);
    body.addCylinderBetween([0, 4.18, hopZ], [0, 4.30, hopZ], 0.34, 0.08, 12, RED, 0.36, 0.25, 0, true);

    // Exhaust Stack with Perforated Heat Shield (right-rear engine deck)
    body.addCylinderBetween([-1.05, 3.55, -2.55], [-1.05, 4.55, -2.55], 0.11, 0.10, 12, [0.14, 0.14, 0.15], 0.58, 0.65, 0, true);
    body.addCylinderBetween([-1.05, 3.72, -2.55], [-1.05, 4.32, -2.55], 0.145, 0.145, 12, STEEL, 0.42, 0.78, 0, false);
    // Curved exhaust tip pointing slightly backward
    body.addCylinderBetween([-1.05, 4.52, -2.55], [-1.05, 4.72, -2.74], 0.095, 0.085, 10, [0.16, 0.16, 0.17], 0.55, 0.68, 0, true);

    // Engine Deck Safety Handrails (rear catwalk)
    const railPosts = [
      [-1.35, 3.75, -1.75], [-1.35, 3.75, -3.75], [1.35, 3.75, -3.75], [1.35, 3.75, -1.75]
    ];
    for (let i = 0; i < railPosts.length; i++) {
      const p = railPosts[i];
      body.addCylinderBetween(p, [p[0], p[1] + 0.68, p[2]], 0.025, 0.025, 6, GRAPHITE, 0.5, 0.6, 0, true);
    }
    body.addCylinderBetween([-1.35, 4.42, -1.75], [-1.35, 4.42, -3.75], 0.025, 0.025, 6, GRAPHITE, 0.5, 0.6, 0, true);
    body.addCylinderBetween([-1.35, 4.42, -3.75], [ 1.35, 4.42, -3.75], 0.025, 0.025, 6, GRAPHITE, 0.5, 0.6, 0, true);
    body.addCylinderBetween([ 1.35, 4.42, -3.75], [ 1.35, 4.42, -1.75], 0.025, 0.025, 6, GRAPHITE, 0.5, 0.6, 0, true);

    // Rear Straw Chopper & PowerCast Twin-Disc Spreader Tailboard Housing
    body.addFrustumBox(0, 1.52, -4.18, 2.55, 1.05, 2.75, 1.25, 0.92, 0.15, RED_DARK, 0.44, 0.25, 0);
    body.addBox(0, 1.08, -4.35, 2.48, 0.12, 1.15, GRAPHITE, 0.68, 0.35, 0, 0.14, 0, 0);
    // Twin PowerCast horizontal spreader discs visible beneath tailboard
    body.addCylinderBetween([-0.68, 0.96, -4.38], [-0.68, 1.04, -4.38], 0.46, 0.46, 14, STEEL, 0.42, 0.70, 0, true);
    body.addCylinderBetween([ 0.68, 0.96, -4.38], [ 0.68, 1.04, -4.38], 0.46, 0.46, 14, STEEL, 0.42, 0.70, 0, true);
    // Rear tail light bar, amber hazard stripes & SMV slow-moving-vehicle triangle
    body.addBox(0, 2.08, -4.18, 2.78, 0.16, 0.14, GRAPHITE, 0.5, 0.3, 0);
    body.addBox(-1.18, 2.08, -4.26, 0.36, 0.10, 0.04, TAIL_COL, 0.25, 0.1, 3);
    body.addBox( 1.18, 2.08, -4.26, 0.36, 0.10, 0.04, TAIL_COL, 0.25, 0.1, 3);
    body.addBox(-0.68, 2.08, -4.26, 0.42, 0.10, 0.03, AMBER, 0.35, 0.1, 0);
    body.addBox( 0.68, 2.08, -4.26, 0.42, 0.10, 0.03, AMBER, 0.35, 0.1, 0);
    // Authentic Reflective Orange-and-Red SMV (Slow Moving Vehicle) Triangle on Rear!
    const smvZ = -4.16;
    const smvY = 2.42;
    const sOut0 = body.addVertex(-0.26, smvY, smvZ, 0, 0, -1, 0, 0, 0.86, 0.09, 0.06, 0.28, 0.05, 0);
    const sOut1 = body.addVertex( 0.26, smvY, smvZ, 0, 0, -1, 1, 0, 0.86, 0.09, 0.06, 0.28, 0.05, 0);
    const sOut2 = body.addVertex( 0.00, smvY + 0.44, smvZ, 0, 0, -1, 0.5, 1, 0.86, 0.09, 0.06, 0.28, 0.05, 0);
    body.addTri(sOut1, sOut0, sOut2);
    const sIn0 = body.addVertex(-0.18, smvY + 0.06, smvZ - 0.012, 0, 0, -1, 0, 0, 1.0, 0.42, 0.04, 0.25, 0.05, 0);
    const sIn1 = body.addVertex( 0.18, smvY + 0.06, smvZ - 0.012, 0, 0, -1, 1, 0, 1.0, 0.42, 0.04, 0.25, 0.05, 0);
    const sIn2 = body.addVertex( 0.00, smvY + 0.36, smvZ - 0.012, 0, 0, -1, 0.5, 1, 1.0, 0.42, 0.04, 0.25, 0.05, 0);
    body.addTri(sIn1, sIn0, sIn2);

    // Panoramic Command Cab Structure (perched forward-center)
    // Cab floor platform & front nose console
    body.addBox(0, 2.38, 2.55, 2.18, 0.26, 1.95, GRAPHITE, 0.62, 0.25, 0);
    // Sleek Aerodynamic Cab Roof with forward sun-visor overhang
    body.addFrustumBox(0, 4.02, 2.52, 2.12, 2.18, 1.88, 1.90, 0.24, -0.05, CREAM, 0.32, 0.16, 0);
    body.addBox(0, 3.92, 3.60, 2.06, 0.11, 0.26, GRAPHITE, 0.48, 0.22, 0, 0.18, 0, 0);
    // Rooftop HVAC & GPS StarFire Receiver Dome (authentic precision-ag dome!)
    body.addBox(0, 4.18, 2.10, 1.15, 0.18, 0.72, GRAPHITE, 0.52, 0.2, 0);
    body.addCylinderBetween([0, 4.14, 3.18], [0, 4.30, 3.18], 0.19, 0.15, 14, AMBER, 0.28, 0.15, 0, true);
    body.addCylinderBetween([0, 4.30, 3.18], [0, 4.36, 3.18], 0.15, 0.04, 14, CREAM, 0.28, 0.15, 0, true);

    // Slender Structural Cab Pillars (A-pillars raked slightly back, B/C pillars)
    body.addCylinderBetween([-0.96, 2.48, 3.46], [-0.90, 3.95, 3.30], 0.055, 0.05, 8, GRAPHITE, 0.48, 0.35, 0, true);
    body.addCylinderBetween([ 0.96, 2.48, 3.46], [ 0.90, 3.95, 3.30], 0.055, 0.05, 8, GRAPHITE, 0.48, 0.35, 0, true);
    body.addCylinderBetween([-0.98, 2.48, 1.66], [-0.94, 3.95, 1.66], 0.075, 0.07, 8, GRAPHITE, 0.48, 0.35, 0, true);
    body.addCylinderBetween([ 0.98, 2.48, 1.66], [ 0.94, 3.95, 1.66], 0.075, 0.07, 8, GRAPHITE, 0.48, 0.35, 0, true);

    // Cab Interior Details: Operator Silhouette, Seat, Hydrostat Armrest Console, Dashboard & Corner-Post Yield Monitor!
    // High-back operator seat
    body.addBox(0, 2.84, 2.22, 0.56, 0.16, 0.54, [0.20, 0.19, 0.18], 0.85, 0.02, 0);
    body.addBox(0, 3.22, 1.98, 0.52, 0.68, 0.14, [0.18, 0.17, 0.16], 0.85, 0.02, 0);
    // Stylized Combine Operator Silhouette (plaid work shirt + baseball cap — never a ghost combine!)
    body.addBox(0, 3.20, 2.18, 0.44, 0.46, 0.24, [0.22, 0.28, 0.36], 0.88, 0.0, 0);
    body.addCylinderBetween([0, 3.45, 2.20], [0, 3.68, 2.20], 0.115, 0.105, 10, [0.76, 0.58, 0.46], 0.82, 0.0, 0, true);
    body.addCylinderBetween([0, 3.64, 2.20], [0, 3.74, 2.20], 0.125, 0.11, 10, RED_DARK, 0.78, 0.0, 0, true);
    body.addBox(0, 3.65, 2.32, 0.16, 0.025, 0.12, RED_DARK, 0.78, 0.0, 0);
    // Front lower cab dash console & A-pillar digital corner-post display
    body.addBox(0, 2.66, 3.28, 1.76, 0.28, 0.42, [0.13, 0.14, 0.15], 0.65, 0.15, 0);
    // Right armrest CommandCenter console + Multi-Function Hydrostat Propulsion Joystick + Yield Monitor!
    body.addBox(-0.46, 2.94, 2.48, 0.24, 0.14, 0.76, GRAPHITE, 0.58, 0.18, 0);
    body.addCylinderBetween([-0.44, 3.01, 2.74], [-0.42, 3.22, 2.82], 0.024, 0.032, 8, [0.12, 0.12, 0.13], 0.5, 0.2, 0, true);
    body.addBox(-0.42, 3.23, 2.84, 0.06, 0.08, 0.07, RED, 0.4, 0.1, 0);
    body.addBox(-0.56, 3.16, 2.96, 0.26, 0.20, 0.05, [0.10, 0.11, 0.12], 0.4, 0.3, 0, -0.15, 0.35, 0);
    body.addBox(-0.55, 3.16, 2.93, 0.22, 0.16, 0.02, [0.22, 0.86, 0.44], 0.2, 0.05, 3, -0.15, 0.35, 0);
    // Corner-post vertical A-pillar digital readout bar (right A-pillar)
    body.addBox(-0.84, 3.22, 3.36, 0.09, 0.42, 0.04, [0.10, 0.11, 0.12], 0.45, 0.25, 0, 0, 0.38, 0);
    body.addBox(-0.82, 3.22, 3.34, 0.06, 0.34, 0.02, [0.24, 0.78, 0.92], 0.2, 0.05, 3, 0, 0.38, 0);
    // Steering column & steering wheel rim (visible nicely in Cab View!)
    body.addCylinderBetween([0, 2.48, 3.16], [0, 3.06, 2.86], 0.055, 0.045, 8, GRAPHITE, 0.52, 0.3, 0, true);
    // Smooth 24-segment Steering wheel ring + central horn hub & 3 spokes!
    for (let sw = 0; sw < 24; sw++) {
      const a0 = (sw / 24) * Math.PI * 2;
      const a1 = ((sw + 1) / 24) * Math.PI * 2;
      const rad = 0.185;
      body.addCylinderBetween(
        [Math.cos(a0) * rad, 3.04 + Math.sin(a0) * rad * 0.44, 2.88 + Math.sin(a0) * rad * 0.89],
        [Math.cos(a1) * rad, 3.04 + Math.sin(a1) * rad * 0.44, 2.88 + Math.sin(a1) * rad * 0.89],
        0.015, 0.015, 6, [0.09, 0.09, 0.10], 0.58, 0.12, 0, false
      );
    }
    body.addCylinderBetween([0, 3.01, 2.89], [0, 3.06, 2.87], 0.048, 0.046, 10, [0.14, 0.15, 0.16], 0.5, 0.2, 0, true);
    for (let sp = 0; sp < 3; sp++) {
      const ang = sp * (Math.PI * 2 / 3) - Math.PI * 0.5;
      const rad = 0.175;
      body.addCylinderBetween(
        [0, 3.04, 2.88],
        [Math.cos(ang) * rad, 3.04 + Math.sin(ang) * rad * 0.44, 2.88 + Math.sin(ang) * rad * 0.89],
        0.011, 0.011, 5, [0.18, 0.19, 0.20], 0.45, 0.4, 0, false
      );
    }
    // Windshield wiper parked cleanly low along bottom edge of windshield (never blocking cab sightline!)
    body.addCylinderBetween([-0.05, 2.55, 3.49], [0.68, 2.58, 3.48], 0.014, 0.011, 6, [0.08, 0.08, 0.09], 0.6, 0.2, 0, true);

    // Side Mirrors on Extended Tubular Arms (left & right)
    for (let side = -1; side <= 1; side += 2) {
      body.addCylinderBetween([side * 0.96, 3.68, 3.25], [side * 1.82, 3.62, 3.35], 0.024, 0.022, 6, GRAPHITE, 0.45, 0.55, 0, true);
      body.addCylinderBetween([side * 0.98, 2.82, 3.35], [side * 1.78, 3.22, 3.35], 0.022, 0.020, 6, GRAPHITE, 0.45, 0.55, 0, true);
      body.addBox(side * 1.84, 3.42, 3.34, 0.08, 0.44, 0.20, GRAPHITE, 0.42, 0.3, 0, 0, side * 0.18, 0);
    }

    // Cab Access Platform & Folding Left-Side Ladder (classic combine silhouette!)
    body.addBox(1.36, 2.34, 2.48, 0.72, 0.08, 1.48, GRAPHITE, 0.65, 0.4, 0);
    // Platform safety railings
    body.addCylinderBetween([1.70, 2.38, 3.16], [1.70, 3.28, 3.16], 0.024, 0.024, 6, GRAPHITE, 0.48, 0.5, 0, true);
    body.addCylinderBetween([1.70, 2.38, 1.78], [1.70, 3.28, 1.78], 0.024, 0.024, 6, GRAPHITE, 0.48, 0.5, 0, true);
    body.addCylinderBetween([1.70, 3.28, 3.16], [1.70, 3.28, 1.78], 0.024, 0.024, 6, GRAPHITE, 0.48, 0.5, 0, true);
    // Angled access ladder rails & rungs descending along left side ahead of rear tire
    body.addCylinderBetween([1.72, 2.34, 2.25], [1.86, 0.68, 2.65], 0.026, 0.026, 6, GRAPHITE, 0.5, 0.5, 0, true);
    body.addCylinderBetween([1.72, 2.34, 1.78], [1.86, 0.68, 2.18], 0.026, 0.026, 6, GRAPHITE, 0.5, 0.5, 0, true);
    for (let st = 0; st < 5; st++) {
      const f = (st + 0.5) / 5;
      const sx = 1.72 + f * 0.14;
      const sy = 2.34 - f * 1.66;
      const sz = 2.01 + f * 0.40;
      body.addBox(sx, sy, sz, 0.14, 0.035, 0.48, STEEL, 0.48, 0.65, 0);
    }

    // Front Cab LED Work-Light Bar (6 bright pods under roof visor)
    for (let lp = -2.5; lp <= 2.5; lp += 1.0) {
      body.addBox(lp * 0.34, 3.88, 3.68, 0.18, 0.075, 0.06, LED_COL, 0.15, 0.05, 3);
    }

    // Feeder House (connects main separator body to front header)
    body.addBox(0, 1.56, 3.35, 1.68, 0.92, 2.45, GRAPHITE, 0.58, 0.38, 0, 0.24, 0, 0);
    body.addBox(0, 1.98, 3.25, 1.72, 0.10, 2.25, RED_DARK, 0.38, 0.25, 0, 0.24, 0, 0);
    // Twin Heavy Hydraulic Feeder Lift Cylinders — anchored cleanly into welded feederhouse clevis brackets!
    for (let side = -1; side <= 1; side += 2) {
      const sx = side * 0.90;
      body.addCylinderBetween([sx, 1.15, 2.15], [sx, 1.44, 3.08], 0.085, 0.085, 10, GRAPHITE, 0.48, 0.5, 0, true);
      body.addCylinderBetween([sx, 1.44, 3.08], [sx, 1.66, 3.74], 0.052, 0.052, 10, CHROME, 0.15, 0.92, 0, true);
      // Welded steel clevis mounting bracket & pivot pin attaching piston rod directly to feederhouse side!
      body.addBox(side * 0.84, 1.66, 3.74, 0.18, 0.22, 0.24, GRAPHITE, 0.52, 0.55, 0);
      body.addCylinderBetween([side * 0.72, 1.66, 3.74], [side * 0.98, 1.66, 3.74], 0.042, 0.042, 8, STEEL, 0.35, 0.8, 0, true);
    }

    // --- B. WRAPAROUND TINTED CAB GLASS ---
    const glass = new MeshBuilder();
    const GLASS_COL = [0.08, 0.12, 0.15];
    // Front panoramic raked windshield
    glass.addQuad(
      [-0.93, 2.54, 3.44], [ 0.93, 2.54, 3.44],
      [ 0.87, 3.90, 3.28], [-0.87, 3.90, 3.28],
      GLASS_COL[0], GLASS_COL[1], GLASS_COL[2], 0.06, 0.15, 4
    );
    // Left side cab glass
    glass.addQuad(
      [ 0.95, 2.54, 3.42], [ 0.96, 2.54, 1.70],
      [ 0.92, 3.90, 1.70], [ 0.89, 3.90, 3.28],
      GLASS_COL[0], GLASS_COL[1], GLASS_COL[2], 0.06, 0.15, 4
    );
    // Right side cab glass
    glass.addQuad(
      [-0.96, 2.54, 1.70], [-0.95, 2.54, 3.42],
      [-0.89, 3.90, 3.28], [-0.92, 3.90, 1.70],
      GLASS_COL[0], GLASS_COL[1], GLASS_COL[2], 0.06, 0.15, 4
    );

    // --- C. 35-FOOT (10.6m) DRAPER HEADER (Local origin at feeder-house mount [0, 0, 0]) ---
    const header = new MeshBuilder();
    const HW = 10.6; // full cutting width in meters!
    // Back structural crimson beam & top hood
    header.addBox(0, 0.25, 0.28, HW, 0.96, 0.42, RED, 0.36, 0.25, 0);
    header.addBox(0, 0.72, 0.46, HW, 0.12, 0.72, RED_DARK, 0.38, 0.25, 0);
    // Center intake opening (dark throat into feeder house)
    header.addBox(0, 0.18, 0.46, 1.75, 0.68, 0.12, [0.06, 0.06, 0.07], 0.85, 0.1, 0);
    // Draper platform floor deck
    header.addBox(0, -0.26, 0.92, HW - 0.18, 0.14, 1.38, [0.14, 0.15, 0.16], 0.76, 0.22, 0);
    // Side end-sheets (left & right end shields with yellow safety accents)
    header.addBox( HW * 0.5, 0.16, 0.95, 0.14, 0.92, 1.55, RED, 0.36, 0.24, 0);
    header.addBox(-HW * 0.5, 0.16, 0.95, 0.14, 0.92, 1.55, RED, 0.36, 0.24, 0);
    header.addBox( HW * 0.5 + 0.08, 0.32, 0.70, 0.04, 0.22, 0.95, AMBER, 0.35, 0.1, 0);
    header.addBox(-HW * 0.5 - 0.08, 0.32, 0.70, 0.04, 0.22, 0.95, AMBER, 0.35, 0.1, 0);

    // Pointed Crop Dividers (Snouts / Torpedoes) on left & right ends
    for (let side = -1; side <= 1; side += 2) {
      const sx = side * (HW * 0.5 + 0.02);
      header.addCylinderBetween([sx, -0.18, 1.62], [sx, -0.22, 2.58], 0.13, 0.025, 8, RED, 0.35, 0.25, 0, true);
      header.addCylinderBetween([sx,  0.14, 1.62], [sx, -0.14, 2.48], 0.045, 0.02, 6, STEEL, 0.4, 0.7, 0, true);
    }

    // Full-Width Reciprocating Sickle Cutter Bar & Metallic Knife Guards
    header.addBox(0, -0.30, 1.64, HW - 0.08, 0.07, 0.18, STEEL, 0.35, 0.82, 0);
    const guardCount = 46;
    for (let i = 0; i < guardCount; i++) {
      const gx = -HW * 0.485 + (i / (guardCount - 1)) * (HW * 0.97);
      header.addCylinderBetween([gx, -0.31, 1.68], [gx, -0.32, 1.88], 0.028, 0.008, 5, STEEL, 0.32, 0.86, 0, true);
    }

    // Rubber Draper Belt Rib Slats + Fresh Golden Cut Wheat Layer streaming inward!
    for (let i = 0; i < 26; i++) {
      const bx = -HW * 0.47 + (i / 25) * (HW * 0.94);
      if (Math.abs(bx) < 0.92) continue;
      header.addBox(bx, -0.175, 0.94, 0.055, 0.035, 1.18, [0.22, 0.23, 0.24], 0.85, 0.05, 0);
    }
    // Subtle freshly cut golden straw mat flowing on left & right draper decks toward feeder throat!
    header.addBox(-3.05, -0.12, 0.96, 4.15, 0.09, 0.98, [0.84, 0.65, 0.24], 0.92, 0.0, 0);
    header.addBox( 3.05, -0.12, 0.96, 4.15, 0.09, 0.98, [0.84, 0.65, 0.24], 0.92, 0.0, 0);
    header.addBox( 0.00, -0.06, 0.78, 1.65, 0.16, 0.95, [0.86, 0.67, 0.26], 0.92, 0.0, 0);
    // Center cross-feed auger drum above center feeder belt
    header.addCylinderBetween([-0.92, 0.12, 0.62], [0.92, 0.12, 0.62], 0.22, 0.22, 12, GRAPHITE, 0.5, 0.55, 0, true);

    // 3 Hydraulic Reel Lift Arms (left, center, right) holding the pickup reel at [y=0.58, z=1.42]
    const armXs = [-HW * 0.49, 0.0, HW * 0.49];
    for (let a = 0; a < armXs.length; a++) {
      const ax = armXs[a];
      header.addCylinderBetween([ax, 0.72, 0.38], [ax, 0.62, 1.50], 0.065, 0.055, 8, GRAPHITE, 0.5, 0.45, 0, true);
      header.addCylinderBetween([ax, 0.25, 0.42], [ax, 0.66, 1.05], 0.042, 0.038, 8, CHROME, 0.18, 0.9, 0, true);
    }

    // --- D. ROTATING PICKUP REEL (centered at local origin, spins around X axis!) ---
    const reel = new MeshBuilder();
    const RW = HW - 0.32;
    const reelRad = 0.54;
    // Central steel drive tube
    reel.addCylinderBetween([-RW * 0.5, 0, 0], [RW * 0.5, 0, 0], 0.085, 0.085, 12, GRAPHITE, 0.45, 0.55, 0, true);
    // 5 Hexagonal Reel Spider Hubs
    const spiderXs = [-RW * 0.48, -RW * 0.24, 0, RW * 0.24, RW * 0.48];
    for (let s = 0; s < spiderXs.length; s++) {
      const sx = spiderXs[s];
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2;
        const ry = Math.cos(ang) * reelRad;
        const rz = Math.sin(ang) * reelRad;
        reel.addCylinderBetween([sx, 0, 0], [sx, ry, rz], 0.025, 0.022, 6, RED, 0.38, 0.25, 0, true);
      }
    }
    // 6 Full-Width Tine Bars + 150 Curved Pickup Tines!
    for (let b = 0; b < 6; b++) {
      const ang = (b / 6) * Math.PI * 2;
      const ry = Math.cos(ang) * reelRad;
      const rz = Math.sin(ang) * reelRad;
      reel.addCylinderBetween([-RW * 0.49, ry, rz], [RW * 0.49, ry, rz], 0.028, 0.028, 8, [0.88, 0.68, 0.14], 0.38, 0.22, 0, true);
      // Tine fingers pointing radially/downward
      const tineCount = 26;
      for (let t = 0; t < tineCount; t++) {
        const tx = -RW * 0.47 + (t / (tineCount - 1)) * (RW * 0.94);
        const ty = ry - Math.sin(ang) * 0.05;
        const tz = rz + Math.cos(ang) * 0.05;
        // Fingers hang roughly downward-outward
        const fx = tx;
        const fy = ry + Math.cos(ang) * 0.16;
        const fz = rz + Math.sin(ang) * 0.16;
        reel.addCylinderBetween([tx, ty, tz], [fx, fy, fz], 0.009, 0.006, 4, GRAPHITE, 0.65, 0.2, 0, false);
      }
    }

    // --- E. DUAL FRONT DRIVE WHEELS (centered at [0, 0, 0], spins around X axis!) ---
    const frontWheels = new MeshBuilder();
    // Left duals (+X) and Right duals (-X) with authentic North American wide dual spacing
    frontWheels.addAgTire( 1.66, 0, 0, 0.98, 0.56, RIM_COL, 20);
    frontWheels.addAgTire( 2.34, 0, 0, 0.98, 0.56, RIM_COL, 20);
    frontWheels.addAgTire(-1.66, 0, 0, 0.98, 0.56, RIM_COL, 20);
    frontWheels.addAgTire(-2.34, 0, 0, 0.98, 0.56, RIM_COL, 20);

    // --- F. SINGLE REAR STEERABLE WHEEL (reused for both Left & Right steering knuckles!) ---
    const rearWheel = new MeshBuilder();
    rearWheel.addAgTire(0, 0, 0, 0.68, 0.48, RIM_COL, 16);

    // --- G. ARTICULATED LONG-REACH UNLOADING AUGER (6.45m reach clears 35-ft header edge by 2.6m!) ---
    const auger = new MeshBuilder();
    // Swivel turret base & heavy elbow
    auger.addCylinderBetween([0, -0.32, 0], [0, 0.28, 0], 0.26, 0.22, 12, RED, 0.34, 0.08, 0, true);
    // Long-reach 6.45m auger tube (folds back cleanly along upper flank, swings out 90 deg to clear header!)
    auger.addCylinderBetween([0, 0.06, 0], [0, 0.62, -6.38], 0.195, 0.18, 14, RED, 0.34, 0.08, 0, true);
    // Cream stripe ring near tip
    auger.addCylinderBetween([0, 0.53, -5.50], [0, 0.56, -5.82], 0.186, 0.186, 12, CREAM, 0.36, 0.05, 0, false);
    // Angled rubber/steel discharge spout boot at the tip pointing down into grain cart
    auger.addCylinderBetween([0, 0.60, -6.32], [0, 0.06, -6.48], 0.18, 0.15, 12, GRAPHITE, 0.65, 0.25, 0, true);

    // --- H. FULL RECTANGULAR PYRAMIDAL GOLDEN GRAIN MOUND (fills entire hopper walls cleanly from above!) ---
    const grain = new MeshBuilder();
    const GRAIN_COL = [0.91, 0.70, 0.25];
    const GRAIN_SHD = [0.76, 0.56, 0.18];
    // Lower rectangular base matching inner hopper walls + pyramidal heaped peak around bubble-up auger
    grain.addFrustumBox(0, 0.22, 0, 2.86, 2.96, 1.45, 1.55, 0.56, 0, GRAIN_COL, 0.88, 0.0, 0);
    grain.addFrustumBox(0, 0.64, 0, 1.45, 1.55, 0.26, 0.26, 0.34, 0, [GRAIN_COL[0] * 1.05, GRAIN_COL[1] * 1.05, GRAIN_COL[2] * 1.05], 0.86, 0.0, 0);
    // Subtle lower skirt so zero black gaps appear in hopper corners at any fill level
    grain.addBox(0, -0.04, 0, 2.90, 0.12, 3.00, GRAIN_SHD, 0.92, 0.0, 0);

    // --- I. AMBER ROTATING ROOF BEACONS (2 beacons on cab roof corners) ---
    const beacons = new MeshBuilder();
    beacons.addCylinderBetween([-0.92, 4.14, 2.95], [-0.92, 4.34, 2.95], 0.08, 0.07, 10, AMBER, 0.15, 0.05, 3, true);
    beacons.addCylinderBetween([ 0.92, 4.14, 2.95], [ 0.92, 4.34, 2.95], 0.08, 0.07, 10, AMBER, 0.15, 0.05, 3, true);

    // --- J. POURING GOLDEN GRAIN STREAM CONE (Thick glistening cascade straight down into open grain cart!) ---
    const pourStream = new MeshBuilder();
    const POUR_GOLD = [0.98, 0.78, 0.24];
    pourStream.addCylinderBetween([0, 0.06, 0], [0, -1.85, 0], 0.15, 0.34, 14, POUR_GOLD, 0.72, 0.0, 0, true);

    return {
      chassis: body.upload(gl),
      cabGlass: glass.upload(gl),
      headerFrame: header.upload(gl),
      reel: reel.upload(gl),
      frontWheels: frontWheels.upload(gl),
      rearWheel: rearWheel.upload(gl),
      unloadingAuger: auger.upload(gl),
      grainPile: grain.upload(gl),
      beacons: beacons.upload(gl),
      pourStream: pourStream.upload(gl),
    };
  }

  // =========================================================================
  // 2. WAITING / ON-THE-GO GRAIN CART + UTILITY TRACTOR
  // Local origin at center of grain cart hopper; tractor hitched ahead at +Z!
  // =========================================================================
  function buildGrainCartMeshes(gl) {
    const TRAC_GREEN = [0.14, 0.36, 0.16];
    const CART_RED = [0.58, 0.11, 0.10];
    const GRAPHITE = [0.17, 0.18, 0.20];
    const RIM_YEL = [0.85, 0.69, 0.18];
    const STEEL = [0.68, 0.70, 0.73];
    const GLASS = [0.09, 0.13, 0.16];

    const body = new MeshBuilder();

    // --- Open-Top V-Sloped Grain Cart Hopper (clean axle undercarriage — zero stray rear slab!) ---
    body.addBox(0, 0.85, -0.15, 1.95, 0.32, 3.85, GRAPHITE, 0.68, 0.35, 0);
    // Drawbar tongue + rotating PTO drive shaft connecting cleanly to tractor rear hitch!
    body.addBox(0, 0.76, 3.70, 0.24, 0.18, 3.65, GRAPHITE, 0.65, 0.4, 0);
    body.addCylinderBetween([0, 0.98, 2.10], [0, 1.02, 5.45], 0.055, 0.055, 8, [0.88, 0.72, 0.14], 0.45, 0.2, 0, true);
    // Lower V-trough base & dark interior floor
    body.addFrustumBox(0, 1.38, 0.0, 1.85, 3.9, 2.45, 4.55, 0.76, 0, CART_RED, 0.40, 0.06, 0);
    body.addBox(0, 1.78, 0.0, 2.38, 0.08, 4.45, [0.11, 0.11, 0.12], 0.78, 0.3, 0);
    // 4 Open-Topped Outward-Flared Hopper Side Walls!
    body.addBox( 1.38, 2.42,  0.0, 0.12, 1.38, 5.25, CART_RED, 0.38, 0.06, 0, 0, 0, -0.22);
    body.addBox(-1.38, 2.42,  0.0, 0.12, 1.38, 5.25, CART_RED, 0.38, 0.06, 0, 0, 0,  0.22);
    body.addBox( 0.0,  2.42,  2.48, 3.05, 1.38, 0.12, CART_RED, 0.38, 0.06, 0,  0.20, 0, 0);
    body.addBox( 0.0,  2.42, -2.48, 3.05, 1.38, 0.12, CART_RED, 0.38, 0.06, 0, -0.20, 0, 0);
    // Upper dark steel rim lip & cross-brace roll-tarp bows
    body.addBox(0, 3.08,  2.62, 3.16, 0.12, 0.12, GRAPHITE, 0.55, 0.3, 0);
    body.addBox(0, 3.08, -2.62, 3.16, 0.12, 0.12, GRAPHITE, 0.55, 0.3, 0);
    body.addBox( 1.54, 3.08, 0, 0.12, 0.12, 5.34, GRAPHITE, 0.55, 0.3, 0);
    body.addBox(-1.54, 3.08, 0, 0.12, 0.12, 5.34, GRAPHITE, 0.55, 0.3, 0);
    body.addCylinderBetween([-1.52, 3.08,  0.9], [1.52, 3.08,  0.9], 0.035, 0.035, 6, GRAPHITE, 0.5, 0.5, 0, false);
    body.addCylinderBetween([-1.52, 3.08, -0.9], [1.52, 3.08, -0.9], 0.035, 0.035, 6, GRAPHITE, 0.5, 0.5, 0, false);
    // Folded corner discharge auger on cart front-left
    body.addCylinderBetween([1.25, 1.3, 2.45], [1.45, 3.45, 2.55], 0.19, 0.18, 10, CART_RED, 0.38, 0.08, 0, true);

    // --- Detailed Row-Crop Utility Tractor (centered around z = +7.4) ---
    const tz = 7.4;
    // Heavy cast-iron chassis frame & rear wheel fenders
    body.addBox(0, 1.08, tz + 0.35, 1.28, 0.62, 3.95, GRAPHITE, 0.65, 0.35, 0);
    body.addBox( 1.15, 1.88, tz - 0.95, 0.66, 0.10, 1.45, GRAPHITE, 0.68, 0.2, 0);
    body.addBox(-1.15, 1.88, tz - 0.95, 0.66, 0.10, 1.45, GRAPHITE, 0.68, 0.2, 0);
    // Sculpted sloped tractor engine hood (dielectric green enamel)
    body.addFrustumBox(0, 1.88, tz + 1.10, 1.16, 2.48, 0.90, 2.28, 0.96, -0.06, TRAC_GREEN, 0.34, 0.05, 0);
    // Recessed front grille + glowing twin LED headlights + yellow side accent stripes
    body.addBox(0, 1.84, tz + 2.30, 0.92, 0.76, 0.08, [0.08, 0.08, 0.09], 0.75, 0.25, 0);
    body.addBox(-0.30, 1.98, tz + 2.35, 0.18, 0.10, 0.04, [1.0, 0.97, 0.88], 0.15, 0.05, 3);
    body.addBox( 0.30, 1.98, tz + 2.35, 0.18, 0.10, 0.04, [1.0, 0.97, 0.88], 0.15, 0.05, 3);
    body.addBox(-0.56, 1.92, tz + 1.10, 0.04, 0.12, 2.15, RIM_YEL, 0.36, 0.08, 0);
    body.addBox( 0.56, 1.92, tz + 1.10, 0.04, 0.12, 2.15, RIM_YEL, 0.36, 0.08, 0);
    // Vertical Exhaust Stack with chrome heat shield
    body.addCylinderBetween([-0.68, 1.72, tz + 0.38], [-0.68, 3.22, tz + 0.38], 0.065, 0.055, 8, GRAPHITE, 0.52, 0.6, 0, true);
    body.addCylinderBetween([-0.68, 1.88, tz + 0.38], [-0.68, 2.68, tz + 0.38], 0.088, 0.088, 8, STEEL, 0.38, 0.78, 0, false);
    // Detailed Tractor Cab: 4 slim pillars + interior seat/driver + overhanging green roof + amber roof beacon + side mirrors!
    const cabZ = tz - 0.82;
    body.addBox(0, 1.62, cabZ, 1.54, 0.14, 1.52, GRAPHITE, 0.6, 0.25, 0);
    body.addCylinderBetween([-0.74, 1.68, cabZ + 0.72], [-0.68, 2.86, cabZ + 0.62], 0.042, 0.04, 6, GRAPHITE, 0.45, 0.35, 0, true);
    body.addCylinderBetween([ 0.74, 1.68, cabZ + 0.72], [ 0.68, 2.86, cabZ + 0.62], 0.042, 0.04, 6, GRAPHITE, 0.45, 0.35, 0, true);
    body.addCylinderBetween([-0.74, 1.68, cabZ - 0.72], [-0.70, 2.86, cabZ - 0.68], 0.05, 0.045, 6, GRAPHITE, 0.45, 0.35, 0, true);
    body.addCylinderBetween([ 0.74, 1.68, cabZ - 0.72], [ 0.70, 2.86, cabZ - 0.68], 0.05, 0.045, 6, GRAPHITE, 0.45, 0.35, 0, true);
    // Tractor driver silhouette inside cab
    body.addBox(0, 2.15, cabZ - 0.12, 0.42, 0.44, 0.26, [0.24, 0.20, 0.16], 0.88, 0.0, 0);
    body.addCylinderBetween([0, 2.38, cabZ - 0.10], [0, 2.60, cabZ - 0.10], 0.105, 0.095, 8, [0.76, 0.58, 0.46], 0.82, 0.0, 0, true);
    // Tinted glass panels (rendered opaque-reflective smoke glass via extra=4)
    body.addBox(0, 2.26, cabZ, 1.44, 1.12, 1.34, GLASS, 0.08, 0.15, 4);
    // Sculpted Green Tractor Roof Overhang + Amber Roof Beacon + Side Mirrors
    body.addFrustumBox(0, 2.94, cabZ, 1.72, 1.78, 1.54, 1.58, 0.20, -0.02, TRAC_GREEN, 0.34, 0.06, 0);
    body.addCylinderBetween([0.62, 3.04, cabZ + 0.45], [0.62, 3.22, cabZ + 0.45], 0.065, 0.055, 8, [0.96, 0.66, 0.10], 0.2, 0.05, 3, true);
    for (let side = -1; side <= 1; side += 2) {
      body.addCylinderBetween([side * 0.72, 2.55, cabZ + 0.62], [side * 1.26, 2.52, cabZ + 0.68], 0.018, 0.016, 5, GRAPHITE, 0.5, 0.5, 0, true);
      body.addBox(side * 1.28, 2.42, cabZ + 0.68, 0.06, 0.30, 0.15, GRAPHITE, 0.45, 0.3, 0);
    }
    // Front suitcase ballast weights
    body.addBox(0, 1.18, tz + 2.52, 0.96, 0.48, 0.38, GRAPHITE, 0.7, 0.45, 0);

    // Wheels baked nicely at proper ground contact heights
    // Grain cart massive flotation tires
    body.addAgTire( 1.52, 0.92, -0.25, 0.92, 0.74, RIM_YEL, 16);
    body.addAgTire(-1.52, 0.92, -0.25, 0.92, 0.74, RIM_YEL, 16);
    // Tractor huge rear tires + medium front tires
    body.addAgTire( 1.15, 0.92, tz - 0.95, 0.92, 0.55, RIM_YEL, 16);
    body.addAgTire(-1.15, 0.92, tz - 0.95, 0.92, 0.55, RIM_YEL, 16);
    body.addAgTire( 1.02, 0.66, tz + 1.62, 0.66, 0.38, RIM_YEL, 14);
    body.addAgTire(-1.02, 0.66, tz + 1.62, 0.66, 0.38, RIM_YEL, 14);

    // Cart grain fill pile
    const grain = new MeshBuilder();
    const GC = [0.90, 0.70, 0.27];
    grain.addFrustumBox(0, 0.0, 0.0, 2.65, 4.75, 1.65, 3.25, 0.65, 0, GC, 0.88, 0.0, 0);

    return {
      body: body.upload(gl),
      grain: grain.upload(gl),
    };
  }

  // =========================================================================
  // 2B. CLASSIC AMERICAN SEMI GRAIN TRUCK + 42-FT ALUMINUM HOPPER TRAILER
  // Articulated at the 5th-wheel kingpin so the trailer tracks realistically around turns!
  // Coordinate system: +Z Forward, +Y Up, +X Left
  // Tractor origin = 5th-wheel kingpin (rear tandem midpoint), front steer axle at z = +4.45
  // Trailer origin = kingpin (0, 0, 0), extends rearward to z = -11.8!
  // =========================================================================
  function buildSemiTruckMeshes(gl) {
    const NAVY = [0.035, 0.085, 0.22];      // Deep rich classic Midnight Navy truck enamel
    const NAVY_DARK = [0.022, 0.052, 0.14];
    const CREAM = [0.92, 0.89, 0.82];       // Heritage pinstripe & lettering accent
    const CHROME = [0.84, 0.86, 0.89];      // Gleaming stainless/chrome stacks, bumper & grille
    const ALUM = [0.78, 0.80, 0.83];        // Brushed aluminum hopper trailer panels
    const ALUM_RIB = [0.66, 0.69, 0.73];
    const GRAPHITE = [0.14, 0.15, 0.17];
    const TARP = [0.11, 0.11, 0.12];        // Heavy Shur-Co black canvas roll-tarp
    const AMBER = [0.98, 0.66, 0.08];       // Cab roof clearance lights & turn signals
    const LED_WHITE = [1.0, 0.96, 0.86];    // Warm road headlights
    const TAIL_RED = [0.96, 0.14, 0.10];    // LED brake & trailer marker bar
    const GLASS = [0.04, 0.07, 0.09];

    // Helper: heavy-duty semi-truck highway wheel pair (or steer single) centered at (cx, cy, cz)
    // Includes 6 dark Alcoa hand-hole cutouts, 8 lug studs & tire tread blocks so rotation reads crisply in motion!
    function addSemiWheel(builder, cx, cy, cz, isDual) {
      const r = 0.54;
      const w = 0.28;
      const tireCol = [0.062, 0.065, 0.070];
      const sideCol = [0.092, 0.095, 0.100];
      const treadCol = [0.042, 0.044, 0.048];
      const holeCol = [0.06, 0.065, 0.075];
      const offsets = isDual ? [-0.17, 0.17] : [0];
      for (let k = 0; k < offsets.length; k++) {
        const ox = cx + offsets[k];
        builder.addCylinderBetween([ox - w * 0.5, cy, cz], [ox + w * 0.5, cy, cz], r, r, 22, tireCol, 0.88, 0.02, 0, true);
        builder.addCylinderBetween([ox - w * 0.52, cy, cz], [ox + w * 0.52, cy, cz], r * 0.86, r * 0.86, 20, sideCol, 0.82, 0.02, 0, true);
        // Subtle circumferential shoulder tread lugs (10 lugs per tire so sidewall/tread motion is unmistakable!)
        for (let t = 0; t < 10; t++) {
          const ang = (t / 10) * Math.PI * 2;
          const ty = cy + Math.cos(ang) * (r * 0.99);
          const tz = cz + Math.sin(ang) * (r * 0.99);
          builder.addBox(ox, ty, tz, w * 0.96, 0.036, 0.09, treadCol, 0.92, 0.01, 0, ang, 0, 0);
        }
      }
      // Polished Alcoa aluminum wheel rims with 6 dark hand-hole cutouts & lug-nut studs on outer face(s)!
      const faces = cx === 0 ? [1, -1] : [cx > 0 ? 1 : -1];
      for (let f = 0; f < faces.length; f++) {
        const outerSign = faces[f];
        const rimX = cx + outerSign * (isDual ? 0.31 : 0.14);
        builder.addCylinderBetween([rimX - outerSign * 0.04, cy, cz], [rimX + outerSign * 0.03, cy, cz], r * 0.58, r * 0.54, 20, CHROME, 0.22, 0.82, 0, true);
        builder.addCylinderBetween([rimX, cy, cz], [rimX + outerSign * 0.075, cy, cz], r * 0.19, r * 0.16, 12, [0.20, 0.21, 0.23], 0.36, 0.72, 0, true);
        // 6 Alcoa oval ventilation hand-holes (high-contrast rotation markers!)
        for (let h = 0; h < 6; h++) {
          const a = (h / 6) * Math.PI * 2;
          const hy = cy + Math.cos(a) * (r * 0.37);
          const hz = cz + Math.sin(a) * (r * 0.37);
          builder.addCylinderBetween(
            [rimX + outerSign * 0.022, hy, hz],
            [rimX + outerSign * 0.046, hy, hz],
            0.056, 0.056, 8, holeCol, 0.85, 0.1, 0, true
          );
        }
        // 6 Lug-nut chrome caps around hub collar
        for (let lg = 0; lg < 6; lg++) {
          const a = (lg / 6) * Math.PI * 2 + Math.PI / 6;
          const ly = cy + Math.cos(a) * (r * 0.24);
          const lz = cz + Math.sin(a) * (r * 0.24);
          builder.addCylinderBetween(
            [rimX + outerSign * 0.025, ly, lz],
            [rimX + outerSign * 0.062, ly, lz],
            0.022, 0.018, 6, [0.26, 0.27, 0.30], 0.35, 0.75, 0, true
          );
        }
      }
    }

    // --- A. SEMI TRACTOR CHASSIS & LONG-NOSE DAY CAB (Extended +0.85m wheelbase for realistic 5th-wheel swing clearance!) ---
    const cab = new MeshBuilder();
    const C = 0.85; // Forward cab/hood offset from 5th-wheel kingpin (opens clean ~3.5ft gap behind stacks!)
    // Heavy twin steel C-channel frame rails extending from rear tandem (-1.62) to front bumper (+6.20)
    cab.addBox( 0.44, 0.82, 2.28, 0.16, 0.28, 7.95, GRAPHITE, 0.65, 0.4, 0);
    cab.addBox(-0.44, 0.82, 2.28, 0.16, 0.28, 7.95, GRAPHITE, 0.65, 0.4, 0);
    // Steel catwalk deckplate behind cab over frame rails
    cab.addBox(0, 0.99, 1.55, 1.06, 0.05, 1.35, [0.28, 0.30, 0.32], 0.45, 0.65, 0);
    // 5th-Wheel hitch saddle & kingpin plate at origin (z = 0)
    cab.addBox(0, 0.98, 0, 1.08, 0.18, 1.12, [0.15, 0.16, 0.18], 0.62, 0.48, 0);
    cab.addCylinderBetween([0, 1.02, 0], [0, 1.16, 0], 0.56, 0.56, 14, [0.18, 0.19, 0.21], 0.55, 0.55, 0, true);
    // Rear tandem axles & front steer axle (z = 4.45 + C = 5.30)
    cab.addCylinderBetween([-1.15, 0.54,  0.58], [1.15, 0.54,  0.58], 0.11, 0.11, 8, GRAPHITE, 0.6, 0.4, 0, true);
    cab.addCylinderBetween([-1.15, 0.54, -0.78], [1.15, 0.54, -0.78], 0.11, 0.11, 8, GRAPHITE, 0.6, 0.4, 0, true);
    cab.addCylinderBetween([-1.10, 0.54, 4.45 + C], [1.10, 0.54, 4.45 + C], 0.10, 0.10, 8, GRAPHITE, 0.6, 0.4, 0, true);
    // Stainless quarter fenders ahead of tandem drive tires + bold black rubber rear mudflaps on chrome hanger bars!
    for (let side = -1; side <= 1; side += 2) {
      cab.addBox(side * 0.98, 1.16, 1.18, 0.68, 0.06, 0.58, CHROME, 0.26, 0.78, 0, 0.45, 0, 0);
      cab.addBox(side * 0.98, 0.98, -1.52, 0.68, 0.05, 0.06, CHROME, 0.25, 0.80, 0);
      cab.addBox(side * 0.98, 0.56, -1.52, 0.64, 0.76, 0.05, [0.07, 0.07, 0.08], 0.88, 0.04, 0);
    }
    // Coiled Red & Blue Air-Brake + Black Electric Gladhand Lines hanging in the 5th-wheel gap behind cab!
    cab.addCylinderBetween([ 0.24, 2.25, 1.38 + C], [ 0.24, 1.48, 0.82], 0.038, 0.038, 6, [0.82, 0.16, 0.14], 0.45, 0.1, 0, false);
    cab.addCylinderBetween([ 0.06, 2.25, 1.38 + C], [ 0.06, 1.46, 0.82], 0.038, 0.038, 6, [0.16, 0.42, 0.82], 0.45, 0.1, 0, false);
    cab.addCylinderBetween([-0.12, 2.25, 1.38 + C], [-0.12, 1.44, 0.82], 0.034, 0.034, 6, [0.10, 0.10, 0.11], 0.55, 0.1, 0, false);

    // Polished Aluminum Cylindrical Saddle Diesel Fuel Tanks + Twin Chrome Entry Steps (left & right!)
    for (let side = -1; side <= 1; side += 2) {
      cab.addCylinderBetween([side * 0.88, 0.84, 1.42 + C], [side * 0.88, 0.84, 3.08 + C], 0.34, 0.34, 14, ALUM, 0.28, 0.74, 0, true);
      cab.addCylinderBetween([side * 0.88, 0.84, 1.76 + C], [side * 0.88, 0.84, 1.84 + C], 0.355, 0.355, 14, GRAPHITE, 0.7, 0.2, 0, false);
      cab.addCylinderBetween([side * 0.88, 0.84, 2.66 + C], [side * 0.88, 0.84, 2.74 + C], 0.355, 0.355, 14, GRAPHITE, 0.7, 0.2, 0, false);
      // Lower & upper ribbed chrome cab entry steps
      cab.addBox(side * 1.18, 0.54, 2.38 + C, 0.16, 0.05, 1.15, CHROME, 0.28, 0.78, 0);
      cab.addBox(side * 1.14, 0.86, 2.38 + C, 0.14, 0.04, 1.05, CHROME, 0.28, 0.78, 0);
    }

    // Long-Nose Squared Conventional Hood (Peterbilt/Kenworth iconic stance!)
    cab.addFrustumBox(0, 1.76, 4.10 + C, 1.48, 2.25, 1.36, 2.18, 0.96, -0.02, NAVY, 0.30, 0.06, 0);
    cab.addBox( 0.74, 1.74, 4.05 + C, 0.04, 0.11, 2.12, CREAM, 0.34, 0.05, 0);
    cab.addBox(-0.74, 1.74, 4.05 + C, 0.04, 0.11, 2.12, CREAM, 0.34, 0.05, 0);
    // Contoured front wheel fenders + dual chrome fender headlight pods + external stainless air cleaners!
    for (let side = -1; side <= 1; side += 2) {
      cab.addBox(side * 0.98, 1.26, 4.45 + C, 0.56, 0.10, 1.28, NAVY, 0.32, 0.06, 0);
      cab.addBox(side * 0.98, 1.06, 5.10 + C, 0.56, 0.42, 0.18, NAVY, 0.32, 0.06, 0, -0.25, 0, 0);
      cab.addBox(side * 0.98, 1.02, 3.74 + C, 0.56, 0.46, 0.22, NAVY, 0.32, 0.06, 0,  0.32, 0, 0);
      // Iconic dual-beam rectangular chrome headlight pods mounted atop fenders
      cab.addBox(side * 1.00, 1.38, 5.06 + C, 0.34, 0.17, 0.22, CHROME, 0.20, 0.86, 0);
      cab.addBox(side * 1.08, 1.38, 5.18 + C, 0.12, 0.11, 0.03, LED_WHITE, 0.15, 0.05, 3);
      cab.addBox(side * 0.92, 1.38, 5.18 + C, 0.12, 0.11, 0.03, LED_WHITE, 0.15, 0.05, 3);
      cab.addBox(side * 1.18, 1.38, 5.06 + C, 0.05, 0.11, 0.14, AMBER, 0.20, 0.05, 3);
      // Chrome circular external air cleaner canisters right behind hood!
      cab.addCylinderBetween([side * 0.96, 1.48, 3.16 + C], [side * 0.96, 2.22, 3.16 + C], 0.18, 0.18, 12, CHROME, 0.22, 0.85, 0, true);
    }

    // Tall Chrome Radiator Grille + Horizontal Louvers + Sleeker Classic Chrome Front Bumper!
    cab.addBox(0, 1.72, 5.23 + C, 1.38, 1.08, 0.14, CHROME, 0.20, 0.86, 0);
    cab.addBox(0, 1.72, 5.30 + C, 1.18, 0.90, 0.04, [0.10, 0.11, 0.12], 0.65, 0.35, 0);
    for (let g = 0; g < 6; g++) {
      cab.addBox(0, 1.36 + g * 0.145, 5.32 + C, 1.16, 0.032, 0.03, CHROME, 0.22, 0.86, 0);
    }
    cab.addBox(0, 0.78, 5.34 + C, 2.38, 0.32, 0.18, CHROME, 0.20, 0.86, 0);

    // Classic Day-Cab Body (perched behind hood, z = 1.42+C .. 3.04+C)
    cab.addBox(0, 1.66, 2.22 + C, 2.12, 0.98, 1.62, NAVY, 0.30, 0.06, 0);
    cab.addBox( 1.08, 1.74, 2.22 + C, 0.03, 0.11, 1.56, CREAM, 0.34, 0.05, 0);
    cab.addBox(-1.08, 1.74, 2.22 + C, 0.03, 0.11, 1.56, CREAM, 0.34, 0.05, 0);
    // Cab Pillars, Roof, Stainless Sun Visor, Twin Air Horns & 5 Glowing Amber Clearance Lights!
    cab.addBox(0, 2.94, 2.22 + C, 2.14, 0.20, 1.66, NAVY, 0.30, 0.06, 0);
    cab.addBox(0, 2.86, 3.10 + C, 2.16, 0.18, 0.28, CHROME, 0.22, 0.84, 0, 0.28, 0, 0);
    for (let ml = -2; ml <= 2; ml++) {
      cab.addBox(ml * 0.36, 3.06, 2.98 + C, 0.09, 0.055, 0.07, AMBER, 0.18, 0.05, 3);
    }
    cab.addCylinderBetween([-0.54, 3.08, 2.42 + C], [-0.54, 3.08, 2.92 + C], 0.04, 0.075, 8, CHROME, 0.2, 0.86, 0, true);
    cab.addCylinderBetween([ 0.54, 3.08, 2.42 + C], [ 0.54, 3.08, 2.92 + C], 0.04, 0.075, 8, CHROME, 0.2, 0.86, 0, true);
    // Cab rear wall, A-pillars, proud split-windshield center divider & twin wipers!
    cab.addBox(0, 2.48, 1.44 + C, 2.08, 0.86, 0.10, NAVY_DARK, 0.35, 0.06, 0);
    cab.addCylinderBetween([-1.00, 2.12, 2.98 + C], [-0.98, 2.86, 2.92 + C], 0.05, 0.048, 6, NAVY, 0.32, 0.06, 0, true);
    cab.addCylinderBetween([ 1.00, 2.12, 2.98 + C], [ 0.98, 2.86, 2.92 + C], 0.05, 0.048, 6, NAVY, 0.32, 0.06, 0, true);
    cab.addBox(0, 2.50, 2.98 + C, 0.06, 0.78, 0.06, GRAPHITE, 0.42, 0.3, 0); // crisp split-windshield center post!
    cab.addBox(-0.46, 2.18, 3.00 + C, 0.38, 0.025, 0.025, GRAPHITE, 0.5, 0.2, 0, 0, 0, 0.16);
    cab.addBox( 0.46, 2.18, 3.00 + C, 0.38, 0.025, 0.025, GRAPHITE, 0.5, 0.2, 0, 0, 0, 0.16);
    // Driver silhouette inside cab
    cab.addBox(0.38, 2.28, 2.05 + C, 0.42, 0.44, 0.24, [0.22, 0.24, 0.28], 0.88, 0.0, 0);
    cab.addCylinderBetween([0.38, 2.52, 2.08 + C], [0.38, 2.74, 2.08 + C], 0.105, 0.095, 8, [0.76, 0.58, 0.46], 0.82, 0.0, 0, true);
    // Tinted Wraparound Windshield & Side Door Glass
    cab.addBox(0, 2.50, 2.28 + C, 1.98, 0.72, 1.38, GLASS, 0.08, 0.15, 4);

    // Tall Twin Vertical Chrome Exhaust Stacks behind cab + Tall West-Coast Chrome Mirrors with Spotters!
    for (let side = -1; side <= 1; side += 2) {
      cab.addCylinderBetween([side * 1.14, 1.10, 1.34 + C], [side * 1.14, 3.86, 1.34 + C], 0.088, 0.084, 10, CHROME, 0.20, 0.86, 0, true);
      cab.addCylinderBetween([side * 1.14, 1.55, 1.34 + C], [side * 1.14, 2.98, 1.34 + C], 0.118, 0.118, 10, ALUM, 0.34, 0.78, 0, false);
      cab.addCylinderBetween([side * 1.14, 3.84, 1.34 + C], [side * 1.24, 4.00, 1.24 + C], 0.082, 0.078, 8, CHROME, 0.20, 0.86, 0, true);
      // Proper Tall West-Coast Chrome Side Mirrors on twin C-arm tubular brackets + convex lower spotter!
      cab.addCylinderBetween([side * 1.06, 2.80, 2.76 + C], [side * 1.54, 2.80, 2.80 + C], 0.020, 0.020, 6, CHROME, 0.22, 0.84, 0, true);
      cab.addCylinderBetween([side * 1.06, 2.08, 2.76 + C], [side * 1.54, 2.12, 2.80 + C], 0.020, 0.020, 6, CHROME, 0.22, 0.84, 0, true);
      cab.addCylinderBetween([side * 1.54, 2.12, 2.80 + C], [side * 1.54, 2.80, 2.80 + C], 0.020, 0.020, 6, CHROME, 0.22, 0.84, 0, true);
      cab.addBox(side * 1.48, 2.52, 2.80 + C, 0.07, 0.56, 0.22, CHROME, 0.20, 0.86, 0);
      cab.addBox(side * 1.48, 2.18, 2.80 + C, 0.06, 0.16, 0.16, CHROME, 0.20, 0.86, 0);
    }

    // --- B. SEMI TRACTOR & TRAILER SPINNING WHEEL AXLE MESHES (Centered at [0,0,0] so every axle spins dead-true!) ---
    const frontWheel = new MeshBuilder();
    addSemiWheel(frontWheel, 0, 0, 0, false);

    const dualAxle = new MeshBuilder();
    addSemiWheel(dualAxle,  0.96, 0, 0, true);
    addSemiWheel(dualAxle, -0.96, 0, 0, true);

    // --- C. 42-FOOT CORRUGATED ALUMINUM HOPPER-BOTTOM GRAIN TRAILER (origin at kingpin [0,0,0]!) ---
    const trailer = new MeshBuilder();
    const tW = 2.46;
    const tLen = 11.4;
    const tMidZ = -4.95; // extends from z = +0.75 (front bulkhead over 5th wheel) back to z = -10.65!
    const tBotY = 1.62;
    const tTopY = 3.68;
    const tH = tTopY - tBotY;
    const STAINLESS = [0.80, 0.82, 0.85];
    const RIB_SUBTLE = [0.73, 0.76, 0.79]; // Low-contrast extruded ribs kill shimmering moire at convoy distance!

    // Clean brushed stainless front/rear bulkheads + corrugated brushed aluminum side walls!
    trailer.addBox(0, tBotY + tH * 0.5,  0.72, tW, tH, 0.14, STAINLESS, 0.24, 0.78, 0);
    trailer.addBox(0, tBotY + tH * 0.5, -10.62, tW, tH, 0.14, STAINLESS, 0.28, 0.74, 0);
    trailer.addBox( tW * 0.5, tBotY + tH * 0.5, tMidZ, 0.12, tH, tLen, ALUM, 0.36, 0.56, 2);
    trailer.addBox(-tW * 0.5, tBotY + tH * 0.5, tMidZ, 0.12, tH, tLen, ALUM, 0.36, 0.56, 2);
    // Wider low-contrast vertical aluminum structural posts (proud by 4.5cm — zero depth-buffer z-fighting at convoy range!)
    for (let rz = 0.0; rz >= -10.0; rz -= 1.42) {
      trailer.addBox( tW * 0.5 + 0.085, tBotY + tH * 0.5, rz, 0.06, tH + 0.02, 0.14, RIB_SUBTLE, 0.34, 0.62, 0);
      trailer.addBox(-tW * 0.5 - 0.085, tBotY + tH * 0.5, rz, 0.06, tH + 0.02, 0.14, RIB_SUBTLE, 0.34, 0.62, 0);
    }
    // Upper & lower horizontal extruded rails + DOT red-and-white conspicuity stripe along lower side rail!
    trailer.addBox( tW * 0.5 + 0.05, tTopY, tMidZ, 0.10, 0.12, tLen + 0.1, CHROME, 0.28, 0.72, 0);
    trailer.addBox(-tW * 0.5 - 0.05, tTopY, tMidZ, 0.10, 0.12, tLen + 0.1, CHROME, 0.28, 0.72, 0);
    trailer.addBox( tW * 0.5 + 0.05, tBotY, tMidZ, 0.10, 0.14, tLen + 0.1, RIB_SUBTLE, 0.34, 0.62, 0);
    trailer.addBox(-tW * 0.5 - 0.05, tBotY, tMidZ, 0.10, 0.14, tLen + 0.1, RIB_SUBTLE, 0.34, 0.62, 0);
    for (let st = 0; st < 12; st++) {
      const sz = 0.0 - st * 0.90;
      const stripeCol = st % 2 === 0 ? [0.92, 0.12, 0.10] : [0.96, 0.96, 0.96];
      trailer.addBox( tW * 0.5 + 0.10, tBotY, sz, 0.02, 0.06, 0.42, stripeCol, 0.35, 0.05, 0);
      trailer.addBox(-tW * 0.5 - 0.10, tBotY, sz, 0.02, 0.06, 0.42, stripeCol, 0.35, 0.05, 0);
    }

    // Dark Steel 5th-Wheel Upper Coupler Bolster Apron under Trailer Nose (seals neck cleanly — zero background bleed!)
    trailer.addBox(0, 1.38, -0.18, 2.28, 0.44, 1.82, GRAPHITE, 0.62, 0.42, 0);

    // Twin Tapered Bottom Grain Hoppers hanging underneath trailer belly!
    trailer.addFrustumBox(0, 1.12, -3.55, 1.10, 1.35, 2.38, 3.65, 1.02, 0, ALUM_RIB, 0.42, 0.55, 0);
    trailer.addFrustumBox(0, 1.12, -6.95, 1.10, 1.35, 2.38, 3.65, 1.02, 0, ALUM_RIB, 0.42, 0.55, 0);
    // Bold Retracted Front Landing Gear (Dolly Legs + Sand-Shoe Footpads + X-Bracing + Crank) & Rear Mudflaps!
    for (let side = -1; side <= 1; side += 2) {
      trailer.addBox(side * 0.92, 1.08, -1.68, 0.22, 1.06, 0.22, [0.11, 0.12, 0.14], 0.62, 0.45, 0);
      trailer.addBox(side * 0.92, 0.54, -1.68, 0.32, 0.08, 0.42, [0.14, 0.15, 0.17], 0.65, 0.42, 0);
      // Diagonal structural strut back to hopper subframe
      trailer.addCylinderBetween([side * 0.92, 0.72, -1.68], [side * 0.92, 1.48, -2.55], 0.04, 0.04, 6, GRAPHITE, 0.65, 0.4, 0, false);
      // Rear tandem rubber mudflaps on chrome hanger bar
      trailer.addBox(side * 0.98, 0.98, -10.56, 0.68, 0.05, 0.06, CHROME, 0.25, 0.80, 0);
      trailer.addBox(side * 0.98, 0.56, -10.56, 0.64, 0.76, 0.05, [0.07, 0.07, 0.08], 0.88, 0.04, 0);
    }
    // Cross-brace & hand crank between landing gear legs
    trailer.addCylinderBetween([-0.92, 0.78, -1.68], [0.92, 1.40, -1.68], 0.035, 0.035, 6, GRAPHITE, 0.65, 0.4, 0, false);
    trailer.addCylinderBetween([ 0.92, 0.78, -1.68], [-0.92, 1.40, -1.68], 0.035, 0.035, 6, GRAPHITE, 0.65, 0.4, 0, false);
    trailer.addCylinderBetween([-0.92, 1.12, -1.68], [-1.22, 1.12, -1.68], 0.03, 0.03, 6, CHROME, 0.3, 0.75, 0, true);
    trailer.addBox(0, 1.24, -9.25, 1.75, 0.42, 2.85, GRAPHITE, 0.68, 0.35, 0);
    trailer.addCylinderBetween([-1.12, 0.54, -8.55], [1.12, 0.54, -8.55], 0.11, 0.11, 8, GRAPHITE, 0.6, 0.4, 0, true);
    trailer.addCylinderBetween([-1.12, 0.54, -9.90], [1.12, 0.54, -9.90], 0.11, 0.11, 8, GRAPHITE, 0.6, 0.4, 0, true);

    // Arched Black Shur-Co Roll-Over Canvas Tarp with Ribbed Tarp Bows, Side Roll-Tube & Stainless End Caps!
    trailer.addFrustumBox(0, tTopY + 0.16, tMidZ, tW + 0.04, tLen - 0.10, tW * 0.64, tLen - 0.18, 0.28, 0, TARP, 0.88, 0.02, 0);
    trailer.addFrustumBox(0, tTopY + 0.15,  0.71, tW + 0.02, 0.14, tW * 0.68, 0.14, 0.26, 0, STAINLESS, 0.24, 0.78, 0);
    trailer.addFrustumBox(0, tTopY + 0.15, -10.61, tW + 0.02, 0.14, tW * 0.68, 0.14, 0.26, 0, STAINLESS, 0.24, 0.78, 0);
    // Steel roll-tarp side crank tube along right upper lip + arched rib ridges across tarp
    trailer.addCylinderBetween([-tW * 0.5 - 0.06, tTopY + 0.08, 0.72], [-tW * 0.5 - 0.06, tTopY + 0.08, -10.62], 0.04, 0.04, 6, ALUM_RIB, 0.35, 0.7, 0, true);
    for (let bz = -0.6; bz >= -9.6; bz -= 1.8) {
      trailer.addBox(0, tTopY + 0.30, bz, tW * 0.66, 0.035, 0.07, [0.16, 0.16, 0.18], 0.82, 0.05, 0);
    }
    // Rear DOT Bumper & Glowing Red LED Tail/Brake & Clearance Light Bar!
    trailer.addBox(0, 1.38, -10.70, tW, 0.32, 0.12, ALUM_RIB, 0.38, 0.6, 0);
    trailer.addBox(0, 0.68, -10.68, tW - 0.18, 0.14, 0.10, CHROME, 0.3, 0.75, 0);
    for (let tl = -2; tl <= 2; tl++) {
      const tx = tl === 0 ? 0 : Math.sign(tl) * (0.65 + (Math.abs(tl) - 1) * 0.38);
      trailer.addBox(tx, 1.38, -10.77, 0.22, 0.09, 0.03, TAIL_RED, 0.2, 0.05, 3);
    }
    // Upper rear red clearance marker trio
    for (let um = -1; um <= 1; um++) {
      trailer.addBox(um * 0.22, tTopY - 0.12, -10.71, 0.08, 0.05, 0.03, TAIL_RED, 0.2, 0.05, 3);
    }
    // Front bulkhead aluminum access ladder
    trailer.addCylinderBetween([0.65, 1.55, 0.86], [0.65, 3.65, 0.86], 0.025, 0.025, 6, ALUM, 0.4, 0.65, 0, true);
    trailer.addCylinderBetween([1.05, 1.55, 0.86], [1.05, 3.65, 0.86], 0.025, 0.025, 6, ALUM, 0.4, 0.65, 0, true);

    return {
      cab: cab.upload(gl),
      frontWheel: frontWheel.upload(gl),
      dualAxle: dualAxle.upload(gl),
      trailer: trailer.upload(gl),
    };
  }

  // =========================================================================
  // 3. REALISTIC MULTI-SPECIES BRANCHED TREES (Zero blobs, zero cones!)
  // Returns { woodMesh, broadleafMesh, coniferMesh } built directly in world space
  // for optimal batching (1 draw call for all trunks/boughs, 1 for broadleaf, 1 for conifers!)
  // =========================================================================
  function buildForestMeshes(gl) {
    const wood = new MeshBuilder();
    const broad = new MeshBuilder();
    const conif = new MeshBuilder();
    const rng = FT.Math.createRNG(202705);
    const { getTerrainHeight, fieldSDF, pondDistNorm, roadDistance, WORLD } = FT.Math;

    // Helper: add a 3D crossed botanical leaf cluster card (2 intersecting slightly pitched cards)
    function addFoliageCluster(builder, cx, cy, cz, size, shade, windWeight, colTint) {
      const yaw1 = rng() * Math.PI * 2;
      const yaw2 = yaw1 + Math.PI * 0.48 + (rng() - 0.5) * 0.3;
      const pitch1 = (rng() - 0.5) * 0.52;
      const pitch2 = (rng() - 0.5) * 0.52;

      const angles = [
        [yaw1, pitch1],
        [yaw2, pitch2],
      ];
      for (let a = 0; a < 2; a++) {
        const yw = angles[a][0];
        const pt = angles[a][1];
        const sy = Math.sin(yw), cyw = Math.cos(yw);
        const sp = Math.sin(pt), cp = Math.cos(pt);

        const rx = cyw, ry = 0, rz = -sy;
        const ux = sy * sp, uy = cp, uz = cyw * sp;
        const nx = sy * cp, ny = -sp, nz = cyw * cp;

        const hs = size * 0.5;
        const r = colTint[0] * shade;
        const g = colTint[1] * shade;
        const b = colTint[2] * shade;

        // Store windWeight in rough slot (11), canopy AO height factor in metal slot (12)
        const p0 = [cx - rx * hs - ux * hs, cy - ry * hs - uy * hs, cz - rz * hs - uz * hs];
        const p1 = [cx + rx * hs - ux * hs, cy + ry * hs - uy * hs, cz + rz * hs - uz * hs];
        const p2 = [cx + rx * hs + ux * hs, cy + ry * hs + uy * hs, cz + rz * hs + uz * hs];
        const p3 = [cx - rx * hs + ux * hs, cy - ry * hs + uy * hs, cz - rz * hs + uz * hs];

        const i0 = builder.addVertex(p0[0], p0[1], p0[2], nx, ny + 0.5, nz, 0, 0, r, g, b, windWeight, shade, 0);
        const i1 = builder.addVertex(p1[0], p1[1], p1[2], nx, ny + 0.5, nz, 1, 0, r, g, b, windWeight, shade, 0);
        const i2 = builder.addVertex(p2[0], p2[1], p2[2], nx, ny + 0.5, nz, 1, 1, r, g, b, windWeight, shade, 0);
        const i3 = builder.addVertex(p3[0], p3[1], p3[2], nx, ny + 0.5, nz, 0, 1, r, g, b, windWeight, shade, 0);
        builder.addTri(i0, i1, i2);
        builder.addTri(i0, i2, i3);
      }
    }

    // Species 1: Broad Midwestern Bur Oak (lower fork, massive spreading crown, dense layered foliage!)
    function addOakTree(x, z, scale) {
      const y0 = getTerrainHeight(x, z) - 0.18;
      const barkCol = [0.62, 0.55, 0.48];
      const tint = [0.86 + (rng() - 0.5) * 0.14, 0.94 + (rng() - 0.5) * 0.12, 0.78 + (rng() - 0.5) * 0.10];

      const trunkH = (2.3 + rng() * 0.7) * scale;
      const baseR = 0.48 * scale;
      const topR = 0.28 * scale;
      const leanX = (rng() - 0.5) * 0.45 * scale;
      const leanZ = (rng() - 0.5) * 0.45 * scale;

      const pBase = [x, y0, z];
      const pMid = [x + leanX * 0.45, y0 + trunkH * 0.50, z + leanZ * 0.45];
      const pFork = [x + leanX, y0 + trunkH, z + leanZ];
      wood.addCylinderBetween(pBase, pMid, baseR * 1.32, baseR * 0.88, 8, barkCol, 0.92, 0.0, 1, false);
      wood.addCylinderBetween(pMid, pFork, baseR * 0.88, topR, 7, barkCol, 0.92, 0.0, 1, false);

      // 6–8 wide spreading primary boughs
      const boughCount = 6 + Math.floor(rng() * 3);
      for (let i = 0; i < boughCount; i++) {
        const az = (i / boughCount) * Math.PI * 2 + (rng() - 0.5) * 0.48;
        const elev = 0.34 + rng() * 0.44;
        const bLen = (3.4 + rng() * 1.9) * scale;
        const bx = pFork[0] + Math.cos(az) * Math.cos(elev) * bLen;
        const by = pFork[1] + Math.sin(elev) * bLen;
        const bz = pFork[2] + Math.sin(az) * Math.cos(elev) * bLen;
        wood.addCylinderBetween(pFork, [bx, by, bz], topR * 0.74, topR * 0.28, 6, barkCol, 0.92, 0.0, 1, false);

        // Dark interior crown core fill along mid-bough so tree never looks hollow or stick-like!
        addFoliageCluster(broad, (pFork[0] + bx) * 0.5, (pFork[1] + by) * 0.5 + 0.5 * scale, (pFork[2] + bz) * 0.5, 3.2 * scale, 0.42, 0.35, tint);

        // 3 Secondary sub-limbs per bough with rich overlapping outer foliage billows
        for (let j = 0; j < 3; j++) {
          const saz = az + (j - 1) * 0.68 + (rng() - 0.5) * 0.32;
          const selev = 0.08 + rng() * 0.58;
          const sLen = (1.6 + rng() * 1.4) * scale;
          const sx = bx + Math.cos(saz) * Math.cos(selev) * sLen;
          const sy = by + Math.sin(selev) * sLen;
          const sz = bz + Math.sin(saz) * Math.cos(selev) * sLen;
          wood.addCylinderBetween([bx, by, bz], [sx, sy, sz], topR * 0.28, topR * 0.09, 5, barkCol, 0.92, 0.0, 1, false);

          for (let k = 0; k < 5; k++) {
            const ox = (rng() - 0.5) * 2.5 * scale;
            const oy = (rng() - 0.35) * 1.8 * scale;
            const oz = (rng() - 0.5) * 2.5 * scale;
            const hNorm = Math.min(1, Math.max(0.18, (sy + oy - y0) / (8.2 * scale)));
            const shade = 0.44 + hNorm * 0.56;
            addFoliageCluster(broad, sx + ox, sy + oy, sz + oz, (2.8 + rng() * 1.3) * scale, shade, 0.45 + hNorm * 0.55, tint);
          }
        }
      }
      // Broad dome crown apex billows
      for (let t = 0; t < 12; t++) {
        const ang = rng() * Math.PI * 2;
        const rad = rng() * 3.1 * scale;
        addFoliageCluster(
          broad,
          pFork[0] + Math.cos(ang) * rad,
          pFork[1] + (2.6 + rng() * 2.4) * scale,
          pFork[2] + Math.sin(ang) * rad,
          (3.1 + rng() * 1.2) * scale,
          0.78 + rng() * 0.26,
          0.95,
          tint
        );
      }
    }

    // Species 2: Full Midwestern Windbreak Cottonwood (broad towering crown starting lower down!)
    function addCottonwoodTree(x, z, scale) {
      const y0 = getTerrainHeight(x, z) - 0.18;
      const barkCol = [0.70, 0.65, 0.58];
      const tint = [0.92 + (rng() - 0.5) * 0.14, 1.00 + (rng() - 0.5) * 0.10, 0.72 + (rng() - 0.5) * 0.10];

      const totalH = (11.2 + rng() * 2.8) * scale;
      const baseR = 0.40 * scale;
      const p0 = [x, y0, z];
      const p1 = [x + (rng() - 0.5) * 0.35, y0 + totalH * 0.45, z + (rng() - 0.5) * 0.35];
      const p2 = [x + (rng() - 0.5) * 0.55, y0 + totalH * 0.84, z + (rng() - 0.5) * 0.55];
      wood.addCylinderBetween(p0, p1, baseR * 1.24, baseR * 0.68, 7, barkCol, 0.92, 0.0, 1, false);
      wood.addCylinderBetween(p1, p2, baseR * 0.68, baseR * 0.18, 6, barkCol, 0.92, 0.0, 1, false);

      // Ascending branches starting at 22% height all the way to crown peak
      const tiers = 13;
      for (let i = 0; i < tiers; i++) {
        const f = 0.22 + (i / tiers) * 0.74;
        const bx0 = p0[0] + (p2[0] - p0[0]) * f;
        const by0 = y0 + totalH * f;
        const bz0 = p0[2] + (p2[2] - p0[2]) * f;
        const az = i * 2.399 + rng() * 0.45;
        const bLen = (1.9 + Math.sin(f * Math.PI) * 2.9) * scale;
        const bx1 = bx0 + Math.cos(az) * bLen;
        const by1 = by0 + bLen * (0.42 + rng() * 0.28);
        const bz1 = bz0 + Math.sin(az) * bLen;
        wood.addCylinderBetween([bx0, by0, bz0], [bx1, by1, bz1], baseR * 0.38 * (1 - f * 0.5), baseR * 0.08, 5, barkCol, 0.92, 0.0, 1, false);

        for (let k = 0; k < 4; k++) {
          const cf = 0.32 + k * 0.26;
          const cx = bx0 + (bx1 - bx0) * cf + (rng() - 0.5) * 1.6 * scale;
          const cy = by0 + (by1 - by0) * cf + (rng() - 0.4) * 1.2 * scale;
          const cz = bz0 + (bz1 - bz0) * cf + (rng() - 0.5) * 1.6 * scale;
          const shade = 0.45 + f * 0.54;
          addFoliageCluster(broad, cx, cy, cz, (2.8 + rng() * 1.2) * scale, shade, 0.35 + f * 0.65, tint);
        }
      }
      // Lush crown top
      for (let t = 0; t < 5; t++) {
        addFoliageCluster(broad, p2[0] + (rng() - 0.5) * 2.4 * scale, y0 + totalH * (0.88 + rng() * 0.14), p2[2] + (rng() - 0.5) * 2.4 * scale, 2.9 * scale, 0.96, 0.95, tint);
      }
    }

    // Species 3: Authentic Tiered Windbreak Norway Spruce (full continuous feathery conical taper, zero bare top-pole pompoms!)
    function addSpruceTree(x, z, scale) {
      const y0 = getTerrainHeight(x, z) - 0.18;
      const barkCol = [0.44, 0.31, 0.22];
      const tint = [0.74 + (rng() - 0.5) * 0.12, 0.88 + (rng() - 0.5) * 0.10, 0.80 + (rng() - 0.5) * 0.10];
      const totalH = (10.4 + rng() * 2.6) * scale;
      const baseR = 0.32 * scale;

      wood.addCylinderBetween([x, y0, z], [x, y0 + totalH * 0.92, z], baseR * 1.18, baseR * 0.05, 7, barkCol, 0.92, 0.0, 1, false);

      // 12 natural irregular whorls tapering smoothly all the way to a dense feathery leader tip!
      const whorls = 12;
      for (let w = 0; w < whorls; w++) {
        const f = 0.11 + (w / (whorls - 1)) * 0.85;
        const wy = y0 + totalH * f + (rng() - 0.5) * 0.18 * scale;
        const radius = (4.1 * Math.pow(1.0 - f * 0.90, 1.05) + 0.55) * scale;
        const branches = Math.max(4, Math.round(7 - f * 3));
        for (let b = 0; b < branches; b++) {
          const az = (b / branches) * Math.PI * 2 + w * 1.18 + (rng() - 0.5) * 0.38;
          const bScale = 0.80 + rng() * 0.38;
          const rB = radius * bScale;
          const bx = x + Math.cos(az) * rB * 0.82;
          const bz = z + Math.sin(az) * rB * 0.82;
          const by = wy - rB * 0.24 + (rng() - 0.5) * 0.18 * scale;
          wood.addCylinderBetween([x, wy + 0.15, z], [bx, by, bz], baseR * 0.22 * (1 - f * 0.5), 0.03 * scale, 4, barkCol, 0.92, 0.0, 1, false);

          const shade = 0.42 + f * 0.56;
          // Ensure upper whorls stay lush and continuous (minimum cluster size 1.35m)
          const cSize = Math.max(1.35 * scale, rB * 0.78);
          addFoliageCluster(conif, x + Math.cos(az) * rB * 0.52, by + 0.18, z + Math.sin(az) * rB * 0.52, cSize, shade * 0.92, 0.25 + f * 0.65, tint);
          if (w < 8) {
            addFoliageCluster(conif, x + Math.cos(az) * rB * 0.84, by - 0.06, z + Math.sin(az) * rB * 0.84, Math.max(1.15 * scale, rB * 0.62), shade * 1.06, 0.35 + f * 0.65, tint);
          }
        }
      }
      addFoliageCluster(conif, x, y0 + totalH * 0.96, z, 1.55 * scale, 1.04, 0.95, tint);
    }

    // --- Place Natural Windbreaks, Hedgerows, Pond-Side Oaks & Farmstead Shelterbelt ---
    const treeList = [];

    function tryPlaceTree(x, z, species, scale) {
      // Keep well clear of crop field, road, pond water, and grain bins/barn
      if (fieldSDF(x, z) < 5.2) return;
      if (roadDistance(x, z) < 7.2) return;
      if (pondDistNorm(x, z) < 1.18) return;
      if (Math.hypot(x - WORLD.YARD_X, z - WORLD.YARD_Z) < 22) return;
      // Avoid overlapping existing trees too closely
      for (let i = 0; i < treeList.length; i++) {
        if (Math.hypot(treeList[i].x - x, treeList[i].z - z) < 6.2) return;
      }
      treeList.push({ x, z, species, scale });
      if (species === 0) addOakTree(x, z, scale);
      else if (species === 1) addCottonwoodTree(x, z, scale);
      else addSpruceTree(x, z, scale);
    }

    // 1. North Windbreak Shelterbelt (classic Midwestern mix of cottonwoods, oaks & spruces along z ~ -82..-96)
    for (let x = -125; x <= 115; x += 9.5) {
      if (Math.abs(x - WORLD.ROAD_X) < 10) continue;
      const jitterX = (rng() - 0.5) * 4.5;
      const jitterZ = -81 - rng() * 16;
      const r = rng();
      const sp = r < 0.42 ? 1 : r < 0.72 ? 0 : 2;
      tryPlaceTree(x + jitterX, jitterZ, sp, 0.88 + rng() * 0.44);
    }

    // 2. East Pond-Side Grove & Eastern Hedgerow (framing the farm pond beautifully!)
    const pondGroveSpots = [
      [114, 4, 0, 1.25], [122, 18, 1, 1.18], [116, 40, 0, 1.15],
      [100, 48, 0, 1.05], [82, 48, 1, 0.96], [104, -5, 1, 1.22],
      [88, -12, 0, 1.10], [78, -28, 2, 1.05], [85, -45, 0, 1.18],
      [82, -62, 1, 1.12], [118, -24, 2, 1.15], [128, 32, 2, 1.08],
      [75, 58, 0, 1.02], [94, 62, 1, 1.08], [112, 58, 2, 1.00],
    ];
    for (let i = 0; i < pondGroveSpots.length; i++) {
      const s = pondGroveSpots[i];
      tryPlaceTree(s[0], s[1], s[2], s[3]);
    }

    // 3. Farmstead Shelterbelt (behind grain bins & red barn on west edge)
    for (let z = -88; z <= 55; z += 11) {
      const x = -132 - rng() * 14;
      const sp = rng() < 0.48 ? 2 : rng() < 0.8 ? 0 : 1;
      tryPlaceTree(x, z + (rng() - 0.5) * 4, sp, 0.92 + rng() * 0.38);
    }

    // 4. Scattered Country-Roadside Oaks set back south of the gravel road right-of-way (keeps roadside convoy corridor clear!)
    for (let x = -110; x <= 115; x += 22) {
      const sp = rng() < 0.65 ? 0 : 1;
      tryPlaceTree(x + (rng() - 0.5) * 8, 116 + rng() * 14, sp, 0.92 + rng() * 0.42);
    }

    return {
      wood: wood.upload(gl),
      broadleaf: broad.upload(gl),
      conifer: conif.upload(gl),
      positions: treeList,
    };
  }

  // =========================================================================
  // 4. FARMSTEAD BUILDINGS, GRAIN BINS, FENCES, UTILITY POLES, CATTAILS & ROCKS
  // =========================================================================
  function buildWorldProps(gl) {
    const m = new MeshBuilder();
    const { getTerrainHeight, pondDistNorm, WORLD } = FT.Math;
    const rng = FT.Math.createRNG(6042);

    const GALV = [0.76, 0.81, 0.86];       // Cool authentic galvanized zinc-steel sheen
    const GALV_DARK = [0.48, 0.52, 0.57];
    const CONCRETE = [0.68, 0.66, 0.62];
    const BARN_RED = [0.46, 0.12, 0.10];
    const TRIM_WHITE = [0.90, 0.88, 0.83];
    const WOOD_POST = [0.34, 0.26, 0.19];
    const WIRE_DARK = [0.14, 0.14, 0.15];

    // --- A. 3 Corrugated Galvanized Steel Grain Bins at Farmstead Yard ---
    function addGrainBin(x, z, radius, wallH) {
      const y0 = getTerrainHeight(x, z) - 0.25;
      // Concrete foundation ring
      m.addCylinderBetween([x, y0, z], [x, y0 + 0.55, z], radius + 0.32, radius + 0.32, 24, CONCRETE, 0.88, 0.02, 0, true);
      // Corrugated galvanized wall (extra = 2 uses corrugated texture!)
      m.addCylinderBetween([x, y0 + 0.55, z], [x, y0 + 0.55 + wallH, z], radius, radius, 28, GALV, 0.32, 0.78, 2, false);
      // Conical ribbed roof
      const roofH = radius * 0.56;
      const topY = y0 + 0.55 + wallH;
      m.addCylinderBetween([x, topY, z], [x, topY + roofH, z], radius + 0.24, 0.55, 24, GALV, 0.28, 0.82, 2, true);
      // Top cap vent
      m.addCylinderBetween([x, topY + roofH, z], [x, topY + roofH + 0.45, z], 0.55, 0.55, 12, GALV_DARK, 0.35, 0.75, 0, true);
      m.addCylinderBetween([x, topY + roofH + 0.45, z], [x, topY + roofH + 0.72, z], 0.68, 0.10, 12, GALV, 0.3, 0.8, 0, true);
      // Side ladder cage facing east (+X)
      const lx = x + radius + 0.28;
      m.addCylinderBetween([lx, y0 + 0.6, z - 0.22], [lx, topY + 0.3, z - 0.22], 0.04, 0.04, 6, GALV_DARK, 0.45, 0.7, 0, true);
      m.addCylinderBetween([lx, y0 + 0.6, z + 0.22], [lx, topY + 0.3, z + 0.22], 0.04, 0.04, 6, GALV_DARK, 0.45, 0.7, 0, true);
      // Unload auger stub at base
      m.addCylinderBetween([x + radius * 0.8, y0 + 0.9, z], [x + radius + 1.4, y0 + 1.5, z], 0.16, 0.16, 8, GALV_DARK, 0.4, 0.7, 0, true);
    }

    const yx = WORLD.YARD_X;
    const yz = WORLD.YARD_Z;
    addGrainBin(yx - 4, yz - 16, 5.2, 8.6);
    addGrainBin(yx - 4, yz - 2.5, 5.2, 8.6);
    addGrainBin(yx - 4, yz + 9.0, 3.8, 6.8);

    // Inclined portable grain auger reaching cleanly UP TO THE CENTER ROOF PEAK HATCH of the middle bin!
    const binCenterX = yx - 4;
    const binCenterZ = yz - 2.5;
    const binGroundY = getTerrainHeight(binCenterX, binCenterZ);
    const binPeakY = binGroundY + 0.55 + 8.6 + 5.2 * 0.56 + 0.55;
    const intakeX = yx + 12.6;
    const intakeY = getTerrainHeight(intakeX, binCenterZ);
    // Main long galvanized auger tube from ground intake hopper straight up to roof peak cap!
    m.addCylinderBetween([intakeX, intakeY + 0.42, binCenterZ], [binCenterX + 0.15, binPeakY, binCenterZ], 0.17, 0.16, 10, GALV, 0.38, 0.65, 0, true);
    // Downspout elbow dropping cleanly into roof peak vent cap
    m.addCylinderBetween([binCenterX + 0.15, binPeakY, binCenterZ], [binCenterX + 0.05, binPeakY - 0.52, binCenterZ], 0.15, 0.14, 8, GALV_DARK, 0.45, 0.6, 0, true);
    // Ground galvanized swing-away intake hopper
    m.addBox(intakeX + 0.45, intakeY + 0.28, binCenterZ, 1.55, 0.42, 1.15, GALV_DARK, 0.48, 0.55, 0);
    // Wheeled red steel A-frame undercarriage + 2 actual tires supporting the auger!
    const axX = yx + 6.2;
    const axY = getTerrainHeight(axX, binCenterZ);
    m.addCylinderBetween([axX, axY + 0.42, binCenterZ - 1.35], [axX, axY + 0.42, binCenterZ + 1.35], 0.06, 0.06, 6, [0.55, 0.12, 0.10], 0.45, 0.2, 0, true);
    m.addCylinderBetween([axX, axY + 0.42, binCenterZ - 1.2], [axX - 1.1, axY + 6.6, binCenterZ], 0.065, 0.065, 6, [0.55, 0.12, 0.10], 0.45, 0.2, 0, true);
    m.addCylinderBetween([axX, axY + 0.42, binCenterZ + 1.2], [axX - 1.1, axY + 6.6, binCenterZ], 0.065, 0.065, 6, [0.55, 0.12, 0.10], 0.45, 0.2, 0, true);
    m.addCylinderBetween([axX, axY + 0.42, binCenterZ - 1.48], [axX, axY + 0.42, binCenterZ - 1.26], 0.42, 0.42, 12, [0.10, 0.10, 0.11], 0.88, 0.02, 0, true);
    m.addCylinderBetween([axX, axY + 0.42, binCenterZ + 1.26], [axX, axY + 0.42, binCenterZ + 1.48], 0.42, 0.42, 12, [0.10, 0.10, 0.11], 0.88, 0.02, 0, true);
    // Cylindrical aeration dryer fan housing at the base of each grain bin!
    const binSpots = [[yx - 4, yz - 16, 5.2], [yx - 4, yz - 2.5, 5.2], [yx - 4, yz + 9.0, 3.8]];
    for (let bi = 0; bi < binSpots.length; bi++) {
      const [bxB, bzB, brB] = binSpots[bi];
      const byB = getTerrainHeight(bxB + brB + 0.6, bzB + 1.4);
      m.addCylinderBetween([bxB + brB - 0.1, byB + 0.55, bzB + 1.5], [bxB + brB + 1.35, byB + 0.55, bzB + 1.5], 0.42, 0.42, 12, [0.22, 0.36, 0.52], 0.42, 0.25, 0, true);
    }

    // --- B. Weathered Red Timber Machine Shed / Barn (with vertical barn planks & white crossbuck doors!) ---
    const bx = yx - 6;
    const bz = yz + 27;
    const by0 = getTerrainHeight(bx, bz) - 0.2;
    const bw = 11.5, bl = 17.5, bh = 5.4;
    // Concrete base & weathered red vertical-plank timber walls (extra = 5!)
    m.addBox(bx, by0 + 0.35, bz, bw + 0.4, 0.7, bl + 0.4, CONCRETE, 0.88, 0.02, 0);
    m.addBox(bx, by0 + 0.7 + bh * 0.5, bz, bw, bh, bl, BARN_RED, 0.84, 0.04, 5);
    // White corner trim boards & fascia eaves
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        m.addBox(bx + sx * (bw * 0.5 + 0.04), by0 + 0.7 + bh * 0.5, bz + sz * (bl * 0.5 + 0.04), 0.32, bh, 0.32, TRIM_WHITE, 0.65, 0.05, 0);
      }
    }
    // Large white-trimmed double sliding barn doors with classic white X-crossbuck braces facing east!
    const doorX = bx + bw * 0.5 + 0.08;
    const doorMidY = by0 + 0.7 + 2.35;
    m.addBox(doorX, doorMidY, bz, 0.16, 4.6, 6.2, [0.36, 0.09, 0.08], 0.82, 0.04, 5);
    m.addBox(doorX + 0.09, by0 + 0.7 + 4.74, bz, 0.14, 0.20, 10.6, [0.22, 0.23, 0.24], 0.48, 0.65, 0);
    // Outer frame + center divider + X-bracing on left & right door panels
    m.addBox(doorX + 0.08, doorMidY, bz, 0.08, 4.55, 0.18, TRIM_WHITE, 0.65, 0.05, 0);
    m.addBox(doorX + 0.08, doorMidY, bz - 3.05, 0.08, 4.55, 0.16, TRIM_WHITE, 0.65, 0.05, 0);
    m.addBox(doorX + 0.08, doorMidY, bz + 3.05, 0.08, 4.55, 0.16, TRIM_WHITE, 0.65, 0.05, 0);
    m.addBox(doorX + 0.08, by0 + 0.7 + 4.55, bz, 0.08, 0.18, 6.2, TRIM_WHITE, 0.65, 0.05, 0);
    m.addBox(doorX + 0.08, by0 + 0.7 + 0.18, bz, 0.08, 0.18, 6.2, TRIM_WHITE, 0.65, 0.05, 0);
    for (let panel = -1; panel <= 1; panel += 2) {
      const pz = bz + panel * 1.52;
      m.addBox(doorX + 0.09, doorMidY, pz, 0.06, 0.14, 3.8, TRIM_WHITE, 0.65, 0.05, 0,  0.96, 0, 0);
      m.addBox(doorX + 0.09, doorMidY, pz, 0.06, 0.14, 3.8, TRIM_WHITE, 0.65, 0.05, 0, -0.96, 0, 0);
    }
    // Weathered Silvery-Gray Corrugated Tin Gable Roof (authentic matte-zinc sheen, zero cartoon blue!)
    const roofBaseY = by0 + 0.7 + bh;
    const roofAngle = 0.44;
    const slopeW = (bw * 0.5 + 1.0) / Math.cos(roofAngle);
    const roofRise = Math.sin(roofAngle) * slopeW * 0.5;
    const ROOF_TIN = [0.54, 0.55, 0.55];
    m.addBox(bx - Math.cos(roofAngle) * slopeW * 0.5, roofBaseY + roofRise, bz, slopeW, 0.18, bl + 1.6, ROOF_TIN, 0.72, 0.18, 2, 0, 0, roofAngle);
    m.addBox(bx + Math.cos(roofAngle) * slopeW * 0.5, roofBaseY + roofRise, bz, slopeW, 0.18, bl + 1.6, ROOF_TIN, 0.72, 0.18, 2, 0, 0, -roofAngle);
    const ridgeY = roofBaseY + Math.sin(roofAngle) * slopeW;
    m.addBox(bx, ridgeY + 0.06, bz, 0.42, 0.16, bl + 1.65, [0.64, 0.65, 0.66], 0.64, 0.25, 0);
    // Classic Midwestern Barn Roof Cupola / Ridge Ventilator!
    m.addBox(bx, ridgeY + 0.65, bz, 1.55, 1.15, 1.55, TRIM_WHITE, 0.65, 0.05, 0);
    m.addBox(bx, ridgeY + 0.72, bz, 1.62, 0.52, 1.02, [0.22, 0.22, 0.23], 0.72, 0.1, 0);
    m.addCylinderBetween([bx, ridgeY + 1.22, bz], [bx, ridgeY + 1.92, bz], 1.28, 0.06, 4, ROOF_TIN, 0.62, 0.25, 0, true);
    // Two white-framed barn side windows on the east face flanking the sliding doors
    for (let side = -1; side <= 1; side += 2) {
      const wz = bz + side * 5.8;
      m.addBox(doorX, by0 + 0.7 + 3.0, wz, 0.10, 1.25, 1.15, TRIM_WHITE, 0.65, 0.05, 0);
      m.addBox(doorX + 0.05, by0 + 0.7 + 3.0, wz, 0.06, 0.96, 0.88, [0.10, 0.12, 0.14], 0.18, 0.15, 0);
      m.addBox(doorX + 0.08, by0 + 0.7 + 3.0, wz, 0.04, 0.96, 0.07, TRIM_WHITE, 0.65, 0.05, 0);
      m.addBox(doorX + 0.08, by0 + 0.7 + 3.0, wz, 0.04, 0.07, 0.88, TRIM_WHITE, 0.65, 0.05, 0);
    }
    // Gable end triangles (north & south) with white hay-loft trim window!
    for (let side = -1; side <= 1; side += 2) {
      const gz = bz + side * bl * 0.5;
      const g0 = m.addVertex(bx - bw * 0.5, roofBaseY, gz, 0, 0, side, 0, 0, BARN_RED[0], BARN_RED[1], BARN_RED[2], 0.84, 0.04, 5);
      const g1 = m.addVertex(bx + bw * 0.5, roofBaseY, gz, 0, 0, side, 3, 0, BARN_RED[0], BARN_RED[1], BARN_RED[2], 0.84, 0.04, 5);
      const g2 = m.addVertex(bx, ridgeY, gz, 0, 0, side, 1.5, 1.5, BARN_RED[0], BARN_RED[1], BARN_RED[2], 0.84, 0.04, 5);
      if (side > 0) m.addTri(g0, g1, g2); else m.addTri(g1, g0, g2);
      // White-framed gable hay-loft shutter
      m.addBox(bx, roofBaseY + 1.1, gz + side * 0.08, 1.45, 1.45, 0.14, TRIM_WHITE, 0.65, 0.05, 0);
      m.addBox(bx, roofBaseY + 1.1, gz + side * 0.12, 1.15, 1.15, 0.12, [0.22, 0.07, 0.06], 0.82, 0.04, 5);
    }

    // --- C. Cedar-Post Split-Rail / Wire Fence along South Road & West Lane ---
    function addFenceLine(x0, z0, x1, z1, spacing) {
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(2, Math.round(dist / spacing));
      let prev = null;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const fx = x0 + (x1 - x0) * f;
        const fz = z0 + (z1 - z0) * f;
        const fy = getTerrainHeight(fx, fz);
        const topH = 1.28 + (rng() - 0.5) * 0.08;
        m.addCylinderBetween([fx, fy - 0.15, fz], [fx, fy + topH, fz], 0.085, 0.072, 6, WOOD_POST, 0.92, 0.0, 1, true);
        if (prev) {
          // Two weathered horizontal rails
          m.addCylinderBetween([prev[0], prev[1] + 0.98, prev[2]], [fx, fy + 0.98, fz], 0.032, 0.032, 5, WOOD_POST, 0.92, 0.0, 1, false);
          m.addCylinderBetween([prev[0], prev[1] + 0.52, prev[2]], [fx, fy + 0.52, fz], 0.028, 0.028, 5, WOOD_POST, 0.92, 0.0, 1, false);
        }
        prev = [fx, fy, fz];
      }
    }
    // South road north verge fence (leaves wide open field gate at x in [-72..-54])
    addFenceLine(-48, 72.5, 68, 72.5, 4.8);
    // West lane fence bordering west edge of crop field
    addFenceLine(-81.5, -72, -81.5, 62, 5.2);

    // --- D. Wooden Utility Poles & Sagging Catenary Power Lines along South Country Road ---
    const poleXs = [-130, -82, -34, 14, 62, 110, 158];
    const poleTops = [];
    for (let i = 0; i < poleXs.length; i++) {
      const px = poleXs[i];
      const pz = WORLD.ROAD_Z + Math.sin(px * 0.012) * 3.0 + 5.8;
      const py = getTerrainHeight(px, pz);
      const ph = 9.4;
      m.addCylinderBetween([px, py - 0.3, pz], [px, py + ph, pz], 0.16, 0.11, 7, [0.36, 0.28, 0.21], 0.9, 0.0, 1, true);
      // Crossarm near top
      m.addBox(px, py + ph - 0.55, pz, 0.14, 0.14, 2.2, [0.38, 0.30, 0.23], 0.9, 0.0, 1);
      // Grounding grass/weed collar around each utility pole base
      for (let g = 0; g < 7; g++) {
        const ga = (g / 7) * Math.PI * 2 + rng() * 0.5;
        const gx = px + Math.cos(ga) * (0.28 + rng() * 0.35);
        const gz = pz + Math.sin(ga) * (0.28 + rng() * 0.35);
        const gh = 0.38 + rng() * 0.34;
        const gCol = rng() < 0.6 ? [0.24, 0.33, 0.14] : [0.44, 0.41, 0.20];
        m.addCylinderBetween([gx, py - 0.05, gz], [gx + Math.cos(ga) * 0.18, py + gh, gz + Math.sin(ga) * 0.18], 0.028, 0.008, 4, gCol, 0.9, 0, 0, false);
      }
      poleTops.push([px, py + ph - 0.45, pz]);
    }
    // South Roadside Rural Pasture Fence + Natural Lush Grass Clumps clustered along fence line & ditch verge
    addFenceLine(-115, 96.5, 115, 96.5, 6.2);
    for (let tx = -112; tx <= 112; tx += 6.2) {
      const tz = 96.5 + (rng() - 0.5) * 1.4;
      const ty = getTerrainHeight(tx, tz);
      const blades = 9 + Math.floor(rng() * 5);
      for (let b = 0; b < blades; b++) {
        const ang = (b / blades) * Math.PI * 2 + rng() * 0.4;
        const rad = 0.12 + rng() * 0.42;
        const bx = tx + Math.cos(ang) * rad;
        const bz = tz + Math.sin(ang) * rad;
        const bh = 0.28 + rng() * 0.34;
        const tCol = rng() < 0.52 ? [0.27, 0.36, 0.15] : [0.46, 0.42, 0.21];
        m.addCylinderBetween([bx, ty - 0.06, bz], [bx + Math.cos(ang) * 0.22, ty + bh, bz + Math.sin(ang) * 0.22], 0.036, 0.010, 4, tCol, 0.9, 0, 0, false);
      }
    }
    // Sagging catenary power wires between consecutive poles (slimmer radius for cleaner diagonal antialiasing!)
    for (let i = 0; i < poleTops.length - 1; i++) {
      const a = poleTops[i];
      const b = poleTops[i + 1];
      for (let wOff = -0.85; wOff <= 0.85; wOff += 0.85) {
        const segs = 10;
        let pPrev = [a[0], a[1], a[2] + wOff];
        for (let s = 1; s <= segs; s++) {
          const t = s / segs;
          const sag = Math.sin(t * Math.PI) * 1.45;
          const pCur = [
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t - sag,
            a[2] + (b[2] - a[2]) * t + wOff,
          ];
          m.addCylinderBetween(pPrev, pCur, 0.021, 0.021, 4, WIRE_DARK, 0.6, 0.2, 0, false);
          pPrev = pCur;
        }
      }
    }

    // --- E. Lush Farm Pond Shoreline Cattails, Arched Sedges & Smooth Rounded Glacial Boulders ---
    const REED_GREEN = [0.20, 0.34, 0.13];
    const REED_GOLD = [0.42, 0.44, 0.20];
    const CATTAIL_BROWN = [0.26, 0.14, 0.08];
    const ROCK_COL = [0.42, 0.40, 0.36];
    for (let i = 0; i < 115; i++) {
      const ang = (i / 115) * Math.PI * 2 + (rng() - 0.5) * 0.12;
      if (Math.sin(ang * 3.0 + 0.5) < -0.45) continue;
      const distFactor = 0.88 + rng() * 0.22;
      const wobble = 1.0 + 0.16 * Math.sin(ang * 2.0 + 0.6) + 0.09 * Math.cos(ang * 3.0 - 0.9) + 0.05 * Math.sin(ang * 5.0 + 1.4);
      const rx = WORLD.POND_X + Math.cos(ang) * WORLD.POND_RX * wobble * distFactor;
      const rz = WORLD.POND_Z + Math.sin(ang) * WORLD.POND_RZ * wobble * distFactor;
      const ry = Math.min(getTerrainHeight(rx, rz), WORLD.WATER_LEVEL + 0.12);

      const stems = 6 + Math.floor(rng() * 5);
      for (let s = 0; s < stems; s++) {
        const sx = rx + (rng() - 0.5) * 1.45;
        const sz = rz + (rng() - 0.5) * 1.45;
        const sh = 0.85 + rng() * 0.85;
        const lx = (rng() - 0.5) * 0.52;
        const lz = (rng() - 0.5) * 0.52;
        const rCol = rng() < 0.72 ? REED_GREEN : REED_GOLD;
        m.addCylinderBetween([sx, ry - 0.28, sz], [sx + lx * 0.5, ry + sh * 0.55, sz + lz * 0.5], 0.024, 0.015, 4, rCol, 0.85, 0.0, 0, false);
        m.addCylinderBetween([sx + lx * 0.5, ry + sh * 0.55, sz + lz * 0.5], [sx + lx, ry + sh, sz + lz], 0.015, 0.005, 4, rCol, 0.85, 0.0, 0, false);
        if (s < 2 && sh > 1.1) {
          m.addCylinderBetween(
            [sx + lx * 0.72, ry + sh * 0.72, sz + lz * 0.72],
            [sx + lx * 0.90, ry + sh * 0.90, sz + lz * 0.90],
            0.036, 0.034, 6, CATTAIL_BROWN, 0.92, 0.0, 0, true
          );
        }
      }
    }

    // Smooth rounded glacial field boulders (organic multi-tier rounded stones, NOT grey cubes!)
    function addRoundedBoulder(cx, cy, cz, rx, ry, rz, col) {
      const stacks = 5, slices = 8;
      const rings = [];
      for (let st = 0; st <= stacks; st++) {
        const phi = (st / stacks) * Math.PI;
        const y = Math.cos(phi) * ry;
        const sr = Math.sin(phi);
        const ring = [];
        for (let sl = 0; sl <= slices; sl++) {
          const theta = (sl / slices) * Math.PI * 2;
          const bump = 0.86 + 0.28 * FT.Math.hash2(Math.round(cx * 3 + sl * 7), Math.round(cz * 3 + st * 11));
          const px = cx + Math.cos(theta) * sr * rx * bump;
          const py = cy + y * bump;
          const pz = cz + Math.sin(theta) * sr * rz * bump;
          const nx = Math.cos(theta) * sr, ny = Math.cos(phi), nz = Math.sin(theta) * sr;
          ring.push(m.addVertex(px, py, pz, nx, ny, nz, sl / slices, st / stacks, col[0], col[1], col[2], 0.92, 0.02, 0));
        }
        rings.push(ring);
      }
      // Correct outward-facing CCW triangle winding so boulders are 100% solid & smoothly shaded (never inverted hollow shells!)
      for (let st = 0; st < stacks; st++) {
        for (let sl = 0; sl < slices; sl++) {
          m.addTri(rings[st][sl], rings[st + 1][sl + 1], rings[st + 1][sl]);
          m.addTri(rings[st][sl], rings[st][sl + 1], rings[st + 1][sl + 1]);
        }
      }
    }
    for (let r = 0; r < 14; r++) {
      const ang = rng() * Math.PI * 2;
      const wobble = 1.0 + 0.16 * Math.sin(ang * 2.0 + 0.6) + 0.09 * Math.cos(ang * 3.0 - 0.9);
      const bxR = WORLD.POND_X + Math.cos(ang) * WORLD.POND_RX * wobble * (1.03 + rng() * 0.12);
      const bzR = WORLD.POND_Z + Math.sin(ang) * WORLD.POND_RZ * wobble * (1.03 + rng() * 0.12);
      const byR = getTerrainHeight(bxR, bzR);
      const rad = 0.36 + rng() * 0.48;
      const shade = 0.72 + rng() * 0.34;
      addRoundedBoulder(bxR, byR + rad * 0.12, bzR, rad * 1.25, rad * 0.65, rad * 1.05, [ROCK_COL[0] * shade, ROCK_COL[1] * shade, ROCK_COL[2] * shade]);
    }

    return m.upload(gl);
  }

  // =========================================================================
  // 5. SEAMLESS TERRAIN MESH (High-res inner farm + extended horizon rolling hills)
  // Vertex format: pos(3), normal(3), pondRoadField(3: fieldSDF, roadDist, pondDist)
  // =========================================================================
  function buildTerrainMesh(gl) {
    const { getTerrainHeight, getTerrainNormal, fieldSDF, roadDistance, pondDistNorm } = FT.Math;
    // Non-linear radial/grid spacing: ultra-crisp 1.5m quads across playable farm [-150..150],
    // stretching smoothly out to [-1100..1100] so the rolling horizon hills meet the sky seamlessly!
    const N = 180;
    const coords = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * 2 - 1; // [-1, 1]
      const sign = t < 0 ? -1 : 1;
      const a = Math.abs(t);
      // Inner 72% of vertices stay tightly packed inside [-155, 155], outer 28% expand to 1100m
      if (a <= 0.72) {
        coords[i] = sign * (a / 0.72) * 155.0;
      } else {
        const u = (a - 0.72) / 0.28;
        coords[i] = sign * (155.0 + u * u * 945.0);
      }
    }

    const verts = new Float32Array((N + 1) * (N + 1) * 9);
    const nrm = [0, 1, 0];
    let ptr = 0;
    for (let iz = 0; iz <= N; iz++) {
      const z = coords[iz];
      for (let ix = 0; ix <= N; ix++) {
        const x = coords[ix];
        const y = getTerrainHeight(x, z);
        getTerrainNormal(x, z, nrm);
        verts[ptr++] = x;
        verts[ptr++] = y;
        verts[ptr++] = z;
        verts[ptr++] = nrm[0];
        verts[ptr++] = nrm[1];
        verts[ptr++] = nrm[2];
        verts[ptr++] = fieldSDF(x, z);
        verts[ptr++] = roadDistance(x, z);
        verts[ptr++] = pondDistNorm(x, z);
      }
    }

    const indices = new Uint32Array(N * N * 6);
    let ip = 0;
    const row = N + 1;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices[ip++] = a;
        indices[ip++] = c;
        indices[ip++] = b;
        indices[ip++] = b;
        indices[ip++] = c;
        indices[ip++] = d;
      }
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const stride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.bindVertexArray(null);

    return { vao, count: indices.length, indexType: gl.UNSIGNED_INT };
  }

  // =========================================================================
  // 6. FARM POND WATER MESH (High-res mesh spanning the pond basin with depth encoded!)
  // Vertex format: pos(3), depth(1), shoreDist(1)
  // =========================================================================
  function buildWaterMesh(gl) {
    const { WORLD, getTerrainHeight } = FT.Math;
    const N = 48;
    const rx = WORLD.POND_RX * 1.42;
    const rz = WORLD.POND_RZ * 1.42;
    const verts = new Float32Array((N + 1) * (N + 1) * 5);
    let ptr = 0;
    for (let iz = 0; iz <= N; iz++) {
      const fz = (iz / N) * 2 - 1;
      const z = WORLD.POND_Z + fz * rz;
      for (let ix = 0; ix <= N; ix++) {
        const fx = (ix / N) * 2 - 1;
        const x = WORLD.POND_X + fx * rx;
        const bedY = getTerrainHeight(x, z);
        const depth = WORLD.WATER_LEVEL - bedY;
        verts[ptr++] = x;
        verts[ptr++] = WORLD.WATER_LEVEL;
        verts[ptr++] = z;
        verts[ptr++] = depth;
        verts[ptr++] = Math.hypot(fx, fz);
      }
    }
    const indices = new Uint16Array(N * N * 6);
    let ip = 0;
    const row = N + 1;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices[ip++] = a; indices[ip++] = c; indices[ip++] = b;
        indices[ip++] = b; indices[ip++] = c; indices[ip++] = d;
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    return { vao, count: indices.length, indexType: gl.UNSIGNED_SHORT };
  }

  // =========================================================================
  // 7. INSTANCED MULTI-BLADE CROP CLUMP GEOMETRY (3 crossed curved planes per clump!)
  // =========================================================================
  function buildCropClumpMesh(gl) {
    // 3 crossed quads at 0°, 60°, 120° with slight vertical arch/segments (3 vertical segments so wind bends smoothly!)
    const verts = [];
    const indices = [];
    let vc = 0;
    const planes = 3;
    const vSegs = 3;
    const width = 0.72;

    for (let p = 0; p < planes; p++) {
      const ang = (p / planes) * Math.PI;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const startV = vc;
      for (let s = 0; s <= vSegs; s++) {
        const v = s / vSegs;
        const arch = v * v * 0.09; // gentle organic droop
        for (let side = -1; side <= 1; side += 2) {
          const lx = side * width * 0.5;
          const x = lx * ca - arch * sa;
          const z = lx * sa + arch * ca;
          const u = side < 0 ? 0.0 : 1.0;
          // pos(x, yNorm, z), uv(u, v)
          verts.push(x, v, z, u, v);
          vc++;
        }
      }
      for (let s = 0; s < vSegs; s++) {
        const r0 = startV + s * 2;
        const r1 = r0 + 2;
        indices.push(r0, r0 + 1, r1 + 1);
        indices.push(r0, r1 + 1, r1);
      }
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);

    return { vao, count: indices.length, indexType: gl.UNSIGNED_SHORT };
  }

  // =========================================================================
  // 8. FULLSCREEN TRIANGLE & BILLBOARD QUAD HELPERS
  // =========================================================================
  function buildFullscreenTri(gl) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { vao, count: 3 };
  }

  FT.Geometry = {
    MeshBuilder,
    buildCombineMeshes,
    buildGrainCartMeshes,
    buildSemiTruckMeshes,
    buildForestMeshes,
    buildWorldProps,
    buildTerrainMesh,
    buildWaterMesh,
    buildCropClumpMesh,
    buildFullscreenTri,
  };
})();
