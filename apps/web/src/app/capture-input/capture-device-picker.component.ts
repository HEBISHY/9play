import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    HostListener,
    computed,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import {
    CaptureDeviceOption,
    cleanDeviceLabel,
    deviceBadge,
} from './capture-input.utils';

interface PickerOption {
    id: string;
    raw: string;
    name: string;
    detail: string;
    badge: 'USB' | 'HDMI' | null;
}

/**
 * Professional device picker replacing the native <select>: clean short
 * names, a USB/HDMI badge for capture devices, the full raw name as a
 * muted second line, and a clear check on the current choice.
 */
@Component({
    selector: 'app-capture-device-picker',
    templateUrl: './capture-device-picker.component.html',
    styleUrl: './capture-device-picker.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MatIcon],
})
export class CaptureDevicePickerComponent {
    readonly label = input.required<string>();
    readonly icon = input('videocam');
    readonly defaultLabel = input.required<string>();
    readonly devices = input<readonly CaptureDeviceOption[]>([]);
    readonly selectedId = input('');
    readonly testId = input<string | null>(null);
    /** Device pickers offer a system-default entry; plain option lists do not. */
    readonly showDefault = input(true);
    readonly selected = output<string>();

    readonly open = signal(false);
    private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
    private readonly toggle =
        viewChild.required<ElementRef<HTMLButtonElement>>('toggle');

    readonly options = computed<PickerOption[]>(() => {
        const counts = new Map<string, number>();
        return this.devices().map((device) => {
            const clean = cleanDeviceLabel(device.label);
            const seen = (counts.get(clean) ?? 0) + 1;
            counts.set(clean, seen);
            const duplicates = this.devices().filter(
                (d) => cleanDeviceLabel(d.label) === clean
            ).length;
            return {
                id: device.deviceId,
                raw: device.label,
                name: duplicates > 1 ? `${clean} (${seen})` : clean,
                // Full raw name only when it disambiguates twins;
                // otherwise it is just the long repeated name again.
                detail: duplicates > 1 ? device.label : '',
                badge: deviceBadge(device.label),
            };
        });
    });

    readonly current = computed<PickerOption>(
        () =>
            this.options().find((o) => o.id === this.selectedId()) ?? {
                id: '',
                raw: '',
                name: this.showDefault()
                    ? this.defaultLabel()
                    : this.selectedId(),
                detail: '',
                badge: null,
            }
    );

    choose(id: string): void {
        this.open.set(false);
        if (id !== this.selectedId()) this.selected.emit(id);
        this.toggle().nativeElement.focus();
    }

    onListKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            this.open.set(false);
            this.toggle().nativeElement.focus();
            return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const items = [
            ...this.root().nativeElement.querySelectorAll<HTMLButtonElement>(
                '.picker__option'
            ),
        ];
        const index = items.indexOf(
            document.activeElement as HTMLButtonElement
        );
        const next =
            event.key === 'ArrowDown'
                ? Math.min(items.length - 1, index + 1)
                : Math.max(0, index - 1);
        items[next]?.focus();
    }

    @HostListener('document:click', ['$event'])
    onDocumentClick(event: MouseEvent): void {
        if (
            this.open() &&
            !this.root().nativeElement.contains(event.target as Node)
        )
            this.open.set(false);
    }
}
