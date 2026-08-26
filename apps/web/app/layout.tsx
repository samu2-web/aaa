import './globals.css';
import type { ReactNode } from 'react';
import { direction } from '@canchaos/core';

export const metadata = {
  title: 'CanchaOS',
  description: 'Gestion de distritos deportivos, adaptable a cualquier pais',
};

export default async function RootLayout({
  children, params,
}: { children: ReactNode; params?: Promise<{ lang?: string }> }) {
  const lang = (await params)?.lang ?? 'es';
  // El arabe, el hebreo y el persa invierten la lectura: la interfaz entera se
  // da vuelta con propiedades logicas de CSS, sin una hoja de estilos aparte.
  return (
    <html lang={lang} dir={direction(lang)}>
      <body>{children}</body>
    </html>
  );
}
