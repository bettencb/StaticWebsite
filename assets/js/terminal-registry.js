/**
 * Secure Vault Breaker 3D — Terminal Game Registry
 * Copyright (c) 2026 bettencb (https://github.com/bettencb)
 *
 * Licensed under CC BY-NC 4.0.
 * Free to use and modify with attribution. Commercial use prohibited.
 * https://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * Global registry for terminal mini-games.
 * Each game registers itself via TerminalGames.register(id, game).
 *
 * A game object must expose:
 *   setup(terminalObj, onComplete)  — render the game UI and start internal state.
 *                                     Call onComplete(logArea) when the player wins.
 *   handleKey(code, event)          — called for every keypress while the terminal
 *                                     is open (except 'KeyQ', which closes it).
 *
 * A game object may also expose:
 *   help                            — metadata used by game-help.js to build the
 *                                     DevTools console and in-game help menus:
 *                                     { title, summary, entries: [[label, text], ...] }.
 *
 * A game may also put a touch aid (e.g. a number pad) into the #term-side element. It is
 * shown beside the log only while touch controls are in use, and the raycaster empties it
 * each time a terminal opens, so a game fills it from setup().
 */
window.TerminalGames = {
    _registry: {},

    /**
     * Registers a mini-game so the raycaster can pick it when a terminal is opened.
     * @param {string} id - Unique identifier for the game (e.g. 'codebreaker').
     * @param {{ setup: function, handleKey: function, help?: object }} game - The game object.
     *   game.setup(terminalObj, onComplete) — initialises the game UI and state.
     *   game.handleKey(code, event)         — handles keypresses while the terminal is open.
     *   game.help                           — optional help metadata for game-help.js.
     */
    register: function(id, game) {
        this._registry[id] = game;
    },

    /**
     * Returns a registered mini-game by id, or null if not found.
     * @param {string} id - Unique identifier of the game.
     * @returns {{ setup: function, handleKey: function, help?: object }|null}
     */
    get: function(id) {
        return Object.prototype.hasOwnProperty.call(this._registry, id)
            ? this._registry[id]
            : null;
    },

    /**
     * Returns all registered mini-games in registration order.
     * @returns {Array<{ id: string, game: { setup: function, handleKey: function, help?: object } }>}
     */
    list: function() {
        const self = this;
        return Object.keys(this._registry).map(function(id) {
            return { id: id, game: self._registry[id] };
        });
    },

    /**
     * Returns a randomly selected registered game object, or null if none are registered.
     * @returns {{ setup: function, handleKey: function, help?: object }|null}
     */
    pick: function() {
        const ids = Object.keys(this._registry);
        if (!ids.length) return null;
        return this._registry[ids[Math.floor(Math.random() * ids.length)]];
    }
};
