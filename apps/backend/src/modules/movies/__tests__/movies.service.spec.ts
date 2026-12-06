import { Test } from '@nestjs/testing';

import { RUNTIME_ENVIRONMENT } from '../../../config/runtime.module.js';
import { PrismaService } from '../../../database/prisma.service.js';
import {
    buildCanonicalDetails,
    buildMovieDetails,
    buildMovieLookup,
    MOVIE_ID,
} from '../../../testing/movie-fixtures.js';
import { buildDetailsCacheKey } from '../catalog-cache-key.js';
import { MoviesRepository } from '../movies.repository.js';
import { MoviesService } from '../movies.service.js';
import {
    MOVIE_PROVIDER,
    MovieProviderError,
    type TProviderRecord,
    type TProviderSearch,
} from '../providers/movie-provider.js';

describe('MoviesService', () => {
    const provider = {
        search: vi.fn<() => Promise<TProviderSearch>>(),
        fetchDetails: vi.fn<() => Promise<TProviderRecord>>(),
    };
    const repository = {
        getRefreshHours: vi.fn<MoviesRepository['getRefreshHours']>(),
        findCachedSearch: vi.fn<MoviesRepository['findCachedSearch']>(),
        findCachedDetails: vi.fn<MoviesRepository['findCachedDetails']>(),
        saveSearch: vi.fn<MoviesRepository['saveSearch']>(),
        saveDetails: vi.fn<MoviesRepository['saveDetails']>(),
        findExternalIds: vi.fn<MoviesRepository['findExternalIds']>(),
        findCachedPoster: vi.fn<MoviesRepository['findCachedPoster']>(),
        findCachedMetadata: vi.fn<MoviesRepository['findCachedMetadata']>(),
    };
    const database = { movie: { findMany: vi.fn() } };
    const environment = {
        catalog: { provider: 'tmdb', locale: 'en-US', staleHours: 168 },
    };
    let service: MoviesService;
    const now = new Date('2026-10-09T12:00:00Z');
    const old = new Date('2026-10-07T12:00:00Z');
    const search = { query: 'film', page: 1, locale: 'en-US' } as const;
    const emptySearch = { movies: [], page: 1, totalPages: 0, totalResults: 0 };

    beforeEach(async () => {
        vi.resetAllMocks();
        repository.getRefreshHours.mockResolvedValue(24);
        environment.catalog.provider = 'tmdb';
        vi.useFakeTimers();
        vi.setSystemTime(now);
        repository.findCachedDetails.mockResolvedValue(null);
        repository.findCachedSearch.mockResolvedValue(null);
        repository.findExternalIds.mockResolvedValue(buildMovieLookup());
        repository.saveDetails.mockImplementation((_id, _key, record) =>
            Promise.resolve({
                ...buildCanonicalDetails(),
                ...record.data,
                provenance: record.provenance,
            }),
        );
        repository.saveSearch.mockImplementation((_key, data) =>
            Promise.resolve({ ...data, movies: [] }),
        );
        const moduleRef = await Test.createTestingModule({
            providers: [
                MoviesService,
                { provide: PrismaService, useValue: database },
                { provide: MOVIE_PROVIDER, useValue: provider },
                { provide: MoviesRepository, useValue: repository },
                { provide: RUNTIME_ENVIRONMENT, useValue: environment },
            ],
        }).compile();
        service = moduleRef.get(MoviesService);
    });

    afterEach(() => vi.useRealTimers());

    it('should apply saved freshness on the next search without scheduling background requests', async () => {
        repository.findCachedSearch.mockResolvedValue({
            data: emptySearch,
            fetchedAt: new Date(now.getTime() - 18 * 3600000),
        });
        repository.getRefreshHours.mockResolvedValue(24);
        expect((await service.search(search)).state).toBe('fresh');
        expect(provider.search).not.toHaveBeenCalled();
        repository.getRefreshHours.mockResolvedValue(12);
        provider.search.mockResolvedValue(emptySearch);
        expect((await service.search(search)).state).toBe('fresh');
        expect(provider.search).toHaveBeenCalledOnce();
    });

    it('should resolve a poster from caches without calling catalog providers', async () => {
        repository.findCachedPoster.mockResolvedValue('https://image.tmdb.org/poster.jpg');
        expect(await service.getCachedPoster(MOVIE_ID)).toBe('https://image.tmdb.org/poster.jpg');
        expect(repository.findCachedPoster).toHaveBeenCalledWith(
            MOVIE_ID,
            'tmdb',
            buildDetailsCacheKey('tmdb', 'en-US'),
        );
        expect(provider.search).not.toHaveBeenCalled();
        expect(provider.fetchDetails).not.toHaveBeenCalled();
    });

    it('should read nomination summaries and cached genres without calling a provider', async () => {
        database.movie.findMany.mockResolvedValue([
            { id: MOVIE_ID, title: 'Stored title', releaseYear: 2026 },
        ]);
        repository.findCachedMetadata.mockResolvedValue(
            new Map([[MOVIE_ID, { ...buildCanonicalDetails(), genres: ['Drama'] }]]),
        );
        const summaries = await service.findSummaries(database as unknown as PrismaService, [
            MOVIE_ID,
            'missing',
        ]);
        expect([...summaries.values()]).toEqual([
            { id: MOVIE_ID, title: 'Stored title', year: 2026, genres: ['Drama'] },
            { id: 'missing', title: null, year: null, genres: [] },
        ]);
        expect(repository.findCachedMetadata).toHaveBeenCalledWith(
            [MOVIE_ID, 'missing'],
            buildDetailsCacheKey('tmdb', 'en-US'),
        );
        expect(provider.fetchDetails).not.toHaveBeenCalled();
        expect(provider.search).not.toHaveBeenCalled();
    });

    it('should return backend-built outbound links without exposing identifiers', async () => {
        repository.findCachedDetails.mockResolvedValue({
            data: buildCanonicalDetails(),
            fetchedAt: now,
        });
        repository.findExternalIds.mockResolvedValue({
            externalIds: [
                { source: 'imdb', externalId: 'tt0000100' },
                { source: 'poiskkino', externalId: '258687' },
            ],
        });
        expect(await service.getDetailsResponse(MOVIE_ID)).toMatchObject({
            result: { state: 'fresh', data: { id: MOVIE_ID } },
            links: {
                imdb: 'https://www.imdb.com/title/tt0000100/',
                kinopoisk: 'https://www.kinopoisk.ru/film/258687/',
                letterboxd: 'https://letterboxd.com/imdb/tt0000100/',
            },
        });
        repository.findExternalIds.mockResolvedValue({
            externalIds: [{ source: 'tmdb', externalId: '157336' }],
        });
        expect(await service.getDetailsResponse(MOVIE_ID)).toMatchObject({
            links: { imdb: null, letterboxd: 'https://letterboxd.com/tmdb/157336/' },
        });
        repository.findCachedDetails.mockResolvedValue(null);
        repository.findExternalIds.mockResolvedValue(null);
        expect(await service.getDetailsResponse(MOVIE_ID)).toEqual({
            result: { state: 'unavailable', reason: 'NOT_FOUND' },
            links: { imdb: null, kinopoisk: null, letterboxd: null },
        });
    });

    it('should return fresh details without calling the provider', async () => {
        repository.findCachedDetails.mockResolvedValue({
            data: buildCanonicalDetails(),
            fetchedAt: now,
        });
        expect(await service.getDetails(MOVIE_ID)).toMatchObject({
            state: 'fresh',
            data: { id: MOVIE_ID },
        });
        expect(provider.fetchDetails).not.toHaveBeenCalled();
    });

    it('should persist fetched details and return them as fresh', async () => {
        provider.fetchDetails.mockResolvedValue(buildMovieDetails());
        expect(await service.getDetails(MOVIE_ID)).toMatchObject({
            state: 'fresh',
            fetchedAt: now.toISOString(),
        });
        expect(repository.saveDetails).toHaveBeenCalledWith(
            MOVIE_ID,
            expect.any(String),
            buildMovieDetails(),
            now,
        );
    });

    it('should report and cache partial details until the next refresh', async () => {
        const record = buildMovieDetails();
        record.provenance.push({
            source: 'thetvdb',
            fetchedAt: null,
            reason: 'TIMEOUT',
            sections: ['metadata'],
        });
        provider.fetchDetails.mockResolvedValue(record);
        const fetched = await service.getDetails(MOVIE_ID);
        expect(fetched).toMatchObject({ state: 'partial' });
        if (fetched.state !== 'partial') throw new Error('expected partial details');
        repository.findCachedDetails.mockResolvedValue({ data: fetched.data, fetchedAt: now });
        expect(await service.getDetails(MOVIE_ID)).toMatchObject({ state: 'partial' });
        expect(provider.fetchDetails).toHaveBeenCalledOnce();
    });

    it('should require opt-in before serving stale details', async () => {
        repository.findCachedDetails.mockResolvedValue({
            data: buildCanonicalDetails(),
            fetchedAt: old,
        });
        provider.fetchDetails.mockRejectedValue(new MovieProviderError('TIMEOUT'));
        expect(await service.getDetails(MOVIE_ID)).toMatchObject({
            state: 'unavailable',
            reason: 'TIMEOUT',
        });
        expect(await service.getDetails(MOVIE_ID, { allowStale: true })).toMatchObject({
            state: 'stale',
            reason: 'TIMEOUT',
            fetchedAt: old.toISOString(),
        });
    });

    it('should preserve the provider retry time in a stale response', async () => {
        const retryAt = new Date(now.getTime() + 60_000);
        repository.findCachedDetails.mockResolvedValue({
            data: buildCanonicalDetails(),
            fetchedAt: old,
        });
        provider.fetchDetails.mockRejectedValue(new MovieProviderError('RATE_LIMITED', retryAt));
        expect(await service.getDetails(MOVIE_ID, { allowStale: true })).toMatchObject({
            state: 'stale',
            reason: 'RATE_LIMITED',
            retryAt: retryAt.toISOString(),
        });
    });

    it.each(['NOT_FOUND', 'AUTHENTICATION', 'INVALID_RESPONSE', 'DISABLED'] as const)(
        'should never use stale data after %s',
        async (reason) => {
            repository.findCachedDetails.mockResolvedValue({
                data: buildCanonicalDetails(),
                fetchedAt: old,
            });
            provider.fetchDetails.mockRejectedValue(new MovieProviderError(reason));
            expect(await service.getDetails(MOVIE_ID, { allowStale: true })).toMatchObject({
                state: 'unavailable',
                reason,
            });
        },
    );

    it.each([new Date('2026-10-01T12:00:00Z'), new Date('2026-10-10T12:00:00Z')])(
        'should reject an expired or future cache %#',
        async (fetchedAt) => {
            repository.findCachedDetails.mockResolvedValue({
                data: buildCanonicalDetails(),
                fetchedAt,
            });
            provider.fetchDetails.mockRejectedValue(new MovieProviderError('UNAVAILABLE'));
            expect(await service.getDetails(MOVIE_ID, { allowStale: true })).toMatchObject({
                state: 'unavailable',
            });
        },
    );

    it('should propagate persistence failure instead of calling it provider unavailability', async () => {
        provider.fetchDetails.mockResolvedValue(buildMovieDetails());
        repository.saveDetails.mockRejectedValue(new Error('database write failed'));
        await expect(service.getDetails(MOVIE_ID)).rejects.toThrow('database write failed');
    });

    it('should keep search cache keys specific to query and page', async () => {
        provider.search.mockResolvedValue(emptySearch);
        await service.search(search);
        await service.search(search);
        await service.search({ ...search, page: 2 });
        const calls = repository.saveSearch.mock.calls;
        expect(calls[0]?.[0]).toBe(calls[1]?.[0]);
        expect(calls[0]?.[0]).not.toBe(calls[2]?.[0]);
        expect(provider.search).toHaveBeenCalledWith(search);
    });

    it('should return explicit no-results and reuse a fresh search snapshot', async () => {
        repository.findCachedSearch.mockResolvedValue({ data: emptySearch, fetchedAt: now });
        expect(await service.search({ ...search, query: 'unknown' })).toMatchObject({
            state: 'fresh',
            data: { movies: [] },
        });
        expect(provider.search).not.toHaveBeenCalled();
    });

    it('should expose stale search results only with explicit opt-in', async () => {
        repository.findCachedSearch.mockResolvedValue({ data: emptySearch, fetchedAt: old });
        provider.search.mockRejectedValue(new MovieProviderError('UNAVAILABLE'));
        expect(await service.search(search)).toMatchObject({ state: 'unavailable' });
        expect(await service.search(search, { allowStale: true })).toMatchObject({
            state: 'stale',
        });
    });

    it('should isolate search caches by the configured provider', async () => {
        provider.search.mockResolvedValue(emptySearch);
        await service.search(search);
        environment.catalog.provider = 'poiskkino-thetvdb';
        await service.search(search);
        const calls = repository.saveSearch.mock.calls;
        expect(calls[1]?.[0]).not.toBe(calls[0]?.[0]);
    });
});
