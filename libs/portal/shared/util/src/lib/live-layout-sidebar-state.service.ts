import {
    computed,
    Injectable,
    Signal,
    signal,
    WritableSignal,
} from '@angular/core';
import {
    forgetLegacyLiveSidebarState,
    LiveSidebarState,
    LiveSidebarSurface,
    liveSidebarStateStorageKey,
    persistLiveSidebarState,
    restoreLiveSidebarState,
} from './live-sidebar-state';

function bySurface<T>(
    create: (surface: LiveSidebarSurface) => T
): Record<LiveSidebarSurface, T> {
    return {
        m3u: create('m3u'),
        portal: create('portal'),
        collection: create('collection'),
        'favorite-folders': create('favorite-folders'),
    };
}

/**
 * Single owner of the live-TV sidebar collapse state. Every surface that
 * renders a collapsible channel rail — the M3U player, the Xtream/Stalker
 * live layouts together with the workspace shell categories rail, the
 * unified favorites/recent live tab, and the workspace header toggle — reads
 * and writes through this service, so a toggle in one place is reflected
 * everywhere the same surface is rendered within the session.
 *
 * State is kept per surface (`live-sidebar-state:<surface>` in
 * localStorage). The pre-split shared key is forgotten on construction.
 *
 * The three levels nest (see `LiveSidebarState`). Consumers read one of two
 * derived flags rather than the raw state: the categories rail folds on
 * `areCategoriesHiddenFor(surface)`, the channels rail only on
 * `isCollapsedFor(surface)`.
 *
 * The portal surface has no in-flow categories column on desktop: its
 * categories live only in the popover the rail arrow (or the channels
 * header's show-categories button) opens, and in the phone drawer. So
 * `expanded` is not a portal level at all — a stored `expanded` from
 * before this rule is migrated to `categories-hidden` once, on read, and
 * every write for the portal is normalised the same way, so the column
 * cannot come back after an update, a restart, or any entry route.
 * `Cmd/Ctrl+B` on the portal therefore only folds and restores the
 * channels rail and player.
 */
@Injectable({ providedIn: 'root' })
export class LiveLayoutSidebarStateService {
    private readonly states: Record<
        LiveSidebarSurface,
        WritableSignal<LiveSidebarState>
    >;
    private readonly collapsed: Record<LiveSidebarSurface, Signal<boolean>>;
    private readonly categoriesHidden: Record<
        LiveSidebarSurface,
        Signal<boolean>
    >;
    /**
     * The level to come back to when leaving `collapsed`, per surface.
     * Session-only on purpose: a restart restores the stored level itself.
     */
    private readonly restoreTargets: Record<
        LiveSidebarSurface,
        Exclude<LiveSidebarState, 'collapsed'>
    >;

    constructor() {
        forgetLegacyLiveSidebarState();
        this.states = bySurface((surface) => {
            const restored = restoreLiveSidebarState(
                liveSidebarStateStorageKey(surface),
                surface === 'portal' ? 'categories-hidden' : undefined
            );
            const normalised = normaliseState(surface, restored);
            if (normalised !== restored) {
                // One-time migration of a pre-rule stored portal level.
                persistLiveSidebarState(
                    normalised,
                    liveSidebarStateStorageKey(surface)
                );
            }
            return signal(normalised);
        });
        this.collapsed = bySurface((surface) =>
            computed(() => this.states[surface]() === 'collapsed')
        );
        this.categoriesHidden = bySurface((surface) =>
            computed(() => this.states[surface]() !== 'expanded')
        );
        // A restored `categories-hidden` is what Cmd/Ctrl+B comes back to.
        this.restoreTargets = bySurface((surface) => {
            const restored = this.states[surface]();
            return restored === 'collapsed'
                ? surface === 'portal'
                    ? 'categories-hidden'
                    : 'expanded'
                : restored;
        });
    }

    stateOf(surface: LiveSidebarSurface): Signal<LiveSidebarState> {
        return this.states[surface].asReadonly();
    }

    /** Stable per-surface signal; safe to assign to a component field. */
    isCollapsedFor(surface: LiveSidebarSurface): Signal<boolean> {
        return this.collapsed[surface];
    }

    /**
     * The categories rail is folded (`categories-hidden` or `collapsed`).
     * Stable per-surface signal.
     */
    areCategoriesHiddenFor(surface: LiveSidebarSurface): Signal<boolean> {
        return this.categoriesHidden[surface];
    }

    /**
     * `Cmd/Ctrl+B`, the header toggle and the floating restore handle: leave
     * `collapsed` for the level the user collapsed from, otherwise collapse
     * everything.
     */
    toggle(surface: LiveSidebarSurface): void {
        if (this.collapsed[surface]()) {
            this.expand(surface);
        } else {
            this.collapse(surface);
        }
    }

    /** Player only. Remembers the current level for `expand()`. */
    collapse(surface: LiveSidebarSurface): void {
        this.setState(surface, 'collapsed');
    }

    /** Leaves `collapsed` for the level it was entered from. */
    expand(surface: LiveSidebarSurface): void {
        this.setState(surface, this.restoreTargets[surface]);
    }

    hideCategories(surface: LiveSidebarSurface): void {
        this.setState(surface, 'categories-hidden');
    }

    showCategories(surface: LiveSidebarSurface): void {
        // The portal has no column to unfold; showing its categories is
        // the popover's job, so the level stays `categories-hidden`.
        this.setState(
            surface,
            surface === 'portal' ? 'categories-hidden' : 'expanded'
        );
    }

    setState(surface: LiveSidebarSurface, state: LiveSidebarState): void {
        const normalised = normaliseState(surface, state);
        if (normalised !== 'collapsed') {
            this.restoreTargets[surface] = normalised;
        }
        this.states[surface].set(normalised);
        persistLiveSidebarState(
            normalised,
            liveSidebarStateStorageKey(surface)
        );
    }
}

/** The portal never carries an in-flow categories column (see above). */
function normaliseState(
    surface: LiveSidebarSurface,
    state: LiveSidebarState
): LiveSidebarState {
    return surface === 'portal' && state === 'expanded'
        ? 'categories-hidden'
        : state;
}
