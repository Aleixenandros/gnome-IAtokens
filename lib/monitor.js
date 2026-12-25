// SPDX-License-Identifier: Apache-2.0
//
// Asks every provider now and then, and keeps the last answer of each one.
// Emits "changed" when there is something new to show and "updated" with a
// provider when its figures are fresh.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

import {CLI_PROVIDERS, fetchDeepSeek} from './providers.js';
import {loadKey, migrateKey} from './secrets.js';

// Let the session finish starting before launching anything.
const START_DELAY_S = 4;
const TIMEOUT_S = 30;
// Opening the menu updates the figures if they are older than this.
const STALE_MS = 2 * 60 * 1000;

export class UsageMonitor extends EventEmitter {
    constructor(settings) {
        super();
        this._settings = settings;
        this._cancellables = new Set();
        this._timeouts = new Set();
        this._timerId = 0;
        this._destroyed = false;
        this._refreshing = false;
        this._refreshAgain = false;

        this._all = [
            ...CLI_PROVIDERS.map(provider => ({
                id: provider.id,
                name: provider.name,
                tool: provider.tool,
                prepare: () => {
                    const program = settings.get_boolean(provider.setting) ? provider.find() : null;
                    return program && (cancellable => provider.fetch(program, cancellable));
                },
            })),
            {
                id: 'deepseek',
                name: 'DeepSeek',
                tool: 'DeepSeek',
                prepare: () => settings.get_int64('deepseek-key-serial') !== 0 &&
                    (async cancellable => fetchDeepSeek(await loadKey(cancellable) ?? '', cancellable)),
            },
        ].map(provider => ({...provider, visible: false, data: null, error: null, updatedAt: 0}));

        settings.connectObject(
            'changed::show-claude', () => this.refresh(),
            'changed::show-codex', () => this.refresh(),
            'changed::show-antigravity', () => this.refresh(),
            'changed::deepseek-key-serial', () => this.refresh(),
            'changed::refresh-interval', () => this._schedule(), this);

        this._schedule(START_DELAY_S);
        migrateKey(settings).catch(error =>
            console.error(`IA Tokens: could not move the DeepSeek key to the keyring: ${error.message}`));
    }

    /** Providers that are turned on and installed. */
    get providers() {
        return this._all.filter(provider => provider.visible);
    }

    get refreshing() {
        return this._refreshing;
    }

    /** Whether the providers have been looked for at least once. */
    get ready() {
        return this._ready ?? false;
    }

    /** Time of the oldest figures shown, or 0 if there are none. */
    get updatedAt() {
        const times = this.providers.map(provider => provider.updatedAt).filter(Boolean);
        return times.length > 0 ? Math.min(...times) : 0;
    }

    refreshIfStale() {
        const attempt = this._lastAttempt ?? 0;
        if (Date.now() - attempt > STALE_MS)
            this.refresh();
    }

    async refresh() {
        if (this._destroyed)
            return;
        if (this._refreshing) {
            this._refreshAgain = true;
            return;
        }

        this._refreshing = true;
        this._lastAttempt = Date.now();
        this._schedule();

        const tasks = [];
        for (const provider of this._all) {
            const fetch = provider.prepare();
            provider.visible = Boolean(fetch);
            if (fetch)
                tasks.push(this._update(provider, fetch));
        }
        this._ready = true;
        this.emit('changed');

        await Promise.all(tasks);
        if (this._destroyed)
            return;

        this._refreshing = false;
        this.emit('changed');
        if (this._refreshAgain) {
            this._refreshAgain = false;
            this.refresh();
        }
    }

    async _update(provider, fetch) {
        const cancellable = new Gio.Cancellable();
        this._cancellables.add(cancellable);
        const timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TIMEOUT_S, () => {
            this._timeouts.delete(timeoutId);
            cancellable.cancel();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(timeoutId);

        let data = null, failure = null;
        try {
            data = await fetch(cancellable);
        } catch (error) {
            failure = error;
        }

        // destroy() has already cleaned everything up.
        if (this._destroyed)
            return;
        this._cancellables.delete(cancellable);
        if (this._timeouts.delete(timeoutId))
            GLib.source_remove(timeoutId);

        if (failure) {
            // The last figures are kept: they are still useful offline.
            provider.error = failure.code ? failure : {code: 'failed', message: failure.message};
            if (provider.error.code !== 'failed')
                provider.data = null;
            console.warn(`IA Tokens: ${provider.name}: ${failure.message}`);
        } else {
            provider.data = data;
            provider.error = null;
            provider.updatedAt = Date.now();
            this.emit('updated', provider);
        }
        this.emit('changed');
    }

    _schedule(seconds = this._settings.get_int('refresh-interval') * 60) {
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._timerId = 0;
            this.refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this._destroyed = true;
        this._settings.disconnectObject(this);
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;
        this._timeouts.forEach(id => GLib.source_remove(id));
        this._timeouts.clear();
        this._cancellables.forEach(cancellable => cancellable.cancel());
        this._cancellables.clear();
        this._settings = null;
        this._all = [];
    }
}
