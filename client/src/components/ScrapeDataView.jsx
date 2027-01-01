import React, { useState, useEffect } from 'react';
import {
  Search,
  MapPin,
  Download,
  Trash2,
  FolderPlus,
  Play,
  Square,
  Send,
  Globe,
  Phone,
  Upload,
  Users,
  Briefcase,
  Building2,
} from 'lucide-react';

export default function ScrapeDataView({ socket, onSendGroupToBulk }) {
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [notice, setNotice] = useState(null);

  // Scraper form state
  const [purpose, setPurpose] = useState('business_enquiry'); // business_enquiry | job_hr
  const [groupName, setGroupName] = useState('');
  const [roleOrCategory, setRoleOrCategory] = useState('gym');
  const [location, setLocation] = useState('Chennai, Tamil Nadu');
  const [target, setTarget] = useState(25);
  const [onlyNoWebsite, setOnlyNoWebsite] = useState(true);
  const [scraperState, setScraperState] = useState({ running: false, saved: 0, target: 0 });

  // Import state
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [newGroupModalName, setNewGroupModalName] = useState('');

  const fetchGroups = async () => {
    try {
      const r = await fetch('/api/scraper/groups', { credentials: 'same-origin' });
      if (r.ok) {
        const list = await r.json();
        setGroups(list);
        if (!selectedGroupId && list.length > 0) {
          setSelectedGroupId(list[0].id);
        }
      }
    } catch {}
  };

  const fetchContacts = async (gid) => {
    if (!gid) {
      setContacts([]);
      return;
    }
    try {
      const r = await fetch(`/api/scraper/groups/${gid}/contacts`, { credentials: 'same-origin' });
      if (r.ok) setContacts(await r.json());
    } catch {}
  };

  useEffect(() => {
    fetchGroups();
    fetch('/api/scraper/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => s && setScraperState(s))
      .catch(() => {});

    socket.on('scraper_progress', (s) => {
      setScraperState(s);
      if (!s.running) fetchGroups();
    });
    socket.on('scraper_contact', (c) => {
      setContacts((prev) => (prev.some((x) => x.id === c.id) ? prev : [c, ...prev]));
      setGroups((prev) =>
        prev.map((g) => (g.id === c.group_id ? { ...g, contact_count: (g.contact_count || 0) + 1 } : g))
      );
    });
    return () => {
      socket.off('scraper_progress');
      socket.off('scraper_contact');
    };
  }, []);

  useEffect(() => {
    fetchContacts(selectedGroupId);
  }, [selectedGroupId]);

  const handlePurposeChange = (next) => {
    setPurpose(next);
    if (next === 'job_hr') {
      setRoleOrCategory('Full Stack Developer');
      setOnlyNoWebsite(false);
    } else {
      setRoleOrCategory('gym');
      setOnlyNoWebsite(true);
    }
  };

  const handleStartScrape = async (e) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch('/api/scraper/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        groupName: groupName.trim(),
        purpose,
        roleOrCategory: roleOrCategory.trim(),
        location: location.trim(),
        target: Number(target) || 25,
        onlyNoWebsite,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice({ type: 'error', text: d.error || 'Failed to start scraper.' });
      return;
    }
    setNotice({ type: 'success', text: `Scraping started into group "${d.group?.name}"!` });
    if (d.group?.id) {
      setSelectedGroupId(d.group.id);
      setContacts([]);
    }
    setGroupName('');
    fetchGroups();
  };

  const handleStopScrape = async () => {
    await fetch('/api/scraper/stop', { method: 'POST', credentials: 'same-origin' });
  };

  const handleCreateGroup = async () => {
    if (!newGroupModalName.trim()) return;
    const r = await fetch('/api/scraper/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        name: newGroupModalName.trim(),
        purpose,
        queryText: roleOrCategory,
        location,
        onlyNoWebsite,
      }),
    });
    if (r.ok) {
      const g = await r.json();
      setNewGroupModalName('');
      await fetchGroups();
      setSelectedGroupId(g.id);
      setNotice({ type: 'success', text: `Group "${g.name}" created.` });
    }
  };

  const handleDeleteGroup = async (gid) => {
    await fetch(`/api/scraper/groups/${gid}`, { method: 'DELETE', credentials: 'same-origin' });
    const next = groups.filter((g) => g.id !== gid);
    setGroups(next);
    if (selectedGroupId === gid) {
      setSelectedGroupId(next[0]?.id || null);
    }
  };

  const handleImport = async () => {
    if (!selectedGroupId || !importText.trim()) return;
    const r = await fetch(`/api/scraper/groups/${selectedGroupId}/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ raw: importText }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      setImportText('');
      setShowImport(false);
      fetchGroups();
      fetchContacts(selectedGroupId);
      setNotice({ type: 'success', text: `Imported ${d.imported || 0} contact(s) into the selected group.` });
    } else {
      setNotice({ type: 'error', text: d.error || 'Import failed.' });
    }
  };

  const handleDeleteContact = async (cid) => {
    await fetch(`/api/scraper/contacts/${cid}`, { method: 'DELETE', credentials: 'same-origin' });
    setContacts((prev) => prev.filter((c) => c.id !== cid));
    setGroups((prev) =>
      prev.map((g) =>
        g.id === selectedGroupId ? { ...g, contact_count: Math.max(0, (g.contact_count || 1) - 1) } : g
      )
    );
  };

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) || null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Scraper Form Card */}
      <div className="glass-card rounded-2xl p-4 sm:p-6 border border-cyan-500/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <Search className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">Scrape Data from Google (Leads &amp; HR Numbers)</h2>
              <p className="text-[11px] text-slate-400">
                Save matched numbers into named groups, download CSV, or send straight to Bulk WhatsApp
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handlePurposeChange('business_enquiry')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                purpose === 'business_enquiry'
                  ? 'bg-cyan-600 text-white border-cyan-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" /> Business Enquiry
            </button>
            <button
              type="button"
              onClick={() => handlePurposeChange('job_hr')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                purpose === 'job_hr'
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" /> Job Apply (HR)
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

        <form onSubmit={handleStartScrape} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-slate-300 mb-1">Group Name</label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder={purpose === 'job_hr' ? 'e.g., Chennai React HR' : 'e.g., Gyms No Website'}
              className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-slate-300 mb-1">
              {purpose === 'job_hr' ? 'Job Role / Stack *' : 'Business Category *'}
            </label>
            <input
              type="text"
              required
              value={roleOrCategory}
              onChange={(e) => setRoleOrCategory(e.target.value)}
              placeholder={purpose === 'job_hr' ? 'React, Node.js, Software' : 'gym, restaurant, salon, clinic'}
              className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-slate-300 mb-1">Location *</label>
            <input
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Chennai, Coimbatore, Bangalore"
              className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-300 mb-1">Target Count</label>
            <input
              type="number"
              min={1}
              max={300}
              value={target}
              onChange={(e) => setTarget(Number(e.target.value || 25))}
              className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyNoWebsite}
                onChange={(e) => setOnlyNoWebsite(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Only include businesses <strong>WITHOUT</strong> a website (ideal for freelance web dev leads)</span>
            </label>

            <div className="flex items-center gap-2">
              {scraperState.running ? (
                <button
                  type="button"
                  onClick={handleStopScrape}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" /> Stop ({scraperState.saved}/{scraperState.target})
                </button>
              ) : (
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Start Google Scrape
                </button>
              )}
            </div>
          </div>
        </form>

        {(scraperState.running || scraperState.error) && (
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-xs flex flex-wrap items-center gap-4">
            <span className="text-cyan-300 font-bold">
              {scraperState.running ? `Scraping "${scraperState.groupName}"...` : 'Last scrape status:'}
            </span>
            <span>Saved: <strong className="text-emerald-400">{scraperState.saved} / {scraperState.target}</strong></span>
            <span>Skipped (has website): <strong>{scraperState.skippedWithWebsite || 0}</strong></span>
            <span>Skipped (no phone): <strong>{scraperState.skippedNoPhone || 0}</strong></span>
            {scraperState.error && <span className="text-rose-400 font-semibold">{scraperState.error}</span>}
          </div>
        )}
      </div>

      {/* Groups & Contacts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Groups Sidebar */}
        <div className="lg:col-span-4 glass-card rounded-2xl p-4 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-400" /> Saved Groups ({groups.length})
            </h3>
          </div>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={newGroupModalName}
              onChange={(e) => setNewGroupModalName(e.target.value)}
              placeholder="New empty group..."
              className="flex-1 rounded-xl bg-slate-950/70 border border-slate-800 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={handleCreateGroup}
              className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <FolderPlus className="w-3.5 h-3.5" /> Add
            </button>
          </div>

          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {groups.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No groups yet. Run a scrape or create one above.</p>
            ) : (
              groups.map((g) => (
                <div
                  key={g.id}
                  onClick={() => setSelectedGroupId(g.id)}
                  className={`p-3 rounded-xl border cursor-pointer transition ${
                    selectedGroupId === g.id
                      ? 'bg-indigo-600/20 border-indigo-500/60'
                      : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">{g.name}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {g.purpose === 'job_hr' ? 'HR' : 'Business'}
                        </span>
                        {g.only_no_website === 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">No Website</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                        {g.contact_count || 0}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteGroup(g.id);
                        }}
                        className="p-1 text-slate-500 hover:text-rose-400"
                        title="Delete group"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Selected Group Contacts */}
        <div className="lg:col-span-8 glass-card rounded-2xl p-4 border border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {selectedGroup ? selectedGroup.name : 'Select a Group'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {selectedGroup ? `${contacts.length} contact(s) in this group` : 'Choose a group to view, export CSV, or bulk send'}
              </p>
            </div>
            {selectedGroup && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowImport((v) => !v)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" /> Import List
                </button>
                <a
                  href={`/api/scraper/groups/${selectedGroup.id}/csv`}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download CSV
                </a>
                <button
                  type="button"
                  onClick={() => onSendGroupToBulk?.(selectedGroup.id)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Bulk Message
                </button>
              </div>
            )}
          </div>

          {showImport && selectedGroup && (
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-2">
              <p className="text-[11px] text-slate-300 font-semibold">
                Paste one per line: <code>phone</code> OR <code>name,phone,category,location</code>
              </p>
              <textarea
                rows={4}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'Iron Fitness Gym,919876543210,gym,Chennai\n9876543211'}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-white font-mono placeholder-slate-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold"
                >
                  Save Imported Contacts
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Phone</th>
                  <th className="py-2 pr-3">Category / Role</th>
                  <th className="py-2 pr-3">Location</th>
                  <th className="py-2 pr-3">Website</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {contacts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No contacts in this group yet.
                    </td>
                  </tr>
                ) : (
                  contacts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-900/40">
                      <td className="py-2 pr-3 font-semibold text-slate-100">{c.name || '—'}</td>
                      <td className="py-2 pr-3 font-mono text-emerald-300">
                        <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" />{c.phone}</span>
                      </td>
                      <td className="py-2 pr-3 text-slate-300">{c.category || '—'}</td>
                      <td className="py-2 pr-3 text-slate-400">
                        <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{c.location || '—'}</span>
                      </td>
                      <td className="py-2 pr-3">
                        {c.website ? (
                          <a href={c.website} target="_blank" rel="noreferrer" className="text-cyan-400 hover:underline inline-flex items-center gap-1">
                            <Globe className="w-3 h-3" /> Yes
                          </a>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-bold">
                            No Website
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteContact(c.id)}
                          className="p-1 text-slate-500 hover:text-rose-400"
                          title="Remove contact"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
