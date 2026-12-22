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
import type { XtreamLiveStream } from '@iptvnator/shared/interfaces';
import { StateViewComponent } from '@iptvnator/ui/state';
import { AudioPlayerComponent } from '@iptvnator/ui/playback';
import { XtreamStore } from '@iptvnator/portal/xtream/data-access/store';
import { XtreamUrlService } from '@iptvnator/portal/xtream/data-access';
import { selectXtreamRadioStations } from './xtream-radio.utils';

/**
 * The Xtream radio section: the source's radio live category as its own
 * page (fourth section beside Live/Movies/Series), stations playing
 * through the shared audio player like Stalker/M3U radio.
 */
@Component({
    selector: 'app-xtream-radio',
    templateUrl: './xtream-radio.component.html',
    styleUrl: './xtream-radio.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AudioPlayerComponent, MatIcon, StateViewComponent, TranslatePipe],
})
export class XtreamRadioComponent {
    private readonly xtreamStore = inject(XtreamStore);
    private readonly urlService = inject(XtreamUrlService);
    private readonly route = inject(ActivatedRoute);
    private readonly queryParams = toSignal(this.route.queryParamMap);

    readonly stations = computed(() =>
        selectXtreamRadioStations(
            this.xtreamStore.liveCategories(),
            this.xtreamStore.liveStreams()
        )
    );

    /** The header search box filters stations on this page (`?q=`). */
    readonly visibleStations = computed(() => {
        const term = (this.queryParams()?.get('q') ?? '').trim().toLowerCase();
        if (!term) return this.stations();
        return this.stations().filter((station) =>
            station.name.toLowerCase().includes(term)
        );
    });

    readonly isLoading = computed(
        () =>
            this.stations().length === 0 &&
            (this.xtreamStore.isLoadingContent() ||
                this.xtreamStore.isLoadingCategories() ||
                this.xtreamStore.isImporting())
    );

    readonly selected = signal<XtreamLiveStream | null>(null);

    readonly selectedUrl = computed(() => {
        const station = this.selected();
        if (!station) return '';
        const directSource = station.direct_source?.trim();
        if (directSource) return directSource;
        const playlist = this.xtreamStore.currentPlaylist();
        if (!playlist) return '';
        return this.urlService.constructRadioUrl(
            {
                serverUrl: playlist.serverUrl,
                username: playlist.username,
                password: playlist.password,
                allowedOutputFormats: playlist.allowedOutputFormats,
            },
            station.stream_id
        );
    });

    stationName(station: XtreamLiveStream): string {
        return station.name;
    }

    select(station: XtreamLiveStream): void {
        this.selected.set(station);
    }

    switchStation(direction: 'next' | 'previous'): void {
        const stations = this.visibleStations();
        if (stations.length === 0) return;
        const current = this.selected();
        const index = current
            ? stations.findIndex(
                  (station) => station.stream_id === current.stream_id
              )
            : -1;
        const step = direction === 'next' ? 1 : -1;
        const next =
            stations[(index + step + stations.length) % stations.length];
        if (next) this.selected.set(next);
    }
}
