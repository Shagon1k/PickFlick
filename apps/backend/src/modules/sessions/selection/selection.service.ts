import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import {
    selectionScaleMinSchema,
    type TCloseSelection,
    type TSelection,
    type TSubmitSelection,
} from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { assertActive, type TMembership } from '../../clubs/access/club-access.js';
import { recordClubActivity } from '../../clubs/access/club-activity.js';
import { MoviesService } from '../../movies/movies.service.js';
import { Transactions } from '../../notifications/transactions.js';
import { loadPastSelection } from '../past/past-selection-projection.js';
import { assertManager, recordSessionAction } from '../session-access.js';
import { lockSessionForMember } from '../session-lock.js';
import { canViewNominationAuthors } from '../session-visibility.js';
import { loadNominationAuthors } from './nomination-authors.js';
import { advanceSelection, completeSelection } from './selection-completion.js';
import { loadSelectionOutcome } from './selection-outcome.js';
import { loadSelectionScores } from './selection-scores.js';

@Injectable()
export class SelectionService {
    constructor(
        private readonly transactions: Transactions,
        private readonly movies: MoviesService,
    ) {}

    loadScores(
        tx: Prisma.TransactionClient,
        session: Prisma.SessionGetPayload<object>,
        membership: TMembership,
    ) {
        return loadSelectionScores(tx, session, membership, this.movies);
    }

    loadAuthors(
        tx: Prisma.TransactionClient,
        session: Prisma.SessionGetPayload<object>,
        membership: TMembership,
    ) {
        return loadNominationAuthors(tx, session, membership, this.movies);
    }

    async loadOutcome(
        tx: Prisma.TransactionClient,
        session: Prisma.SessionGetPayload<object>,
        membership: TMembership,
    ) {
        return session.type === 'PAST'
            ? loadPastSelection(tx, session, membership, this.movies)
            : loadSelectionOutcome(tx, session, membership, this.movies);
    }

    async loadSelection(
        tx: Prisma.TransactionClient,
        session: Prisma.SessionGetPayload<object>,
        membership: TMembership,
    ): Promise<TSelection> {
        const participants = await tx.sessionParticipant.findMany({
            where: { sessionId: session.id },
            include: { selectionBallot: { include: { scores: true } } },
        });
        const own = participants.find((participant) => participant.membershipId === membership.id);
        const ballot = own?.selectionBallot;
        const accepted = participants.filter((participant) => participant.status === 'ACCEPTED');
        const nominations = await tx.nomination.findMany({
            where: { sessionId: session.id, isInSelection: true },
            include: {
                participant: {
                    include: {
                        membership: { select: { user: { select: { displayName: true } } } },
                    },
                },
            },
            orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        });
        const movies = await this.movies.findSummaries(
            tx,
            nominations.map((row) => row.movieId),
        );
        return {
            scaleMin: selectionScaleMinSchema.parse(session.selectionScaleMin),
            scaleMax: session.selectionScaleMax,
            acceptedCount: accepted.length,
            submittedCount: accepted.filter((participant) => participant.selectionBallot).length,
            canSubmit:
                membership.club.lifecycle === 'ACTIVE' &&
                own?.status === 'ACCEPTED' &&
                !ballot &&
                nominations.length > 0,
            submittedAt: ballot?.submittedAt.toISOString() ?? null,
            nominations: nominations.map((row) => ({
                id: row.id,
                movie: movies.get(row.movieId)!,
                author: canViewNominationAuthors(session, membership.club)
                    ? row.participant.membership.user.displayName
                    : null,
                ownScore:
                    ballot?.scores.find((score) => score.nominationId === row.id)?.score ?? null,
            })),
        };
    }

    async submit(userId: string, id: string, input: TSubmitSelection): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            if (session.phase !== 'SELECTION')
                throw new ConflictException({ reason: 'SELECTION_CLOSED' });
            assertActive(membership);
            const participant = await tx.sessionParticipant.findUnique({
                where: { sessionId_membershipId: { sessionId: id, membershipId: membership.id } },
                include: { selectionBallot: true },
            });
            if (participant?.status !== 'ACCEPTED') throw new ForbiddenException();
            if (participant.selectionBallot)
                throw new ConflictException({ reason: 'ALREADY_SUBMITTED' });
            const nominations = await tx.nomination.findMany({
                where: { sessionId: id, isInSelection: true },
                select: { id: true },
            });
            const ids = new Set(input.scores.map((row) => row.nominationId));
            if (
                input.scores.length !== nominations.length ||
                ids.size !== nominations.length ||
                nominations.some((row) => !ids.has(row.id))
            )
                throw new ConflictException({ reason: 'INCOMPLETE_BALLOT' });
            if (
                input.scores.some(
                    (row) =>
                        row.score < session.selectionScaleMin ||
                        row.score > session.selectionScaleMax,
                )
            )
                throw new ConflictException({ reason: 'SCORE_OUT_OF_RANGE' });
            const ballot = await tx.selectionBallot.create({
                data: {
                    sessionId: id,
                    participantId: participant.id,
                },
            });
            await tx.selectionScore.createMany({
                data: input.scores.map((row) => ({ ...row, sessionId: id, ballotId: ballot.id })),
            });
            await completeSelection(tx, id);
            await recordClubActivity(tx, session.clubId);
        });
    }

    async close(userId: string, id: string, input: TCloseSelection): Promise<void> {
        await this.transactions.write(async (tx) => {
            const { session, membership } = await lockSessionForMember(tx, userId, id);
            await assertManager(tx, membership);
            if (session.selectionResult !== null) return;
            if (session.phase !== 'SELECTION' || session.phaseVersion !== input.phaseVersion)
                throw new ConflictException({ reason: 'SELECTION_CHANGED' });
            await advanceSelection(tx, session, { kind: 'MANUAL', membershipId: membership.id });
            await recordSessionAction(tx, id, membership, 'SESSION_SELECTION_CLOSED');
        });
    }
}
