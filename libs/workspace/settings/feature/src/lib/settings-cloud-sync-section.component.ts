import {
    ChangeDetectionStrategy,
    Component,
    inject,
    OnInit,
    signal,
    ViewEncapsulation,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
    MatSlideToggleChange,
    MatSlideToggleModule,
} from '@angular/material/slide-toggle';
import { TranslateModule } from '@ngx-translate/core';
import { SettingsCloudSyncFacade } from './settings-cloud-sync.facade';
import type { CloudSyncConflictChoice } from './settings-cloud-sync-data';

/**
 * Experimental cloud sync (Xtream only): enable/disable per source,
 * last-sync status, sync now, first-link preview with explicit conflict
 * choices, and vault deletion behind an explicit warning. Layout stays
 * LTR like the rest of settings; text follows the app language.
 */
@Component({
    selector: 'app-settings-cloud-sync-section',
    imports: [
        MatButtonModule,
        MatIconModule,
        MatProgressSpinnerModule,
        MatSlideToggleModule,
        TranslateModule,
    ],
    providers: [SettingsCloudSyncFacade],
    templateUrl: './settings-cloud-sync-section.component.html',
    styleUrls: ['./settings-cloud-sync-section.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsCloudSyncSectionComponent implements OnInit {
    readonly facade = inject(SettingsCloudSyncFacade);
    /** Per-conflict choice; absent means keep the local value. */
    readonly choices = signal<Record<string, CloudSyncConflictChoice>>({});

    ngOnInit(): void {
        void this.facade.load();
    }

    onSelectSource(event: Event): void {
        const value = (event.target as HTMLSelectElement).value;
        this.choices.set({});
        this.facade.select(value || null);
    }

    onToggle(event: MatSlideToggleChange): void {
        void this.facade.toggleEnabled(event.checked);
    }

    onChoice(field: string, choice: CloudSyncConflictChoice): void {
        this.choices.update((current) => ({ ...current, [field]: choice }));
    }

    confirmPreview(): void {
        void this.facade.confirmPreview(this.choices());
    }

    lastSyncLabel(): string | null {
        const lastSyncAt = this.facade.state().lastSyncAt;
        return lastSyncAt ? new Date(lastSyncAt).toLocaleString() : null;
    }

    conflictLabelKey(field: string): string {
        return `SETTINGS.CLOUD_SYNC_CONFLICT_${field
            .replace(/([A-Z])/g, '_$1')
            .toUpperCase()}`;
    }

    conflictCount(value: string[] | boolean | undefined): number {
        return Array.isArray(value) ? value.length : value ? 1 : 0;
    }
}
