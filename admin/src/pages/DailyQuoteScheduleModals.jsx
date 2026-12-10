import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { X, Search, GripVertical, Check } from 'lucide-react';
import { adminApi } from '../api/adminApi';

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const today = () => new Date().toISOString().slice(0, 10);

// Drag-to-reorder list. renderItem(item, index) -> node. onChange(newArray).
function DragList({ items, onChange, renderItem }) {
  const [from, setFrom] = useState(null);
  const drop = (to) => {
    if (from === null || from === to) return;
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]);
    onChange(next);
    setFrom(null);
  };
  return (
    <ul className="space-y-2">
      {items.map((it, i) => (
        <li
          key={it._key}
          draggable
          onDragStart={() => setFrom(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => drop(i)}
          className={`flex items-center gap-3 bg-white border border-slate-200 rounded-xl px-3 py-2 cursor-grab ${from === i ? 'opacity-40' : ''}`}
        >
          <GripVertical size={16} className="text-slate-400 shrink-0" />
          {renderItem(it, i)}
        </li>
      ))}
    </ul>
  );
}

function Shell({ title, onClose, onSave, saveLabel, saving, disabled, children }) {
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl relative z-10 flex flex-col max-h-[90vh]">
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold text-slate-800 font-display">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 rounded-full p-2 hover:bg-slate-200"><X size={20} /></button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{children}</div>
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-100 shrink-0">
          <button onClick={onClose} className="px-5 py-2.5 text-sm font-bold text-slate-600 bg-white rounded-xl border border-slate-200">Cancel</button>
          <button onClick={onSave} disabled={disabled || saving} className="px-5 py-2.5 text-sm font-bold rounded-xl bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50">
            {saving ? 'Saving…' : saveLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

const dateInput = 'border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium bg-slate-50';

// Pick many hadees, order them, assign consecutive dates from a start date.
export function AddFromHadeesModal({ onClose, onDone }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [main, setMain] = useState('');
  const [sub, setSub] = useState('');
  const [selected, setSelected] = useState([]); // [{ _key, id, arabic_text, english }]
  const [start, setStart] = useState(today());

  useEffect(() => { const t = setTimeout(() => setQ(search), 350); return () => clearTimeout(t); }, [search]);

  const { data: catData } = useQuery({
    queryKey: ['admin-hadees-categories'],
    queryFn: () => adminApi.getHadeesCategories({ limit: 500 }).then((r) => r.data),
  });
  const cats = catData?.hadees_categories || [];
  const parentId = (c) => c.parent?._id || c.parent?.id || c.parent;
  const mains = cats.filter((c) => !c.parent);
  const subs = main ? cats.filter((c) => parentId(c) === main) : [];
  // sub picked -> just it; only main picked -> main + all its subs
  const categoryParam = sub || (main ? [main, ...subs.map((c) => c.id)].join(',') : '');

  const { data, isFetching } = useQuery({
    queryKey: ['hadees-picker', q, categoryParam],
    queryFn: () => adminApi.getHadeesList({ page: 1, limit: categoryParam ? 5000 : 30, ...(q && { search: q }), ...(categoryParam && { category: categoryParam }) }).then((r) => r.data),
  });

  const isSel = (id) => selected.some((s) => s.id === id);
  const toggle = (h) => setSelected((p) => isSel(h.id) ? p.filter((s) => s.id !== h.id) : [...p, { _key: h.id, id: h.id, arabic_text: h.arabic_text, english: h.english }]);

  const shown = data?.hadees || [];
  const allShown = shown.length > 0 && shown.every((h) => isSel(h.id));
  const toggleAll = () => setSelected((p) => allShown
    ? p.filter((s) => !shown.some((h) => h.id === s.id))
    : [...p, ...shown.filter((h) => !isSel(h.id)).map((h) => ({ _key: h.id, id: h.id, arabic_text: h.arabic_text, english: h.english }))]);

  const save = useMutation({
    mutationFn: () => adminApi.bulkCreateDailyQuotesFromHadees(selected.map((s, i) => ({ hadees_id: s.id, display_date: addDays(start, i) }))),
    onSuccess: (r) => { qc.invalidateQueries(['admin-daily-quotes']); toast.success(`${r.data.created} daily quotes added`); onDone(); },
    onError: (e) => toast.error(e.response?.data?.error || 'Failed to add quotes'),
  });

  return (
    <Shell title="Add Daily Quotes from Hadees" onClose={onClose} onSave={() => save.mutate()} saveLabel={`Add ${selected.length} quote${selected.length === 1 ? '' : 's'}`} saving={save.isPending ?? save.isLoading} disabled={!selected.length || !start}>
      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <div className="flex gap-2 mb-3">
            <select value={main} onChange={(e) => { setMain(e.target.value); setSub(''); }} className={`${dateInput} flex-1 min-w-0`}>
              <option value="">All categories</option>
              {mains.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {subs.length > 0 && (
              <select value={sub} onChange={(e) => setSub(e.target.value)} className={`${dateInput} flex-1 min-w-0`}>
                <option value="">All sub-categories</option>
                {subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>
          <div className="relative mb-3">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search hadees…" className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-xl text-sm" />
          </div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-500">{shown.length} shown</span>
            {categoryParam && <button onClick={toggleAll} disabled={!shown.length} className="text-xs font-bold text-amber-700 hover:underline disabled:opacity-40">{allShown ? 'Deselect all' : 'Select all'}</button>}
          </div>
          <div className={`space-y-2 max-h-[50vh] overflow-y-auto ${isFetching ? 'opacity-60' : ''}`}>
            {shown.map((h) => (
              <button key={h.id} onClick={() => toggle(h)} className={`w-full text-left flex gap-3 items-start p-3 rounded-xl border ${isSel(h.id) ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                <span className={`mt-0.5 w-5 h-5 rounded border shrink-0 flex items-center justify-center ${isSel(h.id) ? 'bg-amber-500 border-amber-500 text-white' : 'border-slate-300'}`}>{isSel(h.id) && <Check size={14} />}</span>
                <span className="min-w-0">
                  <span className="block text-sm text-slate-800 line-clamp-2" dir="rtl">{h.arabic_text}</span>
                  {h.english && <span className="block text-xs text-slate-500 line-clamp-1 mt-1">{h.english}</span>}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">Start date</label>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={`${dateInput} mb-3`} />
          <p className="text-xs text-slate-500 mb-3">Drag to reorder. One quote per day from the start date.</p>
          {selected.length === 0 ? <p className="text-sm text-slate-400">Nothing selected.</p> : (
            <div className="max-h-[42vh] overflow-y-auto">
              <DragList items={selected} onChange={setSelected} renderItem={(s, i) => (
                <>
                  <span className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">{addDays(start, i)}</span>
                  <span className="text-sm text-slate-700 line-clamp-1 flex-1" dir="rtl">{s.arabic_text}</span>
                  <button onClick={() => setSelected((p) => p.filter((x) => x.id !== s.id))} className="text-slate-400 hover:text-red-500"><X size={14} /></button>
                </>
              )} />
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}

// Reorder upcoming quotes: the set of dates stays, quotes are reassigned to them in the dragged order.
export function ReorderModal({ onClose, onDone }) {
  const qc = useQueryClient();
  const [items, setItems] = useState(null);
  const [dates, setDates] = useState([]);

  useEffect(() => {
    adminApi.getDailyQuotes({ page: 1, limit: 100 }).then((r) => {
      const up = r.data.daily_quotes.filter((x) => x.display_date >= today()).sort((a, b) => a.display_date.localeCompare(b.display_date));
      setDates(up.map((x) => x.display_date));
      setItems(up.map((x) => ({ ...x, _key: x.id })));
    });
  }, []);

  const save = useMutation({
    mutationFn: () => adminApi.rescheduleDailyQuotes(items.map((x, i) => ({ id: x.id, display_date: dates[i] }))),
    onSuccess: () => { qc.invalidateQueries(['admin-daily-quotes']); toast.success('Order saved'); onDone(); },
    onError: (e) => toast.error(e.response?.data?.error || 'Failed to save order'),
  });

  return (
    <Shell title="Reorder Upcoming Quotes" onClose={onClose} onSave={() => save.mutate()} saveLabel="Save order" saving={save.isPending ?? save.isLoading} disabled={!items?.length}>
      {!items ? <p className="text-slate-400">Loading…</p> : !items.length ? <p className="text-slate-400">No upcoming quotes.</p> : (
        <>
          <p className="text-xs text-slate-500 mb-3">Drag quotes; dates stay in place and quotes move between them. Shows the next 100 from today.</p>
          <DragList items={items} onChange={setItems} renderItem={(x, i) => (
            <>
              <span className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">{dates[i]}</span>
              <span className="text-sm text-slate-700 line-clamp-1 flex-1" dir="rtl">{x.text}</span>
            </>
          )} />
        </>
      )}
    </Shell>
  );
}
