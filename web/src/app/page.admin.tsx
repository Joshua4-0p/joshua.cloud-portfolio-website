'use client';
import AdminShell from '@/components/admin/AdminShell';
import ArticleList from '@/components/admin/ArticleList';
import SeriesManager from '@/components/admin/SeriesManager';
import TaxonomyManager from '@/components/admin/TaxonomyManager';

// Admin home: the article list, and the Cognito sign-in callback (redirect_uri is the site root).
export default function AdminHome() {
  return (
    <AdminShell>
      {(section) => section === 'series' ? <SeriesManager /> : section === 'taxonomy' ? <TaxonomyManager /> : <ArticleList />}
    </AdminShell>
  );
}
