import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { WorkspaceShellRailLinksComponent } from './workspace-shell-rail-links.component';

describe('WorkspaceShellRailLinksComponent', () => {
    function render(selectedSection: string | null, expanded = false) {
        TestBed.configureTestingModule({
            imports: [WorkspaceShellRailLinksComponent],
            providers: [provideRouter([])],
        });
        const fixture = TestBed.createComponent(
            WorkspaceShellRailLinksComponent
        );
        fixture.componentRef.setInput('label', 'Source sections');
        fixture.componentRef.setInput('expanded', expanded);
        fixture.componentRef.setInput('selectedSection', selectedSection);
        fixture.componentRef.setInput('links', [
            {
                icon: 'live_tv',
                tooltip: 'Live TV',
                path: ['/workspace', 'xtreams', 'p1', 'live'],
                section: 'live',
            },
            {
                icon: 'movie',
                tooltip: 'Movies',
                path: ['/workspace', 'xtreams', 'p1', 'vod'],
                section: 'vod',
            },
        ]);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('names its navigation landmark with the given label', () => {
        const nav = render(null).querySelector('nav');

        expect(nav?.getAttribute('aria-label')).toBe('Source sections');
    });

    it('renders no-source placeholders without marking them current', () => {
        TestBed.configureTestingModule({
            imports: [WorkspaceShellRailLinksComponent],
            providers: [provideRouter([])],
        });
        const fixture = TestBed.createComponent(
            WorkspaceShellRailLinksComponent
        );
        fixture.componentRef.setInput('label', 'Source sections');
        fixture.componentRef.setInput('links', [
            {
                icon: 'movie',
                tooltip: 'Movies',
                path: ['/workspace/sources'],
                exact: true,
                section: 'vod',
                queryParams: { section: 'vod' },
            },
            {
                icon: 'live_tv',
                tooltip: 'Live TV',
                path: ['/workspace/sources'],
                exact: true,
                section: 'live',
                queryParams: { section: 'live' },
            },
        ]);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const hrefs = Array.from(element.querySelectorAll('a'), (link) =>
            link.getAttribute('href')
        );

        expect(hrefs).toEqual([
            '/workspace/sources?section=vod',
            '/workspace/sources?section=live',
        ]);
        expect(element.querySelector('[aria-current="page"]')).toBeNull();
    });

    it('shows each section name under its icon', () => {
        const labels = render(null).querySelectorAll('.rail-link-label');

        expect(
            Array.from(labels, (label) => label.textContent?.trim())
        ).toEqual(['Live TV', 'Movies']);
    });

    it('marks the nav expanded on Home, collapsed elsewhere', () => {
        expect(render(null).querySelector('nav')?.classList).not.toContain(
            'is-expanded'
        );
        TestBed.resetTestingModule();
        expect(render(null, true).querySelector('nav')?.classList).toContain(
            'is-expanded'
        );
    });

    it('marks the selected section as the current page', () => {
        const current = render('vod').querySelectorAll('[aria-current="page"]');

        expect(
            Array.from(current, (link) => link.getAttribute('aria-label'))
        ).toEqual(['Movies']);
    });
});
