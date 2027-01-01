import React, { useState, useMemo } from 'react';
import { Briefcase, Send, Search, Globe, CheckCircle2, Clock, XCircle, RefreshCw } from 'lucide-react';

function fmtDate(val) {
  if (!val) return '—';
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(val);
  }
}

export default function AppliedJobsView({ jobs = [], defaultPhone = '9360157880', waStatus }) {
  const [platformFilter, setPlatformFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('applied'); // applied | all
  const [search, setSearch] = useState('');
  const [phone, setPhone] = useState(defaultPhone);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(null);

  const counts = useMemo(() => {
    const applied = jobs.filter((j) => j.status === 'applied');
    return {
      totalApplied: applied.length,
      naukri: applied.filter((j) => String(j.platform).toLowerCase().includes('naukri')).length,
      linkedin: applied.filter((j) => String(j.platform).toLowerCase().includes('linkedin')).length,
      indeed: applied.filter((j) => String(j.platform).toLowerCase().includes('indeed')).length,
    };
  }, [jobs]);

  const filtered = useMemo(() => {
    return jobs.filter((j) => {
      if (statusFilter === 'applied' && j.status !== 'applied') return false;
      if (platformFilter !== 'all' && !String(j.platform || '').toLowerCase().includes(platformFilter)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${j.title || ''} ${j.company || ''} ${j.location || ''} ${j.platform || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, platformFilter, statusFilter, search]);

  const handleSendSummary = async () => {
    setNotice(null);
    setSending(true);
    try {
      const r = await fetch('/api/jobs/send-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ phoneNumber: phone.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ type: 'error', text: d.error || 'Failed to send WhatsApp report.' });
      } else {
        setNotice({ type: 'success', text: `Sent ${d.count} applied job(s) report to WhatsApp ${phone.trim()}!` });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & WhatsApp Report Trigger */}
      <div className="glass-card rounded-2xl p-4 sm:p-6 border border-indigo-500/30 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <Briefcase className="w-5 h-5 text-indigo-400" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">Applied Jobs &amp; Platform History</h2>
              <p className="text-[11px] text-slate-400">
                Track every job applied across Naukri, LinkedIn &amp; Indeed with date, platform, and daily WhatsApp report
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9360157880"
              className="w-36 rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              disabled={sending}
              onClick={handleSendSummary}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {sending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send Applied List to WhatsApp
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`p-2.5 rounded-xl text-xs font-semibold border ${
              notice.type === 'error'
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Summary KPI Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Total Applied</div>
            <div className="text-xl font-extrabold text-emerald-400 mt-0.5">{counts.totalApplied}</div>
          </div>
          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Naukri</div>
            <div className="text-xl font-extrabold text-indigo-400 mt-0.5">{counts.naukri}</div>
          </div>
          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">LinkedIn</div>
            <div className="text-xl font-extrabold text-sky-400 mt-0.5">{counts.linkedin}</div>
          </div>
          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Indeed</div>
            <div className="text-xl font-extrabold text-amber-400 mt-0.5">{counts.indeed}</div>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {['all', 'naukri', 'linkedin', 'indeed'].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPlatformFilter(p)}
                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize border transition ${
                  platformFilter === p
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                }`}
              >
                {p === 'all' ? 'All Platforms' : p}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'applied' ? 'all' : 'applied')}
              className="px-3 py-1 rounded-lg text-xs font-bold border bg-slate-900 text-emerald-300 border-slate-700 hover:bg-slate-800"
            >
              {statusFilter === 'applied' ? 'Showing: Applied Only' : 'Showing: All Statuses'}
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or company..."
              className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Jobs Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3">Date Applied</th>
                <th className="py-2 pr-3">Platform</th>
                <th className="py-2 pr-3">Job Title</th>
                <th className="py-2 pr-3">Company</th>
                <th className="py-2 pr-3">Location</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No jobs match this filter yet.
                    {waStatus?.status !== 'open' && (
                      <div className="text-[11px] text-amber-300 mt-1">
                        Tip: Connect WhatsApp in the WhatsApp Connection tab to receive automatic daily applied-job reports.
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                      {fmtDate(j.applied_at || j.created_at)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 text-[10px] font-bold">
                        {j.platform}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-100">{j.title}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{j.company || '—'}</td>
                    <td className="py-2.5 pr-3 text-slate-400">{j.location || '—'}</td>
                    <td className="py-2.5 pr-3">
                      {j.status === 'applied' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" /> Applied
                        </span>
                      ) : j.status === 'skipped_stale' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-bold">
                          <Clock className="w-3 h-3" /> Skipped
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[10px] font-bold">
                          <XCircle className="w-3 h-3" /> {j.status}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      {j.job_url ? (
                        <a
                          href={j.job_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[10px] font-semibold"
                        >
                          <Globe className="w-3 h-3" /> View
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
