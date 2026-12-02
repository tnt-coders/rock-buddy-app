import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { GameOverlayState } from '../ui/desktop-state';

// The overlay displays the state mirrored by the main process and owns its pointer capture.
export function GameOverlay() {
    const [state, setState] = useState<GameOverlayState | null>(null);
    const frame = useRef<HTMLDivElement>(null);
    const label = useRef<HTMLSpanElement>(null);
    const text = useRef<HTMLSpanElement>(null);
    const pointer = useRef<number | null>(null);

    useEffect(() => {
        let pushed = false;
        let active = true;
        const unsubscribe = window.api.onGameOverlayState((next) => {
            pushed = true;
            if (!next) pointer.current = null;
            setState(next);
        });

        // Ask for the current line after subscribing; a pushed update is newer, so it wins.
        void window.api.getGameOverlayState().then((latest) => {
            if (active && !pushed) setState(latest);
        });
        return () => {
            active = false;
            unsubscribe();
        };
    }, []);

    useLayoutEffect(() => {
        if (!frame.current || !label.current || !text.current) return;

        // Measure the full inline text even when a narrow window currently clips it.
        const panel = frame.current.getBoundingClientRect();
        const labelWidth = label.current.getBoundingClientRect().width;
        const textWidth = text.current.getBoundingClientRect().width;
        window.api.measureGameOverlay({ width: panel.width - labelWidth + textWidth, height: panel.height });
    }, [state?.text, state?.size, state?.font]);

    function startDrag(event: PointerEvent<HTMLDivElement>) {
        if (event.button !== 0 || pointer.current !== null) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        window.api.dragGameOverlay('start', { x: event.screenX, y: event.screenY });
    }

    function moveDrag(event: PointerEvent<HTMLDivElement>) {
        if (pointer.current === event.pointerId) {
            window.api.dragGameOverlay('move', { x: event.screenX, y: event.screenY });
        }
    }

    function finishDrag(event: PointerEvent<HTMLDivElement>) {
        if (pointer.current !== event.pointerId) return;
        if (event.type === 'pointerup') {
            window.api.dragGameOverlay('move', { x: event.screenX, y: event.screenY });
        }
        pointer.current = null;
        window.api.dragGameOverlay('end');
    }

    if (!state) return null;

    return (
        <div
            className="game-overlay-surface"
            onContextMenu={event => {
                event.preventDefault();
                window.api.openGameOverlaySettings();
            }}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onLostPointerCapture={finishDrag}
        >
            <div
                ref={frame}
                className={`game-overlay-frame ${state.tone} ${state.size}`}
                data-font={state.font}
                data-background={state.background}
            >
                <span ref={label} className="game-overlay-label"><span ref={text}>{state.text}</span></span>
            </div>
        </div>
    );
}
