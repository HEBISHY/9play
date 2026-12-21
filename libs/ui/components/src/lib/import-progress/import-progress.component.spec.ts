import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    ImportProgressComponent,
    type ImportProgressView,
} from './import-progress.component';

const VIEW: ImportProgressView = {
    title: 'Syncing account',
    source: 'REMOTE',
    phase: 'Loading movies',
    detail: 'This can take a while.',
    progress: 'Movies: 20 / 100',
    tone: 'remote',
    current: 20,
    total: 100,
    canCancel: true,
};

describe('ImportProgressComponent', () => {
    let fixture: ComponentFixture<ImportProgressComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                ImportProgressComponent,
                NoopAnimationsModule,
                TranslateModule.forRoot(),
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(ImportProgressComponent);
        fixture.componentRef.setInput('view', VIEW);
    });

    it('renders the contained sync pill with phase, progress and cancel', () => {
        fixture.componentRef.setInput('contained', true);
        const cancelled = jest.fn();
        fixture.componentInstance.cancelRequested.subscribe(cancelled);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const overlay = host.querySelector('.workspace-loading-overlay');
        expect(
            overlay?.classList.contains('workspace-loading-overlay--contained')
        ).toBe(true);
        expect(host.querySelector('h3')?.textContent).toContain(
            'Syncing account'
        );
        expect(
            host.querySelector('.workspace-loading-overlay__phase')?.textContent
        ).toContain('Loading movies');
        expect(
            host.querySelector('.workspace-loading-overlay__progress-copy')
                ?.textContent
        ).toContain('Movies: 20 / 100');

        host.querySelector<HTMLButtonElement>(
            '.workspace-loading-overlay__action'
        )?.click();
        expect(cancelled).toHaveBeenCalledTimes(1);
    });

    // The contained pill must not cover the pane: no full-pane scrim or
    // blur, clicks pass through the wrapper, and it pins to the top instead
    // of centring a big card over (possibly empty) content.
    it('keeps the contained pill small and non-blocking in its stylesheet', () => {
        const source = readFileSync(
            resolve(
                process.cwd(),
                'libs/ui/components/src/lib/import-progress/import-progress.component.scss'
            ),
            'utf8'
        );
        const contained =
            source.match(
                /\.workspace-loading-overlay--contained\s*\{([\s\S]*?)\n\}/
            )?.[1] ?? '';

        expect(contained).toMatch(/inset:\s*12px 12px auto;/);
        expect(contained).toMatch(/background:\s*none;/);
        expect(contained).toMatch(/backdrop-filter:\s*none;/);
        expect(contained).toMatch(/pointer-events:\s*none;/);
        expect(contained).not.toMatch(/inset:\s*0;/);
    });
});
