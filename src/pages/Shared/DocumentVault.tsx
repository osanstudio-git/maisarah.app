import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, Folder, FolderOpen, Search, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import CompanyDocumentManager, { type CompanyDocument } from '../../components/crm/CompanyDocumentManager';
import JobDeliverableManager, { type JobDocument } from '../../components/crm/JobDeliverableManager';
import FileRow from '../../components/common/FileRow';
import {
  BUCKET, deleteDocument, downloadDocument, formatDay, formatSize, openDocument, storageName,
  tooLarge, uploadDocument, useDocumentFiles,
} from '../../utils/documentFiles';
import { documentGaps, expiryText, TONES, STANDARD_DOCUMENTS } from '../../utils/companyDocs';
import { isFolderPlaceholder } from '../../utils/companyFolder';
import { ErrorBox, primaryButton } from '../Manager/employees/ui';

interface Company {
  id: string;
  company_name?: string | null;
  cr_number?: string | null;
  vat_number?: string | null;
  tax_number?: string | null;
  portal_user_id?: string | null;
  common_documents?: CompanyDocument[] | null;
  is_archived?: boolean | null;
}
interface Job { id: string; title: string; status?: string; job_documents?: JobDocument[] | null }
interface Stored { path: string; name: string; size: number; created_at?: string; fromClient: boolean }

type Tab = 'company' | 'files' | 'work';

const DocumentVault: React.FC = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const [params, setParams] = useSearchParams();
  const openId = params.get('company') || '';

  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<'expiring' | 'missing'>('expiring');
  const [tab, setTab] = useState<Tab>('company');
  const [stored, setStored] = useState<Stored[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const openRef = useRef(openId);
  openRef.current = openId;
  const { files, save, reload } = useDocumentFiles(openId);

  const nameOf = useCallback((c: Company) => c.company_name || L('Company', 'شركة'), [L]);

  const loadCompanies = useCallback(async () => {
    const [list, allowed] = await Promise.all([
      supabase.from('clients').select('*'),
      supabase.rpc('document_companies'),
    ]);
    setLoading(false);
    setNeedsSetup(!!allowed.error);
    if (list.error) return setError(list.error.message);
    const mine = allowed.error ? null : new Set((allowed.data || []).map(String));
    setCompanies(((list.data || []) as Company[]).filter(c => !c.is_archived && (!mine || mine.has(c.id))));
  }, []);

  useEffect(() => {
    loadCompanies();
    const channel = supabase
      .channel('document-vault-clients')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => loadCompanies())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadCompanies]);

  const sorted = useMemo(() => [...companies].sort((a, b) => nameOf(a).localeCompare(nameOf(b))), [companies, nameOf]);
  const listed = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? sorted.filter(c => nameOf(c).toLowerCase().includes(q) || (c.cr_number || '').toLowerCase().includes(q)) : sorted;
  }, [sorted, search, nameOf]);
  const gaps = useMemo(() => sorted.map(c => ({ company: c, ...documentGaps(c) })), [sorted]);
  const active = companies.find(c => c.id === openId) || null;
  const login = active?.portal_user_id && active.portal_user_id !== active.id ? active.portal_user_id : '';

  const loadFiles = useCallback(async () => {
    if (!openId) return;
    // Office files, what the client uploaded, and the places older uploads were kept
    const folders: [string, boolean][] = [
      [`companies/${openId}/vault`, false], [openId, false],
      [`companies/${openId}/uploads`, true], [`${openId}/uploads`, true],
      ...(login ? [[`${login}/uploads`, true] as [string, boolean]] : []),
    ];
    const [lists, work] = await Promise.all([
      Promise.all(folders.map(([folder]) => supabase.storage.from(BUCKET).list(folder, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } }))),
      supabase.from('services').select('id, title, status, job_documents, created_at').eq('client_id', openId).order('created_at', { ascending: false }),
    ]);
    if (openRef.current !== openId) return; // another company was opened meanwhile
    setStored(lists.flatMap((res, i) => (res.data || [])
      .filter((f: any) => f.id && !isFolderPlaceholder(f.name))
      .map((f: any) => ({ path: `${folders[i][0]}/${f.name}`, name: f.name, size: f.metadata?.size || 0, created_at: f.created_at, fromClient: folders[i][1] }))));
    setJobs((work.data || []) as Job[]);
    setLoadingFiles(false);
  }, [openId, login]);

  useEffect(() => {
    setStored([]);
    setJobs([]);
    setError('');
    setTab('company');
    setLoadingFiles(!!openId);
  }, [openId]);
  useEffect(() => { loadFiles(); }, [loadFiles]);

  const realName = (f: Stored) => files[f.path]?.file_name || f.name.replace(/^\d+_/, '');
  const cannotOpen = () => setError(L('Could not open the file.', 'تعذر فتح الملف.'));

  const upload = async (file: File) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setError(problem);
    setUploading(true);
    setError('');
    try {
      const path = `companies/${openId}/vault/${storageName(file)}`;
      await uploadDocument(path, file);
      const failed = await save(path, file.name, false);
      if (failed) throw new Error(failed);
      await loadFiles();
    } catch (err: any) {
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const remove = async (f: Stored) => {
    if (!window.confirm(L(`Delete "${realName(f)}"? This cannot be undone.`, `حذف "${realName(f)}"؟ لا يمكن التراجع.`))) return;
    setError('');
    if (!(await deleteDocument(f.path))) return setError(L('Not deleted. You may not have permission.', 'لم يتم الحذف. قد لا تملك الصلاحية.'));
    reload();
    loadFiles();
  };

  const fileList = (list: Stored[], empty: string) => list.length === 0
    ? <p className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">{empty}</p>
    : (
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {list.map(f => (
          <FileRow
            key={f.path}
            isAr={isAr}
            title={realName(f)}
            detail={[formatSize(f.size), formatDay(f.created_at, isAr)].filter(Boolean).join(' · ')}
            shared={files[f.path]?.shared}
            onShare={f.fromClient ? undefined : async value => setError(await save(f.path, realName(f), value))}
            onView={async () => { if (!(await openDocument(f.path))) cannotOpen(); }}
            onDownload={async () => { if (!(await downloadDocument(f.path, realName(f)))) cannotOpen(); }}
            onDelete={() => remove(f)}
          />
        ))}
      </ul>
    );

  const office = stored.filter(f => !f.fromClient);
  const fromClient = stored.filter(f => f.fromClient);
  const rows = gaps.filter(g => (show === 'expiring' ? g.expiring.length : g.missing.length) > 0);
  const titleOf = (d: CompanyDocument) => {
    const standard = STANDARD_DOCUMENTS.find(s => s.key === d.key);
    return standard ? L(standard.en, standard.ar) : d.title;
  };
  const choose = (id: string) => setParams(id ? { company: id } : {});

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="flex h-full min-h-[24rem] overflow-hidden rounded-xl border border-gray-200 bg-white">
      {/* Companies */}
      <div className={`w-full shrink-0 flex-col border-e border-gray-200 md:flex md:w-72 ${openId ? 'hidden' : 'flex max-h-72 md:max-h-none'}`}>
        <div className="relative border-b border-gray-100 p-2">
          <Search size={15} className="absolute start-5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label={L('Search', 'بحث')}
            placeholder={L('Search company or CR…', 'بحث باسم الشركة أو السجل…')}
            className="w-full rounded-lg border border-gray-200 py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <p className="p-6 text-center text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p>
          ) : listed.length === 0 ? (
            <p className="p-6 text-center text-sm text-gray-500">{search ? L('Nothing found', 'لا توجد نتائج') : L('No clients of yours yet', 'لا يوجد عملاء لديك بعد')}</p>
          ) : listed.map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => choose(c.id)}
              className={`flex w-full cursor-pointer items-center gap-3 border-b border-gray-50 p-3 text-start ${c.id === openId ? 'bg-red-50' : 'hover:bg-gray-50'}`}
            >
              {c.id === openId ? <FolderOpen size={18} className="shrink-0 text-[#A11212]" /> : <Folder size={18} className="shrink-0 text-gray-400" />}
              <span className="min-w-0">
                <bdi className="block truncate text-sm font-semibold text-gray-900">{nameOf(c)}</bdi>
                <span className="block text-xs text-gray-500">
                  {c.cr_number && <><bdi>CR: {c.cr_number}</bdi> · </>}{L(`${c.common_documents?.length || 0} documents`, `${c.common_documents?.length || 0} مستندات`)}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* One company, or what needs attention */}
      <div className={`min-w-0 flex-1 flex-col md:flex ${openId ? 'flex' : 'flex border-t border-gray-200 md:border-t-0'}`}>
        {needsSetup && (
          <p className="bg-amber-50 px-4 py-2 text-sm text-amber-800">
            {L('Run documents_setup.sql in Supabase. Until then the files are not private.', 'شغّل ملف documents_setup.sql في Supabase. حتى ذلك الحين الملفات ليست خاصة.')}
          </p>
        )}
        {!active ? (
          <div className="flex-1 overflow-y-auto p-4">
            <h2 className="mb-3 text-base font-semibold text-gray-900">{L('Needs attention', 'يحتاج إلى متابعة')}</h2>
            <div className="mb-3 flex flex-wrap gap-2">
              {([['expiring', L('Expired or expiring', 'منتهية أو على وشك'), gaps.filter(g => g.expiring.length).length], ['missing', L('Missing documents', 'مستندات ناقصة'), gaps.filter(g => g.missing.length).length]] as const).map(([id, label, count]) => (
                <button key={id} type="button" aria-pressed={show === id} onClick={() => setShow(id)} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold ${show === id ? 'border-[#A11212] bg-red-50 text-[#A11212]' : 'border-gray-200 text-gray-700'}`}>
                  {label} ({count})
                </button>
              ))}
            </div>
            <ErrorBox text={error} />
            {!loading && rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
                {show === 'expiring' ? L('No expiry date is due within 30 days. Add dates inside each company.', 'لا يوجد ما ينتهي خلال 30 يوماً. أضف التواريخ داخل كل شركة.') : L('Nothing is missing.', 'لا يوجد نقص.')}
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                {rows.map(g => (
                  <li key={g.company.id}>
                    <button type="button" onClick={() => choose(g.company.id)} className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-start hover:bg-gray-50">
                      <bdi className="text-sm font-semibold text-gray-900">{nameOf(g.company)}</bdi>
                      <span className="flex flex-wrap gap-1.5">
                        {show === 'expiring'
                          ? g.expiring.map(d => {
                            const e = expiryText(d.expires_on, isAr)!;
                            return <span key={d.key} className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[e.tone]}`}>{titleOf(d)}: {e.text}</span>;
                          })
                          : g.missing.map(s => <span key={s.key} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{L(s.en, s.ar)}</span>)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-gray-100 p-3">
              <button type="button" onClick={() => choose('')} aria-label={L('Back', 'رجوع')} title={L('Back', 'رجوع')} className="cursor-pointer rounded-lg p-1.5 text-gray-500 hover:bg-gray-100">
                <ChevronLeft size={20} className={isAr ? 'rotate-180' : ''} />
              </button>
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-gray-900"><bdi>{nameOf(active)}</bdi></h2>
                {active.cr_number && <p className="text-xs text-gray-500">CR: {active.cr_number}</p>}
              </div>
            </div>
            <div role="tablist" className="flex flex-wrap gap-1 border-b border-gray-100 p-2">
              {([
                ['company', L('Company documents', 'وثائق الشركة'), active.common_documents?.length || 0],
                ['files', L('Other files', 'ملفات أخرى'), stored.length],
                ['work', L('Work files', 'ملفات الأعمال'), jobs.reduce((n, j) => n + (j.job_documents?.length || 0), 0)],
              ] as const).map(([id, label, count]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === id ? 'bg-gray-100 text-gray-900' : 'text-gray-500 hover:bg-gray-50'}`}>
                  {label} ({count})
                </button>
              ))}
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <ErrorBox text={error} />
              {tab === 'company' ? (
                <CompanyDocumentManager
                  key={active.id}
                  clientId={active.id}
                  companyName={nameOf(active)}
                  existingDocuments={active.common_documents || []}
                  isAr={isAr}
                  onDocumentsUpdated={docs => setCompanies(list => list.map(c => (c.id === active.id ? { ...c, common_documents: docs } : c)))}
                />
              ) : loadingFiles ? (
                <p className="text-center text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p>
              ) : tab === 'files' ? (
                <>
                  <section className="space-y-2">
                    <h3 className="text-sm font-semibold text-gray-900">{L('Uploaded by the client', 'رفعها العميل')}</h3>
                    {fileList(fromClient, L('The client has not uploaded anything.', 'لم يرفع العميل أي ملف.'))}
                  </section>
                  <section className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-gray-900">{L('Office files', 'ملفات المكتب')}</h3>
                      <input ref={picker} type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
                      <button type="button" className={primaryButton} disabled={uploading} onClick={() => picker.current?.click()}>
                        <span className="flex items-center gap-1.5"><Upload size={14} /> {uploading ? L('Uploading…', 'جارٍ الرفع…') : L('Upload file', 'رفع ملف')}</span>
                      </button>
                    </div>
                    {fileList(office, L('No office files yet.', 'لا توجد ملفات بعد.'))}
                  </section>
                </>
              ) : jobs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">{L('No work recorded for this company.', 'لا توجد أعمال لهذه الشركة.')}</p>
              ) : jobs.map(job => (
                <section key={job.id} className="space-y-2">
                  <h3 className="text-sm font-semibold text-gray-900"><bdi>{job.title}</bdi></h3>
                  <JobDeliverableManager
                    jobId={job.id}
                    clientId={active.id}
                    jobTitle={job.title}
                    existingDocuments={job.job_documents}
                    isAr={isAr}
                    onDocumentsUpdated={docs => setJobs(list => list.map(j => (j.id === job.id ? { ...j, job_documents: docs } : j)))}
                  />
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default DocumentVault;
