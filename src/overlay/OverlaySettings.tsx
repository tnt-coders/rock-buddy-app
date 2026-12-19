import { useEffect, useState } from 'react';
import type { GameOverlayAppearance } from '../ui/desktop-state';
import { BACKGROUNDS, FONTS, SIZES } from './appearance';

// Adapt shadcn's Native Select pattern to the app's existing CSS and native popup window.
function AppearanceSelect({ label, value, options, onChange }: {
    label: string;
    value: string;
    options: readonly string[];
    onChange: (value: string) => void;
}) {
    return (
        <label className="overlay-settings-field">
            {label}
            <select value={value} onChange={event => onChange(event.currentTarget.value)}>
                {options.map(option => (
                    <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>
                ))}
            </select>
        </label>
    );
}

export function OverlaySettings() {
    const [appearance, setAppearance] = useState<GameOverlayAppearance | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        void window.api.gameOverlaySettings('read').then(value => {
            if (active) setAppearance(value);
        }).catch(() => {
            if (active) setError('Could not load overlay settings.');
        });
        function dismiss(event: KeyboardEvent) {
            if (event.key === 'Escape') void window.api.closeGameOverlaySettings();
        }
        window.addEventListener('keydown', dismiss);
        return () => {
            active = false;
            window.removeEventListener('keydown', dismiss);
        };
    }, []);

    async function save(patch: Partial<GameOverlayAppearance>) {
        setSaving(true);
        setError('');
        try {
            const updated = await window.api.gameOverlaySettings('save', patch);
            if (updated) setAppearance(updated);
        } catch {
            setError('Could not save overlay settings.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="overlay-settings" aria-label="Overlay appearance">
            <header>
                <h1>Overlay appearance</h1>
                <button type="button" onClick={() => void window.api.closeGameOverlaySettings()}>Done</button>
            </header>
            {appearance && (
                <fieldset disabled={saving}>
                    <AppearanceSelect label="Font" value={appearance.font} options={FONTS} onChange={font => void save({ font })} />
                    <AppearanceSelect label="Text size" value={appearance.size} options={SIZES}
                        onChange={size => void save({ size: size as GameOverlayAppearance['size'] })} />
                    <AppearanceSelect label="Background" value={appearance.background} options={BACKGROUNDS}
                        onChange={background => void save({ background })} />
                </fieldset>
            )}
            {error && <p role="alert">{error}</p>}
        </section>
    );
}
