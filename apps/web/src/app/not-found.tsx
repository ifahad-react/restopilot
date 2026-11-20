import Link from 'next/link';

export default function NotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body
        style={{
          fontFamily: 'system-ui',
          display: 'grid',
          placeItems: 'center',
          minHeight: '100dvh',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <h1>404</h1>
          <p>الصفحة غير موجودة · Page not found</p>
          <Link href="/">←</Link>
        </div>
      </body>
    </html>
  );
}
