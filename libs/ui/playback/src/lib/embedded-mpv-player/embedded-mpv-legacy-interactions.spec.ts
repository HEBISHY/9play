import { signal } from '@angular/core';
import { EmbeddedMpvLegacyInteractions } from './embedded-mpv-legacy-interactions';
import type { EmbeddedMpvMenuState } from './embedded-mpv-ui-state';

describe('EmbeddedMpvLegacyInteractions bottom-strip reveal', () => {
    let controlsVisible: ReturnType<typeof signal<boolean>>;
    let root: HTMLElement;
    let interactions: EmbeddedMpvLegacyInteractions;

    beforeEach(() => {
        jest.useFakeTimers();
        controlsVisible = signal(false);
        root = document.createElement('div');
        root.getBoundingClientRect = () =>
            ({
                top: 0,
                bottom: 720,
                height: 720,
                left: 0,
                right: 1280,
                width: 1280,
            }) as DOMRect;
        document.body.appendChild(root);
        interactions = new EmbeddedMpvLegacyInteractions({
            isAvailable: () => true,
            playerRoot: () => root,
            menus: {
                anyOpen: () => false,
                closeAll: jest.fn(),
            } as unknown as EmbeddedMpvMenuState,
            controlsVisible,
            isLoading: () => false,
            isErrored: () => false,
            isStalled: () => false,
            isPlaying: () => true,
            statusLabel: () => '',
            togglePaused: jest.fn(),
            toggleFullscreen: jest.fn(),
        });
    });

    afterEach(() => {
        interactions.dispose();
        root.remove();
        jest.useRealTimers();
    });

    function pointer(type: string, clientY: number): MouseEvent {
        return new MouseEvent(type, { bubbles: true, clientX: 640, clientY });
    }

    it('reveals on movement only in the bottom strip', () => {
        interactions.onPlayerInteraction(pointer('pointermove', 360));
        expect(controlsVisible()).toBe(false);
        interactions.onPlayerInteraction(pointer('pointerenter', 40));
        expect(controlsVisible()).toBe(false);

        interactions.onPlayerInteraction(pointer('pointermove', 700));
        expect(controlsVisible()).toBe(true);

        // Stillness hides it again.
        jest.advanceTimersByTime(10000);
        expect(controlsVisible()).toBe(false);
    });

    it('stays while the mouse rests on the dock, hides after leaving', () => {
        interactions.setControlsHovered(true);
        expect(controlsVisible()).toBe(true);
        jest.advanceTimersByTime(10000);
        expect(controlsVisible()).toBe(true);

        interactions.setControlsHovered(false);
        jest.advanceTimersByTime(10000);
        expect(controlsVisible()).toBe(false);
    });
});
