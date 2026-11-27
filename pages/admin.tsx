import { useState, useEffect, useCallback, useRef } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useSnackbar } from 'notistack';
import { requireAdmin } from '@/utils/requireAuth';
import { IoCloseOutline } from 'react-icons/io5';

export const getServerSideProps = requireAdmin;

type ItemType = 'movie' | 'show';
type Kind = 'all' | ItemType;
type Tab = 'missing' | 'search';

interface AdminItem {
  _id?: string;
  id: string;
  title: string;
  image: string;
  imageSmall?: string;
  imdbId?: string;
  releaseDate?: string;
  type: ItemType;
}

type EditableFields = { title: string; imdbId: string; image: string; imageSmall: string };

const IMDB_RE = /^tt\d{7,8}$/;
const keyOf = (i: Pick<AdminItem, 'id' | 'type'>) => `${i.type}:${i.id}`;

const formatDate = (dateStr?: string) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  return isNaN(d.getTime())
    ? dateStr
    : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};

async function postUpdate(item: AdminItem, data: Partial<EditableFields>): Promise<AdminItem> {
  const res = await fetch('/api/admin/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: item.id, type: item.type, data }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    const detail = Array.isArray(json.errors) ? ` ${json.errors.join(', ')}` : '';
    throw new Error((json.message || 'Failed to update') + detail);
  }
  return json.item as AdminItem;
}

async function postDelete(item: AdminItem): Promise<void> {
  const res = await fetch('/api/admin/delete', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: item.id, type: item.type }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.message || 'Failed to delete');
}

const Poster = ({ src, alt, className = '' }: { src?: string; alt: string; className?: string }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-white/10 text-xs opacity-70 ${className}`}>
        {src ? 'Image failed to load' : 'No image'}
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
};

const EditModal = ({
  item,
  onClose,
  onSaved,
  onDeleted,
}: {
  item: AdminItem;
  onClose: () => void;
  onSaved: (updated: AdminItem) => void;
  onDeleted: (deleted: AdminItem) => void;
}) => {
  const initial: EditableFields = {
    title: item.title || '',
    imdbId: item.imdbId || '',
    image: item.image || '',
    imageSmall: item.imageSmall || '',
  };
  const [form, setForm] = useState<EditableFields>(initial);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { enqueueSnackbar } = useSnackbar();
  const busy = saving || deleting;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const remove = async () => {
    setDeleting(true);
    try {
      await postDelete(item);
      onDeleted(item);
      onClose();
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'Failed to delete', { variant: 'error' });
      setConfirmDelete(false);
      setDeleting(false);
    }
  };

  const set = (k: keyof EditableFields) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const changed = (Object.keys(initial) as (keyof EditableFields)[]).filter(
    k => form[k].trim() !== initial[k]
  );
  const imdbInvalid = form.imdbId.trim() !== '' && !IMDB_RE.test(form.imdbId.trim());
  const titleEmpty = form.title.trim() === '';
  const imageEmpty = form.image.trim() === '';
  const canSave = changed.length > 0 && !imdbInvalid && !titleEmpty && !imageEmpty && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const data: Partial<EditableFields> = {};
      changed.forEach(k => {
        if (k === 'imdbId' && form.imdbId.trim() === '') return;
        data[k] = form[k].trim();
      });
      if (Object.keys(data).length === 0) {
        enqueueSnackbar("IMDb ID can't be cleared here. Enter a valid ID or cancel.", { variant: 'error' });
        return;
      }
      const updated = await postUpdate(item, data);
      onSaved(updated);
      onClose();
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'Failed to update', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const fieldClass = (invalid = false) =>
    `w-full rounded-md border bg-black/30 px-3 py-2 text-sm placeholder-white/30 focus:outline-none focus:ring-2 ${
      invalid ? 'border-red-700 focus:ring-red-600' : 'border-white/20 focus:ring-white/40'
    }`;

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6"
      onMouseDown={e => e.target === e.currentTarget && !busy && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${item.title}`}
    >
      <div className="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-neutral-900 text-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold capitalize">Edit {item.type}</h2>
            <p className="truncate text-xs opacity-60">
              ID {item.id} ·{' '}
              <Link href={`/${item.type}/${item.id}`} className="capitalize underline opacity-80 hover:opacity-100" target="_blank">
                {item.type} Details
              </Link>
            </p>
          </div>
          <button onClick={onClose} disabled={busy} className="enabled:cursor-pointer rounded p-1 opacity-70 hover:bg-white/10 hover:opacity-100" aria-label="Close">
            <IoCloseOutline size={28} />
          </button>
        </div>

        <div className="grid flex-1 gap-6 overflow-y-auto p-5 sm:grid-cols-[200px_1fr]">
          {/* Previews */}
          <div className="flex gap-4 sm:flex-col">
            <div className="flex-1 sm:flex-none">
              <p className="mb-1 text-xs opacity-60">image</p>
              <Poster src={form.image.trim()} alt="Large preview" className="aspect-[2/3] w-full rounded-lg border border-white/10" />
            </div>
            <div className="w-24 sm:w-28">
              <p className="mb-1 text-xs opacity-60">imageSmall</p>
              <Poster src={form.imageSmall.trim()} alt="Small preview" className="aspect-[2/3] w-full rounded-md border border-white/10" />
            </div>
          </div>

          {/* Fields */}
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm opacity-80">Title</span>
              <input value={form.title} onChange={set('title')} className={fieldClass(titleEmpty)} />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm opacity-80">IMDb ID</span>
              <input
                value={form.imdbId}
                onChange={set('imdbId')}
                placeholder="tt1234567"
                className={fieldClass(imdbInvalid)}
                spellCheck={false}
              />
              {imdbInvalid ? (
                <span className="mt-1 block text-xs text-red-400">Use the format tt followed by 7-8 digits.</span>
              ) : IMDB_RE.test(form.imdbId.trim()) ? (
                <a
                  href={`https://www.imdb.com/title/${form.imdbId.trim()}/`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-block text-xs underline opacity-70 hover:opacity-100"
                >
                  Check this ID on IMDb
                </a>
              ) : null}
            </label>

            <label className="block">
              <span className="mb-1 block text-sm opacity-80">Image URL</span>
              <input value={form.image} onChange={set('image')} placeholder="https://..." className={fieldClass(imageEmpty)} spellCheck={false} />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm opacity-80">Small image URL</span>
              <input value={form.imageSmall} onChange={set('imageSmall')} placeholder="https://..." className={fieldClass()} spellCheck={false} />
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, imageSmall: f.image }))}
                className="enabled:cursor-pointer mt-1 text-xs underline opacity-70 hover:opacity-100"
              >
                Copy from Image URL
              </button>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-3">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-red-300">Delete this {item.type} permanently?</span>
              <button onClick={remove} disabled={deleting} className="enabled:cursor-pointer rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50">
                {deleting ? 'Deleting...' : 'Yes, delete'}
              </button>
              <button onClick={() => setConfirmDelete(false)} disabled={deleting} className="enabled:cursor-pointer rounded-md bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20">
                Keep
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmDelete(true)} disabled={busy} className="enabled:cursor-pointer rounded-md px-3 py-1.5 text-sm text-red-400 hover:bg-red-500/10 disabled:opacity-40 capitalize">
              Delete {item.type}
            </button>
          )}

          <div className="flex items-center gap-3">
            <span className="hidden text-xs opacity-60 sm:inline">
              {changed.length === 0 ? 'No changes yet' : `Changed: ${changed.join(', ')}`}
            </span>
            <button onClick={onClose} disabled={busy} className="enabled:cursor-pointer rounded-md bg-white/10 px-4 py-2 text-sm hover:bg-white/20">
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!canSave || deleting}
              className="enabled:cursor-pointer rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const QuickImdb = ({ item, onSaved, onError }: { item: AdminItem; onSaved: (i: AdminItem) => void; onError: (m: string) => void }) => {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const trimmed = value.trim();
  const invalid = trimmed !== '' && !IMDB_RE.test(trimmed);

  const submit = async () => {
    if (!trimmed || invalid || saving) return;
    setSaving(true);
    try {
      onSaved(await postUpdate(item, { imdbId: trimmed }));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save');
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 flex gap-2">
      <input
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && submit()}
        placeholder="tt1234567"
        spellCheck={false}
        aria-label={`IMDb ID for ${item.title}`}
        className={`min-w-0 flex-1 rounded-md border bg-black/30 px-2 py-1.5 text-sm placeholder-white/30 focus:outline-none focus:ring-2 ${
          invalid ? 'border-red-700 focus:ring-red-600' : 'border-white/20 focus:ring-white/40'
        }`}
      />
      <button
        onClick={submit}
        disabled={!trimmed || invalid || saving}
        className="rounded-md enabled:cursor-pointer bg-green-600 px-3 py-1.5 text-sm font-medium text-white enabled:hover:bg-green-500 disabled:opacity-40"
      >
        {saving ? '...' : 'Save'}
      </button>
    </div>
  );
};

const ItemCard = ({
  item,
  tab,
  onEdit,
  onSaved,
  onError,
}: {
  item: AdminItem;
  tab: Tab;
  onEdit: (i: AdminItem) => void;
  onSaved: (i: AdminItem) => void;
  onError: (m: string) => void;
}) => (
  <div className="flex flex-col overflow-hidden rounded-xl border border-white/10 bg-white/5">
    <button onClick={() => onEdit(item)} className="enabled:cursor-pointer group relative block text-left " aria-label={`Edit ${item.title}`}>
      <Poster src={item.imageSmall || item.image} alt={item.title} className="aspect-[2/3] w-full" />
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-8 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        Edit details
      </span>
    </button>

    <div className="flex flex-1 flex-col p-3">
      <Link href={`/${item.type}/${item.id}`} title={item.title} target="_blank" className="truncate font-medium hover:underline">
        {item.title}
      </Link>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <p className="text-xs opacity-60">{formatDate(item.releaseDate)}</p>
        <span className="rounded bg-white/10 px-2 py-0.5 text-xs capitalize">{item.type}</span>
      </div>

      {tab === 'missing' ? (
        <QuickImdb item={item} onSaved={onSaved} onError={onError} />
      ) : (
        <p className={`mt-2 truncate text-xs ${item.imdbId ? 'opacity-70' : 'text-amber-400'}`}>
          {item.imdbId ? item.imdbId : 'No IMDb ID'}
        </p>
      )}
    </div>
  </div>
);

const AdminPage = () => {
  const { enqueueSnackbar } = useSnackbar();

  const [tab, setTab] = useState<Tab>('missing');
  const [kind, setKind] = useState<Kind>('all');

  const [missing, setMissing] = useState<AdminItem[]>([]);
  const [missingTotal, setMissingTotal] = useState<number | null>(null);
  const [missingLoading, setMissingLoading] = useState(false);
  const [missingFailed, setMissingFailed] = useState(false);
  const [cursor, setCursor] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const missingReq = useRef(0);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AdminItem[]>([]);
  const [searching, setSearching] = useState(false);
  const searchReq = useRef(0);

  const [editing, setEditing] = useState<AdminItem | null>(null);

  const notifyError = useCallback(
    (message: string) => enqueueSnackbar(message, { variant: 'error' }),
    [enqueueSnackbar]
  );
  const notifySuccess = useCallback(
    (message: string) => enqueueSnackbar(message, { variant: 'success' }),
    [enqueueSnackbar]
  );

  const fetchMissing = useCallback(
    async (cursorParam?: string) => {
      const reqId = ++missingReq.current;
      setMissingLoading(true);
      setMissingFailed(false);
      try {
        const params = new URLSearchParams({ type: 'missingImdbs', limit: '50', kind });
        if (cursorParam) params.append('cursor', cursorParam);
        const res = await fetch(`/api/admin/items?${params}`);
        if (!res.ok) throw new Error('Failed to load items');
        const data = (await res.json()).missingImdbs;
        if (reqId !== missingReq.current) return;

        setMissing(prev => (cursorParam ? [...prev, ...data.items] : data.items));
        setCursor(data.nextCursor || '');
        setHasMore(data.hasMore ?? false);
        if (!cursorParam) setMissingTotal(data.total ?? null);
      } catch (err) {
        if (reqId === missingReq.current) {
          setMissingFailed(true);
          notifyError(err instanceof Error ? err.message : 'Failed to load items');
        }
      } finally {
        if (reqId === missingReq.current) setMissingLoading(false);
      }
    },
    [kind, notifyError]
  );

  useEffect(() => {
    fetchMissing();
  }, [fetchMissing]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      searchReq.current++;
      setResults([]);
      setSearching(false);
      return;
    }
    const reqId = ++searchReq.current;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ type: 'search', q, kind, limit: '50' });
        const res = await fetch(`/api/admin/items?${params}`);
        if (!res.ok) throw new Error('Search failed');
        const data = await res.json();
        if (reqId === searchReq.current) setResults(data.search?.items ?? []);
      } catch (err) {
        if (reqId === searchReq.current) notifyError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        if (reqId === searchReq.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, kind, notifyError]);

  const handleSaved = (updated: AdminItem) => {
    const same = (i: AdminItem) => keyOf(i) === keyOf(updated);
    setResults(prev => prev.map(i => (same(i) ? { ...i, ...updated } : i)));

    if (updated.imdbId) {
      setMissing(prev => {
        if (prev.some(same)) setMissingTotal(t => (t === null ? t : Math.max(0, t - 1)));
        return prev.filter(i => !same(i));
      });
    } else {
      setMissing(prev => prev.map(i => (same(i) ? { ...i, ...updated } : i)));
    }
    notifySuccess(`Saved "${updated.title}"`);
  };

  const handleDeleted = (deleted: AdminItem) => {
    const same = (i: AdminItem) => keyOf(i) === keyOf(deleted);
    setResults(prev => prev.filter(i => !same(i)));
    setMissing(prev => {
      if (prev.some(same)) setMissingTotal(t => (t === null ? t : Math.max(0, t - 1)));
      return prev.filter(i => !same(i));
    });
    notifySuccess(`Deleted "${deleted.title}"`);
  };

  const kinds: { value: Kind; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'movie', label: 'Movies' },
    { value: 'show', label: 'Shows' },
  ];

  const tabClass = (t: Tab) =>
    `px-4 py-2 text-sm font-medium border-b-2 transition-colors enabled:cursor-pointer ${
      tab === t ? 'border-current' : 'border-transparent opacity-60 hover:opacity-100'
    }`;

  const grid = 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5';

  return (
    <>
      <Head>
        <title>Admin Panel | TV Tracker</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <div className="min-h-screen">
        <div className="mx-auto max-w-6xl px-4 pt-6">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10">
            <div className="flex">
              <button className={tabClass('missing')} onClick={() => setTab('missing')}>
                Missing IMDb IDs
                {missingTotal !== null && (
                  <span className="ml-2 rounded-full bg-white/10 px-2 py-0.5 text-xs">{missingTotal}</span>
                )}
              </button>
              <button className={tabClass('search')} onClick={() => setTab('search')}>
                Search &amp; Edit
              </button>
            </div>

            <div className="mb-2 inline-flex overflow-hidden rounded-md border border-white/20" role="group" aria-label="Filter by type">
              {kinds.map(k => (
                <button
                  key={k.value}
                  onClick={() => setKind(k.value)}
                  aria-pressed={kind === k.value}
                  className={`enabled:cursor-pointer px-3 py-1 text-sm ${kind === k.value ? 'bg-white/20' : 'opacity-70 hover:bg-white/10'}`}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <main className="mx-auto max-w-6xl px-4 py-6">
          {tab === 'missing' && (
            <>
              <p className="mb-4 text-sm opacity-60">
                Paste an IMDb ID under a title and press Enter to save it. Click a poster to edit everything else.
                {missing.length > 0 && ` Showing ${missing.length}${missingTotal ? ` of ${missingTotal}` : ''}.`}
              </p>

              {missingLoading && missing.length === 0 && (
                <div className="flex justify-center py-16">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white" />
                </div>
              )}

              {!missingLoading && missing.length === 0 && missingFailed && (
                <div className="py-16 text-center opacity-60">
                  <p className="text-lg">Couldn't load items</p>
                  <button onClick={() => fetchMissing()} className="enabled:cursor-pointer mt-2 text-sm underline ">
                    Try again
                  </button>
                </div>
              )}

              {!missingLoading && missing.length === 0 && !missingFailed && (
                <div className="py-16 text-center opacity-60">
                  <p className="text-lg">Nothing missing</p>
                  <p className="mt-1 text-sm">Every {kind === 'all' ? 'movie and show' : kind} has an IMDb ID.</p>
                </div>
              )}

              {missing.length > 0 && (
                <div className={grid}>
                  {missing.map(item => (
                    <ItemCard key={keyOf(item)} item={item} tab="missing" onEdit={setEditing} onSaved={handleSaved} onError={notifyError} />
                  ))}
                </div>
              )}

              {hasMore && (
                <div className="mt-8 text-center">
                  <button
                    onClick={() => cursor && !missingLoading && fetchMissing(cursor)}
                    disabled={missingLoading}
                    className="enabled:cursor-pointer rounded-lg border border-white/20 bg-white/10 px-6 py-3 hover:bg-white/20 disabled:opacity-50"
                  >
                    {missingLoading ? 'Loading...' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'search' && (
            <>
              <div className="relative mb-4">
                <input
                  autoFocus
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search by title, site ID or IMDb ID..."
                  className="w-full rounded-lg border border-white/20 bg-white/5 px-4 py-3 placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-white/40"
                />
                {searching && (
                  <div className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin rounded-full border-2 border-white/20 border-t-white" />
                )}
              </div>

              {query.trim().length < 2 && (
                <div className="py-16 text-center opacity-60">
                  <p className="text-lg">Find a movie or show to edit</p>
                  <p className="mt-1 text-sm">Type at least two characters. You can change the title, IMDb ID and both images.</p>
                </div>
              )}

              {query.trim().length >= 2 && !searching && results.length === 0 && (
                <div className="py-16 text-center opacity-60">
                  <p className="opacity-80">No results for "{query.trim()}"</p>
                  <p className="mt-1 text-sm">Try a shorter title or switch the type filter to All.</p>
                </div>
              )}

              {results.length > 0 && (
                <div className={grid}>
                  {results.map(item => (
                    <ItemCard key={keyOf(item)} item={item} tab="search" onEdit={setEditing} onSaved={handleSaved} onError={notifyError} />
                  ))}
                </div>
              )}
            </>
          )}
        </main>

        {editing && <EditModal key={keyOf(editing)} item={editing} onClose={() => setEditing(null)} onSaved={handleSaved} onDeleted={handleDeleted} />}
      </div>
    </>
  );
};

export default AdminPage;