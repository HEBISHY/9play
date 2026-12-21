import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CaptureDevicePickerComponent } from './capture-device-picker.component';

describe('CaptureDevicePickerComponent', () => {
    let fixture: ComponentFixture<CaptureDevicePickerComponent>;
    let component: CaptureDevicePickerComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [CaptureDevicePickerComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(CaptureDevicePickerComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('label', 'Video device');
        fixture.componentRef.setInput('defaultLabel', 'Default device');
        fixture.componentRef.setInput('devices', [
            { deviceId: 'usb-1', label: 'USB Video' },
            {
                deviceId: 'cam-1',
                label: 'Integrated Camera: Integrated Camera',
            },
        ]);
        fixture.componentRef.setInput('selectedId', 'usb-1');
        fixture.detectChanges();
    });

    afterEach(() => fixture.destroy());

    it('shows the selected USB device cleanly with its badge', () => {
        const toggle = fixture.nativeElement.querySelector(
            '.picker__toggle'
        ) as HTMLElement;
        expect(toggle.textContent).toContain('USB Video');
        expect(toggle.querySelector('.picker__badge')?.textContent).toContain(
            'USB'
        );
        expect(component.current().name).toBe('USB Video');
    });

    it('opens the list and emits the chosen device', () => {
        const chosen: string[] = [];
        component.selected.subscribe((id) => chosen.push(id));
        (
            fixture.nativeElement.querySelector(
                '.picker__toggle'
            ) as HTMLButtonElement
        ).click();
        fixture.detectChanges();

        const options = fixture.nativeElement.querySelectorAll(
            '.picker__option'
        ) as NodeListOf<HTMLButtonElement>;
        expect(options.length).toBe(3); // default + two devices
        expect(options[2].textContent).toContain('Integrated Camera');
        expect(options[2].textContent).not.toContain(
            'Integrated Camera: Integrated Camera'
        );
        options[2].click();
        expect(chosen).toEqual(['cam-1']);
        expect(component.open()).toBe(false);
    });
});
