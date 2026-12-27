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

    it('shows a categories arrow beside category sections only', () => {
        const element = render(null);
        const arrows = element.querySelectorAll(
            '[data-test-id="rail-categories-arrow"]'
        );

        expect(
            Array.from(arrows, (arrow) => arrow.getAttribute('data-section'))
        ).toEqual(['live', 'vod']);
    });

    it('emits categoriesRequested from the arrow and from the whole section row', () => {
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
                path: ['/workspace', 'xtreams', 'p1', 'vod'],
                section: 'vod',
            },
            {
                icon: 'search',
                tooltip: 'Search',
                path: ['/workspace/search'],
                exact: true,
            },
        ]);
        const requested: unknown[] = [];
        const selected: unknown[] = [];
        fixture.componentInstance.categoriesRequested.subscribe((event) =>
            requested.push(event.link.section)
        );
        fixture.componentInstance.sectionSelected.subscribe((link) =>
            selected.push(link.section ?? link.tooltip)
        );
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;

        // Search has no categories, so it gets no arrow.
        expect(
            element.querySelectorAll('[data-test-id="rail-categories-arrow"]')
        ).toHaveLength(1);

        (
            element.querySelector(
                '[data-test-id="rail-categories-arrow"]'
            ) as HTMLButtonElement
        ).click();
        expect(requested).toEqual(['vod']);
        expect(selected).toEqual([]);

        // Unified behaviour: the whole row of a section with branches
        // opens its sub-panel instead of navigating directly.
        (element.querySelector('a') as HTMLAnchorElement).click();
        expect(requested).toEqual(['vod', 'vod']);
        expect(selected).toEqual([]);

        // A section without branches navigates directly.
        const links = element.querySelectorAll('a');
        (links[links.length - 1] as HTMLAnchorElement).click();
        expect(selected).toEqual(['Search']);
    });

    it('opens categories with ArrowRight on the section (remote/keyboard)', () => {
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
                path: ['/workspace', 'xtreams', 'p1', 'vod'],
                section: 'vod',
            },
        ]);
        const requested: unknown[] = [];
        fixture.componentInstance.categoriesRequested.subscribe((event) =>
            requested.push(event.link.section)
        );
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;

        (element.querySelector('a') as HTMLAnchorElement).dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'ArrowRight',
                bubbles: true,
            })
        );

        expect(requested).toEqual(['vod']);
    });

    it('marks the selected section as the current page', () => {
        const current = render('vod').querySelectorAll('[aria-current="page"]');

        expect(
            Array.from(current, (link) => link.getAttribute('aria-label'))
        ).toEqual(['Movies']);
    });
});
