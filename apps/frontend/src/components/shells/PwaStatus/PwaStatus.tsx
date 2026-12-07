'use client';

import { useEffect, useState } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Button from '#components/ui/Button/Button';

import styles from './PwaStatus.module.scss';

interface IInstallPrompt extends Event {
    prompt(): Promise<void>;
}

function isInstallPrompt(event: Event): event is IInstallPrompt {
    return 'prompt' in event && typeof event.prompt === 'function';
}

export default function PwaStatus() {
    const [installPrompt, setInstallPrompt] = useState<IInstallPrompt | null>(null);
    const [isInstalling, setIsInstalling] = useState(false);
    const [hasUpdate, setHasUpdate] = useState(false);
    const [feedback, setFeedback] = useState('');

    useEffect(() => {
        const handleInstallPrompt = (event: Event) => {
            if (
                !isInstallPrompt(event) ||
                globalThis.matchMedia('(display-mode: standalone)').matches
            ) {
                return;
            }
            event.preventDefault();
            setInstallPrompt(event);
        };
        const handleInstalled = () => setInstallPrompt(null);
        globalThis.addEventListener('beforeinstallprompt', handleInstallPrompt);
        globalThis.addEventListener('appinstalled', handleInstalled);
        return () => {
            globalThis.removeEventListener('beforeinstallprompt', handleInstallPrompt);
            globalThis.removeEventListener('appinstalled', handleInstalled);
        };
    }, []);

    useEffect(() => {
        if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) {
            return;
        }
        let isDisposed = false;
        let registration: ServiceWorkerRegistration | undefined;
        const controller = new AbortController();
        const handleUpdateFound = () => {
            const worker = registration?.installing;
            if (!worker) return;
            const handleStateChange = () => {
                if (isDisposed) return;
                setHasUpdate(Boolean(registration?.waiting));
                if (worker.state === 'redundant') {
                    setFeedback(
                        'Offline setup could not be updated. You can keep using PickFlick online.',
                    );
                }
            };
            worker.addEventListener('statechange', handleStateChange, {
                signal: controller.signal,
            });
        };
        const register = async () => {
            try {
                registration = await navigator.serviceWorker.register('/sw.js', {
                    scope: '/',
                    updateViaCache: 'none',
                });
                if (isDisposed) return;
                setHasUpdate(Boolean(registration.waiting));
                registration.addEventListener('updatefound', handleUpdateFound);
                handleUpdateFound();
            } catch {
                if (!isDisposed) {
                    setFeedback(
                        'Offline setup is unavailable. You can keep using PickFlick online.',
                    );
                }
            }
        };
        const handleLoad = () => void register();
        const handleForeground = () => {
            if (document.visibilityState !== 'visible' || !navigator.onLine || !registration)
                return;
            void registration.update().catch(() => {
                if (!isDisposed) {
                    setFeedback(
                        'Could not check for updates. Reconnect and reopen PickFlick to try again.',
                    );
                }
            });
        };
        if (document.readyState === 'complete') {
            void register();
        } else {
            globalThis.addEventListener('load', handleLoad, { once: true });
        }
        globalThis.addEventListener('online', handleForeground);
        globalThis.addEventListener('pageshow', handleForeground);
        document.addEventListener('visibilitychange', handleForeground);
        return () => {
            isDisposed = true;
            globalThis.removeEventListener('load', handleLoad);
            globalThis.removeEventListener('online', handleForeground);
            globalThis.removeEventListener('pageshow', handleForeground);
            document.removeEventListener('visibilitychange', handleForeground);
            registration?.removeEventListener('updatefound', handleUpdateFound);
            controller.abort();
        };
    }, []);

    const handleInstall = async () => {
        if (!installPrompt) return;
        setIsInstalling(true);
        try {
            await installPrompt.prompt();
        } catch {
            setFeedback(
                'Installation could not open. Use your browser’s install menu to try again.',
            );
        } finally {
            setInstallPrompt(null);
            setIsInstalling(false);
        }
    };

    if (!installPrompt && !hasUpdate && !feedback) return null;
    return (
        <aside aria-label="PickFlick app" className={styles.pwaStatus}>
            {hasUpdate ? (
                <Alert title="An update is ready">
                    Finish your work, close all PickFlick tabs and app windows, then reopen
                    PickFlick.
                </Alert>
            ) : null}
            {feedback ? <Alert tone="warning">{feedback}</Alert> : null}
            {installPrompt ? (
                <div className={styles.pwaStatus__install}>
                    <span>Keep your screening room close.</span>
                    <Button loading={isInstalling} onClick={handleInstall} variant="secondary">
                        Install PickFlick
                    </Button>
                </div>
            ) : null}
        </aside>
    );
}
