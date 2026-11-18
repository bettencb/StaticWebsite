/**
 * Secure Vault Breaker 3D — Shared Map System
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * Shared map system. Any game that runs on a tile map builds it as a GameMap and
 * draws it through GameMap, so every map in the project looks the same.
 *
 * A map owns terrain only (floor, wall, exit, base ...). Games keep their own
 * actors (player, drones, golems ...) and tell the renderer what stands on each
 * cell when the map is drawn:
 *
 *   const map = new GameMap(5, 5);
 *   map.set(4, 4, GameMap.TILE.EXIT);
 *   map.renderGrid(document.getElementById('board'), function(x, y, tile) {
 *       if (x === hero.x && y === hero.y) return { kind: 'player', label: 'P' };
 *   });
 *
 * Two views share one palette (KINDS below), so changing a colour there restyles
 * every map at once:
 *   renderGrid(container, describe) - DOM board for small, fully visible maps.
 *   renderMinimap(canvas, view)     - canvas viewport that scrolls over large maps.
 *
 * describe(x, y, tile) may return a cell descriptor:
 *   kind     - floor, wall, base, exit, player, unit, enemy, item or clash.
 *              Leave it out to keep the tile's default look.
 *   label    - text drawn in the cell.      sub     - smaller second line.
 *   title    - tooltip text.                onClick - makes the cell clickable.
 *   accent   - custom text/border colour (e.g. a unit's team colour).
 *   selected - fill the cell with its accent colour (the active unit).
 *   target   - gold outline: the cell can be acted on.
 *   reach    - gold-tinted border: the cell is within range.
 *   danger   - warning-coloured text.
 */
(function() {
    const TILE = Object.freeze({ FLOOR: 0, WALL: 1, TERMINAL: 2, EXIT: 3, BASE: 4 });

    // The one definition of how maps look; the DOM styles and the minimap painting are both built from it.
    const KINDS = {
        floor:  { bg: '#0a0a0a', fg: '#333333', border: '#1a1a1a' },
        wall:   { bg: '#3a3a3a', fg: '#999999', border: '#777777' },
        base:   { bg: '#0a0a0a', fg: '#336633', border: '#1a1a1a' },
        exit:   { bg: '#003311', fg: '#00ff88', border: '#00ff88' },
        player: { bg: '#003344', fg: '#00f2ff', border: '#00f2ff', glow: 'rgba(0,242,255,0.5)' },
        unit:   { bg: '#112211', fg: '#00f2ff', border: '#00f2ff', glow: 'rgba(0,242,255,0.5)' },
        enemy:  { bg: '#330011', fg: '#ff0055', border: '#ff0055', glow: 'rgba(255,0,85,0.5)' },
        item:   { bg: '#332200', fg: '#ffcc00', border: '#ffcc00', glow: 'rgba(255,204,0,0.5)' },
        clash:  { bg: '#330033', fg: '#ff00ff', border: '#ff00ff', glow: 'rgba(255,0,255,0.6)', glowSize: 8 }
    };

    // Default appearance of each terrain type.
    const TILE_LOOK = {
        [TILE.FLOOR]:    { kind: 'floor' },
        [TILE.WALL]:     { kind: 'wall' },
        [TILE.TERMINAL]: { kind: 'wall' }, // terminals sit in walls, so no map gives their position away
        [TILE.EXIT]:     { kind: 'exit', label: 'X' },
        [TILE.BASE]:     { kind: 'base', label: 'BASE' }
    };

    const FLAGS = ['selected', 'target', 'reach', 'danger'];
    const MARKER_RADIUS = 4;
    const FACING_LENGTH = 10;

    function lookOf(tile) {
        return TILE_LOOK[tile] || TILE_LOOK[TILE.WALL];
    }

    /**
     * A described cell fully replaces the tile's default look when it names a kind;
     * otherwise it only decorates that look (extra label, highlight, click handler ...).
     */
    function resolveLook(tile, described) {
        if (described && described.kind) return described;
        return Object.assign({}, lookOf(tile), described);
    }

    function buildStyles() {
        const rules = [
            '.gm-grid{display:grid;grid-template-columns:repeat(var(--gm-cols,5),var(--gm-cell,49px));' +
                'grid-template-rows:repeat(var(--gm-rows,5),var(--gm-cell,49px));gap:var(--gm-gap,4px);margin:0 auto 10px}',
            '.gm-cell{display:flex;align-items:center;justify-content:center;font-size:0.8em;font-weight:bold;' +
                'border-radius:3px;border:1px solid #222}',
            '.gm-label{line-height:1.1;font-size:11px;text-align:center}',
            '.gm-sub{font-size:10px}'
        ];
        Object.keys(KINDS).forEach(function(name) {
            const k = KINDS[name];
            rules.push('.gm-' + name + '{background:' + k.bg + ';color:' + k.fg + ';border-color:' + k.border +
                (k.glow ? ';box-shadow:0 0 ' + (k.glowSize || 6) + 'px ' + k.glow : '') + '}');
        });
        // Later rules win, so the order below is the order of precedence.
        rules.push(
            '.gm-base{font-size:9px}',
            '.gm-accent{color:var(--gm-accent);border-color:var(--gm-accent)}',
            '.gm-selected{background:var(--gm-accent);color:#000;border-color:#ffd700;box-shadow:0 0 10px var(--gm-accent)}',
            '.gm-reach{border-color:rgba(255,215,0,0.45)}',
            '.gm-target{outline:2px solid #ffd700;box-shadow:0 0 10px #ffd700}',
            '.gm-danger{color:#ff4444}',
            '.gm-clickable{cursor:pointer}'
        );
        return rules.join('\n');
    }

    function injectStyles() {
        if (document.getElementById('game-map-styles')) return;
        const style = document.createElement('style');
        style.id = 'game-map-styles';
        style.textContent = buildStyles();
        // First in <head>, so any page stylesheet can still override the shared look.
        document.head.insertBefore(style, document.head.firstChild);
    }

    function buildCell(look) {
        const kind = KINDS[look.kind] ? look.kind : 'floor';
        const cell = document.createElement('div');
        cell.className = 'gm-cell gm-' + kind;

        if (look.accent || look.selected) {
            cell.style.setProperty('--gm-accent', look.accent || KINDS[kind].fg);
        }
        if (look.accent) cell.classList.add('gm-accent');
        FLAGS.forEach(function(flag) {
            if (look[flag]) cell.classList.add('gm-' + flag);
        });

        if (look.title) cell.title = look.title;
        if (look.onClick) {
            cell.classList.add('gm-clickable');
            cell.onclick = look.onClick;
        }

        if (look.sub) {
            const box = document.createElement('div');
            box.className = 'gm-label';
            box.appendChild(document.createTextNode(String(look.label)));
            box.appendChild(document.createElement('br'));
            const sub = document.createElement('span');
            sub.className = 'gm-sub';
            sub.textContent = String(look.sub);
            box.appendChild(sub);
            cell.appendChild(box);
        } else if (look.label) {
            cell.textContent = String(look.label);
        }
        return cell;
    }

    function roundedRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function paintTile(g, kindName, left, top, zoom) {
        const k = KINDS[kindName];
        const size = zoom - 1; // leaves a 1px gap between neighbouring tiles
        g.fillStyle = k.border;
        roundedRect(g, left, top, size, size, 2);
        g.fill();
        g.fillStyle = k.bg;
        roundedRect(g, left + 1, top + 1, size - 2, size - 2, 1);
        g.fill();
    }

    class GameMap {
        /**
         * Creates a width x height map with every tile set to the same type.
         * @param {number} width - Number of columns.
         * @param {number} height - Number of rows.
         * @param {number} [fill=GameMap.TILE.FLOOR] - Tile type to start with.
         */
        constructor(width, height, fill) {
            this.width = width;
            this.height = height;
            const base = (fill === undefined) ? TILE.FLOOR : fill;
            this._version = 0;
            this._minimapImage = null;
            this._tiles = [];
            for (let y = 0; y < height; y++) {
                const row = [];
                for (let x = 0; x < width; x++) row.push(base);
                this._tiles.push(row);
            }
        }

        /** Manhattan (4-directional) distance between two cells. */
        static manhattan(x1, y1, x2, y2) {
            return Math.abs(x1 - x2) + Math.abs(y1 - y2);
        }

        /** Chebyshev (8-directional, diagonals count as 1) distance between two cells. */
        static chebyshev(x1, y1, x2, y2) {
            return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));
        }

        /** @returns {boolean} True when (x, y) is a cell of this map. */
        inBounds(x, y) {
            return x >= 0 && x < this.width && y >= 0 && y < this.height;
        }

        /** @returns {boolean} True when (x, y) lies on the outermost ring of cells. */
        isBorder(x, y) {
            return this.inBounds(x, y) && (x === 0 || y === 0 || x === this.width - 1 || y === this.height - 1);
        }

        /**
         * Reads a tile. Anything outside the map counts as solid wall, so callers
         * that walk or cast rays off the edge are stopped instead of crashing.
         * @returns {number} A GameMap.TILE value.
         */
        get(x, y) {
            const row = this._tiles[y];
            return (row === undefined || x < 0 || x >= this.width) ? TILE.WALL : row[x];
        }

        /**
         * Writes a tile.
         * @returns {boolean} False (and nothing changes) when (x, y) is outside the map.
         */
        set(x, y, tile) {
            if (!this.inBounds(x, y)) return false;
            this._tiles[y][x] = tile;
            this._version++;
            return true;
        }

        /** @returns {boolean} True when (x, y) is plain, walkable floor. */
        isFloor(x, y) {
            return this.get(x, y) === TILE.FLOOR;
        }

        /** @returns {{x: number, y: number}} The nearest cell inside the map to (x, y). */
        clamp(x, y) {
            return {
                x: Math.max(0, Math.min(this.width - 1, x)),
                y: Math.max(0, Math.min(this.height - 1, y))
            };
        }

        /** @returns {{x: number, y: number, width: number, height: number}} The whole map as a region. */
        bounds() {
            return { x: 0, y: 0, width: this.width, height: this.height };
        }

        /** @returns {{x: number, y: number, width: number, height: number}} Everything inside the border ring. */
        interior() {
            return { x: 1, y: 1, width: this.width - 2, height: this.height - 2 };
        }

        /**
         * Sets every tile of a region.
         * @param {number} tile - GameMap.TILE value to write.
         * @param {{x: number, y: number, width: number, height: number}} [region] - Defaults to the whole map.
         */
        fill(tile, region) {
            const r = region || this.bounds();
            for (let y = r.y; y < r.y + r.height; y++) {
                for (let x = r.x; x < r.x + r.width; x++) this.set(x, y, tile);
            }
        }

        /** Sets every cell of the outermost ring. */
        fillBorder(tile) {
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.width; x++) {
                    if (this.isBorder(x, y)) this.set(x, y, tile);
                }
            }
        }

        /**
         * Randomly sprinkles a tile over a region, scanning row by row.
         * @param {number} tile - GameMap.TILE value to write.
         * @param {number} density - Chance (0-1) that each cell receives the tile.
         * @param {{x: number, y: number, width: number, height: number}} [region] - Defaults to the whole map.
         */
        scatter(tile, density, region) {
            const r = region || this.bounds();
            for (let y = r.y; y < r.y + r.height; y++) {
                for (let x = r.x; x < r.x + r.width; x++) {
                    if (Math.random() > 1 - density) this.set(x, y, tile);
                }
            }
        }

        /**
         * Picks a random cell that passes a test, drawing a column then a row for each try.
         * @param {function(number, number, number): boolean} [accept] - Receives (x, y, tile); omit to accept any cell.
         * @param {{x: number, y: number, width: number, height: number}} [region] - Defaults to the whole map.
         * @returns {{x: number, y: number}|null} The cell, or null when no cell in the region qualifies.
         */
        randomCell(accept, region) {
            const r = region || this.bounds();
            const attempts = r.width * r.height * 20;
            for (let i = 0; i < attempts; i++) {
                const x = r.x + Math.floor(Math.random() * r.width);
                const y = r.y + Math.floor(Math.random() * r.height);
                if (!accept || accept(x, y, this.get(x, y))) return { x: x, y: y };
            }
            // Region is nearly full of rejected cells: scan instead of retrying forever.
            for (let y = r.y; y < r.y + r.height; y++) {
                for (let x = r.x; x < r.x + r.width; x++) {
                    if (!accept || accept(x, y, this.get(x, y))) return { x: x, y: y };
                }
            }
            return null;
        }

        /**
         * Builds a wall on an empty floor cell. The border ring and special tiles
         * (terminals, exits ...) are never touched.
         * @returns {boolean} True when a wall was placed.
         */
        placeWall(x, y) {
            if (!this.inBounds(x, y) || this.isBorder(x, y) || this.get(x, y) !== TILE.FLOOR) return false;
            this.set(x, y, TILE.WALL);
            return true;
        }

        /**
         * Knocks down a plain wall. The border ring and special tiles are never touched.
         * @returns {boolean} True when a wall was removed.
         */
        removeWall(x, y) {
            if (!this.inBounds(x, y) || this.isBorder(x, y) || this.get(x, y) !== TILE.WALL) return false;
            this.set(x, y, TILE.FLOOR);
            return true;
        }

        /**
         * Draws the whole map as a DOM board inside the container, replacing its contents.
         * Redraw by calling it again. Size the cells with the CSS variables --gm-cell
         * (default 49px) and --gm-gap (default 4px) on the container.
         * @param {HTMLElement} container - Empty element that will hold the board.
         * @param {function(number, number, number): (Object|null|undefined)} [describe] - Called with
         *   (x, y, tile) for every cell; returns a cell descriptor (see top of file) or nothing.
         */
        renderGrid(container, describe) {
            container.classList.add('gm-grid');
            container.style.setProperty('--gm-cols', this.width);
            container.style.setProperty('--gm-rows', this.height);
            container.innerHTML = '';
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.width; x++) {
                    const tile = this.get(x, y);
                    container.appendChild(buildCell(resolveLook(tile, describe ? describe(x, y, tile) : null)));
                }
            }
        }

        /**
         * Paints the whole map to an off-screen canvas, reusing the last one until a
         * tile (or the zoom/orientation) changes. Not part of the public API.
         */
        _paintMap(zoom, flip) {
            const cache = this._minimapImage;
            if (cache && cache.version === this._version && cache.zoom === zoom && cache.flip === flip) {
                return cache.canvas;
            }
            const canvas = cache ? cache.canvas : document.createElement('canvas');
            canvas.width = this.width * zoom; // resizing also clears the old picture
            canvas.height = this.height * zoom;
            const g = canvas.getContext('2d');
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.width; x++) {
                    const row = (flip < 0) ? this.height - 1 - y : y;
                    paintTile(g, lookOf(this.get(x, y)).kind, x * zoom, row * zoom, zoom);
                }
            }
            this._minimapImage = { canvas: canvas, version: this._version, zoom: zoom, flip: flip };
            return canvas;
        }

        /**
         * Draws a viewport centred on a map position, for maps too big to show whole.
         * The whole map is painted to an off-screen image once and reused until a tile
         * changes, so redrawing every frame is cheap (keep width * zoom and height * zoom
         * within the browser's maximum canvas size).
         * @param {HTMLCanvasElement} canvas - Canvas to draw on (cleared first).
         * @param {{x: number, y: number, zoom: number, flipY: boolean,
         *          markers: Array<{x: number, y: number, kind: string, dirX: number, dirY: number}>}} view
         *   x, y    - Map position (may be fractional) drawn at the canvas centre.
         *   zoom    - Whole pixels per tile.
         *   flipY   - Draw +Y upwards instead of downwards (the raycaster camera's handedness).
         *   markers - Actors drawn on top as glowing dots; dirX/dirY add a facing line.
         */
        renderMinimap(canvas, view) {
            const ctx = canvas.getContext('2d');
            const zoom = view.zoom;
            const flip = view.flipY ? -1 : 1;

            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.translate(canvas.width / 2, canvas.height / 2);

            // Slide the cached map image so the viewpoint lands on the canvas centre
            ctx.drawImage(this._paintMap(zoom, flip),
                Math.round(-view.x * zoom),
                Math.round(-(flip < 0 ? this.height - view.y : view.y) * zoom));

            (view.markers || []).forEach(function(m) {
                const k = KINDS[m.kind] || KINDS.player;
                const mx = (m.x - view.x) * zoom;
                const my = flip * (m.y - view.y) * zoom;

                ctx.save();
                ctx.shadowColor = k.glow || k.fg;
                ctx.shadowBlur = 6;
                ctx.fillStyle = k.fg;
                ctx.beginPath();
                ctx.arc(mx, my, MARKER_RADIUS, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();

                if (m.dirX !== undefined && m.dirY !== undefined) {
                    ctx.strokeStyle = k.fg;
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(mx, my);
                    ctx.lineTo(mx + m.dirX * FACING_LENGTH, my + flip * m.dirY * FACING_LENGTH);
                    ctx.stroke();
                }
            });

            ctx.restore();
        }
    }

    GameMap.TILE = TILE;
    injectStyles();
    window.GameMap = GameMap;
})();
