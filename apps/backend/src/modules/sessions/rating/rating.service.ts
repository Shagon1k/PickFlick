import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { TCloseRating, TOpenRating, TRating, TSubmitRating } from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { getAccountAvatarUrl } from '../../account/account-avatar-path.js';
import { assertActive, type TMembership } from '../../clubs/access/club-access.js';
import { recordClubActivity } from '../../clubs/access/club-activity.js';
import { getParticipantAvatarPath } from '../../clubs/participant-avatars/participant-avatar-path.js';
import { Transactions } from '../../notifications/transactions.js';
import { assertManager, predatesMembership, recordSessionAction } from '../session-access.js';
import { lockSessionForMember } from '../session-lock.js';
import { publishProgress } from '../session-progress.js';
import { canViewRatingResults } from '../session-visibility.js';
import { advanceRating, completeRating } from './rating-completion.js';

@Injectable()
export class RatingService {
    constructor(private readonly transactions: Transactions) {}

    async loadRating(
        tx: Prisma.TransactionClient,
        session: Prisma.SessionGetPayload<object>,
        viewer: { membership: TMembership; canManage: boolean },
    ): Promise<TRating> {
        const { membership } = viewer;
        const participants = await tx.sessionParticipant.findMany({
            where: { sessionId: session.id },
            include: {
                rating: true,
                membership: {
                    select: {
                        user: {
                            select: {
                                displayName: true,
                                image: true,
                                avatarObjectKey: true,
                                isAvatarRemoved: true,
                            },
                        },
                    },
                },
            },
            orderBy: { id: 'asc' },
        });
        const own = participants.find((participant) => participant.membershipId === membership.id);
        const accepted = participants.filter((participant) => participant.status === 'ACCEPTED');
        const received = participants.flatMap((participant) =>
            participant.rating
                ? [
                      {
                          ...toRating(participant.rating),
                          id: participant.rating.id,
                          author: participant.membership.user.displayName,
                          avatarUrl:
                              participant.membership.user.image && participant.status === 'ACCEPTED'
                                  ? getParticipantAvatarPath(
                                        session.clubId,
                                        session.id,
                                        participant.id,
                                    )
                                  : null,
                          isOwn: participant.membershipId === membership.id,
                      },
                  ]
                : [],
        );
        const isOpen = session.phase === 'RATING';
        const canSeeEntries = canViewRatingResults(session, membership.club, Boolean(own?.rating));
        return {
            acceptedCount: accepted.length,
            submittedCount: accepted.filter((participant) => participant.rating).length,
            receivedCount: received.length,
            canSubmit:
                isOpen &&
                membership.club.lifecycle === 'ACTIVE' &&
                own?.status === 'ACCEPTED' &&
                !own.rating &&
                !predatesMembership(session, membership.joinedAt),
            canClose: isOpen && viewer.canManage,
            own: own?.rating
                ? {
                      ...toRating(own.rating),
                      author: own.membership.user.displayName,
                      avatarUrl: getAccountAvatarUrl(own.membership.user),
                  }
                : null,
            results: {
                average: received.length
                    ? received.reduce((total, rating) => total + rating.score, 0) / received.length
                    : null,
                entries: canSeeEntries ? received : null,
            },
        };
    }

    /** Watching → Rating moves only by hand (ROADMAP); it frees the Club's blocking Session slot. */
    async open(userId: string, id: string, input: TOpenRating): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            await assertManager(tx, membership);
            if (session.phase === 'RATING') return;
            if (session.phase !== 'WATCHING' || session.phaseVersion !== input.phaseVersion)
                throw new ConflictException({ reason: 'WATCHING_CHANGED' });
            // Leaving Watching releases the partial unique index's Club slot in this transaction.
            await tx.session.update({
                where: { id },
                data: {
                    phase: 'RATING',
                    phaseVersion: { increment: 1 },
                    detailsVersion: { increment: 1 },
                },
            });
            await recordSessionAction(tx, id, membership, 'SESSION_RATING_OPENED');
            await publishProgress(tx, id, 'MANUAL');
        });
    }

    async submit(userId: string, id: string, input: TSubmitRating): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            assertActive(membership);
            const participant = await tx.sessionParticipant.findUnique({
                where: { sessionId_membershipId: { sessionId: id, membershipId: membership.id } },
                include: { rating: true },
            });
            if (
                participant?.status !== 'ACCEPTED' ||
                predatesMembership(session, membership.joinedAt)
            )
                throw new ForbiddenException();
            if (participant.rating) {
                if (
                    participant.rating.score === input.score &&
                    participant.rating.comment === (input.comment || null)
                )
                    return;
                throw new ConflictException({ reason: 'ALREADY_SUBMITTED' });
            }
            if (session.phase !== 'RATING')
                throw new ConflictException({ reason: 'RATING_CLOSED' });
            if (!session.movieId) throw new ConflictException({ reason: 'RATING_MOVIE_MISSING' });
            await tx.sessionRating.create({
                data: {
                    sessionId: id,
                    participantId: participant.id,
                    score: input.score,
                    comment: input.comment || null,
                },
            });
            const data = { score: input.score, source: 'SESSION' as const };
            await tx.personalMovieRating.upsert({
                where: { userId_movieId: { userId, movieId: session.movieId } },
                create: { userId, movieId: session.movieId, ...data },
                update: data,
            });
            await completeRating(tx, id);
            await recordClubActivity(tx, session.clubId);
        });
    }

    async close(userId: string, id: string, input: TCloseRating): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            await assertManager(tx, membership);
            if (session.phase === 'COMPLETED') return;
            if (session.phase !== 'RATING' || session.phaseVersion !== input.phaseVersion)
                throw new ConflictException({ reason: 'RATING_CHANGED' });
            await advanceRating(tx, id, 'MANUAL');
            await recordSessionAction(tx, id, membership, 'SESSION_RATING_CLOSED');
        });
    }
}

function toRating(rating: { score: number; comment: string | null; submittedAt: Date | null }) {
    return {
        score: rating.score,
        comment: rating.comment,
        submittedAt: rating.submittedAt?.toISOString() ?? null,
    };
}
