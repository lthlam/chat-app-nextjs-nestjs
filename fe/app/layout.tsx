import type { Metadata } from 'next';
import './globals.css';
import { ClientProvider } from './providers';

export const metadata: Metadata = {
  title: 'ChatSmile',
  description: 'Real-time chat application',
  icons: {
    icon: '/favicon.svg',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className="dark h-full antialiased"
      suppressHydrationWarning
    >
      <body className="min-h-screen" suppressHydrationWarning>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=document.documentElement,l=localStorage.getItem('theme')==='light';d.classList.toggle('dark',!l);d.dataset.theme=l?'light':'dark'}catch(e){}})()`,
          }}
        />
        <ClientProvider>{children}</ClientProvider>
      </body>
    </html>
  );
}
