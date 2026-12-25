// SPDX-License-Identifier: Apache-2.0

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

const TRACK_ALPHA = 0.25;
const PACE_WIDTH = 2;
// Space for the pace mark to stand out above and below the bar.
const PACE_MARGIN = 2;

/**
 * A bar painted with the "color" of its style. The vertical one is for the
 * top bar. The horizontal one can have a mark at how much time has passed.
 */
export const Meter = GObject.registerClass(
class IATokensMeter extends St.DrawingArea {
    _init({vertical = false} = {}) {
        super._init({
            style_class: vertical ? 'ia-tokens-meter-vertical' : 'ia-tokens-meter',
            x_expand: !vertical,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._vertical = vertical;
        this._value = 0;
        this._pace = null;
        this._level = '';
    }

    update({value, pace = null, level = ''}) {
        if (level !== this._level) {
            if (this._level)
                this.remove_style_class_name(this._level);
            if (level)
                this.add_style_class_name(level);
            this._level = level;
        }
        this._value = value;
        this._pace = pace;
        this.queue_repaint();
    }

    vfunc_repaint() {
        const cr = this.get_context();
        const [width, height] = this.get_surface_size();
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const color = this.get_theme_node().get_foreground_color();
        const setColor = ({red, green, blue, alpha}, opacity = 1) =>
            cr.setSourceRGBA(red / 255, green / 255, blue / 255, alpha / 255 * opacity);

        if (this._vertical) {
            roundedRect(cr, 0, 0, width, height, width / 2);
            cr.clip();
            setColor(color, TRACK_ALPHA);
            cr.paint();
            const filled = visibleLength(this._value, height, 2 * scaleFactor);
            cr.rectangle(0, height - filled, width, filled);
            setColor(color);
            cr.fill();
        } else {
            const rtl = this.get_text_direction() === Clutter.TextDirection.RTL;
            const margin = PACE_MARGIN * scaleFactor;
            const thickness = height - 2 * margin;

            cr.save();
            roundedRect(cr, 0, margin, width, thickness, thickness / 2);
            cr.clip();
            setColor(color, TRACK_ALPHA);
            cr.paint();
            const filled = visibleLength(this._value, width, 3 * scaleFactor);
            cr.rectangle(rtl ? width - filled : 0, margin, filled, thickness);
            setColor(color);
            cr.fill();
            cr.restore();

            if (this._pace !== null) {
                const markWidth = PACE_WIDTH * scaleFactor;
                const position = (rtl ? 1 - this._pace : this._pace) * (width - markWidth);
                cr.rectangle(Math.round(position), 0, markWidth, height);
                setColor(this.get_parent().get_theme_node().get_foreground_color());
                cr.fill();
            }
        }
        cr.$dispose();
    }
});

/** Any use at all is visible, however small. */
function visibleLength(value, total, minimum) {
    return value > 0 ? Math.max(value * total, minimum) : 0;
}

function roundedRect(cr, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    cr.newSubPath();
    cr.arc(x + width - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + width - r, y + height - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + height - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, 3 * Math.PI / 2);
    cr.closePath();
}
