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
 * Up close, texels stay hard-edged. Once a texel shrinks below two pixels, each pixel takes
 * several samples, from a smaller mipmap when far away, which keeps thin details (screen
 * text, mortar, floor seams) from breaking up and shimmering.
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
    const LEVELS = 4;      // mipmaps of 64, 32, 16 and 8 texels, so far walls don't shimmer
    const SHADES = 32;     // brightness steps, precomputed so drawing is a table lookup
    const FOG = [6, 7, 10];
    const GLOW_STRENGTH = 0.8;
    const BLINK_MS = 500;
    const SMOOTH_ABOVE = 0.5; // texels per pixel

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
    function prepare(tex, size) {
        const levels = [];
        let mip = tex;
        for (let level = 0; level < LEVELS; level++) {
            if (level > 0) mip = halve(mip, size >> (level - 1));
            const shades = [];
            for (let s = 0; s < SHADES; s++) shades.push(shade(mip, s / (SHADES - 1)));
            levels.push(shades);
        }
        return levels;
    }

    /** The sharpest mip level with fewer than two of its texels per screen pixel. */
    function mipLevel(texelsPerPixel) {
        return Math.max(0, Math.min(LEVELS - 1, Math.floor(Math.log2(texelsPerPixel))));
    }

    /** The average of two packed colours, channel by channel. */
    function blend(a, b) {
        return (a & b) + (((a ^ b) & 0xfefefefe) >>> 1);
    }

    function shadeIndex(distance, side) {
        let light = Math.max(0.28, Math.min(1, 1.08 - 0.07 * distance));
        if (side) light *= 0.7; // one pair of faces is darker, so corners stand out
        return Math.round(light * (SHADES - 1));
    }

    /** A fixed pseudo-random number per map cell, used to vary the stonework. */
    function cellHash(x, y) {
        let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        return (n ^ (n >>> 16)) >>> 0;
    }

    function hasLamp(x, y) {
        return x % 3 === 1 && y % 3 === 1;
    }

    function create(canvas) {
        const ctx = canvas.getContext('2d', { alpha: false });
        const art = RaycastTextures.create();
        const SIZE = RaycastTextures.SIZE;
        const ready = function(tex) { return prepare(tex, SIZE); };
        const walls = art.walls.map(ready);
        const terminals = art.terminals.map(ready);
        const hacked = ready(art.hacked);
        const floor = ready(art.floor);
        const litFloor = ready(art.litFloor);
        const ceiling = ready(art.ceiling);
        const lamp = ready(art.lamp);

        let image = null;
        let pixels = null;
        // What the floor and ceiling look like on the screen row being drawn.
        const floorRow = { size: 0, shift: 0, surface: null, lamp: null };
        const ceilingRow = { size: 0, shift: 0, surface: null, lamp: null };

        function surfaceAt(scene, tile, x, y) {
            if (tile === GameMap.TILE.TERMINAL) {
                if (scene.isHacked(x, y)) return hacked;
                return terminals[Math.floor(scene.time / BLINK_MS) % terminals.length];
            }
            const variant = cellHash(x, y) % 12;
            return walls[variant === 0 || variant === 1 ? 1 : variant === 2 ? 2 : 0];
        }

        /** The colour of the floor or ceiling at a world position; lamp cells have their own look. */
        function planeColor(row, worldX, worldY) {
            const u = Math.floor(worldX * row.size);
            const v = Math.floor(worldY * row.size);
            const lamp = hasLamp(u >> row.shift, v >> row.shift);
            return (lamp ? row.lamp : row.surface)[(v & (row.size - 1)) * row.size + (u & (row.size - 1))];
        }

        /** Floor and ceiling, a screen row at a time: every pixel in a row is the same distance away. */
        function drawPlanes(scene, width, height) {
            const camera = scene.camera;
            const mid = height / 2;
            const planeLength = Math.hypot(camera.planeX, camera.planeY);
            // How far the ray moves from one column to the next.
            const stepX = camera.planeX * 2 / width;
            const stepY = camera.planeY * 2 / width;

            for (let y = Math.floor(mid); y < height; y++) {
                const below = y + 0.5 - mid; // pixels below the horizon
                if (below <= 0) continue;    // the horizon row is always hidden by walls
                const distance = scene.wallScale / (2 * below);
                const across = SIZE * distance * planeLength * 2 / width; // texels per pixel
                const down = SIZE * distance / below;
                const level = mipLevel(Math.sqrt(across * down));
                const light = shadeIndex(distance, 0);
                floorRow.size = ceilingRow.size = SIZE >> level;
                floorRow.shift = ceilingRow.shift = Math.log2(SIZE) - level;
                floorRow.surface = floor[level][light];
                floorRow.lamp = litFloor[level][light];
                ceilingRow.surface = ceiling[level][light];
                ceilingRow.lamp = lamp[level][light];

                // Where smoothing is needed, two samples on the pixel's diagonal are enough for the
                // low-contrast planes, and this is the bulk of the screen.
                const smooth = Math.max(across, down) > SMOOTH_ABOVE * (1 << level);
                const near = smooth ? scene.wallScale / (2 * below + 0.5) : distance;
                const far = smooth ? scene.wallScale / (2 * below - 0.5) : distance;
                const sideX = stepX / 4;
                const sideY = stepY / 4;

                let rayX = camera.dirX - camera.planeX; // the ray through the row's first column
                let rayY = camera.dirY - camera.planeY;
                const floorStart = y * width;
                const ceilingStart = (height - 1 - y) * width;
                for (let x = 0; x < width; x++) {
                    if (smooth) {
                        const ax = camera.x + near * (rayX - sideX), ay = camera.y + near * (rayY - sideY);
                        const bx = camera.x + far * (rayX + sideX), by = camera.y + far * (rayY + sideY);
                        pixels[floorStart + x] = blend(planeColor(floorRow, ax, ay), planeColor(floorRow, bx, by));
                        pixels[ceilingStart + x] = blend(planeColor(ceilingRow, ax, ay), planeColor(ceilingRow, bx, by));
                    } else {
                        const worldX = camera.x + distance * rayX;
                        const worldY = camera.y + distance * rayY;
                        pixels[floorStart + x] = planeColor(floorRow, worldX, worldY);
                        pixels[ceilingStart + x] = planeColor(ceilingRow, worldX, worldY);
                    }
                    rayX += stepX;
                    rayY += stepY;
                }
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

                let wallX = side === 0 ? camera.y + distance * rayDirY : camera.x + distance * rayDirX;
                wallX -= Math.floor(wallX);

                const across = SIZE * distance * spread / Math.abs(side === 0 ? rayDirX : rayDirY);
                const down = SIZE / sliceHeight; // texels per pixel
                const level = mipLevel(Math.max(down, across / 2));
                const size = SIZE >> level;
                const mirrored = (side === 0 && rayDirX > 0) || (side === 1 && rayDirY < 0);
                const textureColumn = function(position) {
                    const u = Math.max(0, Math.min(size - 1, Math.floor(position * size)));
                    return mirrored ? size - u - 1 : u;
                };

                const surface = surfaceAt(scene, tile, mapX, mapY)[level][shadeIndex(distance, side)];
                const scale = size / sliceHeight;
                if (Math.max(across, down) > SMOOTH_ABOVE * (1 << level)) {
                    const left = textureColumn(wallX - across / (4 * SIZE));
                    const right = textureColumn(wallX + across / (4 * SIZE));
                    for (let y = start; y < end; y++) {
                        const upper = Math.max(0, (y + 0.25 - top) * scale | 0) * size;
                        const lower = Math.min(size - 1, (y + 0.75 - top) * scale | 0) * size;
                        pixels[y * width + x] = blend(
                            blend(surface[upper + left], surface[upper + right]),
                            blend(surface[lower + left], surface[lower + right]));
                    }
                } else {
                    const texX = textureColumn(wallX);
                    for (let y = start; y < end; y++) {
                        const texY = (y + 0.5 - top) * scale | 0;
                        pixels[y * width + x] = surface[texY * size + texX];
                    }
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
                }
                drawPlanes(scene, width, height);
                drawWalls(scene, width, height);
                ctx.putImageData(image, 0, 0);
            }
        };
    }

    window.RaycastView = { create: create };
})();
