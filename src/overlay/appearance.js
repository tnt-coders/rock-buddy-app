const FONTS = ['Arial', 'Segoe UI', 'Tahoma', 'Georgia', 'Consolas'];
const SIZES = ['small', 'medium', 'large'];
const BACKGROUNDS = ['transparent', 'translucent', 'opaque'];

function overlayAppearance(value, fallback = { font: 'Arial', size: 'medium', background: 'transparent' }) {
    return {
        font: FONTS.includes(value?.font) ? value.font : fallback.font,
        size: SIZES.includes(value?.size) ? value.size : fallback.size,
        background: BACKGROUNDS.includes(value?.background) ? value.background : fallback.background,
    };
}

module.exports = { FONTS, SIZES, BACKGROUNDS, overlayAppearance };
