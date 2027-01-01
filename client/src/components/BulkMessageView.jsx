import React, { useState, useEffect } from 'react';
import { Send, Square, Upload, FileText, Users, CheckSquare, Square as UncheckedSquare } from 'lucide-react';

export default function BulkMessageView({
  waStatus,
  bulkProgress,
  initialGroupId,
  onGoToWhatsApp,
}) {
  const [sourceMode, setSourceMode] = useState(initialGroupId ? 'group' : 'group'); // group | manual
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(initialGroupId || '');
  const [contacts, setContacts] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());

  const [manualNumbers, setManualNumbers] = useState('');
  const [message, setMessage] = useState(
    '{Hi|Hello} {{name}}! I build modern mobile-responsive websites & apps. Sharing my portfolio & details below.'
  );
  const [minDelay, setMinDelay] = useState(15);
  const [maxDelay, setMaxDelay] = useState(45);

  // Attachment selection: none | resume | custom:<filename>
  const [attachmentMode, setAttachmentMode] = useState('resume');
  const [uploadedPdfs, setUploadedPdfs] = useState([]);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [notice, setNotice] = useState(null);

  const loadGroups = async () => {
    try {
      const r = await fetch('/api/scraper/groups', { credentials: 'same-origin' });
      if (r.ok) {
        const list = await r.json();
        setGroups(list);
        if (!selectedGroupId && list.length > 0) {
          setSelectedGroupId(initialGroupId || list[0].id);
        }
      }
    } catch {}
  };

  const loadPdfs = async () => {
    try {
      const r = await fetch('/api/whatsapp/pdfs', { credentials: 'same-origin' });
      if (r.ok) setUploadedPdfs(await r.json());
    } catch {}
  };

  useEffect(() => {
    loadGroups();
    loadPdfs();
  }, []);

  useEffect(() => {
    if (initialGroupId) {
      setSourceMode('group');
      setSelectedGroupId(initialGroupId);
    }
  }, [initialGroupId]);

  useEffect(() => {
    if (!selectedGroupId) {
      setContacts([]);
      setSelectedIds(new Set());
      return;
    }
    fetch(`/api/scraper/groups/${selectedGroupId}/contacts`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        setContacts(list);
        setSelectedIds(new Set(list.map((c) => c.id)));
      })
      .catch(() => {});
  }, [selectedGroupId]);

  const toggleContact = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(contacts.map((c) => c.id)));
  const deselectAll = () => setSelectedIds(new Set());

  const handleUploadPdf = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPdf(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('pdf', file);
      const r = await fetch('/api/whatsapp/upload-pdf', {
        method: 'POST',
        credentials: 'same-origin',
        body: fd,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ type: 'error', text: d.error || 'PDF upload failed.' });
      } else {
        await loadPdfs();
        setAttachmentMode(`custom:${d.filename}`);
        setNotice({ type: 'success', text: `Uploaded "${d.originalName}" and selected for bulk sending!` });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setUploadingPdf(false);
      e.target.value = '';
    }
  };

  const handleStartBulk = async () => {
    setNotice(null);
    if (waStatus.status !== 'open') {
      setNotice({ type: 'error', text: 'WhatsApp is not connected. Go to WhatsApp Connection tab and scan QR first.' });
      return;
    }

    const payload = {
      text: message,
      attachResume: attachmentMode === 'resume',
      customPdfFilename: attachmentMode.startsWith('custom:') ? attachmentMode.slice(7) : '',
      minDelaySeconds: Math.max(1, Number(minDelay || 15)),
      maxDelaySeconds: Math.max(Math.max(1, Number(minDelay || 15)), Number(maxDelay || 45)),
    };

    if (sourceMode === 'group') {
      const chosen = contacts.filter((c) => selectedIds.has(c.id));
      if (chosen.length === 0) {
        setNotice({ type: 'error', text: 'Select at least one contact from the group.' });
        return;
      }
      payload.recipients = chosen.map((c) => ({
        phone: c.phone,
        name: c.name,
        category: c.category,
        location: c.location,
        website: c.website,
      }));
    } else {
      payload.numbers = manualNumbers;
    }

    const res = await fetch('/api/whatsapp/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice({ type: 'error', text: d.error || 'Failed to start bulk campaign.' });
    } else {
      setNotice({
        type: 'success',
        text: `Campaign started for ${d.total} recipient(s) with ${d.minDelaySeconds}–${d.maxDelaySeconds}s anti-ban delay!`,
      });
    }
  };

  const handleStopBulk = async () => {
    await fetch('/api/whatsapp/bulk-stop', { method: 'POST', credentials: 'same-origin' });
  };

  const insertTag = (tag) => setMessage((prev) => `${prev}${tag}`);

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-4 sm:p-6 border border-emerald-500/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <Send className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">Bulk WhatsApp Campaign Sender</h2>
              <p className="text-[11px] text-slate-400">
                Select a scraped group or paste numbers, personalize messages, attach any PDF, and send safely with anti-ban delay
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToWhatsApp}
            className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
              waStatus.status === 'open'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
            }`}
          >
            {waStatus.status === 'open' ? 'WA CONNECTED' : 'WA DISCONNECTED (Connect)'}
          </button>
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

        {/* Source Switch */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSourceMode('group')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
              sourceMode === 'group'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> From Scraped Group
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('manual')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
              sourceMode === 'manual'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
          >
            Manual Numbers List
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Recipients Panel */}
          <div className="lg:col-span-5 space-y-2.5">
            {sourceMode === 'group' ? (
              <>
                <label className="block text-[11px] font-bold text-slate-300">Select Group</label>
                <select
                  value={selectedGroupId}
                  onChange={(e) => setSelectedGroupId(Number(e.target.value) || '')}
                  className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="">-- Choose a group --</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.contact_count || 0})
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Selected: <strong className="text-emerald-300">{selectedIds.size}</strong> / {contacts.length}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={selectAll} className="text-cyan-400 hover:underline">All</button>
                    <button type="button" onClick={deselectAll} className="text-slate-400 hover:underline">None</button>
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto rounded-xl bg-slate-950/60 border border-slate-800 divide-y divide-slate-800/70">
                  {contacts.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">No contacts in this group.</div>
                  ) : (
                    contacts.map((c) => {
                      const checked = selectedIds.has(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-900/50 cursor-pointer text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleContact(c.id)}
                            className="accent-emerald-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-200 truncate">{c.name || c.phone}</div>
                            <div className="text-[10px] font-mono text-emerald-400">{c.phone}</div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <>
                <label className="block text-[11px] font-bold text-slate-300">Recipient Numbers (one per line or comma-separated)</label>
                <textarea
                  rows={10}
                  value={manualNumbers}
                  onChange={(e) => setManualNumbers(e.target.value)}
                  placeholder={'9876543210\n919876543211'}
                  className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </>
            )}
          </div>

          {/* Message + PDF + Delay Panel */}
          <div className="lg:col-span-7 space-y-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-bold text-slate-300">Message Template</label>
                <div className="flex flex-wrap gap-1">
                  {['{Hi|Hello}', '{{name}}', '{{category}}', '{{location}}'].map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertTag(` ${tag}`)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-cyan-300 border border-slate-700"
                    >
                      +{tag}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* PDF Attachment Selector & Uploader */}
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-indigo-400" /> PDF Attachment (Resume / Proposal / Brochure)
                </span>
                <label className="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                  <Upload className="w-3 h-3" /> {uploadingPdf ? 'Uploading...' : 'Upload PDF'}
                  <input type="file" accept="application/pdf" className="hidden" onChange={handleUploadPdf} />
                </label>
              </div>
              <select
                value={attachmentMode}
                onChange={(e) => setAttachmentMode(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="none">No Attachment (Text Only)</option>
                <option value="resume">Active Resume PDF</option>
                {uploadedPdfs.map((pdf) => (
                  <option key={pdf.filename} value={`custom:${pdf.filename}`}>
                    Uploaded: {pdf.originalName}
                  </option>
                ))}
              </select>
            </div>

            {/* Anti-Ban Delay & Send Button */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                  <span>Min Delay (s):</span>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={minDelay}
                    onChange={(e) => setMinDelay(Math.max(1, Number(e.target.value || 1)))}
                    className="w-16 rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                  <span>Max Delay (s):</span>
                  <input
                    type="number"
                    min={Math.max(1, Number(minDelay || 1))}
                    max={600}
                    value={maxDelay}
                    onChange={(e) => setMaxDelay(Math.max(Number(minDelay || 1), Number(e.target.value || 1)))}
                    className="w-16 rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>

              {bulkProgress.running ? (
                <button
                  type="button"
                  onClick={handleStopBulk}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" /> Stop ({bulkProgress.sent + bulkProgress.failed}/{bulkProgress.total})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartBulk}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Send Bulk WhatsApp
                </button>
              )}
            </div>

            {bulkProgress.total > 0 && (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-xs flex flex-wrap items-center gap-4">
                <span>Total: <strong>{bulkProgress.total}</strong></span>
                <span className="text-emerald-400">Sent: <strong>{bulkProgress.sent}</strong></span>
                <span className="text-rose-400">Failed: <strong>{bulkProgress.failed}</strong></span>
                {bulkProgress.running && bulkProgress.nextDelaySeconds != null && (
                  <span className="text-amber-300 font-semibold">
                    Anti-ban pause: {bulkProgress.nextDelaySeconds}s
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
