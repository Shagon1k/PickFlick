import { DEFAULT_AUTH_RETURN_TARGET, resolveAuthReturnTarget } from '../return-target.js';

describe('resolveAuthReturnTarget', () => {
    it.each([
        '/app',
        '/admin',
        '/admin?tab=users',
        '/admin?tab=application',
        '/settings?tab=privacy&deletion=confirm',
        '/clubs/10000000-0000-4000-8000-000000000031/ratings',
        '/clubs/10000000-0000-4000-8000-000000000031/ratings?sort=title&page=2',
        '/library',
        '/library?tab=my-ratings&q=Alien&score=8',
        '/library?tab=achievements',
        '/clubs/10000000-0000-4000-8000-000000000031/achievements',
        '/library?tab=watchlist&q=Alien+%26+Aliens&priority=HIGH&sort=title&page=2',
        '/library?tab=my-ratings&q=&score=&priority=&sort=default&page=1',
        '/movies/10000000-0000-4000-8000-000000000031',
        '/sessions/30000000-0000-4000-8000-000000000040',
        '/clubs/10000000-0000-4000-8000-000000000031/sessions/new',
        '/invite/club/invite_token-123',
        '/clubs/new',
        '/clubs/10000000-0000-4000-8000-000000000031',
        '/clubs/10000000-0000-4000-8000-000000000031/settings',
        '/clubs/10000000-0000-4000-8000-000000000031/members',
        '/clubs/10000000-0000-4000-8000-000000000031/sessions',
        '/clubs/10000000-0000-4000-8000-000000000031/sessions/past/new',
    ])('should keep the allowed target %s', (target) => {
        expect(resolveAuthReturnTarget(target)).toBe(target);
    });

    it.each([
        'https://evil.example/app',
        '//evil.example/app',
        '/\\evil.example/app',
        '/app?next=https://evil.example',
        '/admin?appRole=APP_ADMIN',
        '/admin/stream',
        '/admin?tab=users&next=//evil.example',
        '/admin?tab=users&tab=users',
        '/settings?tab=privacy&deletion=confirm&next=//evil.example',
        '/settings?tab=privacy&deletion=confirm#hidden',
        '/settings?tab=privacy&deletion=confirm&deletion=confirm',
        // Personal Session invitation links are no longer served.
        '/invite/session/invite_token-123',
        '/clubs/10000000-0000-4000-8000-000000000031/ratings?sort=secret',
        '/clubs/10000000-0000-4000-8000-000000000031/ratings?sort=title&sort=time',
        '/clubs/10000000-0000-4000-8000-000000000031/ratings#hidden',
        '/library/extra',
        '/library#filters',
        '/library?next=//evil.example',
        '/library?tab=unknown',
        '/library?tab=achievements&tab=watchlist',
        '/library?tab=achievements&userId=another',
        '/clubs/10000000-0000-4000-8000-000000000031/achievements?userId=another',
        '/library?score=11',
        '/library?priority=unknown',
        '/library?sort=unknown',
        '/library?page=-1',
        '/library?q=Alien&q=Aliens',
        `/library?q=${'x'.repeat(201)}`,
        '/movies/not-a-uuid',
        '/sessions/not-a-uuid',
        '/sessions/30000000-0000-4000-8000-000000000040?next=//evil.example',
        '/clubs/10000000-0000-4000-8000-000000000031/sessions/new/extra',
        '/movies/10000000-0000-4000-8000-000000000031?next=//evil.example',
        '/invite/club/token/extra',
        '/clubs/not-a-uuid/settings',
        '/clubs/not-a-uuid',
        null,
    ])('should fall back for %s', (target) => {
        expect(resolveAuthReturnTarget(target)).toBe(DEFAULT_AUTH_RETURN_TARGET);
    });
});
