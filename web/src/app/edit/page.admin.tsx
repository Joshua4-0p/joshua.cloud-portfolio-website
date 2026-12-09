'use client';
import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import Editor from '@/components/admin/Editor';

// /edit/?id=<id> on the admin site. useSearchParams needs a Suspense boundary in a static export.
function EditFromQuery() {
  const id = useSearchParams().get('id');
  return id
    ? <Editor key={id} id={id} />
    : <p className="text-bone/70">No article selected. <Link href="/" className="underline hover:text-copper-hi">Back to articles</Link></p>;
}

export default function EditPage() {
  return <AdminShell>{() => <Suspense fallback={null}><EditFromQuery /></Suspense>}</AdminShell>;
}
