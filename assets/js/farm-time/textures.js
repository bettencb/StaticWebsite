/**
 * Farm Time — Procedural High-Resolution PBR & Botanical Texture Generator (v2)
 * Generates rich, dense botanical leaf/needle clusters, furrowed bark,
 * high-contrast galvanized corrugation, weathered red barn planks, wheat ears, and dust sprites.
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  function createTextureFromCanvas(gl, canvas, opts) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, opts && opts.flipY === false ? 0 : 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    if (!opts || opts.mipmap !== false) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = opts && opts.clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);

    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) {
      const max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
    }
    // Always restore FLIP_Y to 0 so data textures are never accidentally flipped
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    return tex;
  }

  // 1. Lush Botanical Broadleaf Cluster Texture (Deep Midwestern Oak / Cottonwood Foliage, 512x512 RGBA)
  function makeBroadleafCanvas() {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(4109);

    ctx.clearRect(0, 0, S, S);

    // Fine branching woody twigs inside the leaf cluster
    ctx.strokeStyle = '#2d2217';
    ctx.lineCap = 'round';
    const twigs = [];
    for (let i = 0; i < 11; i++) {
      const ang = -Math.PI * 0.5 + (i - 5) * 0.28 + (rng() - 0.5) * 0.16;
      const len = 145 + rng() * 140;
      const sx = S * 0.5 + (rng() - 0.5) * 34;
      const sy = S * 0.66 + (rng() - 0.5) * 34;
      const ex = sx + Math.cos(ang) * len;
      const ey = sy + Math.sin(ang) * len;
      const cx = (sx + ex) * 0.5 + (rng() - 0.5) * 42;
      const cy = (sy + ey) * 0.5 + (rng() - 0.5) * 36;
      ctx.lineWidth = 3.8 - (len / 285) * 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
      twigs.push({ sx, sy, cx, cy, ex, ey, ang });
    }

    function drawLeaf(x, y, angle, size, shade) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      // Rich deep late-summer forest & bur-oak greens (NOT washed-out lime!)
      const r = Math.round(24 + shade * 42 + (rng() - 0.5) * 14);
      const g = Math.round(48 + shade * 62 + (rng() - 0.5) * 16);
      const b = Math.round(16 + shade * 20 + (rng() - 0.5) * 8);

      const grad = ctx.createLinearGradient(-size * 0.5, 0, size * 0.6, 0);
      grad.addColorStop(0, `rgb(${Math.max(10, r - 14)}, ${Math.max(20, g - 20)}, ${Math.max(8, b - 8)})`);
      grad.addColorStop(0.62, `rgb(${r}, ${g}, ${b})`);
      grad.addColorStop(1, `rgb(${Math.min(255, r + 22)}, ${Math.min(255, g + 24)}, ${Math.min(255, b + 8)})`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-size * 0.52, 0);
      ctx.bezierCurveTo(-size * 0.34, -size * 0.42, -size * 0.04, -size * 0.48, size * 0.14, -size * 0.30);
      ctx.bezierCurveTo(size * 0.28, -size * 0.42, size * 0.50, -size * 0.24, size * 0.64, 0);
      ctx.bezierCurveTo(size * 0.50, size * 0.24, size * 0.28, size * 0.42, size * 0.14, size * 0.30);
      ctx.bezierCurveTo(-size * 0.04, size * 0.48, -size * 0.34, size * 0.42, -size * 0.52, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = `rgba(${Math.min(255, r + 32)}, ${Math.min(255, g + 34)}, ${Math.min(255, b + 12)}, 0.38)`;
      ctx.lineWidth = Math.max(0.8, size * 0.035);
      ctx.beginPath();
      ctx.moveTo(-size * 0.44, 0);
      ctx.lineTo(size * 0.50, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 3 rich depth layers (~280 individual leaves) -> lush organic irregular silhouette with dark interior pockets!
    const layerCounts = [110, 100, 75];
    for (let layer = 0; layer < 3; layer++) {
      const count = layerCounts[layer];
      for (let i = 0; i < count; i++) {
        const tw = twigs[Math.floor(rng() * twigs.length)];
        const t = 0.08 + rng() * 0.94;
        const omt = 1 - t;
        const bx = omt * omt * tw.sx + 2 * omt * t * tw.cx + t * t * tw.ex;
        const by = omt * omt * tw.sy + 2 * omt * t * tw.cy + t * t * tw.ey;
        const spread = 42 + t * 64;
        const lx = bx + (rng() - 0.5) * spread * 2.1;
        const ly = by + (rng() - 0.5) * spread * 1.9;
        const dxC = (lx - S * 0.5) / (S * 0.46);
        const dyC = (ly - S * 0.49) / (S * 0.46);
        if (dxC * dxC + dyC * dyC > 1.0) continue;

        const leafAng = tw.ang + (rng() - 0.5) * 2.5;
        const size = (28 + rng() * 26) * (layer === 0 ? 1.15 : layer === 1 ? 1.0 : 0.88);
        const shade = layer === 0 ? 0.06 + rng() * 0.25 : layer === 1 ? 0.34 + rng() * 0.36 : 0.65 + rng() * 0.35;
        drawLeaf(lx, ly, leafAng, size, shade);
      }
    }
    return c;
  }

  // 2. Full Feathered Conifer / Spruce Bough Spray (512x512 RGBA)
  function makeConiferCanvas() {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(8821);

    ctx.clearRect(0, 0, S, S);

    function drawNeedleSpray(x0, y0, angle, length, depth) {
      const x1 = x0 + Math.cos(angle) * length;
      const y1 = y0 + Math.sin(angle) * length;

      ctx.strokeStyle = depth === 0 ? '#382719' : '#443020';
      ctx.lineWidth = Math.max(1.8, 5.2 - depth * 1.5);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      const steps = Math.floor(length * 0.85);
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const px = x0 + (x1 - x0) * t;
        const py = y0 + (y1 - y0) * t;
        for (let side = -1; side <= 1; side += 2) {
          const nAng = angle + side * (0.48 + rng() * 0.62);
          const nLen = (18 + rng() * 20) * (1.0 - t * 0.32);
          const shade = t * 0.52 + rng() * 0.48;
          // Deep blue-spruce / dark pine conifer greens
          const r = Math.round(14 + shade * 24);
          const g = Math.round(34 + shade * 42);
          const b = Math.round(20 + shade * 24);
          ctx.strokeStyle = `rgb(${r},${g},${b})`;
          ctx.lineWidth = 2.0 + rng() * 1.3;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(nAng) * nLen, py + Math.sin(nAng) * nLen);
          ctx.stroke();
        }
      }

      if (depth < 2) {
        const subCount = depth === 0 ? 7 : 4;
        for (let j = 0; j < subCount; j++) {
          const frac = 0.14 + (j / subCount) * 0.78;
          const bx = x0 + (x1 - x0) * frac;
          const by = y0 + (y1 - y0) * frac;
          const side = j % 2 === 0 ? 1 : -1;
          drawNeedleSpray(bx, by, angle + side * (0.52 + rng() * 0.25), length * (0.64 - frac * 0.24), depth + 1);
        }
      }
    }

    // Broad fan-shaped horizontal spruce bough (so layered whorls look wide and natural!)
    drawNeedleSpray(S * 0.5, S * 0.90, -Math.PI * 0.5, 375, 0);
    drawNeedleSpray(S * 0.5, S * 0.86, -Math.PI * 0.5 - 0.58, 285, 1);
    drawNeedleSpray(S * 0.5, S * 0.86, -Math.PI * 0.5 + 0.58, 285, 1);
    drawNeedleSpray(S * 0.5, S * 0.76, -Math.PI * 0.5 - 0.95, 210, 1);
    drawNeedleSpray(S * 0.5, S * 0.76, -Math.PI * 0.5 + 0.95, 210, 1);
    return c;
  }

  // 3. Detailed Wheat / Grain Crop Clump Texture (512x512 RGBA)
  function makeCropStalkCanvas() {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(1337);

    ctx.clearRect(0, 0, S, S);

    const stalkCount = 14;
    for (let i = 0; i < stalkCount; i++) {
      const baseX = S * (0.08 + (i / (stalkCount - 1)) * 0.84) + (rng() - 0.5) * 18;
      const topY = S * (0.08 + rng() * 0.19);
      const lean = (rng() - 0.5) * 64;
      const ctrlX = baseX + lean * 0.35;
      const ctrlY = S * 0.54;
      const tipX = baseX + lean;

      // Rich warm golden-ochre stem gradient
      const stemGrad = ctx.createLinearGradient(baseX, S, tipX, topY);
      stemGrad.addColorStop(0.0, '#624317');
      stemGrad.addColorStop(0.42, '#a87828');
      stemGrad.addColorStop(1.0, '#e3b44d');

      ctx.strokeStyle = stemGrad;
      ctx.lineWidth = 4.8 + rng() * 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, S);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, topY + 66);
      ctx.stroke();

      // 2 curving dry wheat leaves along stalk
      for (let lf = 0; lf < 2; lf++) {
        const lt = 0.25 + lf * 0.30 + rng() * 0.08;
        const omt = 1 - lt;
        const lx = omt * omt * baseX + 2 * omt * lt * ctrlX + lt * lt * tipX;
        const ly = omt * omt * S + 2 * omt * lt * ctrlY + lt * lt * (topY + 66);
        const dir = (i + lf) % 2 === 0 ? 1 : -1;
        ctx.strokeStyle = lf === 0 ? '#916722' : '#c29238';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.quadraticCurveTo(lx + dir * 30, ly - 18, lx + dir * 60, ly + 30);
        ctx.stroke();
      }

      // Heavy nodding golden wheat ear with layered spikelets & fine awns
      const headLen = 72 + rng() * 26;
      const headAng = Math.atan2((topY + 66) - ctrlY, tipX - ctrlX) + (rng() - 0.5) * 0.28;
      ctx.save();
      ctx.translate(tipX, topY + 66);
      ctx.rotate(headAng + Math.PI * 0.5);

      const pairs = 10;
      for (let p = 0; p < pairs; p++) {
        const f = p / (pairs - 1);
        const py = -f * headLen;
        const kW = (7.2 - f * 1.9) * (0.85 + rng() * 0.25);
        const kH = 12.4;

        for (let side = -1; side <= 1; side += 2) {
          ctx.save();
          ctx.translate(side * 4.2, py);
          ctx.rotate(side * 0.28);
          const shade = 0.78 + f * 0.24 + (rng() - 0.5) * 0.14;
          ctx.fillStyle = `rgb(${Math.min(255, Math.round(226 * shade))}, ${Math.min(255, Math.round(170 * shade))}, ${Math.min(255, Math.round(68 * shade))})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, kW, kH * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(248, 214, 128, 0.80)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(0, -kH * 0.4);
          ctx.lineTo(side * 5.8, -kH * 0.4 - 24 - rng() * 14);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }
    return c;
  }

  // 4. Furrowed Tree Bark (256x256)
  function makeBarkCanvas() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(9001);

    ctx.fillStyle = '#3e3226';
    ctx.fillRect(0, 0, S, S);

    for (let i = 0; i < 480; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const w = 2 + rng() * 6;
      const h = 24 + rng() * 85;
      const v = rng();
      if (v < 0.48) {
        ctx.fillStyle = `rgba(24, 18, 13, ${0.42 + rng() * 0.38})`;
      } else if (v < 0.86) {
        ctx.fillStyle = `rgba(82, 68, 52, ${0.32 + rng() * 0.32})`;
      } else {
        ctx.fillStyle = `rgba(104, 98, 82, ${0.25 + rng() * 0.2})`;
      }
      ctx.fillRect(x, y, w, h);
      if (y + h > S) ctx.fillRect(x, y - S, w, h);
    }
    return c;
  }

  // 5. High-Contrast Corrugated Galvanized Steel (for grain bins & barn roofs, 256x256)
  function makeCorrugatedCanvas() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(3141);

    for (let y = 0; y < S; y++) {
      const wave = Math.sin((y / S) * Math.PI * 2 * 16);
      const sharp = Math.pow(wave * 0.5 + 0.5, 1.35) * 2.0 - 1.0;
      const base = 158 + sharp * 68;
      for (let x = 0; x < S; x += 2) {
        const spangle = (rng() - 0.5) * 18;
        const v = Math.max(48, Math.min(248, Math.round(base + spangle)));
        ctx.fillStyle = `rgb(${v}, ${Math.min(255, v + 3)}, ${Math.min(255, v + 7)})`;
        ctx.fillRect(x, y, 2, 1);
      }
    }
    // Crisp horizontal sheet overlap bolt seams + vertical sheet seams
    ctx.fillStyle = 'rgba(42, 48, 54, 0.58)';
    for (let y = 0; y < S; y += 64) ctx.fillRect(0, y, S, 3);
    ctx.fillStyle = 'rgba(48, 54, 60, 0.32)';
    for (let x = 0; x < S; x += 64) ctx.fillRect(x, 0, 2, S);
    return c;
  }

  // 6. Weathered Vertical Barn Wood Siding (256x256)
  function makeBarnWoodCanvas() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(2468);

    ctx.fillStyle = '#d4d0c8';
    ctx.fillRect(0, 0, S, S);
    const plankW = 16;
    for (let x = 0; x < S; x += plankW) {
      const tone = 185 + Math.round((rng() - 0.5) * 44);
      ctx.fillStyle = `rgb(${tone}, ${tone - 4}, ${tone - 8})`;
      ctx.fillRect(x + 1, 0, plankW - 2, S);
      // Dark plank gap seam
      ctx.fillStyle = 'rgba(35, 22, 18, 0.72)';
      ctx.fillRect(x, 0, 2, S);
      // Subtle vertical wood grain streaks
      for (let g = 0; g < 18; g++) {
        const gx = x + 2 + rng() * (plankW - 4);
        const gy = rng() * S;
        const gh = 20 + rng() * 75;
        ctx.fillStyle = rng() < 0.5 ? 'rgba(60,40,32,0.16)' : 'rgba(255,248,238,0.12)';
        ctx.fillRect(gx, gy, 1.2, gh);
      }
    }
    return c;
  }

  // 7. Soft Organic Dust / Chaff Plume Cloud Sprite (256x256 RGBA)
  function makeDustSpriteCanvas() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = FT.Math.createRNG(5512);

    ctx.clearRect(0, 0, S, S);
    for (let i = 0; i < 28; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = rng() * S * 0.24;
      const cx = S * 0.5 + Math.cos(ang) * dist;
      const cy = S * 0.5 + Math.sin(ang) * dist;
      const rad = S * (0.14 + rng() * 0.19);
      const g = ctx.createRadialGradient(cx, cy, rad * 0.06, cx, cy, rad);
      g.addColorStop(0, 'rgba(255, 248, 232, 0.19)');
      g.addColorStop(0.52, 'rgba(248, 230, 192, 0.08)');
      g.addColorStop(1, 'rgba(240, 214, 165, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  // 8. Ground Detail Micro-Grain Texture (256x256 RGB)
  function makeGroundNoiseCanvas() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const rng = FT.Math.createRNG(7070);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const idx = (y * S + x) * 4;
        const n1 = FT.Math.fbm2D(x * 0.08, y * 0.08, 3);
        const n2 = rng();
        const row = Math.sin(x * (Math.PI * 2 / 14)) * 0.5 + 0.5;
        img.data[idx] = Math.round(n1 * 255);
        img.data[idx + 1] = Math.round(n2 * 255);
        img.data[idx + 2] = Math.round(row * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // 9. Seamless Dual-Layer Organic Water Ripple Normal Map (512x512 RGB)
  // Generates smooth, non-periodic multi-octave capillary ripples (eliminates parallel sine-wave stripes!)
  function makeWaterNormalCanvas() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const heights = new Float32Array(S * S);

    // Tileable multi-octave wave field using integer harmonic frequencies across [0, 2*PI]
    const waves = [
      [1, 2, 0.28, 0.4], [-2, 1, 0.24, 1.9], [3, -2, 0.16, 3.1],
      [-3, -3, 0.14, 0.8], [5, 2, 0.10, 2.3], [-4, 5, 0.09, 4.7],
      [7, -4, 0.06, 1.2], [-6, -7, 0.05, 5.4], [9, 6, 0.04, 3.9],
      [-11, 4, 0.03, 0.5], [5, -12, 0.028, 2.7], [13, 9, 0.02, 4.1],
    ];
    for (let y = 0; y < S; y++) {
      const fy = (y / S) * Math.PI * 2;
      for (let x = 0; x < S; x++) {
        const fx = (x / S) * Math.PI * 2;
        let h = 0;
        for (let w = 0; w < waves.length; w++) {
          const [kx, ky, amp, ph] = waves[w];
          h += Math.sin(fx * kx + fy * ky + ph) * amp;
        }
        heights[y * S + x] = h;
      }
    }
    const strength = 2.6;
    for (let y = 0; y < S; y++) {
      const ym = (y - 1 + S) % S;
      const yp = (y + 1) % S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const dx = (heights[y * S + xp] - heights[y * S + xm]) * strength;
        const dy = (heights[yp * S + x] - heights[ym * S + x]) * strength;
        const len = Math.hypot(-dx, -dy, 1.0);
        const nx = (-dx / len) * 0.5 + 0.5;
        const ny = (-dy / len) * 0.5 + 0.5;
        const nz = (1.0 / len) * 0.5 + 0.5;
        const idx = (y * S + x) * 4;
        img.data[idx] = Math.round(nx * 255);
        img.data[idx + 1] = Math.round(ny * 255);
        img.data[idx + 2] = Math.round(nz * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function createAllTextures(gl) {
    return {
      broadleaf: createTextureFromCanvas(gl, makeBroadleafCanvas(), { clamp: true }),
      conifer: createTextureFromCanvas(gl, makeConiferCanvas(), { clamp: true }),
      cropStalk: createTextureFromCanvas(gl, makeCropStalkCanvas(), { clamp: true }),
      bark: createTextureFromCanvas(gl, makeBarkCanvas(), {}),
      corrugated: createTextureFromCanvas(gl, makeCorrugatedCanvas(), {}),
      barnWood: createTextureFromCanvas(gl, makeBarnWoodCanvas(), {}),
      dust: createTextureFromCanvas(gl, makeDustSpriteCanvas(), { clamp: true }),
      groundNoise: createTextureFromCanvas(gl, makeGroundNoiseCanvas(), {}),
      waterNormal: createTextureFromCanvas(gl, makeWaterNormalCanvas(), {}),
    };
  }

  FT.Textures = { createAllTextures };
})();
