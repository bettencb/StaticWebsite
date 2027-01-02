/**
 * Farm Time — Field State Simulation & GPU Data Texture Manager
 * Manages a 512x512 RGBA8 field map spanning [-96, 96] x [-96, 96] meters:
 *   R: crop standing height [0..255] (255 = full standing crop, 0 = not in field or fully cut)
 *   G: straw mulch / windrow density [0..255] (128 = light chopped spread, 255 = thick central windrow)
 *   B: tire / track rut compression [0..255]
 *   A: farmable mask [255 = inside harvestable field, 0 = outside field]
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  const CROPS = {
    wheat: {
      id: 'wheat',
      name: 'Winter Wheat',
      gradeName: 'US #1 Hard Red Winter Wheat',
      yieldBuPerAcre: 84,
      cashPricePerBu: 6.45,
      stdTestWeight: 60.0,
      baseMoisture: 13.5,
      stalkHeight: 1.08,
      stubbleHeight: 0.20,
      baseColor: [0.68, 0.45, 0.14],
      tipColor: [0.98, 0.77, 0.31],
      stubbleColor: [0.66, 0.50, 0.24],
      chaffColor: [0.95, 0.78, 0.40],
      grainColor: [0.90, 0.67, 0.22],
      windBend: 0.26,
      bladeWidth: 1.0,
    },
    barley: {
      id: 'barley',
      name: 'Malting Barley',
      gradeName: 'US #1 Two-Row Malting Barley',
      yieldBuPerAcre: 102,
      cashPricePerBu: 5.90,
      stdTestWeight: 48.0,
      baseMoisture: 13.0,
      stalkHeight: 0.96,
      stubbleHeight: 0.17,
      baseColor: [0.74, 0.61, 0.31],
      tipColor: [0.98, 0.89, 0.58],
      stubbleColor: [0.76, 0.65, 0.39],
      chaffColor: [0.98, 0.90, 0.64],
      grainColor: [0.90, 0.77, 0.42],
      windBend: 0.34,
      bladeWidth: 0.92,
    },
    corn: {
      id: 'corn',
      name: 'Dry Field Corn',
      gradeName: 'US #2 Yellow Dent Corn',
      yieldBuPerAcre: 205,
      cashPricePerBu: 4.65,
      stdTestWeight: 56.0,
      baseMoisture: 15.0,
      stalkHeight: 1.82,
      stubbleHeight: 0.28,
      baseColor: [0.56, 0.44, 0.24],
      tipColor: [0.82, 0.69, 0.36],
      stubbleColor: [0.55, 0.45, 0.28],
      chaffColor: [0.86, 0.72, 0.40],
      grainColor: [0.95, 0.72, 0.16],
      windBend: 0.14,
      bladeWidth: 1.38,
    },
  };

  class FieldSystem {
    constructor(gl) {
      this.gl = gl;
      this.size = 512;
      this.halfExtent = 96.0; // covers [-96, 96] in X and Z (0.375m per texel)
      this.texelSize = (this.halfExtent * 2) / this.size;
      this.data = new Uint8Array(this.size * this.size * 4);
      this.dirty = false;
      this.dirtyMinX = this.size;
      this.dirtyMaxX = -1;
      this.dirtyMinZ = this.size;
      this.dirtyMaxZ = -1;

      this.totalFarmableTexels = 0;
      this.harvestedTexels = 0;
      this.crop = CROPS.wheat;

      // Create WebGL2 texture
      this.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.reset(this.crop.id);
    }

    worldToTex(x, z) {
      const u = (x + this.halfExtent) / (this.halfExtent * 2);
      const v = (z + this.halfExtent) / (this.halfExtent * 2);
      return [
        Math.floor(u * this.size),
        Math.floor(v * this.size),
      ];
    }

    reset(cropId) {
      if (cropId && CROPS[cropId]) {
        this.crop = CROPS[cropId];
      }
      const { fieldSDF, fbm2D } = FT.Math;
      const N = this.size;
      const data = this.data;
      this.totalFarmableTexels = 0;
      this.harvestedTexels = 0;

      for (let iz = 0; iz < N; iz++) {
        const wz = -this.halfExtent + (iz + 0.5) * this.texelSize;
        for (let ix = 0; ix < N; ix++) {
          const wx = -this.halfExtent + (ix + 0.5) * this.texelSize;
          const idx = (iz * N + ix) * 4;
          const sdf = fieldSDF(wx, wz);
          if (sdf < 0) {
            // Subtle organic yield/height variation across field
            const v = fbm2D(wx * 0.04 + 2.1, wz * 0.04 - 1.7, 2);
            const hVal = Math.min(255, Math.max(210, Math.round(225 + v * 30)));
            data[idx] = hVal;     // R: standing crop
            data[idx + 1] = 0;    // G: straw / windrow
            data[idx + 2] = 0;    // B: tire rut
            data[idx + 3] = 255;  // A: farmable mask
            this.totalFarmableTexels++;
          } else {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
          }
        }
      }

      // Upload entire texture (explicitly disable FLIP_Y so world Z aligns 1:1 with terrain & heightmap!)
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      this.dirty = false;
      this.resetDirtyRect();
    }

    // Optional: pre-cut a realistic opening headland strip on the south-west entry so the scene
    // immediately reads as an active harvest in progress on the very first frame!
    precutOpeningSwath(startX, startZ, endX, endZ, width) {
      const steps = 60;
      const dx = (endX - startX) / steps;
      const dz = (endZ - startZ) / steps;
      const len = Math.hypot(endX - startX, endZ - startZ) || 1;
      const fwdX = (endX - startX) / len;
      const fwdZ = (endZ - startZ) / len;
      const rightX = -fwdZ;
      const rightZ = fwdX;
      for (let i = 0; i <= steps; i++) {
        const cx = startX + dx * i;
        const cz = startZ + dz * i;
        this.cutHeaderSwath(
          cx - rightX * width * 0.5,
          cz - rightZ * width * 0.5,
          cx + rightX * width * 0.5,
          cz + rightZ * width * 0.5,
          0.95
        );
        // Also leave subtle tire tracks & chopped straw behind the opening pass
        this.paintWheelRut(cx - rightX * 1.65, cz - rightZ * 1.65, 0.72, 165);
        this.paintWheelRut(cx + rightX * 1.65, cz + rightZ * 1.65, 0.72, 165);
        this.paintStraw(cx, cz, width * 0.42, 115);
      }
      this.uploadDirty();
    }

    resetDirtyRect() {
      this.dirtyMinX = this.size;
      this.dirtyMaxX = -1;
      this.dirtyMinZ = this.size;
      this.dirtyMaxZ = -1;
    }

    markDirty(ix, iz) {
      this.dirty = true;
      if (ix < this.dirtyMinX) this.dirtyMinX = ix;
      if (ix > this.dirtyMaxX) this.dirtyMaxX = ix;
      if (iz < this.dirtyMinZ) this.dirtyMinZ = iz;
      if (iz > this.dirtyMaxZ) this.dirtyMaxZ = iz;
    }

    /**
     * Cut crop along header cutter-bar segment (x0,z0)-(x1,z1) with thickness radius.
     * Returns newly cut square meters (used for bushel fill, load sound, and chaff volume).
     */
    cutHeaderSwath(x0, z0, x1, z1, thickness) {
      const N = this.size;
      const data = this.data;
      const r = thickness || 0.72;
      const minX = Math.min(x0, x1) - r;
      const maxX = Math.max(x0, x1) + r;
      const minZ = Math.min(z0, z1) - r;
      const maxZ = Math.max(z0, z1) + r;

      const ix0 = Math.max(0, Math.floor(((minX + this.halfExtent) / (this.halfExtent * 2)) * N));
      const ix1 = Math.min(N - 1, Math.ceil(((maxX + this.halfExtent) / (this.halfExtent * 2)) * N));
      const iz0 = Math.max(0, Math.floor(((minZ + this.halfExtent) / (this.halfExtent * 2)) * N));
      const iz1 = Math.min(N - 1, Math.ceil(((maxZ + this.halfExtent) / (this.halfExtent * 2)) * N));

      const segX = x1 - x0;
      const segZ = z1 - z0;
      const segLenSq = segX * segX + segZ * segZ + 1e-6;
      const rSq = r * r;
      let newlyCutCount = 0;

      for (let iz = iz0; iz <= iz1; iz++) {
        const wz = -this.halfExtent + (iz + 0.5) * this.texelSize;
        for (let ix = ix0; ix <= ix1; ix++) {
          const idx = (iz * N + ix) * 4;
          if (data[idx + 3] < 128) continue; // outside farmable field
          if (data[idx] <= 12) continue;     // already cut
          const wx = -this.halfExtent + (ix + 0.5) * this.texelSize;
          const t = Math.max(0, Math.min(1, ((wx - x0) * segX + (wz - z0) * segZ) / segLenSq));
          const px = x0 + t * segX;
          const pz = z0 + t * segZ;
          const dSq = (wx - px) * (wx - px) + (wz - pz) * (wz - pz);
          if (dSq <= rSq) {
            data[idx] = 0;
            this.harvestedTexels++;
            newlyCutCount++;
            this.markDirty(ix, iz);
          }
        }
      }
      return newlyCutCount * this.texelSize * this.texelSize;
    }

    paintWheelRut(wx, wz, radius, intensity) {
      const N = this.size;
      const data = this.data;
      const ix0 = Math.max(0, Math.floor(((wx - radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const ix1 = Math.min(N - 1, Math.ceil(((wx + radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const iz0 = Math.max(0, Math.floor(((wz - radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const iz1 = Math.min(N - 1, Math.ceil(((wz + radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const rSq = radius * radius;
      for (let iz = iz0; iz <= iz1; iz++) {
        const tz = -this.halfExtent + (iz + 0.5) * this.texelSize;
        for (let ix = ix0; ix <= ix1; ix++) {
          const tx = -this.halfExtent + (ix + 0.5) * this.texelSize;
          const dSq = (tx - wx) * (tx - wx) + (tz - wz) * (tz - wz);
          if (dSq <= rSq) {
            const idx = (iz * N + ix) * 4;
            const falloff = 1.0 - Math.sqrt(dSq) / radius;
            const val = Math.round(intensity * (0.45 + 0.55 * falloff));
            if (val > data[idx + 2]) {
              data[idx + 2] = val;
              this.markDirty(ix, iz);
            }
          }
        }
      }
    }

    paintStraw(wx, wz, radius, intensity) {
      const N = this.size;
      const data = this.data;
      const ix0 = Math.max(0, Math.floor(((wx - radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const ix1 = Math.min(N - 1, Math.ceil(((wx + radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const iz0 = Math.max(0, Math.floor(((wz - radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const iz1 = Math.min(N - 1, Math.ceil(((wz + radius + this.halfExtent) / (this.halfExtent * 2)) * N));
      const rSq = radius * radius;
      for (let iz = iz0; iz <= iz1; iz++) {
        const tz = -this.halfExtent + (iz + 0.5) * this.texelSize;
        for (let ix = ix0; ix <= ix1; ix++) {
          const idx = (iz * N + ix) * 4;
          if (data[idx + 3] < 128) continue;
          const tx = -this.halfExtent + (ix + 0.5) * this.texelSize;
          const dSq = (tx - wx) * (tx - wx) + (tz - wz) * (tz - wz);
          if (dSq <= rSq) {
            const falloff = 1.0 - Math.sqrt(dSq) / radius;
            const val = Math.round(intensity * (0.35 + 0.65 * falloff));
            if (val > data[idx + 1]) {
              data[idx + 1] = val;
              this.markDirty(ix, iz);
            }
          }
        }
      }
    }

    uploadDirty() {
      if (!this.dirty || this.dirtyMaxX < this.dirtyMinX) return;
      const gl = this.gl;
      const N = this.size;
      const x0 = Math.max(0, this.dirtyMinX - 1);
      const x1 = Math.min(N - 1, this.dirtyMaxX + 1);
      const z0 = Math.max(0, this.dirtyMinZ - 1);
      const z1 = Math.min(N - 1, this.dirtyMaxZ + 1);
      const w = x1 - x0 + 1;
      const h = z1 - z0 + 1;

      const sub = new Uint8Array(w * h * 4);
      for (let row = 0; row < h; row++) {
        const srcStart = ((z0 + row) * N + x0) * 4;
        sub.set(this.data.subarray(srcStart, srcStart + w * 4), row * w * 4);
      }

      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, z0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, sub);
      this.dirty = false;
      this.resetDirtyRect();
    }

    getHarvestPercent() {
      if (this.totalFarmableTexels <= 0) return 0;
      return (this.harvestedTexels / this.totalFarmableTexels) * 100;
    }

    getAcresHarvested() {
      const sqMeters = this.harvestedTexels * this.texelSize * this.texelSize;
      return sqMeters / 4046.8564;
    }

    getTotalAcres() {
      const sqMeters = this.totalFarmableTexels * this.texelSize * this.texelSize;
      return sqMeters / 4046.8564;
    }

    // Harvest field cleanly in realistic north-south swaths up to a target percentage (used by tests & verification)
    harvestToPercent(targetPct) {
      const N = this.size;
      const data = this.data;
      const goal = Math.floor((Math.min(100, Math.max(0, targetPct)) / 100) * this.totalFarmableTexels);
      let newlyCut = 0;
      for (let ix = 0; ix < N && this.harvestedTexels < goal; ix++) {
        const stripe = Math.floor(ix / 28);
        const rutCol = (ix % 28 === 7 || ix % 28 === 20);
        for (let iz = 0; iz < N && this.harvestedTexels < goal; iz++) {
          const idx = (iz * N + ix) * 4;
          if (data[idx + 3] < 128) continue;
          if (data[idx] > 12) {
            data[idx] = 0;
            data[idx + 1] = (ix % 28 > 10 && ix % 28 < 17) ? 165 : 105;
            if (rutCol) data[idx + 2] = 148;
            this.harvestedTexels++;
            newlyCut++;
          }
        }
      }
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      this.dirty = false;
      this.resetDirtyRect();
      return newlyCut * this.texelSize * this.texelSize;
    }

    // Draw crisp live field coverage radar to a 2D canvas
    renderMinimap(ctx, w, h, combine, cart, truck) {
      ctx.clearRect(0, 0, w, h);
      // Dark carbon background
      ctx.fillStyle = '#141714';
      ctx.fillRect(0, 0, w, h);

      // Clip gently inside a 2px margin so edge features (pond/truck) never bleed past rounded border
      const pad = 3;
      const iw = w - pad * 2;
      const ih = h - pad * 2;
      const toX = (wx) => pad + ((wx + this.halfExtent) / (this.halfExtent * 2)) * iw;
      const toZ = (wz) => pad + ((wz + this.halfExtent) / (this.halfExtent * 2)) * ih;

      // Sample every 4th texel for fast crisp rendering
      const step = 4;
      const N = this.size;
      const data = this.data;
      const sx = iw / N;
      const sy = ih / N;

      // Pond silhouette on radar (clamped cleanly inside frame)
      const { WORLD } = FT.Math;
      const px = Math.min(w - pad - 4, toX(WORLD.POND_X));
      const pz = toZ(WORLD.POND_Z);
      ctx.fillStyle = 'rgba(52, 108, 128, 0.55)';
      ctx.beginPath();
      ctx.ellipse(px, pz, (WORLD.POND_RX / (this.halfExtent * 2)) * iw, (WORLD.POND_RZ / (this.halfExtent * 2)) * ih, 0, 0, Math.PI * 2);
      ctx.fill();

      // Field uncut vs harvested
      for (let iz = 0; iz < N; iz += step) {
        for (let ix = 0; ix < N; ix += step) {
          const idx = (iz * N + ix) * 4;
          if (data[idx + 3] < 128) continue;
          const uncut = data[idx] > 40;
          ctx.fillStyle = uncut ? '#cfa042' : '#4a3d24';
          ctx.fillRect(pad + ix * sx, pad + iz * sy, step * sx + 0.6, step * sy + 0.6);
        }
      }

      // Semi Grain Truck marker parked on south country road
      if (truck) {
        const tx = Math.max(pad + 4, Math.min(w - pad - 4, toX(truck.x)));
        const tz = Math.max(pad + 4, Math.min(h - pad - 4, toZ(truck.z)));
        ctx.fillStyle = '#c8d4e2';
        ctx.strokeStyle = '#1b345c';
        ctx.lineWidth = 1.5;
        ctx.fillRect(tx - 5, tz - 2, 10, 4);
        ctx.strokeRect(tx - 5, tz - 2, 10, 4);
      }

      // Grain cart marker
      if (cart) {
        const gx = Math.max(pad + 3, Math.min(w - pad - 3, toX(cart.x)));
        const gz = Math.max(pad + 3, Math.min(h - pad - 3, toZ(cart.z)));
        ctx.fillStyle = '#4ad17c';
        ctx.strokeStyle = '#0e1610';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(gx, gz, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Combine position & heading arrow + header bar
      if (combine) {
        const cx = Math.max(pad + 4, Math.min(w - pad - 4, toX(combine.x)));
        const cz = Math.max(pad + 4, Math.min(h - pad - 4, toZ(combine.z)));
        ctx.save();
        ctx.translate(cx, cz);
        ctx.rotate(combine.yaw);
        const hw = (10.6 / (this.halfExtent * 2)) * iw;
        ctx.strokeStyle = '#ffe27a';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-hw * 0.5, -4);
        ctx.lineTo(hw * 0.5, -4);
        ctx.stroke();
        ctx.fillStyle = '#e03a32';
        ctx.fillRect(-3.0, -3.5, 6.0, 8.2);
        ctx.restore();
      }
    }
  }

  FT.CROPS = CROPS;
  FT.FieldSystem = FieldSystem;
})();
