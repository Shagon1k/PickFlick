import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import {
    type TCloseNomination,
    type TNominations,
    type TSubmitNomination,
} from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import {
    assertActive,
    countActiveMembers,
    type TMembership,
} from '../../clubs/access/club-access.js';
import { recordClubActivity } from '../../clubs/access/club-activity.js';
import { MoviesService } from '../../movies/movies.service.js';
import { Transactions } from '../../notifications/transactions.js';
import { assertManager, recordSessionAction } from '../session-access.js';
import { lockSessionForMember } from '../session-lock.js';
import { canViewNominationAuthors } from '../session-visibility.js';
import { advanceNomination, completeNomination } from './nomination-completion.js';

const MAX_SUGGESTIONS = 12;

@Injectable()
export class NominationsService {
    constructor(
        private readonly transactions: Transactions,
        private readonly movies: MoviesService,
    ) {}

    async loadNominations(
        tx: Prisma.TransactionClient,
        session: Prisma.SessionGetPayload<object>,
        viewer: {
            userId: string;
            membership: TMembership;
            canManage: boolean;
        },
    ): Promise<TNominations> {
        const { membership } = viewer;
        const id = session.id;
        const participants = await tx.sessionParticipant.findMany({
            where: { sessionId: id, status: 'ACCEPTED' },
            select: {
                membershipId: true,
                nomination: { select: { id: true, movieId: true, submittedAt: true } },
                membership: { select: { user: { select: { displayName: true } } } },
            },
        });
        const own = participants.find((participant) => participant.membershipId === membership.id);
        const rows = participants
            .flatMap((participant) =>
                participant.nomination
                    ? [
                          {
                              ...participant.nomination,
                              author: participant.membership.user.displayName,
                          },
                      ]
                    : [],
            )
            .sort(
                (a, b) =>
                    a.submittedAt.getTime() - b.submittedAt.getTime() || a.id.localeCompare(b.id),
            );
        const isHidden = !membership.club.showNominationsBeforeSubmit && !own?.nomination;
        const canSubmit =
            membership.club.lifecycle === 'ACTIVE' && Boolean(own) && !own?.nomination;
        const suggestionIds = canSubmit
            ? await findPastLosingNominations(tx, viewer.userId, session)
            : [];
        const watchlist = canSubmit
            ? await tx.watchlistItem.findMany({
                  where: { userId: viewer.userId },
                  select: { movieId: true },
                  orderBy: [{ priority: 'desc' }, { addedAt: 'asc' }, { movieId: 'asc' }],
              })
            : [];
        const visible = isHidden ? [] : rows;
        const ids = [
            ...new Set([
                ...visible.map((row) => row.movieId),
                ...suggestionIds,
                ...watchlist.map((item) => item.movieId),
                ...(own?.nomination ? [own.nomination.movieId] : []),
            ]),
        ];
        const summaries = await this.movies.findSummaries(tx, ids);
        const getMovie = (movieId: string) => summaries.get(movieId)!;
        return {
            memberCount: await countActiveMembers(tx, session.clubId),
            acceptedCount: participants.length,
            nominatedCount: rows.length,
            canSubmit,
            canClose: rows.length > 0 && viewer.canManage,
            hidden: isHidden,
            ownMovie: own?.nomination ? getMovie(own.nomination.movieId) : null,
            nominations: visible.map((row) => ({
                movie: getMovie(row.movieId),
                author: canViewNominationAuthors(session, membership.club) ? row.author : null,
            })),
            suggestions: suggestionIds.map(getMovie),
            watchlist: watchlist.map((item) => getMovie(item.movieId)),
        };
    }

    async submit(userId: string, id: string, input: TSubmitNomination): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            if (session.phase !== 'NOMINATION')
                throw new ConflictException({ reason: 'NOMINATION_CLOSED' });
            assertActive(membership);
            const participant = await tx.sessionParticipant.findUnique({
                where: { sessionId_membershipId: { sessionId: id, membershipId: membership.id } },
                include: { nomination: true },
            });
            if (participant?.status !== 'ACCEPTED') throw new ForbiddenException();
            if (participant.nomination)
                throw new ConflictException({ reason: 'ALREADY_NOMINATED' });
            if (!(await tx.movie.findUnique({ where: { id: input.movieId } })))
                throw new ConflictException({ reason: 'MOVIE_UNAVAILABLE' });
            await tx.nomination.create({
                data: { sessionId: id, participantId: participant.id, movieId: input.movieId },
            });
            await completeNomination(tx, id);
            await recordClubActivity(tx, session.clubId);
        });
    }

    async close(userId: string, id: string, input: TCloseNomination): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            await assertManager(tx, membership);
            if (session.phase !== 'NOMINATION' || session.phaseVersion !== input.phaseVersion)
                throw new ConflictException({ reason: 'NOMINATION_CHANGED' });
            const nominations = await tx.nomination.findMany({
                where: { sessionId: id, participant: { status: 'ACCEPTED' } },
                select: { movieId: true },
            });
            if (!nominations.length) throw new ConflictException({ reason: 'NO_NOMINATIONS' });
            await recordSessionAction(tx, id, membership, 'SESSION_NOMINATION_CLOSED');
            await advanceNomination(tx, session, nominations, 'MANUAL');
        });
    }
}

/** Up to MAX_SUGGESTIONS Movies the viewer nominated in earlier decided Sessions of this Club that did not win. */
async function findPastLosingNominations(
    tx: Prisma.TransactionClient,
    userId: string,
    session: Prisma.SessionGetPayload<object>,
): Promise<string[]> {
    const history = await tx.nomination.findMany({
        where: {
            participant: { membership: { userId } },
            session: {
                clubId: session.clubId,
                createdAt: { lt: session.createdAt },
                phase: { in: ['WATCHING', 'RATING', 'COMPLETED'] },
                movieId: { not: null },
            },
        },
        select: { movieId: true, session: { select: { movieId: true } } },
        orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    });
    return [
        ...new Set(
            history.filter((row) => row.movieId !== row.session.movieId).map((row) => row.movieId),
        ),
    ].slice(0, MAX_SUGGESTIONS);
}
