import {
    ChangeDetectionStrategy,
    Component,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { ArtworkImageService } from '@iptvnator/services';
import type { UpNextRailItem } from './up-next-rail.util';

/**
 * "Up Next" side rail shown next to the inline series player when the
 * theater stage is wider than 16:9 (Netflix/Plex pattern). Purely
 * presentational: the host builds the items and handles selection.
 */
@Component({
    selector: 'app-up-next-rail',
    templateUrl: './up-next-rail.component.html',
    styleUrl: './up-next-rail.component.scss',
    imports: [MatIconModule, TranslateModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UpNextRailComponent {
    private readonly artworkImage = inject(ArtworkImageService);
    readonly items = input.required<UpNextRailItem[]>();

    readonly episodeSelected = output<UpNextRailItem>();

    /** Stills that failed even the main-process fetch: icon tile instead. */
    private readonly failedStills = signal<ReadonlySet<string>>(new Set());
    /** Data URLs fetched for stills Chromium refused directly, by URL. */
    private readonly fallbackImages = signal<Record<string, string>>({});
    private readonly fallbackInFlight = new Set<string>();

    stillSrc(item: UpNextRailItem): string | null {
        const url = item.thumbnailUrl;
        if (!url || this.failedStills().has(url)) {
            return null;
        }
        return this.fallbackImages()[url] ?? url;
    }

    onStillError(item: UpNextRailItem): void {
        const url = item.thumbnailUrl;
        if (!url) return;
        const rendered = this.stillSrc(item);
        if (rendered?.startsWith('data:')) {
            this.failedStills.update((failed) => new Set(failed).add(url));
            return;
        }
        if (this.fallbackInFlight.has(url)) return;
        this.fallbackInFlight.add(url);
        void this.artworkImage.fallbackDataUrl(url).then((dataUrl) => {
            this.fallbackInFlight.delete(url);
            if (dataUrl) {
                this.fallbackImages.update((state) => ({
                    ...state,
                    [url]: dataUrl,
                }));
            } else {
                this.failedStills.update((failed) => new Set(failed).add(url));
            }
        });
    }

    onSelect(item: UpNextRailItem): void {
        if (item.isPlaying) {
            return;
        }
        this.episodeSelected.emit(item);
    }
}
