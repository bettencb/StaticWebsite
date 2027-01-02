/**
 * Secure Vault Breaker 3D — Raycast View
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * The first-person view: classic grid ray casting (DDA), written pixel by pixel into the
 * canvas's own image buffer. A wall taller than the screen is cropped evenly top and
 * bottom, so surfaces keep their shape at any distance, and floor and ceiling are cast
 * from the same camera. Needs game-textures.js.
 *
 * Up close, texels stay hard-edged, but each edge is anti-aliased by how much of the pixel
 * it covers, so thin details (screen text, mortar) don't crawl as the view turns. Walls seen
 * at a slant average every texel a column spans, and far away smaller mipmaps take over.
 * Floor and ceiling seams are drawn by the same coverage rule.
 *
 *   const view = RaycastView.create(canvas);
 *   view.render({ map, camera, wallScale, time, isHacked });
 *
 *   map       - GameMap; every tile that is not floor is drawn as a full-height block.
 *   camera    - { x, y, dirX, dirY, planeX, planeY }.
 *   wallScale - height in pixels of a wall one unit away.
 *   time      - milliseconds; drives the terminal cursor blink.
 *   isHacked(x, y) - whether the terminal on that tile has been hacked.
 */
(function() {
    const LEVELS = 4;      // mipmaps down to an eighth of the size, so far surfaces don't shimmer
    const SHADES = 32;     // brightness steps, precomputed so drawing is a table lookup
    const FOG = [10, 12, 18];
    const GLOW_STRENGTH = 0.8;
    const BLINK_MS = 500;
    const SMOOTH_ABOVE = 0.5;   // floor and ceiling texels per pixel

    const SEAM_HALF = 0.011;    // half the width of a floor or ceiling seam, in map cells
    const GIRDER_HALF = 0.095;  // the ceiling girder has no seams across it
    const FLOOR_SEAM = [20, 23, 29];
    const CEILING_SEAM = [20, 22, 30];

    const LAMP_BOOST = 0.25;    // extra light on a wall right beside a lamp
    const LAMP_REACH = 2.2;
    const CORNER_REACH = 0.25;  // how far the shade in an inside corner spreads
    const EDGE_WIDTH = 0.03;    // the highlight down an outside corner

    // Floor and ceiling darken where they meet walls. Looked up by which of the eight
    // neighbouring cells are solid, and the position within the cell.
    const AO_STEPS = 32;
    const AO_REACH = 0.35;
    const AO_STRENGTH = 0.5;
    const NEIGHBOURS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

    /** Halves a texture by averaging each 2 x 2 block of texels. */
    function halve(tex, size) {
        const half = size / 2;
        const rgb = new Uint8ClampedArray(half * half * 3);
        const glow = new Float32Array(half * half);
        for (let y = 0; y < half; y++) {
            for (let x = 0; x < half; x++) {
                const a = 2 * y * size + 2 * x;
                const from = [a, a + 1, a + size, a + size + 1];
                const to = y * half + x;
                from.forEach(function(i) {
                    glow[to] += tex.glow[i] / 4;
                });
                for (let c = 0; c < 3; c++) {
                    rgb[to * 3 + c] = (tex.rgb[from[0] * 3 + c] + tex.rgb[from[1] * 3 + c] +
                        tex.rgb[from[2] * 3 + c] + tex.rgb[from[3] * 3 + c]) / 4;
                }
            }
        }
        return { rgb: rgb, glow: glow };
    }

    /** Fades one mip level towards the fog colour, returning packed RGBA pixels. */
    function shade(tex, light) {
        const out = new Uint32Array(tex.glow.length);
        for (let i = 0; i < out.length; i++) {
            const f = light + (1 - light) * tex.glow[i] * GLOW_STRENGTH;
            const r = FOG[0] + (tex.rgb[i * 3] - FOG[0]) * f;
            const g = FOG[1] + (tex.rgb[i * 3 + 1] - FOG[1]) * f;
            const b = FOG[2] + (tex.rgb[i * 3 + 2] - FOG[2]) * f;
            out[i] = 0xff000000 | (b << 16) | (g << 8) | r; // canvas pixels are little-endian RGBA
        }
        return out;
    }

    /** Turns a texture into surfaces[mipLevel][shadeIndex]. */
    function prepare(tex) {
        const levels = [];
        let mip = tex;
        for (let level = 0; level < LEVELS; level++) {
            if (level > 0) mip = halve(mip, tex.size >> (level - 1));
            const shades = [];
            for (let s = 0; s < SHADES; s++) shades.push(shade(mip, s / (SHADES - 1)));
            levels.push(shades);
        }
        return levels;
    }

    /** A single colour at every brightness step. */
    function ramp(color) {
        const texel = { rgb: color, glow: [0] };
        const out = new Uint32Array(SHADES);
        for (let s = 0; s < SHADES; s++) out[s] = shade(texel, s / (SHADES - 1))[0];
        return out;
    }

    /** The sharpest mip level with fewer than two of its texels per screen pixel. */
    function mipLevel(texelsPerPixel) {
        return Math.max(0, Math.min(LEVELS - 1, Math.floor(Math.log2(texelsPerPixel))));
    }

    /** The average of two packed colours, channel by channel. */
    function blend(a, b) {
        return (a & b) + (((a ^ b) & 0xfefefefe) >>> 1);
    }

    /** Fades from packed colour a (t = 0) to b (t = 256). */
    function mix(a, b, t) {
        return (((a & 0xff00ff) * (256 - t) + (b & 0xff00ff) * t) >>> 8 & 0xff00ff) |
            (((a & 0xff00) * (256 - t) + (b & 0xff00) * t) >>> 8 & 0xff00) | 0xff000000;
    }

    /** Brightness, from 0 to 1, of a surface this far from the player. */
    function distanceLight(distance) {
        return Math.min(1, 1.35 / (1 + 0.2 * distance));
    }

    function shadeIndex(light) {
        return Math.round(Math.max(0, Math.min(1, light)) * (SHADES - 1));
    }

    /** A fixed pseudo-random number per map cell, used to vary the stonework. */
    function cellHash(x, y) {
        let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        return (n ^ (n >>> 16)) >>> 0;
    }

    /** How much of a pixel, `footprint` cells wide, falls on the seam lines along cell edges. */
    function seamCover(position, footprint) {
        const reach = SEAM_HALF + footprint / 2 - Math.abs(position - Math.floor(position + 0.5));
        if (reach <= 0) return 0;
        if (footprint >= 1) return 2 * SEAM_HALF; // so far away that only the average is left
        return Math.min(reach, footprint, 2 * SEAM_HALF) / footprint;
    }

    /** openness[mask * AO_STEPS^2 + row * AO_STEPS + column], from 0 (dark) to 255 (unshaded). */
    function occlusionTable() {
        const table = new Uint8Array(256 * AO_STEPS * AO_STEPS);
        let i = 0;
        for (let mask = 0; mask < 256; mask++) {
            // A diagonal neighbour only matters on its own; beside a wall it would add a bump.
            const solid = NEIGHBOURS.filter(function(n, bit) {
                if (!(mask & (1 << bit))) return false;
                if (bit < 4) return true;
                return !(mask & (n[0] < 0 ? 1 : 2)) && !(mask & (n[1] < 0 ? 4 : 8));
            });
            for (let row = 0; row < AO_STEPS; row++) {
                for (let column = 0; column < AO_STEPS; column++) {
                    const fx = (column + 0.5) / AO_STEPS;
                    const fy = (row + 0.5) / AO_STEPS;
                    const open = solid.reduce(function(total, n) {
                        const gapX = n[0] < 0 ? fx : n[0] > 0 ? 1 - fx : 0;
                        const gapY = n[1] < 0 ? fy : n[1] > 0 ? 1 - fy : 0;
                        const near = Math.max(0, 1 - Math.hypot(gapX, gapY) / AO_REACH);
                        return total * (1 - AO_STRENGTH * near * near);
                    }, 1);
                    table[i++] = Math.round(open * 255);
                }
            }
        }
        return table;
    }

    /** For every map cell, a bit per solid neighbour, in NEIGHBOURS order. */
    function neighbourMasks(map) {
        const masks = new Uint8Array(map.width * map.height);
        for (let y = 0; y < map.height; y++) {
            for (let x = 0; x < map.width; x++) {
                NEIGHBOURS.forEach(function(n, bit) {
                    if (!map.isFloor(x + n[0], y + n[1])) masks[y * map.width + x] |= 1 << bit;
                });
            }
        }
        return masks;
    }

    function create(canvas) {
        const ctx = canvas.getContext('2d', { alpha: false });
        const art = RaycastTextures.create();
        const SIZE = RaycastTextures.SIZE;
        const PERIOD = RaycastTextures.PERIOD;
        const walls = art.walls.map(prepare);
        const details = art.details.map(prepare);
        const terminals = art.terminals.map(prepare);
        const hacked = prepare(art.hacked);
        const floor = prepare(art.floor);
        const ceiling = prepare(art.ceiling);
        const floorSeam = ramp(FLOOR_SEAM);
        const ceilingSeam = ramp(CEILING_SEAM);
        const openness = occlusionTable();

        let image = null;
        let pixels = null;
        let wallStart = null; // per column, the first and one past the last row the wall covers
        let wallEnd = null;
        const strip = new Uint32Array(SIZE);  // one filtered texture column
        const weights = new Uint16Array(SIZE);

        function surfaceAt(scene, tile, x, y) {
            if (tile === GameMap.TILE.TERMINAL) {
                if (scene.isHacked(x, y)) return hacked;
                return terminals[Math.floor(scene.time / BLINK_MS) % terminals.length];
            }
            const hash = cellHash(x, y);
            // Cracks and vents only on every other cell, so two never sit side by side.
            if ((x + y) % 2 === 0 && hash % 14 < details.length) return details[hash % 14];
            return walls[(hash >>> 8) % walls.length];
        }

        /**
         * The texel in a plane texture `size` texels wide. u and v count 2^-32nds of the PERIOD
         * cells it covers, so that stepping along a row and wrapping are both integer work.
         */
        function planeTexel(u, v, size) {
            return (Math.imul(v >>> 8, size) >>> 24) * size + (Math.imul(u >>> 8, size) >>> 24);
        }

        /**
         * Floor and ceiling, a screen row at a time: every pixel in a row is the same distance
         * away. Runs after the walls and fills only what they left uncovered.
         */
        function drawPlanes(scene, width, height) {
            const camera = scene.camera;
            const mapWidth = scene.map.width;
            const mapHeight = scene.map.height;
            const masks = neighbourMasks(scene.map);
            const out = pixels;
            const starts = wallStart;
            const ends = wallEnd;
            const shading = openness;
            const mid = height / 2;
            const planeLength = Math.hypot(camera.planeX, camera.planeY);
            const unit = 4294967296 / PERIOD; // world units to texture coordinates
            // The ray through the first column, and how far it moves from one column to the next.
            const leftX = camera.dirX - camera.planeX;
            const leftY = camera.dirY - camera.planeY;
            const stepX = camera.planeX * 2 / width;
            const stepY = camera.planeY * 2 / width;

            for (let y = Math.floor(mid); y < height; y++) {
                const below = y + 0.5 - mid; // pixels below the horizon
                if (below <= 0) continue;    // the horizon row is always hidden by walls
                const distance = scene.wallScale / (2 * below);
                const across = SIZE * distance * planeLength * 2 / width; // texels per pixel
                const down = SIZE * distance / below;
                const level = mipLevel(Math.sqrt(across * down));
                const light = shadeIndex(distanceLight(distance));
                const size = (SIZE >> level) * PERIOD;
                const floorShades = floor[level];
                const ceilingShades = ceiling[level];

                // Where smoothing is needed, two samples on the pixel's diagonal are enough for the
                // low-contrast planes, and this is the bulk of the screen.
                const smooth = Math.max(across, down) > SMOOTH_ABOVE * (1 << level);
                const near = smooth ? scene.wallScale / (2 * below + 0.5) : distance;
                const far = scene.wallScale / (2 * below - 0.5);
                const sideX = smooth ? stepX / 4 : 0;
                const sideY = smooth ? stepY / 4 : 0;
                // Texture coordinates of each sample in the first column, and their step.
                const aU = ((camera.x + near * (leftX - sideX)) * unit) >>> 0;
                const aV = ((camera.y + near * (leftY - sideY)) * unit) >>> 0;
                const aStepU = (near * stepX * unit) | 0;
                const aStepV = (near * stepY * unit) | 0;
                const bU = ((camera.x + far * (leftX + sideX)) * unit) >>> 0;
                const bV = ((camera.y + far * (leftY + sideY)) * unit) >>> 0;
                const bStepU = (far * stepX * unit) | 0;
                const bStepV = (far * stepY * unit) | 0;

                // No pixel in this row reaches a seam from farther than this from a cell edge.
                const reachX = SEAM_HALF + distance * (Math.abs(stepX) + (Math.abs(leftX) + Math.abs(camera.planeX) * 2) / below) / 2;
                const reachY = SEAM_HALF + distance * (Math.abs(stepY) + (Math.abs(leftY) + Math.abs(camera.planeY) * 2) / below) / 2;

                const floorStart = y * width;
                const ceilingRow = height - 1 - y;
                const ceilingStart = ceilingRow * width;
                for (let x = 0; x < width; x++) {
                    const floorShows = y >= ends[x];
                    const ceilingShows = ceilingRow < starts[x];
                    if (!floorShows && !ceilingShows) continue;

                    const rayX = leftX + x * stepX;
                    const rayY = leftY + x * stepY;
                    const worldX = camera.x + distance * rayX;
                    const worldY = camera.y + distance * rayY;

                    let lit = light;
                    const cellX = Math.floor(worldX);
                    const cellY = Math.floor(worldY);
                    const mask = (cellX >= 0 && cellX < mapWidth && cellY >= 0 && cellY < mapHeight) ?
                        masks[cellY * mapWidth + cellX] : 0;
                    const inX = worldX - cellX;
                    const inY = worldY - cellY;
                    if (mask !== 0) { // only cells beside a wall have any shade to look up
                        const within = ((inY * AO_STEPS) | 0) * AO_STEPS + ((inX * AO_STEPS) | 0);
                        lit = (light * shading[mask * AO_STEPS * AO_STEPS + within] + 255) >> 8;
                    }

                    const floorShade = floorShades[lit];
                    const ceilingShade = ceilingShades[lit];
                    const a = planeTexel(aU + Math.imul(x, aStepU), aV + Math.imul(x, aStepV), size);
                    let floorColor = floorShade[a];
                    let ceilingColor = ceilingShade[a];
                    if (smooth) {
                        const b = planeTexel(bU + Math.imul(x, bStepU), bV + Math.imul(x, bStepV), size);
                        floorColor = blend(floorColor, floorShade[b]);
                        ceilingColor = blend(ceilingColor, ceilingShade[b]);
                    }

                    if (inX < reachX || inX > 1 - reachX || inY < reachY || inY > 1 - reachY) {
                        // The pixel's extent on the ground, along each map axis.
                        const coverX = seamCover(worldX, distance * (Math.abs(stepX) + Math.abs(rayX) / below));
                        const coverY = seamCover(worldY, distance * (Math.abs(stepY) + Math.abs(rayY) / below));
                        const cover = (coverX + coverY - coverX * coverY) * 256 | 0;
                        if (cover > 0) {
                            floorColor = mix(floorColor, floorSeam[lit], cover);
                            const fromGirder = Math.abs(worldY - PERIOD * Math.floor(worldY / PERIOD + 0.5));
                            if (fromGirder > GIRDER_HALF) ceilingColor = mix(ceilingColor, ceilingSeam[lit], cover);
                        }
                    }

                    if (floorShows) out[floorStart + x] = floorColor;
                    if (ceilingShows) out[ceilingStart + x] = ceilingColor;
                }
            }
        }

        /** Extra light on a wall at (x, y) from the nearest ceiling lamp. */
        function lampLight(map, x, y) {
            const middle = Math.floor(PERIOD / 2);
            const cellX = Math.round((x - middle - 0.5) / PERIOD) * PERIOD + middle;
            const cellY = Math.round((y - middle - 0.5) / PERIOD) * PERIOD + middle;
            if (!map.isFloor(cellX, cellY)) return 0;
            return LAMP_BOOST * Math.max(0, 1 - Math.hypot(x - cellX - 0.5, y - cellY - 0.5) / LAMP_REACH);
        }

        /**
         * Filters one screen column's share of a wall texture into `strip`, one colour per texel
         * row: every texel between u0 and u1 counts by how much of that span it covers.
         */
        function filterStrip(surface, size, u0, u1, firstRow, lastRow) {
            const first = Math.min(size - 1, u0 | 0);
            const last = Math.max(first, Math.min(size - 1, Math.ceil(u1) - 1));
            if (last - first < 2) { // the usual case up close: one texel, or a mix of two
                const t = last > first ? (u1 - last) / (u1 - u0) * 256 | 0 : 0;
                for (let row = firstRow; row <= lastRow; row++) {
                    const color = surface[row * size + first];
                    strip[row] = t ? mix(color, surface[row * size + last], t) : color;
                }
                return;
            }
            // Integer weights that add up to exactly 256.
            const scale = 256 / (u1 - u0);
            let done = 0;
            for (let u = first; u <= last; u++) {
                const upTo = u === last ? 256 : Math.round((u + 1 - u0) * scale);
                weights[u - first] = upTo - done;
                done = upTo;
            }
            for (let row = firstRow; row <= lastRow; row++) {
                let redBlue = 0;
                let green = 0;
                for (let u = first; u <= last; u++) {
                    const color = surface[row * size + u];
                    redBlue += (color & 0xff00ff) * weights[u - first];
                    green += (color & 0xff00) * weights[u - first];
                }
                strip[row] = (redBlue >>> 8 & 0xff00ff) | (green >>> 8 & 0xff00) | 0xff000000;
            }
        }

        /** One ray per screen column: step through the grid to the first wall and draw its slice. */
        function drawWalls(scene, width, height) {
            const camera = scene.camera;
            const map = scene.map;
            // How fast a wall's texture coordinate changes from one column to the next.
            const spread = Math.abs(camera.planeY * camera.dirX - camera.planeX * camera.dirY) * 2 / width;

            for (let x = 0; x < width; x++) {
                const cameraX = 2 * x / width - 1;
                const rayDirX = camera.dirX + camera.planeX * cameraX;
                const rayDirY = camera.dirY + camera.planeY * cameraX;

                let mapX = Math.floor(camera.x);
                let mapY = Math.floor(camera.y);
                const deltaDistX = (rayDirX === 0) ? 1e30 : Math.abs(1 / rayDirX);
                const deltaDistY = (rayDirY === 0) ? 1e30 : Math.abs(1 / rayDirY);
                const stepX = rayDirX < 0 ? -1 : 1;
                const stepY = rayDirY < 0 ? -1 : 1;
                let sideDistX = (rayDirX < 0 ? camera.x - mapX : mapX + 1 - camera.x) * deltaDistX;
                let sideDistY = (rayDirY < 0 ? camera.y - mapY : mapY + 1 - camera.y) * deltaDistY;
                let side = 0;
                let tile = GameMap.TILE.FLOOR;

                while (tile === GameMap.TILE.FLOOR) {
                    if (sideDistX < sideDistY) { sideDistX += deltaDistX; mapX += stepX; side = 0; }
                    else                       { sideDistY += deltaDistY; mapY += stepY; side = 1; }
                    tile = map.get(mapX, mapY);
                }

                const distance = Math.max(side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY, 1e-4);

                // The slice is centred on the horizon; only the part on screen is drawn.
                const sliceHeight = scene.wallScale / distance;
                const top = (height - sliceHeight) / 2;
                const start = Math.max(0, Math.ceil(top - 0.5));
                const end = Math.min(height, Math.ceil(top + sliceHeight - 0.5));
                wallStart[x] = start;
                wallEnd[x] = end;

                const hitX = camera.x + distance * rayDirX;
                const hitY = camera.y + distance * rayDirY;
                let wallX = side === 0 ? hitY : hitX;
                wallX -= Math.floor(wallX);

                const across = SIZE * distance * spread / Math.abs(side === 0 ? rayDirX : rayDirY);
                const down = SIZE / sliceHeight; // texels per pixel
                // Distance alone picks the mipmap; walls seen at a slant are filtered sideways below.
                const level = mipLevel(down * 4 / 3);
                const size = SIZE >> level;

                let light = distanceLight(distance) + lampLight(map, hitX, hitY);
                light = Math.min(1, light) * (side ? 0.72 : 1); // one pair of faces is darker
                const gap = Math.min(wallX, 1 - wallX); // to the nearer end of this face
                if (gap < CORNER_REACH) {
                    const towards = wallX < 0.5 ? -1 : 1;
                    const alongX = side === 0 ? 0 : towards;
                    const alongY = side === 0 ? towards : 0;
                    const frontX = side === 0 ? mapX - stepX : mapX;
                    const frontY = side === 0 ? mapY : mapY - stepY;
                    if (!map.isFloor(frontX + alongX, frontY + alongY)) {
                        light *= 1 - 0.4 * (1 - gap / CORNER_REACH); // inside corner
                    } else if (map.isFloor(mapX + alongX, mapY + alongY)) {
                        const pixel = across / SIZE;
                        const cover = Math.max(0, Math.min(1, EDGE_WIDTH / pixel, (EDGE_WIDTH - gap) / pixel + 0.5));
                        light *= 1 + 0.35 * cover; // outside corner catches the light
                    }
                }
                const surface = surfaceAt(scene, tile, mapX, mapY)[level][shadeIndex(light)];

                const mirrored = (side === 0 && rayDirX > 0) || (side === 1 && rayDirY < 0);
                const u = (mirrored ? 1 - wallX : wallX) * size;
                const halfU = across / (1 << level) / 2;

                const scale = size / sliceHeight;
                const footV = Math.min(1, scale);
                const rowAt = function(y) { return Math.max(0, (y + 0.5 - top) * scale - footV / 2); };
                filterStrip(surface, size, Math.max(0, u - halfU), Math.min(size, u + halfU),
                    Math.min(size - 1, rowAt(start) | 0), Math.min(size - 1, (rowAt(end - 1) | 0) + 1));

                for (let y = start; y < end; y++) {
                    const v = rowAt(y);
                    const row = Math.min(size - 1, v | 0);
                    const blendV = Math.max(0, v + footV - row - 1) / footV * 256 | 0;
                    let color = strip[row];
                    if (blendV) color = mix(color, strip[Math.min(size - 1, row + 1)], blendV);
                    pixels[y * width + x] = color;
                }
            }
        }

        return {
            render: function(scene) {
                const width = canvas.width;
                const height = canvas.height;
                if (!image || image.width !== width || image.height !== height) {
                    image = ctx.createImageData(width, height);
                    pixels = new Uint32Array(image.data.buffer);
                    wallStart = new Int32Array(width);
                    wallEnd = new Int32Array(width);
                }
                drawWalls(scene, width, height);
                drawPlanes(scene, width, height);
                ctx.putImageData(image, 0, 0);
            }
        };
    }

    window.RaycastView = { create: create };
})();
