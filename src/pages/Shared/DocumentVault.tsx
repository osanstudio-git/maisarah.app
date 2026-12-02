import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import {
  Folder,
  FolderOpen,
  UploadCloud,
  File,
  Download,
  Trash2,
  Building2,
  AlertTriangle,
  Search,
  RefreshCw,
  ShieldCheck,
  Briefcase,
  FileText
} from 'lucide-react';
import CompanyDocumentManager, { type CompanyDocument } from '../../components/crm/CompanyDocumentManager';
import JobDeliverableManager, { type JobDocument } from '../../components/crm/JobDeliverableManager';
import {
  DOCUMENTS_BUCKET,
  ensureCompanyDocumentFolder,
  getCompanyVaultPrefix,
  isFolderPlaceholder,
} from '../../utils/companyFolder';

interface VaultClient {
  id: string;
  company_name?: string | null;
  full_name?: string | null;
  cr_number?: string | null;
  civil_id?: string | null;
  tax_number?: string | null;
  vat_number?: string | null;
  common_documents?: CompanyDocument[] | null;
  is_archived?: boolean | null;
  created_at?: string;
}

interface VaultStorageFile {
  name: string;
  fullPath: string;
  size: number;
  created_at?: string;
  source: 'vault' | 'legacy';
}

interface ClientServiceJob {
  id: string;
  title: string;
  status?: string;
  job_documents?: JobDocument[] | null;
  created_at?: string;
}

const DocumentVault: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { user, role } = useAuth();
  const isAr = i18n.language === 'ar';

  const [clients, setClients] = useState<VaultClient[]>([]);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [folderSearch, setFolderSearch] = useState('');
  const [selectedClient, setSelectedClient] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'legal' | 'vault' | 'deliverables'>('legal');

  const [vaultFiles, setVaultFiles] = useState<VaultStorageFile[]>([]);
  const [clientJobs, setClientJobs] = useState<ClientServiceJob[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const fetchClients = useCallback(async () => {
    setClientsLoading(true);
    setError('');
    try {
      let { data, error: queryErr } = await supabase
        .from('clients')
        .select('id, company_name, full_name, cr_number, civil_id, tax_number, vat_number, common_documents, is_archived, created_at')
        .order('created_at', { ascending: false });

      if (queryErr && queryErr.message?.includes('column')) {
        const fallback = await supabase
          .from('clients')
          .select('id, company_name, full_name, cr_number, created_at')
          .order('created_at', { ascending: false });
        data = fallback.data as any;
        queryErr = fallback.error;
      }

      if (queryErr) throw queryErr;

      const activeOnly = ((data as VaultClient[]) || []).filter(c => !c.is_archived);
      setClients(activeOnly);
    } catch (err: any) {
      console.error('Error loading client folders:', err);
      setError(
        err?.message ||
          (isAr ? 'تعذر تحميل مجلدات العملاء. تحقق من الصلاحيات.' : 'Could not load company folders. Check database permissions.')
      );
    } finally {
      setClientsLoading(false);
    }
  }, [isAr]);

  const fetchCompanyFolderContents = useCallback(async (clientId: string, companyLabel?: string | null) => {
    setFilesLoading(true);
    setError('');
    try {
      const vaultPrefix = getCompanyVaultPrefix(clientId);

      const [vaultRes, legacyRes, jobsRes] = await Promise.all([
        supabase.storage
          .from(DOCUMENTS_BUCKET)
          .list(vaultPrefix, { limit: 100, offset: 0, sortBy: { column: 'created_at', order: 'desc' } }),
        supabase.storage
          .from(DOCUMENTS_BUCKET)
          .list(`${clientId}`, { limit: 100, offset: 0, sortBy: { column: 'created_at', order: 'desc' } }),
        supabase
          .from('services')
          .select('id, title, status, job_documents, created_at')
          .eq('client_id', clientId)
          .order('created_at', { ascending: false }),
      ]);

      const combinedFiles: VaultStorageFile[] = [];

      if (vaultRes.data) {
        vaultRes.data.forEach((f: any) => {
          if (f.id && !isFolderPlaceholder(f.name)) {
            combinedFiles.push({
              name: f.name,
              fullPath: `${vaultPrefix}/${f.name}`,
              size: f.metadata?.size || 0,
              created_at: f.created_at,
              source: 'vault',
            });
          }
        });
      }

      if (legacyRes.data) {
        legacyRes.data.forEach((f: any) => {
          if (f.id && !isFolderPlaceholder(f.name)) {
            combinedFiles.push({
              name: f.name,
              fullPath: `${clientId}/${f.name}`,
              size: f.metadata?.size || 0,
              created_at: f.created_at,
              source: 'legacy',
            });
          }
        });
      }

      // If no files exist yet in the vault prefix, lazily ensure folder structure exists
      if ((!vaultRes.data || vaultRes.data.length === 0) && role !== 'client') {
        ensureCompanyDocumentFolder(clientId, companyLabel);
      }

      setVaultFiles(combinedFiles);
      setClientJobs((jobsRes.data as ClientServiceJob[]) || []);

      if (vaultRes.error && vaultRes.error.message !== 'The resource was not found') {
        console.warn('Vault list notice:', vaultRes.error.message);
      }
    } catch (err: any) {
      console.error('Error fetching company folder contents:', err);
      if (err?.message !== 'The resource was not found') {
        setError(t('vault.fetchError'));
      }
    } finally {
      setFilesLoading(false);
    }
  }, [role, t]);

  useEffect(() => {
    if (role === 'client') {
      setSelectedClient(user?.id || null);
      setClientsLoading(false);
    } else {
      fetchClients();

      const channel = supabase
        .channel('document-vault-clients-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => fetchClients())
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [role, user?.id, fetchClients]);

  const selectedClientObj = useMemo(
    () => clients.find(c => c.id === selectedClient) || null,
    [clients, selectedClient]
  );

  useEffect(() => {
    if (selectedClient) {
      fetchCompanyFolderContents(selectedClient, selectedClientObj?.company_name || selectedClientObj?.full_name);
    }
  }, [selectedClient, fetchCompanyFolderContents]);

  const filteredClients = useMemo(() => {
    const q = folderSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(c =>
      (c.company_name || '').toLowerCase().includes(q) ||
      (c.full_name || '').toLowerCase().includes(q) ||
      (c.cr_number || '').toLowerCase().includes(q) ||
      (c.civil_id || '').toLowerCase().includes(q)
    );
  }, [clients, folderSearch]);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !selectedClient) return;

    setUploading(true);
    setError('');

    const parts = file.name.split('.');
    const ext = parts.length > 1 ? `.${parts.pop()}` : '';
    const baseClean = parts.join('.').replace(/[^a-zA-Z0-9._-]/g, '_') || 'document';
    const fileName = `${baseClean}_${Date.now()}${ext}`;
    const filePath = `${getCompanyVaultPrefix(selectedClient)}/${fileName}`;

    try {
      const { error: uploadError } = await supabase.storage
        .from(DOCUMENTS_BUCKET)
        .upload(filePath, file, { upsert: true });

      if (uploadError) throw uploadError;

      await fetchCompanyFolderContents(selectedClient, selectedClientObj?.company_name);
    } catch (err: any) {
      console.error('Upload error:', err);
      setError(err?.message || t('vault.uploadError'));
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const handleDownload = async (file: VaultStorageFile) => {
    try {
      const { data, error: dlErr } = await supabase.storage
        .from(DOCUMENTS_BUCKET)
        .download(file.fullPath);

      if (dlErr) throw dlErr;

      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      URL.revokeObjectURL(url);
      document.body.removeChild(link);
    } catch (err: any) {
      console.error('Download error:', err);
      setError(err?.message || t('vault.downloadError'));
    }
  };

  const handleDelete = async (file: VaultStorageFile) => {
    if (!selectedClient) return;
    if (!window.confirm(t('vault.confirmDelete'))) return;

    try {
      const { error: delErr } = await supabase.storage
        .from(DOCUMENTS_BUCKET)
        .remove([file.fullPath]);

      if (delErr) throw delErr;
      await fetchCompanyFolderContents(selectedClient, selectedClientObj?.company_name);
    } catch (err: any) {
      console.error('Delete error:', err);
      setError(err?.message || t('vault.deleteError'));
    }
  };

  const formatBytes = (bytes: number, decimals = 2) => {
    if (!+bytes) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
  };

  return (
    <div className="h-[calc(100vh-8rem)] flex flex-col md:flex-row bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden" dir={isAr ? 'rtl' : 'ltr'}>

      {/* Left Sidebar: Automatically Generated Company Folders */}
      {role !== 'client' && (
        <div className="w-full md:w-80 border-b md:border-b-0 md:border-e border-gray-100 flex flex-col bg-gray-50/50 flex-shrink-0 max-h-72 md:max-h-none">
          <div className="p-5 bg-white border-b border-gray-100 flex-shrink-0 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-gray-900 text-sm flex items-center gap-2.5 tracking-tight uppercase">
                <Folder className="text-brand-dark" size={19} />
                {t('vault.clientFolders')}
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-brand-dark border border-rose-100">
                  {filteredClients.length}
                </span>
              </h3>
              <button
                type="button"
                onClick={fetchClients}
                className="p-1.5 text-gray-400 hover:text-brand-dark hover:bg-gray-100 rounded-lg transition cursor-pointer"
                title={isAr ? 'تحديث المجلدات' : 'Refresh folders'}
              >
                <RefreshCw size={14} className={clientsLoading ? 'animate-spin' : ''} />
              </button>
            </div>

            <div className="relative">
              <Search className={`absolute ${isAr ? 'right-3' : 'left-3'} top-1/2 -translate-y-1/2 text-gray-400`} size={14} />
              <input
                type="text"
                value={folderSearch}
                onChange={(e) => setFolderSearch(e.target.value)}
                placeholder={isAr ? 'بحث باسم الشركة أو السجل التجاري...' : 'Search company or CR...'}
                className={`w-full ${isAr ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-brand-dark`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {clientsLoading ? (
              <div className="flex justify-center p-10">
                <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-brand-dark" />
              </div>
            ) : filteredClients.length === 0 ? (
              <div className="p-8 text-center text-gray-400">
                <Building2 size={32} className="mx-auto mb-2 opacity-25" />
                <p className="text-xs font-bold text-gray-500">
                  {isAr ? 'لا توجد مجلدات شركات مطابقة' : 'No company folders found'}
                </p>
              </div>
            ) : (
              filteredClients.map(client => {
                const displayName = client.company_name || client.full_name || 'Company';
                const isSelected = selectedClient === client.id;
                const legalDocsCount = Array.isArray(client.common_documents) ? client.common_documents.length : 0;

                return (
                  <button
                    key={client.id}
                    type="button"
                    onClick={() => {
                      setSelectedClient(client.id);
                      setActiveSubTab('legal');
                    }}
                    className={`w-full text-start px-4 py-3.5 border-b border-gray-100/80 transition-all flex items-center gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-red-50/70 border-s-4 border-s-brand-dark'
                        : 'hover:bg-white'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isSelected ? 'bg-brand-dark text-white' : 'bg-white border border-gray-200 text-gray-500'
                    }`}>
                      {isSelected ? <FolderOpen size={18} /> : <Folder size={18} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-black text-gray-900 text-xs truncate">{displayName}</h4>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] font-bold text-gray-400">
                        {client.cr_number ? (
                          <span className="font-mono">CR: {client.cr_number}</span>
                        ) : client.civil_id ? (
                          <span className="font-mono">ID: {client.civil_id}</span>
                        ) : (
                          <span>{isAr ? 'ملف شركة' : 'Company Folder'}</span>
                        )}
                        {legalDocsCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-100">
                            {legalDocsCount} {isAr ? 'وثائق' : 'docs'}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Main Folder Workspace */}
      <div className="flex-1 flex flex-col h-full bg-white min-w-0">

        {/* Header */}
        <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between bg-white gap-4 shadow-xs z-10">
          <div className={isAr ? 'text-right' : 'text-left'}>
            <h3 className="font-black text-xl text-gray-900 flex items-center gap-2.5 tracking-tight">
              {role === 'client'
                ? t('vault.myDocuments')
                : (selectedClientObj?.company_name || selectedClientObj?.full_name || t('vault.selectFolder'))}
            </h3>
            {selectedClient && (
              <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-gray-500 font-semibold">
                <span className="inline-flex items-center gap-1.5 text-emerald-700">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                  {t('vault.secureStorage')}
                </span>
                {selectedClientObj?.cr_number && (
                  <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-mono text-[10px] font-black">
                    CR: {selectedClientObj.cr_number}
                  </span>
                )}
              </div>
            )}
          </div>

          {selectedClient && (activeSubTab === 'vault' || role === 'client') && (
            <div className="flex-shrink-0 w-full sm:w-auto">
              <label className="cursor-pointer bg-brand-dark hover:bg-red-800 text-white px-5 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md active:scale-95">
                {uploading ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-white/30 border-t-white" />
                ) : (
                  <>
                    <UploadCloud size={16} />
                    {t('vault.uploadFile')}
                  </>
                )}
                <input
                  type="file"
                  className="hidden"
                  onChange={handleFileUpload}
                  disabled={uploading}
                />
              </label>
            </div>
          )}
        </div>

        {/* Sub-folder tabs for staff when a company is selected */}
        {selectedClient && role !== 'client' && (
          <div className="px-5 py-2.5 border-b border-gray-100 bg-gray-50/70 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSubTab('legal')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer ${
                activeSubTab === 'legal'
                  ? 'bg-brand-dark text-white shadow-sm'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
              }`}
            >
              <ShieldCheck size={14} />
              {isAr ? 'الوثائق القانونية الرسمية' : 'Company Legal Docs'}
              <span className="opacity-80">({selectedClientObj?.common_documents?.length || 0})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('vault')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer ${
                activeSubTab === 'vault'
                  ? 'bg-brand-dark text-white shadow-sm'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
              }`}
            >
              <FileText size={14} />
              {isAr ? 'ملفات ومرفقات الشركة' : 'General Company Files'}
              <span className="opacity-80">({vaultFiles.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('deliverables')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer ${
                activeSubTab === 'deliverables'
                  ? 'bg-brand-dark text-white shadow-sm'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
              }`}
            >
              <Briefcase size={14} />
              {isAr ? 'مخرجات الخدمات والأعمال' : 'Job Deliverables'}
              <span className="opacity-80">({clientJobs.length})</span>
            </button>
          </div>
        )}

        {error && (
          <div className="mx-5 mt-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-2xl flex items-center gap-3 text-xs font-bold shadow-xs">
            <AlertTriangle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-gray-50/30">
          {!selectedClient ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 p-8">
              <div className="w-20 h-20 bg-white shadow-xl rounded-full flex items-center justify-center mb-5">
                <Folder size={40} className="text-brand-dark opacity-30" />
              </div>
              <h4 className="font-black text-gray-900 uppercase tracking-tight text-lg mb-1.5">{t('vault.selectFolder')}</h4>
              <p className="text-xs font-medium max-w-[300px] text-center opacity-70">{t('vault.selectToView')}</p>
            </div>
          ) : activeSubTab === 'legal' && role !== 'client' && selectedClientObj ? (
            <CompanyDocumentManager
              key={selectedClientObj.id}
              clientId={selectedClientObj.id}
              companyName={selectedClientObj.company_name || selectedClientObj.full_name || 'Company'}
              crNumber={selectedClientObj.cr_number}
              taxNumber={selectedClientObj.tax_number}
              vatNumber={selectedClientObj.vat_number}
              existingDocuments={selectedClientObj.common_documents || []}
              isAr={isAr}
              onDocumentsUpdated={(updatedDocs) => {
                setClients(prev =>
                  prev.map(c => (c.id === selectedClientObj.id ? { ...c, common_documents: updatedDocs } : c))
                );
              }}
            />
          ) : activeSubTab === 'deliverables' && role !== 'client' ? (
            filesLoading ? (
              <div className="flex justify-center p-14">
                <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-brand-dark" />
              </div>
            ) : clientJobs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-400 border-2 border-dashed border-gray-200 rounded-3xl p-10 bg-white/60">
                <Briefcase size={40} className="mb-3 opacity-25" />
                <p className="font-black text-xs uppercase tracking-wider">
                  {isAr ? 'لا توجد أعمال أو خدمات مسجلة لهذه الشركة' : 'No service deliverables recorded for this company yet'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {clientJobs.map(job => (
                  <div key={job.id} className="bg-white border border-gray-100 rounded-2xl p-4 shadow-xs space-y-3">
                    <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                      <div>
                        <h4 className="font-black text-sm text-gray-900">{job.title}</h4>
                        <p className="text-[11px] font-bold text-gray-400 capitalize">
                          {(job.status || 'ongoing').replace('_', ' ')}
                        </p>
                      </div>
                    </div>
                    <JobDeliverableManager
                      key={job.id}
                      jobId={job.id}
                      clientId={selectedClient}
                      jobTitle={job.title}
                      existingDocuments={job.job_documents}
                      isAr={isAr}
                      onDocumentsUpdated={(updatedDocs) => {
                        setClientJobs(prev =>
                          prev.map(j => (j.id === job.id ? { ...j, job_documents: updatedDocs } : j))
                        );
                      }}
                    />
                  </div>
                ))}
              </div>
            )
          ) : filesLoading ? (
            <div className="flex justify-center p-14">
              <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-brand-dark" />
            </div>
          ) : vaultFiles.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 border-2 border-dashed border-gray-200 rounded-3xl p-10 bg-white/50">
              <div className="p-5 bg-white rounded-full shadow-lg mb-4 opacity-30">
                <File size={40} />
              </div>
              <p className="font-black uppercase tracking-widest text-xs mb-1">{t('vault.noFiles')}</p>
              <p className="text-[11px] text-gray-400">
                {isAr ? 'استخدم زر الرفع أعلاه لإضافة ملفات عامة داخل مجلد الشركة' : 'Use the Upload button above to add general files inside this company folder'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {vaultFiles.map((file) => (
                <div key={file.fullPath} className="bg-white border border-gray-100 rounded-2xl p-4 flex items-center justify-between hover:shadow-lg transition-all group">
                  <div className={`flex items-center gap-3.5 overflow-hidden ${isAr ? 'text-right' : 'text-left'}`}>
                    <div className="w-12 h-12 rounded-xl bg-red-50 text-brand-dark flex items-center justify-center flex-shrink-0 group-hover:bg-brand-dark group-hover:text-white transition-colors">
                      <File size={20} />
                    </div>
                    <div className="overflow-hidden">
                      <p className="font-black text-gray-900 text-xs truncate" title={file.name}>{file.name}</p>
                      <p className="text-[10px] text-gray-400 font-bold mt-1 uppercase tracking-wider flex items-center gap-2">
                        <span>{formatBytes(file.size)}</span>
                        {file.created_at && (
                          <>
                            <span className="w-1 h-1 bg-gray-200 rounded-full" />
                            <span>{new Date(file.created_at).toLocaleDateString()}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDownload(file)}
                      className="p-2.5 text-gray-400 hover:text-brand-dark hover:bg-red-50 rounded-xl transition-all cursor-pointer"
                      title={t('vault.download')}
                    >
                      <Download size={17} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(file)}
                      className="p-2.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all cursor-pointer"
                      title={t('vault.delete')}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DocumentVault;
