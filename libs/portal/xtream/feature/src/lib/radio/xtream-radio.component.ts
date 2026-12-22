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
import { XtreamStore } from '@iptvnator/portal/xtream/data-access/store';
import { XtreamUrlService } from '@iptvnator/portal/xtream/data-access';
import {
    CAIRO_QURAN_RADIO_STATION,
    selectXtreamRadioStations,
    type XtreamRadioStation,
} from './xtream-radio.utils';

/**
 * The Xtream radio section: the source's radio live category as its own
 * page (fourth section beside Live/Movies/Series).
 *
 * A station is an ordinary Xtream live stream, so it plays exactly like
 * one: the panel's live endpoint in the account's allowed format
 * (m3u8/ts) through the shared web player, headers and format recovery
 * included. The plain `<audio>` player Stalker/M3U radio uses cannot
 * take those forms, and panels do not advertise an mp3 form of the
 * live endpoint — `allowed_output_formats` is m3u8/ts — so there is no
 * audio-only URL to hand it.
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
    private readonly xtreamStore = inject(XtreamStore);
    private readonly urlService = inject(XtreamUrlService);
    private readonly route = inject(ActivatedRoute);
    private readonly queryParams = toSignal(this.route.queryParamMap);

    /** The fixed Cairo Quran station first, then the subscription's. */
    readonly stations = computed(() => [
        CAIRO_QURAN_RADIO_STATION,
        ...selectXtreamRadioStations(
            this.xtreamStore.liveCategories(),
            this.xtreamStore.liveStreams()
        ),
    ]);

    /** The header search box filters stations on this page (`?q=`). */
    readonly visibleStations = computed(() => {
        const term = (this.queryParams()?.get('q') ?? '').trim().toLowerCase();
        if (!term) return this.stations();
        return this.stations().filter((station) =>
            station.name.toLowerCase().includes(term)
        );
    });

    /** Subscription stations still arriving; the fixed one already plays. */
    readonly isLoading = computed(
        () =>
            this.stations().length === 1 &&
            (this.xtreamStore.isLoadingContent() ||
                this.xtreamStore.isLoadingCategories() ||
                this.xtreamStore.isImporting())
    );

    readonly selected = signal<XtreamRadioStation | null>(null);

    /** The selected station as the live playback Live TV would build. */
    readonly playback = computed<ResolvedPortalPlayback | null>(() => {
        const station = this.selected();
        if (!station) return null;
        if (station.streamUrl) {
            return {
                streamUrl: station.streamUrl,
                title: station.name,
                thumbnail: station.icon || null,
                isLive: true,
            };
        }
        const playlist = this.xtreamStore.currentPlaylist();
        if (!playlist || station.xtreamId == null) return null;
        const credentials = {
            serverUrl: playlist.serverUrl,
            username: playlist.username,
            password: playlist.password,
            allowedOutputFormats: playlist.allowedOutputFormats,
        };
        const streamUrl = this.urlService.constructLiveUrl(
            credentials,
            station.xtreamId
        );
        if (!streamUrl) return null;
        return {
            streamUrl,
            liveAutoTsUrl: this.urlService.constructAutoLiveTsUrl(
                credentials,
                station.xtreamId
            ),
            userAgent: playlist.userAgent,
            referer: playlist.referrer,
            origin: playlist.origin,
            title: station.name,
            thumbnail: station.icon || null,
            isLive: true,
            catalogIdentity: {
                playlistId: playlist.id,
                type: 'live',
                id: station.xtreamId,
            },
        };
    });

    readonly playbackSessionKey = computed(() => {
        const station = this.selected();
        if (!station) return '';
        const playlist = this.xtreamStore.currentPlaylist();
        return createPlaybackSessionKey({
            kind: 'live',
            sourceId: station.streamUrl ? '9play-radio' : (playlist?.id ?? ''),
            contentId: station.key,
        });
    });

    select(station: XtreamRadioStation): void {
        this.selected.set(station);
    }
}
