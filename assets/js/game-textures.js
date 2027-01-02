/**
 * Secure Vault Breaker 3D — Pixel-art Textures
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * The raycaster's textures, drawn texel by texel at SIZE x SIZE so they stay crisp when a
 * wall fills the screen. The random speckle comes from fixed seeds, so the facility looks
 * the same on every load and in every browser.
 *
 * A texture is { rgb, glow }: rgb holds three bytes per texel, and glow holds one value per
 * texel from 0 (lit by the room) to 1 (gives off its own light, so distance barely dims it).
 *
 *   RaycastTextures.create() -> {
 *       walls:     [plain, ...]          stone blocks that tile with one another
 *       details:   [cracked, ..., vent]  rarer blocks that break up repetition
 *       terminals: [cursorOn, cursorOff] an unhacked terminal's two blink frames
 *       hacked,
 *       floor, ceiling                   PERIOD x PERIOD map cells, with a lamp in the middle
 *   }
 *
 * Floor and ceiling seams are not painted here; the view draws them so they stay smooth.
 */
(function() {
    const SIZE = 64;
    const PERIOD = 3; // map cells between one ceiling lamp and the next

    // Shapes of the pits in the stone, as texel offsets.
    const PITS = [[[0, 0]], [[0, 0], [1, 0]], [[0, 0], [1, 0], [1, 1]], [[1, 0], [0, 1]], [[0, 0], [1, 1], [2, 1]]];

    // Warm stone against cool steel, so walls stand apart from the floor and ceiling.
    const STONE = [122, 112, 102];
    const MORTAR = [44, 37, 34];
    // Ordered-dither thresholds, which give light falloff a retro stipple instead of smooth rings.
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

    // Narrow 7-row glyphs, one string of bits per row. They are narrow so that "TERMINAL" still
    // fits on a portrait phone, which sees little more than 38 texels of a wall up close.
    const FONT = {
        A: ['0110', '1001', '1001', '1111', '1001', '1001', '1001'],
        C: ['0111', '1000', '1000', '1000', '1000', '1000', '0111'],
        D: ['1110', '1001', '1001', '1001', '1001', '1001', '1110'],
        E: ['1111', '1000', '1000', '1110', '1000', '1000', '1111'],
        H: ['1001', '1001', '1001', '1111', '1001', '1001', '1001'],
        I: ['111', '010', '010', '010', '010', '010', '111'],
        K: ['1001', '1001', '1010', '1100', '1010', '1001', '1001'],
        L: ['1000', '1000', '1000', '1000', '1000', '1000', '1111'],
        M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
        N: ['1001', '1101', '1101', '1011', '1011', '1001', '1001'],
        O: ['0110', '1001', '1001', '1001', '1001', '1001', '0110'],
        R: ['1110', '1001', '1001', '1110', '1100', '1010', '1001'],
        T: ['111', '010', '010', '010', '010', '010', '010']
    };

    /** Small deterministic random generator (mulberry32), returning values in [0, 1). */
    function random(seed) {
        return function() {
            seed = (seed + 0x6D2B79F5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function create(size) {
        const side = size || SIZE;
        return { size: side, rgb: new Uint8ClampedArray(side * side * 3), glow: new Float32Array(side * side) };
    }

    function copy(tex) {
        return { size: tex.size, rgb: tex.rgb.slice(), glow: tex.glow.slice() };
    }

    function index(tex, x, y) {
        const size = tex.size;
        return ((y % size + size) % size) * size + (x % size + size) % size; // wraps, so patterns tile
    }

    function put(tex, x, y, color, glow) {
        const i = index(tex, x, y);
        tex.rgb[i * 3] = color[0];
        tex.rgb[i * 3 + 1] = color[1];
        tex.rgb[i * 3 + 2] = color[2];
        tex.glow[i] = glow || 0;
    }

    function rect(tex, x, y, w, h, color, glow) {
        for (let v = y; v < y + h; v++) {
            for (let u = x; u < x + w; u++) put(tex, u, v, color, glow);
        }
    }

    /** Multiplies the brightness of a region (below 1 darkens, above 1 lightens). */
    function tint(tex, x, y, w, h, factor) {
        for (let v = y; v < y + h; v++) {
            for (let u = x; u < x + w; u++) {
                const i = index(tex, u, v) * 3;
                tex.rgb[i] *= factor;
                tex.rgb[i + 1] *= factor;
                tex.rgb[i + 2] *= factor;
            }
        }
    }

    /** Adds up to +/- amount of per-texel brightness noise, in a few distinct steps. */
    function speckle(tex, x, y, w, h, amount, rand) {
        for (let v = y; v < y + h; v++) {
            for (let u = x; u < x + w; u++) {
                const d = Math.round((rand() - 0.5) * 4) * amount / 2;
                const i = index(tex, u, v) * 3;
                tex.rgb[i] += d;
                tex.rgb[i + 1] += d;
                tex.rgb[i + 2] += d;
            }
        }
    }

    /** One-texel lit top/left and shadowed bottom/right edges around a region. */
    function bevel(tex, x, y, w, h, light, dark) {
        rect(tex, x, y, w, 1, light);
        rect(tex, x, y, 1, h, light);
        rect(tex, x, y + h - 1, w, 1, dark);
        rect(tex, x + w - 1, y + 1, 1, h - 1, dark);
    }

    /** Writes a string one texel apart, centred across the tile. */
    function text(tex, string, y, color, glow) {
        const glyphs = [...string].map(function(ch) { return FONT[ch]; });
        const width = glyphs.reduce(function(total, glyph) { return total + glyph[0].length + 1; }, -1);
        let x = (SIZE - width) >> 1;
        glyphs.forEach(function(glyph) {
            glyph.forEach(function(row, v) {
                for (let u = 0; u < row.length; u++) {
                    if (row[u] === '1') put(tex, x + u, y + v, color, glow);
                }
            });
            x += glyph[0].length + 1;
        });
    }

    /**
     * Four courses of staggered, bevelled stone blocks that tile in both directions. Each seed
     * gives different stones, except for the blocks that straddle the tile's edge: those are the
     * same for every seed, so any two variants still meet cleanly side by side.
     */
    function stoneWall(seed) {
        const tex = create();
        const own = random(seed);
        rect(tex, 0, 0, SIZE, SIZE, MORTAR);
        speckle(tex, 0, 0, SIZE, SIZE, 6, random(7));
        for (let course = 0; course < 4; course++) {
            const y = course * 16 + 1;
            for (let n = 0; n < 2; n++) {
                const x = n * 32 + (course % 2) * 16 + 1;
                const rand = x + 31 > SIZE ? random(100 + course) : own;
                // Each stone gets its own lightness, and leans a little warmer or cooler.
                const lightness = Math.round((rand() - 0.5) * 24);
                const warmth = Math.round((rand() - 0.3) * 8);
                const base = [STONE[0] + lightness + warmth, STONE[1] + lightness, STONE[2] + lightness - warmth];
                rect(tex, x, y, 31, 15, base);
                // Broad mottling first, then fine grain, so the stone is not flat up close.
                for (let i = 0; i < 7; i++) {
                    const w = 3 + Math.floor(rand() * 8);
                    const h = 2 + Math.floor(rand() * 4);
                    tint(tex, x + Math.floor(rand() * (31 - w)), y + Math.floor(rand() * (15 - h)), w, h,
                        rand() < 0.5 ? 0.92 : 1.07);
                }
                speckle(tex, x, y, 31, 15, 9, rand);
                tint(tex, x, y, 31, 1, 1.32);
                tint(tex, x, y + 1, 1, 13, 1.22);
                tint(tex, x, y + 14, 31, 1, 0.64);
                tint(tex, x + 30, y + 1, 1, 13, 0.72);
                // Knocked-off corners.
                put(tex, x, y, MORTAR);
                put(tex, x + 30, y, MORTAR);
                put(tex, x, y + 14, MORTAR);
                put(tex, x + 30, y + 14, MORTAR);
                // A few pits of differing shapes, each lit along its lower edge.
                for (let i = 0; i < 2 + Math.floor(rand() * 2); i++) {
                    const px = x + 3 + Math.floor(rand() * 23);
                    const py = y + 3 + Math.floor(rand() * 8);
                    PITS[Math.floor(rand() * PITS.length)].forEach(function(at) {
                        tint(tex, px + at[0], py + at[1], 1, 1, 0.74);
                        tint(tex, px + at[0], py + at[1] + 1, 1, 1, 1.14);
                    });
                }
                // Chips out of the top and bottom edges, so the blocks are not ruled straight.
                for (let i = 0; i < 3; i++) {
                    const px = x + 2 + Math.floor(rand() * 25);
                    const edge = rand() < 0.5 ? y : y + 14;
                    rect(tex, px, edge, 1 + Math.floor(rand() * 2), 1, MORTAR);
                }
            }
        }
        // Shadow gathering under the ceiling.
        [0.55, 0.74, 0.88].forEach(function(factor, y) { tint(tex, 0, y, SIZE, 1, factor); });
        skirting(tex);
        return tex;
    }

    /** A steel kick plate along the foot of a wall, which grounds it on the floor. */
    function skirting(tex) {
        const rand = random(13);
        rect(tex, 0, 58, SIZE, 1, [30, 27, 27]);
        rect(tex, 0, 59, SIZE, 5, [62, 67, 76]);
        speckle(tex, 0, 59, SIZE, 5, 5, rand);
        rect(tex, 0, 59, SIZE, 1, [124, 132, 146]);
        rect(tex, 0, 63, SIZE, 1, [28, 30, 36]);
        [4, 28, 36, 60].forEach(function(x) {
            put(tex, x, 61, [150, 156, 168]);
            put(tex, x, 62, [34, 36, 42]);
        });
    }

    /** A jagged fissure through the given points, with its lower lip catching the light. */
    function fissure(tex, points, rand) {
        for (let n = 1; n < points.length; n++) {
            const from = points[n - 1];
            const to = points[n];
            const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
            for (let i = 0; i <= steps; i++) {
                const jitter = rand() < 0.18 ? (rand() < 0.5 ? -1 : 1) : 0;
                const x = Math.round(from[0] + (to[0] - from[0]) * i / steps) + jitter;
                const y = Math.round(from[1] + (to[1] - from[1]) * i / steps);
                put(tex, x, y, [60, 52, 47]);
                tint(tex, x + 1, y, 1, 1, 1.18);
            }
        }
    }

    /** A wall with a fissure running through one block, following the given branches. */
    function crackedWall(wall, branches) {
        const tex = copy(wall);
        const rand = random(23);
        branches.forEach(function(points) { fissure(tex, points, rand); });
        return tex;
    }

    function ventedWall(wall) {
        const tex = copy(wall);
        rect(tex, 19, 36, 26, 18, [24, 24, 28]);
        rect(tex, 20, 37, 24, 16, [82, 86, 94]);
        bevel(tex, 20, 37, 24, 16, [132, 136, 146], [40, 42, 48]);
        for (let y = 40; y < 51; y += 3) {
            rect(tex, 23, y, 18, 2, [14, 14, 18]);
            rect(tex, 23, y + 2, 18, 1, [118, 122, 132]);
        }
        tint(tex, 20, 54, 26, 2, 0.7);
        return tex;
    }

    /**
     * A terminal cabinet bolted to the stone wall: recessed CRT over a keyboard shelf that juts
     * out. The screen text sits near the middle of the tile so it reads even at point-blank range.
     */
    function terminal(wall, look) {
        const tex = copy(wall);
        const rand = random(41);

        rect(tex, 3, 5, 58, 56, [18, 20, 24]);
        rect(tex, 4, 6, 56, 54, [76, 84, 94]);
        speckle(tex, 4, 6, 56, 54, 4, rand);
        bevel(tex, 4, 6, 56, 54, [134, 144, 158], [38, 42, 50]);
        [6, 56].forEach(function(x) {
            rect(tex, x, 7, 2, 2, [176, 182, 194]);
            put(tex, x + 1, 8, [50, 54, 62]);
        });
        // The shadow the cabinet throws on the wall around it.
        tint(tex, 4, 61, 59, 2, 0.55);
        tint(tex, 61, 7, 2, 54, 0.55);

        // Recess, then the curved glass.
        bevel(tex, 5, 10, 54, 38, [34, 38, 46], [140, 150, 164]);
        rect(tex, 6, 11, 52, 36, [8, 10, 12]);
        for (let y = 12; y < 46; y++) {
            for (let x = 7; x < 57; x++) {
                const dx = (x - 31.5) / 25;
                const dy = (y - 28.5) / 17;
                const vignette = 1 - 0.3 * (dx * dx + dy * dy);
                const line = (y % 2) ? 0.86 : 1;
                put(tex, x, y, look.back.map(function(c) { return c * vignette * line; }), 0.7);
            }
        }
        [[7, 12, 1, 1], [56, 12, -1, 1], [7, 45, 1, -1], [56, 45, -1, -1]].forEach(function(c) {
            [[0, 0], [1, 0], [0, 1]].forEach(function(d) {
                put(tex, c[0] + d[0] * c[2], c[1] + d[1] * c[3], [8, 10, 12]);
            });
        });

        // A status line, faint lines of log, and the reflection on the glass.
        [[9, 2], [12, 4], [17, 1], [19, 5], [26, 3]].forEach(function(span) {
            rect(tex, span[0], 15, span[1], 2, look.dim, 0.75);
        });
        rect(tex, 50, 15, 2, 2, look.bright, 1);
        rect(tex, 53, 15, 2, 2, look.dim, 0.75);
        rect(tex, 9, 19, 46, 1, look.dim, 0.75);
        [[9, 3], [13, 7], [21, 2], [25, 5]].forEach(function(span) { rect(tex, span[0], 22, span[1], 1, look.dim, 0.7); });
        [[9, 2], [12, 6]].forEach(function(span) { rect(tex, span[0], 44, span[1], 1, look.dim, 0.7); });

        look.draw(tex);

        for (let i = 0; i < 8; i++) tint(tex, 53 - i, 33 + i, 3, 1, 1.35);

        // The keyboard shelf: its lit top widens towards the front, with a lip and shadow below.
        rect(tex, 6, 48, 52, 1, [30, 33, 40]);
        for (let y = 49; y < 56; y++) {
            const grow = Math.floor((y - 49) / 2);
            rect(tex, 9 - grow, y, 46 + 2 * grow, 1, [92, 101, 116]);
        }
        speckle(tex, 9, 49, 46, 7, 4, rand);
        [50, 52, 54].forEach(function(y, row) {
            for (let i = 0; i < 11; i++) {
                const x = 11 + i * 4 - row;
                rect(tex, x, y, 3, 1, [188, 194, 206]);
                rect(tex, x, y + 1, 3, 1, [40, 44, 54]);
            }
        });
        rect(tex, 5, 56, 54, 1, [164, 174, 190]);
        rect(tex, 5, 57, 54, 2, [56, 62, 74]);
        rect(tex, 51, 57, 4, 2, look.bright, 1);
        tint(tex, 6, 59, 52, 2, 0.45);
        return tex;
    }

    function openTerminal(wall, cursor) {
        const bright = [84, 255, 104];
        const dim = [30, 128, 52];
        return terminal(wall, {
            back: [10, 48, 22],
            bright: bright,
            dim: dim,
            draw: function(tex) {
                text(tex, 'TERMINAL', 25, bright, 1);
                // The four digits still to be cracked, with a blinking cursor on the first.
                [16, 25, 34, 43].forEach(function(x) { rect(tex, x, 42, 6, 1, dim, 0.85); });
                if (cursor) rect(tex, 17, 35, 4, 6, bright, 1);
            }
        });
    }

    function hackedTerminal(wall) {
        const bright = [255, 76, 68];
        const dim = [134, 30, 34];
        return terminal(wall, {
            back: [56, 10, 14],
            bright: bright,
            dim: dim,
            draw: function(tex) {
                text(tex, 'HACKED', 25, bright, 1);
                text(tex, 'ROOT', 36, [206, 54, 52], 0.85);
            }
        });
    }

    /** One deck plate, a map cell across, so movement and distance are easy to read. */
    function floorPlate(seed) {
        const tex = create();
        rect(tex, 0, 0, SIZE, SIZE, [56, 61, 70]);
        speckle(tex, 0, 0, SIZE, SIZE, 5, random(seed));
        bevel(tex, 2, 2, 60, 60, [63, 69, 79], [49, 53, 62]);
        // Raised tread bars, turned one way and then the other: shadows first, then the bars.
        [[[45, 49, 58], 1], [[66, 72, 83], 0]].forEach(function(pass) {
            for (let v = 0; v < 4; v++) {
                for (let u = 0; u < 4; u++) {
                    for (let i = 0; i < 5; i++) {
                        const x = 10 + u * 12 + i + pass[1];
                        const y = 10 + v * 12 + ((u + v) % 2 ? 4 - i : i) + pass[1] * 2;
                        rect(tex, x, y, 2, i === 0 || i === 4 ? 1 : 2, pass[0]);
                        if (!pass[1]) put(tex, x, y, [75, 82, 95]);
                    }
                }
            }
        });
        [[5, 5], [56, 5], [5, 56], [56, 56]].forEach(function(at) {
            rect(tex, at[0] + 1, at[1] + 1, 3, 3, [32, 35, 42]);
            rect(tex, at[0], at[1], 3, 3, [84, 92, 106]);
            put(tex, at[0], at[1], [126, 136, 152]);
        });
        return tex;
    }

    /** Copies a whole tile into a larger texture. */
    function paste(tex, tile, atX, atY) {
        for (let y = 0; y < tile.size; y++) {
            for (let x = 0; x < tile.size; x++) {
                const from = index(tile, x, y);
                const to = index(tex, atX + x, atY + y);
                for (let c = 0; c < 3; c++) tex.rgb[to * 3 + c] = tile.rgb[from * 3 + c];
                tex.glow[to] = tile.glow[from];
            }
        }
    }

    /**
     * Adds warm lamplight around the middle of a texture. The light is added, not multiplied,
     * so it warms a surface without exaggerating its detail. The falloff is dithered, and lit
     * texels glow a little, so pools of light still read far down a corridor.
     */
    function lightPool(tex, radius, strength) {
        const middle = tex.size / 2 - 0.5;
        for (let y = 0; y < tex.size; y++) {
            for (let x = 0; x < tex.size; x++) {
                const falloff = Math.max(0, 1 - Math.hypot(x - middle, y - middle) / radius);
                const dither = BAYER[(y % 4) * 4 + x % 4] / 16;
                const k = Math.floor(Math.pow(falloff, 1.3) * 16 + dither) / 16;
                const i = index(tex, x, y);
                tex.rgb[i * 3] += strength * k * 62;
                tex.rgb[i * 3 + 1] += strength * k * 45;
                tex.rgb[i * 3 + 2] += strength * k * 18;
                tex.glow[i] = 0.4 * k;
            }
        }
    }

    function floorTexture() {
        const tex = create(SIZE * PERIOD);
        for (let v = 0; v < PERIOD; v++) {
            for (let u = 0; u < PERIOD; u++) paste(tex, floorPlate(59 + v * PERIOD + u), u * SIZE, v * SIZE);
        }
        // A drain grate in one corner cell of each repeat.
        const x = SIZE * 2 + 16;
        rect(tex, x, 16, 32, 32, [84, 92, 106]);
        rect(tex, x + 2, 18, 28, 28, [22, 24, 30]);
        for (let y = 21; y < 45; y += 6) rect(tex, x + 4, y, 24, 2, [76, 83, 96]);
        lightPool(tex, SIZE * 1.15, 1);
        return tex;
    }

    /** Ceiling panels with a steel girder every PERIOD cells and a lamp midway between. */
    function ceilingTexture() {
        const size = SIZE * PERIOD;
        const tex = create(size);
        rect(tex, 0, 0, size, size, [40, 45, 57]);
        speckle(tex, 0, 0, size, size, 4, random(71));
        for (let y = 0; y < size; y += SIZE) {
            for (let x = 0; x < size; x += SIZE) bevel(tex, x + 3, y + 3, SIZE - 6, SIZE - 6, [50, 56, 70], [29, 33, 43]);
        }
        rect(tex, 0, -6, size, 12, [30, 33, 42]);
        rect(tex, 0, -6, size, 2, [60, 66, 80]);
        rect(tex, 0, 4, size, 2, [18, 20, 27]);
        for (let x = 6; x < size; x += 16) {
            rect(tex, x, -2, 3, 3, [72, 78, 92]);
            put(tex, x + 2, 0, [16, 18, 24]);
        }
        lightPool(tex, SIZE * 0.85, 0.8);
        const left = size / 2 - 18;
        const top = size / 2 - 12;
        rect(tex, left, top, 36, 24, [20, 22, 26]);
        rect(tex, left + 2, top + 2, 32, 20, [104, 106, 112]);
        bevel(tex, left + 2, top + 2, 32, 20, [140, 142, 148], [52, 54, 60]);
        rect(tex, left + 5, top + 5, 26, 14, [246, 220, 160], 0.65);
        rect(tex, left + 5, top + 8, 26, 2, [255, 244, 210], 0.65);
        rect(tex, left + 5, top + 14, 26, 2, [255, 244, 210], 0.65);
        rect(tex, left + 17, top + 5, 2, 14, [150, 126, 88], 0.65);
        return tex;
    }

    window.RaycastTextures = {
        SIZE: SIZE,
        PERIOD: PERIOD,
        create: function() {
            const walls = [stoneWall(7), stoneWall(17), stoneWall(31)];
            const wall = walls[0];
            return {
                walls: walls,
                details: [
                    crackedWall(walls[0], [[[23, 33], [21, 37], [17, 40], [16, 44], [12, 47]], [[17, 40], [20, 42]]]),
                    crackedWall(walls[2], [[[62, 4], [57, 5], [52, 9], [49, 10], [45, 15]], [[52, 9], [53, 12]]]),
                    ventedWall(walls[1])
                ],
                terminals: [openTerminal(wall, true), openTerminal(wall, false)],
                hacked: hackedTerminal(wall),
                floor: floorTexture(),
                ceiling: ceilingTexture()
            };
        }
    };
})();
