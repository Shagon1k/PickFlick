'use client';

import { useState } from 'react';

import { useActionStatus } from '#lib/use-action-status';
import { useIsHydrated } from '#lib/use-is-hydrated';

import { type IClubActionState, initialClubActionState } from './club-action-state';

export function useClubAction(
    action: (previous: IClubActionState, formData: FormData) => Promise<IClubActionState>,
) {
    const [state, setState] = useState(initialClubActionState);
    const isReady = useIsHydrated();
    const { message, isPending, run } = useActionStatus();
    const submit = (formData: FormData) => {
        run(() => action(state, formData), {
            onResult: (result) => {
                setState(
                    'status' in result
                        ? {
                              ...result,
                              revision:
                                  result.status === 'success' ? result.revision : state.revision,
                          }
                        : { ...state, status: 'error', message: result.message },
                );
            },
        });
    };
    function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
        // An offline rejection must not reset uncontrolled fields or the selected avatar file.
        event.preventDefault();
        submit(new FormData(event.currentTarget));
    }
    const currentState: IClubActionState = message ? { ...state, status: 'error', message } : state;
    return {
        state: currentState,
        isPending: !isReady || isPending,
        submit,
        handleSubmit,
    };
}
