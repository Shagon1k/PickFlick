import LoadingState from '#components/ui/LoadingState/LoadingState';

import styles from './page.module.scss';

export default function AdminLoading() {
    return (
        <main className={styles.loading}>
            <LoadingState label="Loading…" />
        </main>
    );
}
