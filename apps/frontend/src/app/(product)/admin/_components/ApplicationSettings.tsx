'use client';

import { useForm } from '@mantine/form';
import {
    ADMIN_SETTINGS_CONFIRMATION,
    adminSettingsValuesSchema,
    FREE_MEMBER_LIMIT_MAX,
    FREE_MEMBER_LIMIT_MIN,
    type IAdminSettings,
    type TAdminSettingsCommand,
    type TAdminSettingsValues,
} from '@pickflick/contracts';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Button from '#components/ui/Button/Button';
import ConfirmDialog from '#components/ui/ConfirmDialog/ConfirmDialog';
import Select from '#components/ui/Select/Select';
import Switch from '#components/ui/Switch/Switch';
import TextInput from '#components/ui/TextInput/TextInput';
import { focusFirstInvalid, toFieldErrors } from '#lib/form-errors';
import { getOfflineMessage } from '#lib/offline';
import { useIsHydrated } from '#lib/use-is-hydrated';

import { changeAdminSettings } from '../actions';
import styles from './ApplicationSettings.module.scss';
import OperationalIndicators from './OperationalIndicators';

const FIELD_MESSAGES = {
    allowRegistrations: 'Choose whether registration is open.',
    maintenanceMode: 'Choose the maintenance setting.',
    freeMemberLimit: 'Enter a whole number from 2 to 50.',
    catalogRefreshHours: 'Choose 12, 24 or 48 hours.',
    auditRetentionDays: 'Choose 30, 60 or 90 days.',
};

export default function ApplicationSettings({ data }: { data: IAdminSettings }) {
    const router = useRouter();
    const isHydrated = useIsHydrated();
    const headingRef = useRef<HTMLHeadingElement>(null);
    const [hasSaved, setHasSaved] = useState(false);
    const [revision, setRevision] = useState(data.revision);
    const [command, setCommand] = useState<TAdminSettingsCommand | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [isPending, startTransition] = useTransition();
    const form = useForm<TAdminSettingsValues>({
        initialValues: data.values,
        validate: (values) => {
            const result = adminSettingsValuesSchema.safeParse(values);
            return result.success ? {} : toFieldErrors(result.error, FIELD_MESSAGES);
        },
        onValuesChange: () => setMessage(''),
    });

    const handleReview = form.onSubmit(
        (values) => {
            const offline = getOfflineMessage();
            if (offline) {
                setMessage(offline);
                return;
            }
            setCommand({
                requestId: crypto.randomUUID(),
                expectedRevision: revision,
                values,
                confirmation: ADMIN_SETTINGS_CONFIRMATION,
            });
            setError('');
            setHasSaved(false);
            setIsOpen(true);
        },
        (_errors, _values, event) => focusFirstInvalid(event?.currentTarget),
    );

    function handleConfirm() {
        if (!command) return;
        const offline = getOfflineMessage();
        if (offline) {
            setError(offline);
            return;
        }
        startTransition(async () => {
            const result = await changeAdminSettings(command).catch(() => ({
                ok: false as const,
                message:
                    'The outcome could not be confirmed. Retry this confirmation safely, or reload settings.',
            }));
            if (!result.ok) {
                setError(result.message);
                return;
            }
            setRevision(result.result.revision);
            form.resetDirty(result.result.values);
            setHasSaved(true);
            setMessage(
                'Application settings saved. Reload settings to refresh operational indicators.',
            );
            setIsOpen(false);
        });
    }

    return (
        <div className={styles.settings}>
            <form aria-label="Application settings" onSubmit={handleReview}>
                <fieldset disabled={!isHydrated || isOpen || isPending}>
                    <section
                        className={styles.settings__section}
                        aria-labelledby="admin-access-heading"
                    >
                        <h2 ref={headingRef} tabIndex={-1} id="admin-access-heading">
                            Access &amp; registration
                        </h2>
                        <div className={styles.settings__row}>
                            <Switch
                                label="Allow new registrations"
                                description="Users can create new accounts through the public sign-in page."
                                {...form.getInputProps('allowRegistrations', { type: 'checkbox' })}
                            />
                        </div>
                        <div className={styles.settings__row}>
                            <div>
                                <strong>Require verified email</strong>
                                <p>Provider-verified email is always required when registering.</p>
                            </div>
                            <span>Required</span>
                        </div>
                        <div className={styles.settings__row}>
                            <div>
                                <strong>Default Free Club member limit</strong>
                                <p>
                                    New Clubs keep this Free limit. Existing Clubs keep their saved
                                    limit.
                                </p>
                            </div>
                            <div className={styles.settings__control}>
                                <TextInput
                                    id="admin-free-limit"
                                    label="Default Free Club member limit"
                                    isLabelHidden
                                    shouldReserveMessage={false}
                                    type="number"
                                    min={FREE_MEMBER_LIMIT_MIN}
                                    max={FREE_MEMBER_LIMIT_MAX}
                                    step={1}
                                    {...form.getInputProps('freeMemberLimit')}
                                    onChange={(event) =>
                                        form.setFieldValue(
                                            'freeMemberLimit',
                                            Number(event.currentTarget.value),
                                        )
                                    }
                                />
                            </div>
                        </div>
                    </section>
                    <section
                        className={styles.settings__section}
                        aria-labelledby="admin-operations-heading"
                    >
                        <h2 id="admin-operations-heading">Operations</h2>
                        <div className={styles.settings__row}>
                            <Switch
                                label="Maintenance mode"
                                description="Prevent new non-admin sign-in. Existing sessions remain available."
                                {...form.getInputProps('maintenanceMode', { type: 'checkbox' })}
                            />
                        </div>
                        <div className={styles.settings__row}>
                            <div>
                                <strong>Catalog cache freshness</strong>
                                <p>
                                    Refresh expired search and details only when requested. No
                                    background catalog scan.
                                </p>
                            </div>
                            <div className={styles.settings__control}>
                                <Select
                                    id="admin-catalog-freshness"
                                    label="Catalog cache freshness"
                                    isLabelHidden
                                    shouldReserveMessage={false}
                                    value={String(form.values.catalogRefreshHours)}
                                    onChange={(value) =>
                                        form.setFieldValue(
                                            'catalogRefreshHours',
                                            adminSettingsValuesSchema.shape.catalogRefreshHours.parse(
                                                Number(value),
                                            ),
                                        )
                                    }
                                    data={['12', '24', '48'].map((value) => ({
                                        value,
                                        label: `${value} hours`,
                                    }))}
                                />
                            </div>
                        </div>
                        <div className={styles.settings__row}>
                            <div>
                                <strong>Admin audit retention</strong>
                                <p>
                                    Admin audit records only. Shortening removes older receipts at
                                    cleanup; increasing cannot restore them.
                                </p>
                            </div>
                            <div className={styles.settings__control}>
                                <Select
                                    id="admin-audit-retention"
                                    label="Admin audit retention"
                                    isLabelHidden
                                    shouldReserveMessage={false}
                                    value={String(form.values.auditRetentionDays)}
                                    onChange={(value) =>
                                        form.setFieldValue(
                                            'auditRetentionDays',
                                            adminSettingsValuesSchema.shape.auditRetentionDays.parse(
                                                Number(value),
                                            ),
                                        )
                                    }
                                    data={['30', '60', '90'].map((value) => ({
                                        value,
                                        label: `${value} days`,
                                    }))}
                                />
                            </div>
                        </div>
                    </section>
                </fieldset>
                <div className={styles.settings__save}>
                    <span role="status">
                        {form.isDirty() ? 'Unsaved changes' : 'Changes saved'}
                    </span>
                    <Button type="submit" disabled={!form.isDirty() || isOpen} loading={isPending}>
                        Save changes
                    </Button>
                </div>
                {message ? <Alert>{message}</Alert> : null}
            </form>
            <OperationalIndicators
                data={data}
                isPending={isPending}
                onReload={() => {
                    const offline = getOfflineMessage();
                    if (offline) {
                        setMessage(offline);
                        return;
                    }
                    startTransition(() => router.refresh());
                }}
            />
            <ConfirmDialog
                open={isOpen}
                title="Save application settings?"
                word={ADMIN_SETTINGS_CONFIRMATION}
                inputId="admin-settings-confirmation"
                confirmLabel="Confirm settings"
                isPending={isPending}
                tone="neutral"
                variant="management"
                onClose={() => setIsOpen(false)}
                onExitTransitionEnd={() => {
                    if (hasSaved) headingRef.current?.focus();
                }}
                onConfirm={handleConfirm}
                status={error ? <Alert tone="danger">{error}</Alert> : undefined}
            >
                <p>
                    Access rules apply to new sign-ins and registrations. Existing sessions and Club
                    limits stay as saved.
                </p>
                <p>
                    Audit retention also limits retry receipts. Events removed by cleanup cannot be
                    restored by increasing the period.
                </p>
                {command ? (
                    <dl className={styles.settings__summary}>
                        <dt>Registration</dt>
                        <dd>{command.values.allowRegistrations ? 'Open' : 'Closed'}</dd>
                        <dt>Maintenance</dt>
                        <dd>{command.values.maintenanceMode ? 'On' : 'Off'}</dd>
                        <dt>New Club Free limit</dt>
                        <dd>{command.values.freeMemberLimit}</dd>
                        <dt>Cache freshness</dt>
                        <dd>{command.values.catalogRefreshHours} hours</dd>
                        <dt>Admin audit retention</dt>
                        <dd>{command.values.auditRetentionDays} days</dd>
                    </dl>
                ) : null}
            </ConfirmDialog>
        </div>
    );
}
