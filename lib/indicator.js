// SPDX-License-Identifier: Apache-2.0
//
// The bars in the top bar and their menu.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {age, errorText, levelClass, limitName, money, pace, percentage, renewal} from './format.js';
import {Meter} from './meter.js';

// Secondary text, still easy to read over light and dark menus.
const DIM_OPACITY = 190;

function label(text, params = {}) {
    return new St.Label({text, y_align: Clutter.ActorAlign.CENTER, ...params});
}

function dimLabel(text, params = {}) {
    return label(text, {style_class: 'ia-tokens-dim', opacity: DIM_OPACITY, ...params});
}

function wrappedLabel(text) {
    const actor = dimLabel(text, {x_expand: true});
    actor.clutter_text.set({line_wrap: true, ellipsize: Pango.EllipsizeMode.NONE});
    return actor;
}

/**
 * A menu item that only shows information. It stays reactive because the
 * theme fades the ones that are not, as if they were turned off.
 */
function infoItem(params = {}) {
    const item = new PopupMenu.PopupBaseMenuItem({activate: false, hover: false, ...params});
    item.track_hover = false;
    item.remove_style_class_name('popup-inactive-menu-item');
    return item;
}

/** The limit that will run out first, or null. */
function tightest(provider) {
    return provider.data?.limits.reduce(
        (worst, limit) => (!worst || limit.used > worst.used ? limit : worst), null) ?? null;
}

export const UsageIndicator = GObject.registerClass(
class IATokensIndicator extends PanelMenu.Button {
    _init({settings, icon, monitor, openPreferences}) {
        super._init(0.5, 'IA Tokens');
        this._settings = settings;
        this._icon = icon;
        this._monitor = monitor;

        this._panelBox = new St.BoxLayout({style_class: 'ia-tokens-panel'});
        this.add_child(this._panelBox);

        this.menu.box.add_style_class_name('ia-tokens-menu');
        this._section = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._section);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._buildFooter(openPreferences);

        monitor.connectObject('changed', () => this._sync(), this);
        settings.connectObject(
            'changed::show-percentage', () => this._sync(),
            'changed::show-pace', () => this._sync(),
            'changed::notify-threshold', () => this._sync(), this);
        this.menu.connectObject('open-state-changed', (_menu, open) => {
            if (!open)
                return;
            // The countdowns depend on the time.
            this._sync();
            monitor.refreshIfStale();
        }, this);

        this._sync();
    }

    _buildFooter(openPreferences) {
        const footer = infoItem({can_focus: false, style_class: 'ia-tokens-footer'});
        this._status = dimLabel('', {x_expand: true});
        footer.add_child(this._status);

        const button = (iconName, name, callback) => {
            const actor = new St.Button({
                style_class: 'icon-button flat ia-tokens-footer-button',
                accessible_name: name,
                can_focus: true,
                child: new St.Icon({icon_name: iconName}),
            });
            actor.connect('clicked', callback);
            footer.add_child(actor);
            return actor;
        };
        this._refreshButton = button('view-refresh-symbolic', _('Update now'),
            () => this._monitor.refresh());
        button('emblem-system-symbolic', _('Settings'), () => {
            this.menu.close();
            openPreferences();
        });
        this.menu.addMenuItem(footer);
    }

    _sync() {
        this._syncPanel();
        // Also while it is closed: when the menu opens, it hides the
        // separators that have nothing above them.
        this._syncMenu();
    }

    _syncPanel() {
        this._panelBox.destroy_all_children();
        const threshold = this._settings.get_int('notify-threshold') / 100;
        const summary = [];

        for (const provider of this._monitor.providers) {
            const limit = tightest(provider);
            // DeepSeek has a balance but no limits, so there is no bar.
            if (!limit && (provider.data || provider.id === 'deepseek'))
                continue;

            const used = limit?.used ?? 0;
            const meter = new Meter({vertical: true});
            meter.update({value: used, level: levelClass(used, threshold)});
            this._panelBox.add_child(meter);
            if (limit) {
                summary.push(`${provider.name} ${percentage(used)}`);
                if (this._settings.get_boolean('show-percentage')) {
                    this._panelBox.add_child(label(percentage(used), {
                        style_class: 'ia-tokens-panel-label',
                    }));
                }
            }
        }

        if (this._panelBox.get_n_children() === 0) {
            this._panelBox.add_child(new St.Icon({
                gicon: this._icon,
                style_class: 'system-status-icon',
            }));
        }
        this.accessible_name = ['IA Tokens', ...summary].join(', ');
    }

    _syncMenu() {
        const {providers, refreshing, updatedAt, ready} = this._monitor;

        this._section.removeAll();
        providers.forEach((provider, index) => {
            if (index > 0)
                this._section.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            this._section.addMenuItem(this._providerItem(provider));
        });
        if (ready && providers.length === 0) {
            const item = infoItem();
            item.add_child(wrappedLabel(
                _('Install Claude Code, Codex or Antigravity and sign in to see your limits here. You can also add a DeepSeek key in the settings.')));
            this._section.addMenuItem(item);
        }

        if (refreshing || !ready)
            this._status.text = _('Updating…');
        else
            this._status.text = updatedAt ? age(updatedAt) : '';
        this._refreshButton.reactive = !refreshing;
        this._refreshButton.opacity = refreshing ? 128 : 255;
    }

    _providerItem(provider) {
        const {name, data, error} = provider;
        // Not clickable, but it takes the focus so screen readers read it.
        const item = infoItem();
        const box = new St.BoxLayout({
            style_class: 'ia-tokens-provider',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        item.add_child(box);

        const header = new St.BoxLayout();
        header.add_child(label(name, {style_class: 'ia-tokens-provider-name', x_expand: true}));
        if (data?.plan)
            header.add_child(dimLabel(data.plan));
        box.add_child(header);

        const spoken = [name];
        const addText = text => {
            box.add_child(wrappedLabel(text));
            spoken.push(text);
        };

        for (const limit of data?.limits ?? []) {
            box.add_child(this._limitRow(limit));
            spoken.push([limitName(limit), percentage(limit.used), renewal(limit.resetsAt)]
                .filter(Boolean).join(' '));
        }
        if (data?.balance) {
            // Translators: %s is an amount of money.
            addText(_('Balance: %s').format(money(data.balance)));
            if (!data.balance.available)
                addText(_('There is not enough balance to use the API'));
        }
        if (error)
            addText(errorText(provider));
        else if (data && data.limits.length === 0 && !data.balance)
            addText(_('This plan has no limits to show'));
        else if (!data)
            addText(_('Updating…'));

        item.accessible_name = spoken.join(', ');
        return item;
    }

    _limitRow(limit) {
        const row = new St.BoxLayout({
            style_class: 'ia-tokens-limit',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        const header = new St.BoxLayout({style_class: 'ia-tokens-limit-header'});
        header.add_child(label(limitName(limit)));
        header.add_child(dimLabel(renewal(limit.resetsAt), {x_expand: true}));
        header.add_child(label(percentage(limit.used), {style_class: 'ia-tokens-percentage'}));
        row.add_child(header);

        const meter = new Meter();
        meter.update({
            value: limit.used,
            pace: this._settings.get_boolean('show-pace') ? pace(limit) : null,
            level: levelClass(limit.used, this._settings.get_int('notify-threshold') / 100),
        });
        row.add_child(meter);
        return row;
    }

    destroy() {
        this._monitor.disconnectObject(this);
        this._settings.disconnectObject(this);
        super.destroy();
    }
});
