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
 *       walls:     [plain, cracked, vented]   stone blocks; variants break up repetition
 *       terminals: [cursorOn, cursorOff]      an unhacked terminal's two blink frames
 *       hacked, floor, litFloor, ceiling, lamp
 *   }
 */
(function() {
    const SIZE = 64;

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

    function create() {
        return { rgb: new Uint8ClampedArray(SIZE * SIZE * 3), glow: new Float32Array(SIZE * SIZE) };
    }

    function copy(tex) {
        return { rgb: tex.rgb.slice(), glow: tex.glow.slice() };
    }

    function index(x, y) {
        return (y & (SIZE - 1)) * SIZE + (x & (SIZE - 1)); // wraps, so patterns tile
    }

    function put(tex, x, y, color, glow) {
        const i = index(x, y);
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
                const i = index(u, v) * 3;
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
                const i = index(u, v) * 3;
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

    function shadeColor(color, delta) {
        return [color[0] + delta, color[1] + delta, color[2] + delta];
    }

    /** Four courses of staggered, bevelled stone blocks that tile in both directions. */
    function stoneWall() {
        const tex = create();
        const rand = random(7);
        rect(tex, 0, 0, SIZE, SIZE, MORTAR);
        speckle(tex, 0, 0, SIZE, SIZE, 6, rand);
        for (let course = 0; course < 4; course++) {
            const y = course * 16 + 1;
            for (let n = 0; n < 2; n++) {
                const x = n * 32 + (course % 2) * 16 + 1;
                const base = shadeColor(STONE, Math.round((rand() - 0.5) * 22));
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
                for (let i = 0; i < 3; i++) {
                    const px = x + 3 + Math.floor(rand() * 24);
                    const py = y + 3 + Math.floor(rand() * 8);
                    const w = 1 + Math.floor(rand() * 2.6);
                    tint(tex, px, py, w, 1, 0.68);
                    tint(tex, px, py + 1, w, 1, 1.17);
                    if (rand() < 0.4) tint(tex, px + w, py - 1, 1, 1, 0.74);
                }
            }
        }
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
                const jitter = rand() < 0.3 ? (rand() < 0.5 ? -1 : 1) : 0;
                const x = Math.round(from[0] + (to[0] - from[0]) * i / steps) + jitter;
                const y = Math.round(from[1] + (to[1] - from[1]) * i / steps);
                put(tex, x, y, [50, 43, 40]);
                tint(tex, x + 1, y, 1, 1, 1.22);
            }
        }
    }

    function crackedWall(wall) {
        const tex = copy(wall);
        const rand = random(23);
        fissure(tex, [[45, 17], [41, 22], [43, 28], [36, 33], [37, 40], [32, 46]], rand);
        fissure(tex, [[43, 28], [49, 33], [50, 37]], rand);
        fissure(tex, [[36, 33], [29, 35]], rand);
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
     * A terminal cabinet bolted to the stone wall: recessed CRT, keyboard and status lamp.
     * The screen text sits near the middle of the tile so it reads even at point-blank range.
     */
    function terminal(wall, look) {
        const tex = copy(wall);
        const rand = random(41);

        tint(tex, 6, 60, 56, 2, 0.5); // shadow the cabinet throws on the wall
        tint(tex, 60, 8, 2, 52, 0.5);
        rect(tex, 3, 5, 58, 56, [18, 20, 24]);
        rect(tex, 4, 6, 56, 54, [76, 84, 94]);
        speckle(tex, 4, 6, 56, 54, 4, rand);
        bevel(tex, 4, 6, 56, 54, [134, 144, 158], [38, 42, 50]);
        [[6, 8], [56, 8], [6, 56], [56, 56]].forEach(function(at) {
            rect(tex, at[0], at[1], 2, 2, [176, 182, 194]);
            put(tex, at[0] + 1, at[1] + 1, [50, 54, 62]);
        });

        // Recess, then the glass.
        bevel(tex, 5, 10, 54, 38, [34, 38, 46], [140, 150, 164]);
        rect(tex, 6, 11, 52, 36, [8, 10, 12]);
        for (let y = 12; y < 46; y++) {
            for (let x = 7; x < 57; x++) {
                const dx = (x - 31.5) / 25;
                const dy = (y - 28.5) / 17;
                const vignette = 1 - 0.28 * (dx * dx + dy * dy);
                const line = (y % 2) ? 0.72 : 1;
                put(tex, x, y, look.back.map(function(c) { return c * vignette * line; }), 0.7);
            }
        }

        // Title bar with three window pips.
        rect(tex, 9, 15, 46, 4, look.dim, 0.75);
        [11, 15, 19].forEach(function(x) { rect(tex, x, 16, 2, 2, look.back, 0.7); });

        look.draw(tex);

        // Keyboard.
        rect(tex, 9, 49, 41, 9, [30, 33, 40]);
        bevel(tex, 9, 49, 41, 9, [22, 24, 30], [120, 128, 142]);
        for (let i = 0; i < 9; i++) {
            [50, 53].forEach(function(y) {
                rect(tex, 11 + i * 4 + (y === 53 ? 1 : 0), y, 3, 2, [158, 164, 176]);
                rect(tex, 11 + i * 4 + (y === 53 ? 1 : 0), y + 2, 3, 1, [74, 78, 88]);
            });
        }
        rect(tex, 20, 56, 19, 1, [158, 164, 176]);

        // Status lamp.
        rect(tex, 52, 50, 5, 5, [24, 26, 30]);
        rect(tex, 53, 51, 3, 3, look.bright, 1);
        put(tex, 53, 51, [230, 240, 230], 1);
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

    /** Dark steel deck plate, one per map cell, so movement and distance are easy to read. */
    function floorPlate() {
        const tex = create();
        const rand = random(59);
        rect(tex, 0, 0, SIZE, SIZE, [56, 61, 70]);
        speckle(tex, 0, 0, SIZE, SIZE, 5, rand);
        for (let v = 0; v < 6; v++) {
            for (let u = 0; u < 6; u++) {
                const x = 8 + u * 9;
                const y = 8 + v * 9;
                const flip = (u + v) % 2;
                for (let i = 0; i < 4; i++) {
                    const px = x + (flip ? 3 - i : i);
                    put(tex, px, y + i, [67, 73, 84]);
                    put(tex, px, y + i + 1, [46, 50, 58]);
                }
            }
        }
        bevel(tex, 1, 1, 63, 63, [78, 85, 98], [40, 44, 52]);
        rect(tex, 0, 0, SIZE, 1, [24, 27, 34]);
        rect(tex, 0, 0, 1, SIZE, [24, 27, 34]);
        [[4, 4], [58, 4], [4, 58], [58, 58]].forEach(function(at) {
            rect(tex, at[0], at[1], 2, 2, [102, 110, 124]);
            put(tex, at[0] + 1, at[1] + 1, [46, 50, 60]);
            rect(tex, at[0], at[1] + 2, 3, 1, [32, 35, 42]);
        });
        return tex;
    }

    function ceilingPanels() {
        const tex = create();
        const rand = random(71);
        rect(tex, 0, 0, SIZE, SIZE, [38, 43, 55]);
        speckle(tex, 0, 0, SIZE, SIZE, 4, rand);
        [0, 32].forEach(function(x) {
            [0, 32].forEach(function(y) {
                bevel(tex, x + 1, y + 1, 31, 31, [47, 53, 66], [31, 35, 45]);
                rect(tex, x, y, 32, 1, [24, 27, 36]);
                rect(tex, x, y, 1, 32, [24, 27, 36]);
            });
        });
        return tex;
    }

    /**
     * Lights a floor or ceiling tile from the middle, fading out before the tile's edge. The
     * lit texels also glow a little, so pools of light still read far down a corridor.
     */
    function lightPool(surface, strength) {
        const tex = copy(surface);
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const falloff = Math.max(0, 1 - Math.hypot(x - 31.5, y - 31.5) / 31);
                const k = Math.floor(falloff * 8 + BAYER[(y % 4) * 4 + x % 4] / 16) / 8;
                const i = index(x, y);
                tex.rgb[i * 3] *= 1 + strength * k; // warm lamplight on cool steel
                tex.rgb[i * 3 + 1] *= 1 + strength * 0.8 * k;
                tex.rgb[i * 3 + 2] *= 1 + strength * 0.45 * k;
                tex.glow[i] = 0.3 * k;
            }
        }
        return tex;
    }

    function lampPanel(ceiling) {
        const tex = lightPool(ceiling, 0.9);
        rect(tex, 16, 22, 32, 20, [20, 22, 26]);
        rect(tex, 17, 23, 30, 18, [96, 102, 112]);
        bevel(tex, 17, 23, 30, 18, [128, 136, 148], [48, 52, 60]);
        rect(tex, 20, 26, 24, 12, [246, 220, 160], 1);
        [27, 36].forEach(function(y) { rect(tex, 20, y, 24, 1, [255, 244, 210], 1); });
        [28, 36].forEach(function(x) { rect(tex, x, 26, 1, 12, [150, 126, 88], 1); });
        return tex;
    }

    window.RaycastTextures = {
        SIZE: SIZE,
        create: function() {
            const wall = stoneWall();
            const floor = floorPlate();
            const ceiling = ceilingPanels();
            return {
                walls: [wall, crackedWall(wall), ventedWall(wall)],
                terminals: [openTerminal(wall, true), openTerminal(wall, false)],
                hacked: hackedTerminal(wall),
                floor: floor,
                litFloor: lightPool(floor, 0.8),
                ceiling: ceiling,
                lamp: lampPanel(ceiling)
            };
        }
    };
})();
