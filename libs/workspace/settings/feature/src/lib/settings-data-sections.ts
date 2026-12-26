import { SettingsBackupSectionComponent } from './settings-backup-section.component';
import { SettingsCloudSyncSectionComponent } from './settings-cloud-sync-section.component';
import { SettingsServerSectionComponent } from './settings-server-section.component';
import { SettingsStorageSectionComponent } from './settings-storage-section.component';

/** Sections of the "Data" navigation group, imported together by the page. */
export const SETTINGS_DATA_SECTIONS = [
    SettingsServerSectionComponent,
    SettingsStorageSectionComponent,
    SettingsBackupSectionComponent,
    SettingsCloudSyncSectionComponent,
] as const;
