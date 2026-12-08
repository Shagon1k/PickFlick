import '#styles/globals.scss';

import type { Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';

import PwaStatus from '#components/shells/PwaStatus/PwaStatus';
import ThemeProvider, { themeHtmlProps } from '#components/ui/ThemeProvider/ThemeProvider';
import ThemeScript from '#components/ui/ThemeProvider/ThemeScript';
import { rootMetadata } from '#lib/public-metadata';

export const metadata = rootMetadata;
export const viewport: Viewport = {
    themeColor: '#0c0c0c',
    viewportFit: 'cover',
    interactiveWidget: 'resizes-content',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
    const nonce = (await headers()).get('x-nonce') ?? undefined;
    return (
        <html lang="en" {...themeHtmlProps}>
            <head>
                <ThemeScript nonce={nonce} />
            </head>
            <body>
                <ThemeProvider>
                    <PwaStatus />
                    {children}
                </ThemeProvider>
            </body>
        </html>
    );
}
