'use client';
import AdminShell from '@/components/admin/AdminShell';
import ArticleList from '@/components/admin/ArticleList';

// Admin home: the article list, and the Cognito sign-in callback (redirect_uri is the site root).
export default function AdminHome() {
  return (
    <AdminShell>
      {(section) => section === 'articles'
        ? <ArticleList />
        : <p className="text-bone/70">This section arrives with the editor.</p>}
    </AdminShell>
  );
}
