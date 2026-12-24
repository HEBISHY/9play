import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { createPlaybackSessionKey } from '@iptvnator/playback/util';
import type { ResolvedPortalPlayback } from '@iptvnator/shared/interfaces';
import { StateViewComponent } from '@iptvnator/ui/state';
import { WebPlayerViewComponent } from '@iptvnator/ui/playback';
import {
    APPROVED_RADIO_STATIONS,
    type XtreamRadioStation,
} from './xtream-radio.utils';

/**
 * The radio section: only the approved fixed stations — Qur'an radio
 * from several countries and Sunni Islamic stations, Cairo first —
 * subscription or not. The subscription's own radio category (music
 * and singer stations) is deliberately not shown here.
 *
 * Each station is the broadcaster's official direct stream and plays
 * through the same shared web player as Live TV.
 */
@Component({
    selector: 'app-xtream-radio',
    templateUrl: './xtream-radio.component.html',
    styleUrl: './xtream-radio.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        MatIcon,
        StateViewComponent,
        TranslatePipe,
        WebPlayerViewComponent,
    ],
})
export class XtreamRadioComponent {
    private readonly route = inject(ActivatedRoute);
    private readonly queryParams = toSignal(this.route.queryParamMap);

    /** The approved stations only, Cairo first. */
    readonly stations = APPROVED_RADIO_STATIONS;

    /** The header search box filters stations on this page (`?q=`). */
    readonly visibleStations = computed(() => {
        const term = (this.queryParams()?.get('q') ?? '').trim().toLowerCase();
        if (!term) return this.stations;
        return this.stations.filter((station) =>
            station.name.toLowerCase().includes(term)
        );
    });

    readonly selected = signal<XtreamRadioStation | null>(null);

    /** Station key → the icon URL whose image failed to load. */
    private readonly failedIcons = signal<ReadonlyMap<string, string>>(
        new Map()
    );

    /**
     * The station icon to draw: a dead URL falls back to the same icon as
     * no icon, while a different URL for the station still shows.
     */
    visibleStationIcon(station: XtreamRadioStation): string | null {
        return station.icon &&
            this.failedIcons().get(station.key) !== station.icon
            ? station.icon
            : null;
    }

    onStationIconError(station: XtreamRadioStation): void {
        if (
            !station.icon ||
            this.failedIcons().get(station.key) === station.icon
        ) {
            return;
        }
        this.failedIcons.update((failed) =>
            new Map(failed).set(station.key, station.icon)
        );
    }

    /** The selected station as live playback for the shared player. */
    readonly playback = computed<ResolvedPortalPlayback | null>(() => {
        const station = this.selected();
        if (!station) return null;
        return {
            streamUrl: station.streamUrl,
            title: station.name,
            thumbnail: station.icon || null,
            isLive: true,
            sourceKind: station.sourceKind,
        };
    });

    readonly playbackSessionKey = computed(() => {
        const station = this.selected();
        if (!station) return '';
        return createPlaybackSessionKey({
            kind: 'live',
            sourceId: '9play-radio',
            contentId: station.key,
        });
    });

    select(station: XtreamRadioStation): void {
        this.selected.set(station);
    }
}
