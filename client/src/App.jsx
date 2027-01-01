import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  Briefcase,
  MapPin,
  Clock,
  Play,
  Square,
  Globe,
  CheckCircle,
  XCircle,
  UserCheck,
  Terminal,
  Filter,
  Search,
  Layers,
  FileText,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  Zap,
  Code,
  Trash2,
  Bot,
  MessageSquare,
  Sparkles,
  HelpCircle,
  CheckCircle2,
  X,
  Calendar,
  CalendarDays,
  AlarmClock,
  Send,
  QrCode,
  Smartphone,
  RefreshCw,
  LogOut,
  Lock,
  Menu,
  LayoutDashboard
} from 'lucide-react';
import ScrapeDataView from './components/ScrapeDataView';
import BulkMessageView from './components/BulkMessageView';
import AppliedJobsView from './components/AppliedJobsView';

const socket = io();

function formatDateTime(dateStr) {
  if (!dateStr) return null;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleString('en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return null;
  }
}

export default function App() {
  // Authentication State
  const [authState, setAuthState] = useState('checking'); // checking | authenticated | unauthenticated
  const [authUser, setAuthUser] = useState('');
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then(async (r) => {
        if (r.ok) {
          const d = await r.json();
          setAuthUser(d.user || '');
          setAuthState('authenticated');
        } else {
          setAuthState('unauthenticated');
        }
      })
      .catch(() => setAuthState('unauthenticated'));
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: loginUser.trim(), password: loginPass }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setLoginError(d.error || 'Invalid credentials.');
        return;
      }
      setAuthUser(d.user || loginUser.trim());
      setAuthState('authenticated');
      setLoginPass('');
      fetchWaStatus();
    } catch (err) {
      setLoginError(`Login failed: ${err.message}`);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    setAuthUser('');
    setAuthState('unauthenticated');
  };

  // Right-side navigation state
  const [activeView, setActiveView] = useState('dashboard'); // dashboard | whatsapp | scrape | bulk | terminal
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bulkJumpGroupId, setBulkJumpGroupId] = useState('');

  // Single Test WhatsApp Message State
  const [testWaPhone, setTestWaPhone] = useState('');
  const [testWaMessage, setTestWaMessage] = useState('Hello! This is a test message from JobAutomatic WhatsApp engine.');
  const [testWaSending, setTestWaSending] = useState(false);
  // Settings & Parameters State
  const [settings, setSettings] = useState({
    jobRole: 'Full Stack Developer',
    location: 'Chennai, India',
    experience: '0-2 Yrs',
    freshnessDays: '7',
    companyType: 'All',
    dryRun: false,
    applySpeed: 'fast',
    techStackKeywords: 'React, Node, Next, Express, MongoDB, JavaScript, TypeScript',
    platforms: { naukri: true, linkedin: true, indeed: true },
    userProfile: {
      fullName: 'Abdul Bahad',
      email: 'abdulbahad@nooryak.com',
      phone: '+91 9876543210',
      portfolioUrl: 'https://abdulbahaddev.vercel.app/',
      resumePath: 'D:\\jobautomatic\\Abdulbahad_resume.pdf',
      expectedCtc: '10-14 LPA',
      noticePeriod: 'Immediate / 15 Days',
      skills: 'React.js, Node.js, Express.js, MongoDB, Next.js, JavaScript, TypeScript'
    }
  });

  // Automated Scheduler State
  const [scheduleSettings, setScheduleSettings] = useState({
    scheduleEnabled: false,
    scheduleTime: '10:00',
    scheduleDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  });

  // Session Login Status State
  const [sessionStatuses, setSessionStatuses] = useState({
    naukri: false,
    linkedin: false,
    indeed: false
  });

  // WhatsApp QR & Bulk Sender State
  const [waStatus, setWaStatus] = useState({ status: 'disconnected', qrDataUrl: null, user: null, lastError: null });
  const [bulkNumbers, setBulkNumbers] = useState('');
  const [bulkMessage, setBulkMessage] = useState('Hi! Sharing my Full Stack Developer profile & resume for any open roles.');
  const [bulkAttachResume, setBulkAttachResume] = useState(true);
  const [bulkMinDelay, setBulkMinDelay] = useState(15);
  const [bulkMaxDelay, setBulkMaxDelay] = useState(45);
  const [bulkProgress, setBulkProgress] = useState({ running: false, total: 0, sent: 0, failed: 0, nextDelaySeconds: null });
  const [waNotice, setWaNotice] = useState(null);
  const [waConnecting, setWaConnecting] = useState(false);

  const fetchWaStatus = async () => {
    try {
      const r = await fetch('/api/whatsapp/status');
      const d = await r.json().catch(() => null);
      if (r.ok && d) {
        setWaStatus(d);
      } else if (d?.lastError || d?.error) {
        setWaStatus((prev) => ({ ...prev, lastError: d.lastError || d.error }));
      }
    } catch (err) {
      setWaStatus((prev) => ({ ...prev, lastError: `Status check failed: ${err.message}` }));
    }
  };

  useEffect(() => {
    if (authState !== 'authenticated') return;
    fetchWaStatus();
    fetch('/api/whatsapp/bulk-status', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).then(d => d && setBulkProgress(d)).catch(() => {});
    socket.on('whatsapp_bulk_progress', (d) => setBulkProgress(d));
    return () => {
      socket.off('whatsapp_bulk_progress');
    };
  }, [authState]);

  useEffect(() => {
    if (waStatus.status !== 'booting' && waStatus.status !== 'qr') return;
    const timer = setInterval(fetchWaStatus, 2500);
    return () => clearInterval(timer);
  }, [waStatus.status]);

  const handleWaConnect = async (forceFresh = false) => {
    setWaNotice(null);
    setWaConnecting(true);
    setWaStatus((prev) => ({ ...prev, status: 'booting', lastError: null }));
    try {
      const r = await fetch('/api/whatsapp/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceFresh }),
      });
      const text = await r.text();
      let d = null;
      try {
        d = JSON.parse(text);
      } catch {
        throw new Error(`Server returned non-JSON (${r.status}). Restart the Node.js app in cPanel and check stderr.log.`);
      }
      if (!r.ok) {
        const msg = d?.lastError || d?.error || `Failed to connect (HTTP ${r.status})`;
        setWaStatus((prev) => ({ ...prev, status: 'disconnected', lastError: msg }));
        setWaNotice({ type: 'error', text: msg });
        return;
      }
      setWaStatus(d);
      if (d.status === 'qr' && d.qrDataUrl) {
        setWaNotice({ type: 'success', text: 'QR ready! Open WhatsApp → Linked Devices → Scan QR.' });
      } else if (d.status !== 'open' && d.lastError) {
        setWaNotice({ type: 'error', text: d.lastError });
      }
    } catch (err) {
      setWaStatus((prev) => ({ ...prev, status: 'disconnected', lastError: err.message }));
      setWaNotice({ type: 'error', text: err.message });
    } finally {
      setWaConnecting(false);
    }
  };

  const handleWaLogout = async () => {
    setWaNotice(null);
    try {
      const r = await fetch('/api/whatsapp/logout', { method: 'POST' });
      const d = await r.json();
      setWaStatus(d);
    } catch (err) {
      setWaNotice({ type: 'error', text: `Disconnect failed: ${err.message}` });
    }
  };

  const handleStartBulkWa = async () => {
    setWaNotice(null);
    const res = await fetch('/api/whatsapp/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        numbers: bulkNumbers,
        text: bulkMessage,
        attachResume: bulkAttachResume,
        minDelaySeconds: Math.max(1, Number(bulkMinDelay || 15)),
        maxDelaySeconds: Math.max(Math.max(1, Number(bulkMinDelay || 15)), Number(bulkMaxDelay || 45)),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setWaNotice({ type: 'error', text: d.error || 'Failed to start bulk campaign.' });
    } else {
      setWaNotice({ type: 'success', text: `Bulk campaign started for ${d.total} recipient(s)!` });
    }
  };

  const handleStopBulkWa = async () => {
    await fetch('/api/whatsapp/bulk-stop', { method: 'POST' });
  };

  const handleSendTestWa = async () => {
    setWaNotice(null);
    const phone = testWaPhone.trim();
    const msg = testWaMessage.trim();
    if (!phone || !msg) {
      setWaNotice({ type: 'error', text: 'Enter a test phone number and message first.' });
      return;
    }
    setTestWaSending(true);
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          phoneNumber: phone,
          text: msg,
          attachResume: bulkAttachResume,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWaNotice({ type: 'error', text: d.error || `Test message failed (HTTP ${res.status}).` });
      } else {
        setWaNotice({ type: 'success', text: `Test message sent successfully to ${phone}!` });
      }
    } catch (err) {
      setWaNotice({ type: 'error', text: `Test message error: ${err.message}` });
    } finally {
      setTestWaSending(false);
    }
  };

  // System Execution State
  const [isRunning, setIsRunning] = useState(false);
  const [stats, setStats] = useState({ discovered: 0, applied: 0, failed: 0, skippedStale: 0 });
  const [jobs, setJobs] = useState([]);
  const [logs, setLogs] = useState([]);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [qaModalJob, setQaModalJob] = useState(null);
  const [activeTab, setActiveTab] = useState('all');
  const [searchFilter, setSearchFilter] = useState('');

  const terminalEndRef = useRef(null);

  const fetchSessionStatuses = () => {
    fetch('/api/session-status')
      .then(res => res.json())
      .then(data => data && setSessionStatuses(data))
      .catch(() => {});
  };

  // Fetch initial state (only after login)
  useEffect(() => {
    if (authState !== 'authenticated') return;
    fetch('/api/settings', { credentials: 'same-origin' }).then(res => res.ok ? res.json() : null).then(data => data && setSettings(prev => ({ ...prev, ...data }))).catch(() => {});
    fetch('/api/schedule', { credentials: 'same-origin' }).then(res => res.ok ? res.json() : null).then(data => data && setScheduleSettings(data)).catch(() => {});
    fetch('/api/stats', { credentials: 'same-origin' }).then(res => res.ok ? res.json() : null).then(data => {
      if (!data) return;
      setStats(data);
      setIsRunning(data.isRunning);
    }).catch(() => {});
    fetch('/api/jobs', { credentials: 'same-origin' }).then(res => res.ok ? res.json() : null).then(data => Array.isArray(data) && setJobs(data)).catch(() => {});
    fetch('/api/logs', { credentials: 'same-origin' }).then(res => res.ok ? res.json() : null).then(data => Array.isArray(data) && setLogs(data)).catch(() => {});
    fetchSessionStatuses();
  }, [authState]);

  // Socket.IO Listeners
  useEffect(() => {
    socket.on('log', (newLog) => {
      setLogs(prev => [newLog, ...prev.slice(0, 200)]);
    });

    socket.on('job_discovered', (newJob) => {
      setJobs(prev => [newJob, ...prev.filter(j => j.job_url !== newJob.job_url)]);
    });

    socket.on('stats_updated', (newStats) => {
      setStats(newStats);
    });

    socket.on('jobs_updated', (newJobs) => {
      setJobs(newJobs || []);
    });

    socket.on('logs_updated', (newLogs) => {
      setLogs(newLogs || []);
    });

    socket.on('status_change', (data) => {
      setIsRunning(data.isRunning);
    });

    return () => {
      socket.off('log');
      socket.off('job_discovered');
      socket.off('stats_updated');
      socket.off('jobs_updated');
      socket.off('logs_updated');
      socket.off('status_change');
    };
  }, []);

  const handleSaveSettings = async (newSettings) => {
    setSettings(newSettings);
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newSettings)
    });
  };

  const handleSaveSchedule = async (newSchedule) => {
    setScheduleSettings(newSchedule);
    await fetch('/api/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newSchedule)
    });
  };

  const handleStart = async () => {
    await handleSaveSettings(settings);
    await fetch('/api/start', { method: 'POST' });
  };

  const handleStop = async () => {
    await fetch('/api/stop', { method: 'POST' });
  };

  const handleClearData = async () => {
    if (window.confirm('Are you sure you want to clear all discovered jobs, application records, and activity logs?')) {
      try {
        const res = await fetch('/api/clear-data', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          setJobs([]);
          setLogs([]);
          setStats({ discovered: 0, applied: 0, failed: 0, skippedStale: 0 });
        }
      } catch (err) {
        console.error('Failed to clear data:', err);
      }
    }
  };

  const handleCleanAppliedJobs = async () => {
    try {
      const res = await fetch('/api/clean-applied-jobs', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        fetch('/api/jobs').then(r => r.json()).then(d => setJobs(d || []));
        fetch('/api/stats').then(r => r.json()).then(d => setStats(d));
      }
    } catch (err) {
      console.error('Failed to clean applied jobs:', err);
    }
  };

  const handleLaunchSession = async (platform) => {
    await fetch('/api/launch-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform })
    });
    setTimeout(fetchSessionStatuses, 3000);
  };

  const toggleScheduleDay = (day) => {
    const currentDays = scheduleSettings.scheduleDays || [];
    let updated = [];
    if (currentDays.includes(day)) {
      updated = currentDays.filter(d => d !== day);
    } else {
      updated = [...currentDays, day];
    }
    handleSaveSchedule({ ...scheduleSettings, scheduleDays: updated });
  };

  // Filtered jobs list
  const filteredJobs = jobs.filter(j => {
    const matchesSearch = j.title?.toLowerCase().includes(searchFilter.toLowerCase()) ||
                          j.company?.toLowerCase().includes(searchFilter.toLowerCase()) ||
                          j.platform?.toLowerCase().includes(searchFilter.toLowerCase());
    
    if (activeTab === 'applied') return matchesSearch && j.status === 'applied';
    if (activeTab === 'bot_replied') return matchesSearch && (j.bot_replied === 1 || (j.bot_qa && Array.isArray(j.bot_qa) && j.bot_qa.length > 0));
    if (activeTab === 'discovered') return matchesSearch && j.status === 'discovered';
    if (activeTab === 'skipped') return matchesSearch && j.status === 'skipped_stale';
    return matchesSearch;
  });

  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  if (authState === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="text-slate-300 text-sm font-medium flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-indigo-400" /> Checking session...
        </div>
      </div>
    );
  }

  if (authState !== 'authenticated') {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="glass-card w-full max-w-md rounded-2xl p-6 sm:p-8 border border-indigo-500/30 shadow-2xl space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 bg-clip-text text-transparent">
                JobAutomatic Admin Login
              </h1>
              <p className="text-xs text-slate-400 mt-1">Sign in to access the automation &amp; WhatsApp dashboard</p>
            </div>
          </div>

          {loginError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold text-center">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1.5">Username or Email</label>
              <input
                type="text"
                required
                autoFocus
                value={loginUser}
                onChange={(e) => setLoginUser(e.target.value)}
                placeholder="admin@bahad.zamzy.in"
                className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1.5">Password</label>
              <input
                type="password"
                required
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                placeholder="Enter password"
                className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-bold transition inline-flex items-center justify-center gap-2"
            >
              {loginLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              {loginLoading ? 'Signing in...' : 'Sign In to Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, badge: null },
    { id: 'jobs', label: 'Applied Jobs', icon: Briefcase, badge: stats.applied > 0 ? stats.applied : null },
    { id: 'whatsapp', label: 'WhatsApp Connection', icon: QrCode, dot: waStatus.status === 'open' ? 'bg-emerald-400' : 'bg-rose-400' },
    { id: 'scrape', label: 'Scrape Data', icon: Search, badge: null },
    { id: 'bulk', label: 'Bulk Message', icon: Send, badge: bulkProgress.running ? `${bulkProgress.sent}/${bulkProgress.total}` : null },
    { id: 'terminal', label: 'Live Activity Terminal', icon: Terminal, badge: logs.length > 0 ? logs.length : null },
  ];

  const handleOpenView = (viewId) => {
    setActiveView(viewId);
    setMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen p-3 sm:p-5 lg:p-6 max-w-[1520px] mx-auto touch-scroll">
      <div className="flex flex-col lg:flex-row gap-4 sm:gap-5 items-start">
        {/* RIGHT-SIDE NAVIGATION SIDEBAR (Desktop) */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:order-2 lg:sticky lg:top-6 glass-card rounded-2xl p-4 border border-indigo-500/20 space-y-2">
          <div className="px-2 pb-3 mb-1 border-b border-slate-800/80">
            <div className="text-xs font-bold text-slate-200 uppercase tracking-wider">Navigation</div>
            <div className="text-[11px] text-slate-400 truncate mt-0.5">{authUser || 'Admin Panel'}</div>
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleOpenView(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition border ${
                  active
                    ? 'bg-indigo-600/25 text-white border-indigo-500/50 shadow-sm'
                    : 'bg-transparent text-slate-300 border-transparent hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.dot && <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />}
                {item.badge != null && (
                  <span className="px-1.5 py-0.5 rounded-full bg-slate-800 text-[10px] font-mono text-emerald-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          <div className="pt-3 mt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-bold border border-rose-500/30 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Logout
            </button>
          </div>
        </aside>

        {/* MOBILE NAV DRAWER */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/80 backdrop-blur-sm flex justify-end">
            <div className="w-72 max-w-[85vw] h-full bg-slate-950 border-l border-slate-800 p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between pb-3 mb-1 border-b border-slate-800">
                <span className="text-sm font-bold text-white">Navigation</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="p-1.5 rounded-lg bg-slate-900 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenView(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition border ${
                      active
                        ? 'bg-indigo-600/25 text-white border-indigo-500/50'
                        : 'text-slate-300 border-transparent hover:bg-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.dot && <span className={`w-2 h-2 rounded-full ${item.dot}`} />}
                    {item.badge != null && (
                      <span className="px-1.5 py-0.5 rounded-full bg-slate-800 text-[10px] font-mono text-emerald-300">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={handleLogout}
                className="mt-auto w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-rose-500/10 text-rose-300 text-xs font-bold border border-rose-500/30"
              >
                <LogOut className="w-3.5 h-3.5" /> Logout
              </button>
            </div>
          </div>
        )}

        {/* MAIN CONTENT AREA */}
        <div className="flex-1 min-w-0 w-full space-y-4 sm:space-y-6 lg:order-1">
      
      {/* HEADER BAR */}
      <header className="glass-card rounded-2xl p-4 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border border-indigo-500/20">
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="p-2.5 sm:p-3 bg-indigo-600/20 text-indigo-400 rounded-xl border border-indigo-500/30 animate-pulse shrink-0">
            <Layers className="w-6 h-6 sm:w-8 sm:h-8" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 bg-clip-text text-transparent">
                JobAutomatic Engine
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold shrink-0">
                Abdul Bahad Profile
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-mono mt-0.5 flex flex-wrap items-center gap-2 sm:gap-3">
              <span>Freshness: &lt; {settings.freshnessDays} Days</span>
              <span>•</span>
              <a href="https://abdulbahaddev.vercel.app/" target="_blank" rel="noreferrer" className="text-indigo-400 hover:underline flex items-center gap-1">
                abdulbahaddev.vercel.app <ExternalLink className="w-3 h-3" />
              </a>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full md:w-auto justify-between md:justify-end">
          <button
            onClick={handleCleanAppliedJobs}
            className="px-3 py-1.5 sm:py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-xs font-semibold rounded-xl border border-amber-500/30 flex items-center gap-1.5 transition shadow-sm"
            title="Clean unverified applied jobs from list"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            Re-Verify Applied List
          </button>

          <button
            onClick={handleClearData}
            className="px-3 py-1.5 sm:py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold rounded-xl border border-rose-500/30 flex items-center gap-1.5 transition shadow-sm"
            title="Clear all application data, logs, and statistics"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            Clear Data
          </button>

          <div className={`px-3 py-1.5 sm:py-2 rounded-full text-[11px] sm:text-xs font-semibold flex items-center gap-2 border ${
            isRunning ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 animate-glow' : 'bg-slate-800 text-slate-400 border-slate-700'
          }`}>
            <span className={`w-2 h-2 rounded-full ${isRunning ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'}`}></span>
            {isRunning ? 'ENGINE ACTIVE' : 'ENGINE IDLE'}
          </div>

          <button
            onClick={() => {
              fetchSessionStatuses();
              setSessionModalOpen(true);
            }}
            className="px-3.5 py-1.5 sm:py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-xl border border-slate-700 flex items-center gap-1.5 transition"
          >
            <UserCheck className="w-4 h-4 text-indigo-400" />
            Session Login Setup
          </button>

          <button
            onClick={handleLogout}
            title={authUser ? `Logout (${authUser})` : 'Logout'}
            className="hidden sm:inline-flex px-3 py-1.5 sm:py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold rounded-xl border border-rose-500/30 items-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>

          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="lg:hidden px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 text-xs font-bold rounded-xl border border-indigo-500/40 inline-flex items-center gap-1.5"
          >
            <Menu className="w-4 h-4" /> Menu
          </button>
        </div>
      </header>

      {/* USER PROFILE & RESUME STATUS CARD */}
      <div className="glass-card rounded-2xl p-4 border border-indigo-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-indigo-950/20">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-xl shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-200">Active Resume:</span>
              <code className="text-[11px] font-mono text-emerald-400 break-all">Abdulbahad_resume.pdf</code>
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5">
              Stack: React.js, Node.js, Express.js, MongoDB, Next.js, JavaScript, TypeScript
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href="https://abdulbahaddev.vercel.app/"
            target="_blank"
            rel="noreferrer"
            className="px-3 py-1.5 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 text-xs font-semibold rounded-lg border border-indigo-500/30 flex items-center gap-1.5 transition"
          >
            View Live Portfolio <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* PLATFORM SESSION LOGIN STATUS BAR */}
      <div className="glass-card rounded-2xl p-4 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <span className="text-xs font-bold text-slate-300 flex items-center gap-2 shrink-0">
          <UserCheck className="w-4 h-4 text-indigo-400" />
          Platform Login Sessions:
        </span>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {['naukri', 'linkedin', 'indeed'].map((plat) => {
            const isReady = sessionStatuses[plat];
            return (
              <div
                key={plat}
                className={`px-2.5 py-1 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 capitalize ${
                  isReady
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                }`}
              >
                {isReady ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> : <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />}
                <span>{plat}</span>
                <span className={`text-[9px] px-1 py-0.2 rounded font-mono ${isReady ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                  {isReady ? 'ACTIVE' : 'LOGIN NEEDED'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* STATS CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="glass-card glass-card-hover p-4 sm:p-5 rounded-2xl border border-blue-500/20">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-400">Total Discovered</p>
              <h3 className="text-xl sm:text-2xl font-extrabold text-blue-400 mt-1">{stats.discovered}</h3>
            </div>
            <div className="p-2 bg-blue-500/10 text-blue-400 rounded-lg"><Search className="w-4 h-4 sm:w-5 sm:h-5" /></div>
          </div>
        </div>

        <div className="glass-card glass-card-hover p-4 sm:p-5 rounded-2xl border border-emerald-500/20">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-400">Applications Submitted</p>
              <h3 className="text-xl sm:text-2xl font-extrabold text-emerald-400 mt-1">{stats.applied}</h3>
            </div>
            <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg"><CheckCircle className="w-4 h-4 sm:w-5 sm:h-5" /></div>
          </div>
        </div>

        <div className="glass-card glass-card-hover p-4 sm:p-5 rounded-2xl border border-amber-500/20">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-400">Skipped (&gt; 7 Days Old)</p>
              <h3 className="text-xl sm:text-2xl font-extrabold text-amber-400 mt-1">{stats.skippedStale}</h3>
            </div>
            <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg"><Clock className="w-4 h-4 sm:w-5 sm:h-5" /></div>
          </div>
        </div>

        <div className="glass-card glass-card-hover p-4 sm:p-5 rounded-2xl border border-rose-500/20">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-400">Application Errors</p>
              <h3 className="text-xl sm:text-2xl font-extrabold text-rose-400 mt-1">{stats.failed}</h3>
            </div>
            <div className="p-2 bg-rose-500/10 text-rose-400 rounded-lg"><XCircle className="w-4 h-4 sm:w-5 sm:h-5" /></div>
          </div>
        </div>
      </div>

      {/* WHATSAPP CONNECTION VIEW (QR + SINGLE TEST MESSAGE) */}
      {activeView === 'whatsapp' && (
      <div className="glass-card rounded-2xl p-4 sm:p-6 border border-emerald-500/30 space-y-5 bg-emerald-950/10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">WhatsApp Device Connect (QR) &amp; Bulk Sender</h2>
              <p className="text-[11px] text-slate-400">Scan QR with WhatsApp → Linked Devices to connect and send bulk messages</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase border ${
                waStatus.status === 'open'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : waStatus.status === 'qr' || waStatus.status === 'booting'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
              }`}
            >
              {waStatus.status === 'open' ? 'CONNECTED' : waStatus.status.toUpperCase()}
            </span>
            {waStatus.status !== 'open' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={waConnecting}
                  onClick={() => handleWaConnect(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${waConnecting ? 'animate-spin' : ''}`} />
                  {waConnecting ? 'Generating QR...' : 'Connect / Show QR'}
                </button>
                <button
                  type="button"
                  disabled={waConnecting}
                  onClick={() => handleWaConnect(true)}
                  title="Clear stale session and generate a brand new QR"
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 text-xs font-bold inline-flex items-center gap-1 transition border border-slate-700"
                >
                  Fresh QR
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleWaLogout}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <LogOut className="w-3.5 h-3.5" /> Disconnect
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left: QR Code / Device Status */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col items-center justify-center text-center min-h-[240px]">
            {waStatus.status === 'open' ? (
              <div className="space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div className="text-sm font-bold text-emerald-300">WhatsApp Connected</div>
                <div className="text-xs text-slate-300 font-mono">
                  {waStatus.user?.name || 'Device'} ({String(waStatus.user?.id || '').split(':')[0]})
                </div>
              </div>
            ) : waStatus.qrDataUrl ? (
              <div className="space-y-2">
                <img src={waStatus.qrDataUrl} alt="WhatsApp QR Code" className="w-48 h-48 rounded-xl border-2 border-emerald-500/40 bg-white p-1.5 mx-auto" />
                <p className="text-[11px] text-amber-300 font-medium">Open WhatsApp → Linked Devices → Scan QR</p>
              </div>
            ) : (
              <div className="space-y-2 text-slate-400">
                <QrCode className="w-10 h-10 mx-auto opacity-50" />
                <p className="text-xs">
                  {waStatus.status === 'booting' ? 'Generating QR code...' : 'Click "Connect / Show QR" to pair your WhatsApp device.'}
                </p>
                {waStatus.lastError && <p className="text-[11px] text-rose-400">{waStatus.lastError}</p>}
              </div>
            )}
          </div>

          {/* Right: Bulk Message Form */}
          <div className="lg:col-span-2 space-y-3">
            {waNotice && (
              <div
                className={`p-2.5 rounded-xl text-xs font-semibold border ${
                  waNotice.type === 'error'
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                }`}
              >
                {waNotice.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Recipient Numbers (one per line or comma-separated)
                </label>
                <textarea
                  rows={4}
                  value={bulkNumbers}
                  onChange={(e) => setBulkNumbers(e.target.value)}
                  placeholder={'9876543210\n919876543211'}
                  className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  WhatsApp Message (supports {'{Hi|Hello}'} spintax)
                </label>
                <textarea
                  rows={4}
                  value={bulkMessage}
                  onChange={(e) => setBulkMessage(e.target.value)}
                  className="w-full rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkAttachResume}
                    onChange={(e) => setBulkAttachResume(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Attach Active Resume PDF</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title="Random minimum delay between messages (anti-ban)">
                  <span>Min Delay (s):</span>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={bulkMinDelay}
                    onChange={(e) => setBulkMinDelay(Math.max(1, Number(e.target.value || 1)))}
                    className="w-16 rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title="Random maximum delay between messages (anti-ban)">
                  <span>Max Delay (s):</span>
                  <input
                    type="number"
                    min={Math.max(1, Number(bulkMinDelay || 1))}
                    max={600}
                    value={bulkMaxDelay}
                    onChange={(e) => setBulkMaxDelay(Math.max(Number(bulkMinDelay || 1), Number(e.target.value || 1)))}
                    className="w-16 rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                {bulkProgress.running ? (
                  <button
                    type="button"
                    onClick={handleStopBulkWa}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5" /> Stop ({bulkProgress.sent + bulkProgress.failed}/{bulkProgress.total})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartBulkWa}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" /> Send Bulk WhatsApp
                  </button>
                )}
              </div>
            </div>

            {bulkProgress.total > 0 && (
              <div className="text-[11px] text-slate-300 flex flex-wrap items-center gap-4 pt-1">
                <span>Total: <strong>{bulkProgress.total}</strong></span>
                <span className="text-emerald-400">Sent: <strong>{bulkProgress.sent}</strong></span>
                <span className="text-rose-400">Failed: <strong>{bulkProgress.failed}</strong></span>
                {bulkProgress.running && bulkProgress.nextDelaySeconds != null && (
                  <span className="text-amber-300">Anti-ban pause: <strong>{bulkProgress.nextDelaySeconds}s</strong></span>
                )}
              </div>
            )}

            {/* Single Test Message Box */}
            <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2">
              <div className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" /> Single Test Message (Verify Connection)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={testWaPhone}
                  onChange={(e) => setTestWaPhone(e.target.value)}
                  placeholder="9876543210 or 919876543210"
                  className="md:col-span-4 rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <input
                  type="text"
                  value={testWaMessage}
                  onChange={(e) => setTestWaMessage(e.target.value)}
                  placeholder="Enter sample test message..."
                  className="md:col-span-5 rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  disabled={testWaSending}
                  onClick={handleSendTestWa}
                  className="md:col-span-3 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                >
                  {testWaSending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {testWaSending ? 'Sending...' : 'Send Test'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* APPLIED JOBS VIEW */}
      {activeView === 'jobs' && (
        <AppliedJobsView
          jobs={jobs}
          defaultPhone={settings?.userProfile?.whatsappPhone || settings?.whatsappPhone || '9360157880'}
          waStatus={waStatus}
        />
      )}

      {/* SCRAPE DATA VIEW */}
      {activeView === 'scrape' && (
        <ScrapeDataView
          socket={socket}
          onSendGroupToBulk={(gid) => {
            setBulkJumpGroupId(gid);
            setActiveView('bulk');
          }}
        />
      )}

      {/* BULK MESSAGE VIEW */}
      {activeView === 'bulk' && (
        <BulkMessageView
          waStatus={waStatus}
          bulkProgress={bulkProgress}
          initialGroupId={bulkJumpGroupId}
          onGoToWhatsApp={() => setActiveView('whatsapp')}
        />
      )}

      {/* DEDICATED LIVE ACTIVITY TERMINAL VIEW */}
      {activeView === 'terminal' && (
        <div className="glass-card rounded-2xl p-4 sm:p-6 border border-emerald-500/30 flex flex-col min-h-[520px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-5 h-5 text-emerald-400" />
              <div>
                <h2 className="text-base font-bold text-slate-100">Live Activity Terminal</h2>
                <p className="text-[11px] text-slate-400">Real-time logs for Scraper, WhatsApp QR, Bulk Sender &amp; Job Engine</p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
              {logs.length} logs
            </span>
          </div>
          <div className="flex-1 overflow-y-auto max-h-[65vh] font-mono text-xs space-y-1.5 bg-slate-950/70 rounded-xl p-3 border border-slate-800/80">
            {logs.length === 0 ? (
              <p className="text-slate-500 italic">No activity logs yet...</p>
            ) : (
              logs.map((log, index) => (
                <div key={index} className="flex items-start gap-2 leading-relaxed break-all">
                  <span className="text-slate-500 text-[10px] shrink-0">[{log.timestamp || 'LOG'}]</span>
                  <span className={`px-1.5 rounded text-[9px] font-bold shrink-0 ${
                    log.platform === 'WHATSAPP' ? 'bg-emerald-500/20 text-emerald-300' :
                    log.platform === 'SCRAPER' ? 'bg-cyan-500/20 text-cyan-300' :
                    log.platform === 'LINKEDIN' ? 'bg-blue-500/20 text-blue-300' :
                    log.platform === 'NAUKRI' ? 'bg-indigo-500/20 text-indigo-300' :
                    'bg-slate-800 text-slate-300'
                  }`}>{log.platform || 'SYS'}</span>
                  <span className={
                    log.level === 'success' ? 'text-emerald-300' :
                    log.level === 'error' ? 'text-rose-400' :
                    log.level === 'warning' ? 'text-amber-300' :
                    'text-slate-300'
                  }>{log.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* DASHBOARD CONTENT (Job Auto-Apply Scheduler + Engine + Jobs List) */}
      {activeView === 'dashboard' && (
      <>
      {/* AUTOMATED TIME & DAY SCHEDULER PANEL */}
      <div className="glass-card rounded-2xl p-4 sm:p-6 border border-purple-500/30 space-y-4 bg-purple-950/10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-purple-500/20 pb-3">
          <div className="flex items-center gap-2">
            <AlarmClock className="w-5 h-5 text-purple-400 animate-bounce" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">Automated Daily Scheduler</h2>
              <p className="text-[11px] text-slate-400">Auto-applies to jobs at your chosen time & days without manual clicks</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-xs font-bold text-purple-300 flex items-center gap-2 cursor-pointer bg-purple-950/40 px-3 py-1.5 rounded-xl border border-purple-500/30">
              <span>Enable Scheduled Auto-Apply</span>
              <input
                type="checkbox"
                checked={scheduleSettings.scheduleEnabled}
                onChange={e => handleSaveSchedule({ ...scheduleSettings, scheduleEnabled: e.target.checked })}
                className="w-4 h-4 accent-purple-500 rounded cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          {/* Schedule Time Picker */}
          <div>
            <label className="text-xs font-medium text-slate-300 mb-1 block flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-purple-400" />
              <span>Daily Run Time</span>
            </label>
            <input
              type="time"
              value={scheduleSettings.scheduleTime}
              onChange={e => handleSaveSchedule({ ...scheduleSettings, scheduleTime: e.target.value })}
              className="w-full bg-slate-900 border border-purple-500/40 rounded-xl px-3 py-2 text-sm text-purple-200 font-mono font-bold focus:outline-none focus:border-purple-500"
            />
          </div>

          {/* Schedule Active Days Selector */}
          <div className="sm:col-span-2">
            <label className="text-xs font-medium text-slate-300 mb-1 block flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-purple-400" />
              <span>Active Scheduled Days</span>
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {weekDays.map(day => {
                const isSelected = (scheduleSettings.scheduleDays || []).includes(day);
                return (
                  <button
                    key={day}
                    onClick={() => toggleScheduleDay(day)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition border ${
                      isSelected
                        ? 'bg-purple-600 text-white border-purple-500 shadow-md shadow-purple-600/30'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Schedule Status Banner */}
        <div className={`p-3 rounded-xl border text-xs font-medium flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 ${
          scheduleSettings.scheduleEnabled
            ? 'bg-purple-500/10 text-purple-200 border-purple-500/30'
            : 'bg-slate-900 text-slate-400 border-slate-800'
        }`}>
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${scheduleSettings.scheduleEnabled ? 'bg-purple-400 animate-ping' : 'bg-slate-500'}`}></span>
            <span>
              {scheduleSettings.scheduleEnabled
                ? `⏰ Active Schedule: Auto-runs every ${scheduleSettings.scheduleDays?.join(', ')} at ${scheduleSettings.scheduleTime}`
                : '⏸️ Automatic Scheduler is currently paused.'}
            </span>
          </div>
          <span className="text-[10px] font-mono text-purple-400">
            {scheduleSettings.scheduleEnabled ? 'AUTOMATION ENABLED' : 'MANUAL MODE'}
          </span>
        </div>
      </div>

      {/* PARAMETERS CONTROL PANEL */}
      <div className="glass-card rounded-2xl p-4 sm:p-6 border border-slate-800 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-2">
            <Filter className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base sm:text-lg font-bold text-slate-100">Job Target Parameters</h2>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-xs text-slate-400 flex items-center gap-2 cursor-pointer">
              <span>Dry Run (Preview)</span>
              <input
                type="checkbox"
                checked={settings.dryRun}
                onChange={e => handleSaveSettings({ ...settings, dryRun: e.target.checked })}
                className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Role */}
          <div>
            <label className="text-xs font-medium text-slate-400 mb-1 block">Target Job Role</label>
            <div className="relative">
              <Briefcase className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
              <input
                type="text"
                value={settings.jobRole}
                onChange={e => setSettings({ ...settings, jobRole: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                placeholder="Full Stack Developer"
              />
            </div>
          </div>

          {/* Target Tech Stack Keywords Filter */}
          <div>
            <label className="text-xs font-medium text-indigo-400 mb-1 block flex items-center gap-1">
              <Code className="w-3.5 h-3.5 text-indigo-400" />
              <span>Target Tech Stack Filter</span>
            </label>
            <input
              type="text"
              value={settings.techStackKeywords}
              onChange={e => setSettings({ ...settings, techStackKeywords: e.target.value })}
              className="w-full bg-slate-900 border border-indigo-500/40 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500 font-mono text-xs"
              placeholder="React, Node, Next, Express, MongoDB, JavaScript"
            />
          </div>

          {/* Location */}
          <div>
            <label className="text-xs font-medium text-slate-400 mb-1 block">Target Location</label>
            <div className="relative">
              <MapPin className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
              <input
                type="text"
                value={settings.location}
                onChange={e => setSettings({ ...settings, location: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                placeholder="Bangalore, Chennai, Remote, India"
              />
            </div>
          </div>

          {/* Apply Speed Mode */}
          <div>
            <label className="text-xs font-medium text-emerald-400 mb-1 block flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
              <span>Apply Speed Mode</span>
            </label>
            <select
              value={settings.applySpeed}
              onChange={e => setSettings({ ...settings, applySpeed: e.target.value })}
              className="w-full bg-slate-900 border border-emerald-500/40 rounded-xl px-3 py-2 text-sm text-emerald-300 font-semibold focus:outline-none focus:border-emerald-500"
            >
              <option value="fast">⚡ Ultra Fast Mode (600ms Delays)</option>
              <option value="standard">🐢 Standard Mode (2s Delays)</option>
            </select>
          </div>
        </div>

        {/* Platform Selection Toggles */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-2">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="text-xs text-slate-400 font-medium">Target Platforms:</span>
            {['naukri', 'linkedin', 'indeed'].map((plat) => (
              <label key={plat} className="flex items-center gap-2 bg-slate-900/80 px-3 py-1.5 rounded-lg border border-slate-800 text-xs capitalize cursor-pointer hover:border-slate-700">
                <input
                  type="checkbox"
                  checked={settings.platforms?.[plat] ?? true}
                  onChange={e => setSettings({
                    ...settings,
                    platforms: { ...settings.platforms, [plat]: e.target.checked }
                  })}
                  className="accent-indigo-500 rounded cursor-pointer"
                />
                {plat}
              </label>
            ))}
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            {!isRunning ? (
              <button
                onClick={handleStart}
                className="w-full sm:w-auto px-6 py-2.5 bg-gradient-to-r from-emerald-500 to-indigo-600 hover:from-emerald-600 hover:to-indigo-700 text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 transition"
              >
                <Play className="w-4 h-4 fill-white" />
                {settings.dryRun ? 'Start Dry-Run Search' : 'Start Fast Auto-Apply Engine'}
              </button>
            ) : (
              <button
                onClick={handleStop}
                className="w-full sm:w-auto px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-rose-600/20 transition"
              >
                <Square className="w-4 h-4 fill-white" />
                Stop Execution
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MAIN TWO COLUMN SECTION: LIVE TERMINAL & JOBS TABLE */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* LIVE TERMINAL LOGS */}
        <div className="glass-card rounded-2xl p-4 sm:p-5 border border-slate-800 flex flex-col h-[420px] sm:h-[520px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-slate-200">Live Activity Terminal</h3>
            </div>
            <span className="text-[10px] text-slate-500 font-mono">Real-time Stream</span>
          </div>

          <div className="flex-1 bg-slate-950/80 rounded-xl p-3 sm:p-4 font-mono text-[11px] sm:text-xs overflow-y-auto space-y-2 border border-slate-900 touch-scroll">
            {logs.length === 0 ? (
              <p className="text-slate-600 italic">No activity logs yet. Click "Start" or configure daily schedule...</p>
            ) : (
              logs.map((log, index) => (
                <div key={index} className="flex items-start gap-2 leading-relaxed break-all">
                  <span className="text-slate-500 text-[10px] shrink-0">[{log.timestamp || 'LOG'}]</span>
                  <span className={`shrink-0 text-[10px] font-bold ${
                    log.level === 'error' ? 'text-rose-400' :
                    log.level === 'success' ? 'text-emerald-400' :
                    log.level === 'warning' ? 'text-amber-400' : 'text-indigo-400'
                  }`}>
                    [{log.platform || 'SYS'}]
                  </span>
                  <span className={`${
                    log.level === 'error' ? 'text-rose-300' :
                    log.level === 'success' ? 'text-emerald-300' :
                    log.level === 'warning' ? 'text-amber-300' : 'text-slate-300'
                  }`}>
                    {log.message}
                  </span>
                </div>
              ))
            )}
            <div ref={terminalEndRef} />
          </div>
        </div>

        {/* DISCOVERED & APPLIED JOBS TABLE */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-4 sm:p-5 border border-slate-800 flex flex-col h-[460px] sm:h-[520px]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3 mb-3">
            {/* Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/80 p-1 rounded-xl border border-slate-800 overflow-x-auto touch-scroll">
              {['all', 'applied', 'bot_replied', 'discovered', 'skipped'].map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition flex items-center gap-1.5 shrink-0 ${
                    activeTab === tab
                      ? tab === 'bot_replied'
                        ? 'bg-purple-600 text-white shadow-md shadow-purple-500/30'
                        : 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab === 'bot_replied' ? (
                    <>
                      <Bot className="w-3.5 h-3.5 text-purple-300" />
                      <span>Bot Replied</span>
                    </>
                  ) : (
                    <span className="capitalize">{tab}</span>
                  )}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-500" />
              <input
                type="text"
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                placeholder="Filter by title/company..."
                className="bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500 w-full sm:w-48"
              />
            </div>
          </div>

          <div className="flex-1 overflow-x-auto overflow-y-auto touch-scroll">
            <table className="w-full text-left text-xs text-slate-300 min-w-[700px]">
              <thead className="bg-slate-900/80 text-slate-400 font-semibold sticky top-0 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Job Title</th>
                  <th className="p-3">Company</th>
                  <th className="p-3">Platform</th>
                  <th className="p-3">Date & Time</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans">
                {filteredJobs.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="text-center py-12 text-slate-500">
                      No job postings match the criteria.
                    </td>
                  </tr>
                ) : (
                  filteredJobs.map((job) => {
                    const hasBotQa = job.bot_replied === 1 || (job.bot_qa && Array.isArray(job.bot_qa) && job.bot_qa.length > 0);
                    const formattedDate = formatDateTime(job.applied_at || job.created_at);
                    
                    return (
                      <tr key={job.id || job.job_url} className="hover:bg-slate-800/40 transition">
                        <td className="p-3 font-semibold text-slate-100">
                          <div className="flex flex-col gap-1">
                            <span>{job.title}</span>
                            {hasBotQa && (
                              <button
                                onClick={() => setQaModalJob(job)}
                                className="w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40 hover:bg-purple-500/30 transition flex items-center gap-1"
                              >
                                <Bot className="w-3 h-3 text-purple-400" />
                                <span>Bot Replied</span>
                                <span className="px-1 py-0.2 rounded-full bg-purple-600/40 text-[9px]">
                                  {Array.isArray(job.bot_qa) ? job.bot_qa.length : 1} Q&A
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-slate-400">{job.company}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-mono text-[10px]">
                            {job.platform}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-300">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] font-semibold text-indigo-300">
                              {formattedDate || job.posted_text || 'Recent'}
                            </span>
                            {job.posted_text && (
                              <span className="text-[9px] text-slate-500">Age: {job.posted_text}</span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-col gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold w-fit ${
                              job.status === 'applied' ? 'badge-applied' :
                              job.status === 'discovered' ? 'badge-discovered' :
                              job.status === 'skipped_stale' ? 'badge-skipped' : 'badge-failed'
                            }`}>
                              {job.status}
                            </span>
                          </div>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {hasBotQa && (
                              <button
                                onClick={() => setQaModalJob(job)}
                                className="px-2.5 py-1 bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 rounded-md text-[10px] font-semibold border border-purple-500/40 inline-flex items-center gap-1 transition shrink-0"
                                title="View Bot Q&A History"
                              >
                                <MessageSquare className="w-3 h-3 text-purple-400" /> View Q&A
                              </button>
                            )}
                            <a
                              href={`https://wa.me/919360157880?text=${encodeURIComponent(
                                job.status === 'applied'
                                  ? `✅ *[JobAutomatic Applied!]*\n\n🎯 *Role:* ${job.title}\n🏢 *Company:* ${job.company}\n🌐 *Platform:* ${job.platform}\n🔗 *Link:* ${job.job_url}`
                                  : `⚠️ *[JobAutomatic Action Needed]*\n\n🎯 *Matching Job:* ${job.title}\n🏢 *Company:* ${job.company}\n🌐 *Platform:* ${job.platform}\n📌 *Note:* Requires manual login / external form\n🔗 *Apply Link:* ${job.job_url}`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 rounded-md text-[10px] font-semibold border border-emerald-500/40 inline-flex items-center gap-1 transition shrink-0"
                              title="Send WhatsApp Alert to 9360157880"
                            >
                              WhatsApp <Send className="w-3 h-3 text-emerald-400" />
                            </a>
                            <a
                              href={job.job_url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-indigo-400 rounded-md text-[10px] font-medium border border-slate-700 inline-flex items-center gap-1 shrink-0"
                            >
                              View <Globe className="w-3 h-3" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
      </>
      )}

      </div>
      </div>

      {/* SESSION LOGIN MODAL */}
      {sessionModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="glass-card rounded-2xl p-5 sm:p-6 max-w-md w-full border border-indigo-500/30 space-y-4 max-h-[90vh] overflow-y-auto touch-scroll">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <h3 className="font-bold text-base sm:text-lg text-slate-100">Interactive Session Setup</h3>
              <button onClick={() => setSessionModalOpen(false)} className="text-slate-400 hover:text-white p-1">✕</button>
            </div>
            
            <p className="text-xs text-slate-300 leading-relaxed">
              Launch a real browser window to log into your account <strong>ONCE</strong>. Your session cookies will be stored locally in <code className="text-indigo-400">./user_data/profiles/</code> so the bot can apply seamlessly on your behalf.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {['Naukri', 'LinkedIn', 'Indeed'].map((plat) => {
                const isReady = sessionStatuses[plat.toLowerCase()];
                return (
                  <button
                    key={plat}
                    onClick={() => handleLaunchSession(plat)}
                    className={`p-3 border rounded-xl text-xs font-semibold flex flex-col items-center gap-2 transition ${
                      isReady
                        ? 'bg-slate-900 border-emerald-500/40 text-emerald-300 hover:bg-slate-800'
                        : 'bg-slate-900 border-amber-500/40 text-amber-300 hover:bg-slate-800'
                    }`}
                  >
                    <Globe className={`w-5 h-5 ${isReady ? 'text-emerald-400' : 'text-amber-400'}`} />
                    <span>Log in to {plat}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${isReady ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                      {isReady ? '🟢 LOGGED IN' : '🟡 CLICK TO LOG IN'}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => {
                fetchSessionStatuses();
                setSessionModalOpen(false);
              }}
              className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs rounded-xl"
            >
              Done & Refresh Status
            </button>
          </div>
        </div>
      )}

      {/* BOT REPLIED Q&A HISTORY MODAL */}
      {qaModalJob && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="glass-card rounded-2xl p-5 sm:p-6 max-w-2xl w-full border border-purple-500/40 space-y-4 sm:space-y-5 shadow-2xl shadow-purple-950/50 max-h-[90vh] overflow-y-auto touch-scroll">
            
            {/* Modal Header */}
            <div className="flex justify-between items-start border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 sm:p-3 bg-purple-600/20 text-purple-400 rounded-xl border border-purple-500/30 shrink-0">
                  <Bot className="w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-sm sm:text-base text-slate-100">{qaModalJob.title}</h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-purple-500/20 text-purple-300 border border-purple-500/40 font-semibold flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-purple-400" /> Bot Answered
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                    <span>{qaModalJob.company}</span>
                    <span>•</span>
                    <span>{qaModalJob.platform}</span>
                    <span>•</span>
                    <span>{formatDateTime(qaModalJob.applied_at || qaModalJob.created_at) || 'Recent'}</span>
                  </p>
                </div>
              </div>

              <button
                onClick={() => setQaModalJob(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Questions & Answers Chat History Container */}
            <div className="space-y-4 max-h-[350px] overflow-y-auto p-3 bg-slate-950/90 rounded-xl border border-slate-900 font-sans text-xs touch-scroll">
              {(!qaModalJob.bot_qa || qaModalJob.bot_qa.length === 0) ? (
                <div className="py-8 text-center text-slate-500 space-y-2">
                  <HelpCircle className="w-8 h-8 mx-auto text-slate-600" />
                  <p>No recorded chatbot history for this job listing.</p>
                </div>
              ) : (
                qaModalJob.bot_qa.map((item, idx) => (
                  <div key={idx} className="space-y-2 border-b border-slate-900 pb-4 last:border-b-0">
                    
                    {/* Recruiter Question Bubble */}
                    <div className="flex items-start gap-2.5 max-w-[90%] sm:max-w-[85%]">
                      <div className="w-7 h-7 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 border border-slate-700 font-bold text-[10px]">
                        HR
                      </div>
                      <div className="bg-slate-900 border border-slate-800 p-3 rounded-2xl rounded-tl-xs text-slate-200">
                        <p className="text-[10px] font-bold text-indigo-400 mb-1 flex items-center gap-1">
                          Recruiter Chatbot Question
                        </p>
                        <p className="leading-relaxed text-xs">{item.question || item.q || 'Question'}</p>
                      </div>
                    </div>

                    {/* Bot Answer Bubble */}
                    <div className="flex items-start gap-2.5 max-w-[90%] sm:max-w-[85%] ml-auto flex-row-reverse">
                      <div className="w-7 h-7 rounded-full bg-purple-600/30 text-purple-300 flex items-center justify-center shrink-0 border border-purple-500/40 shrink-0">
                        <Bot className="w-4 h-4" />
                      </div>
                      <div className="bg-purple-950/40 border border-purple-500/30 p-3 rounded-2xl rounded-tr-xs text-purple-100">
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <p className="text-[10px] font-bold text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Auto-Submitted Bot Answer
                          </p>
                          <span className="text-[9px] text-slate-400 font-mono">{item.timestamp || 'Just now'}</span>
                        </div>
                        <p className="leading-relaxed font-semibold text-xs text-emerald-300">
                          "{item.answer || item.a || ''}"
                        </p>
                      </div>
                    </div>

                  </div>
                ))
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-800 pt-3 text-xs">
              <span className="text-slate-400 font-mono text-[11px]">
                Total Questions Answered: <strong className="text-purple-300">{Array.isArray(qaModalJob.bot_qa) ? qaModalJob.bot_qa.length : 0}</strong>
              </span>

              <button
                onClick={() => setQaModalJob(null)}
                className="w-full sm:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl transition text-xs shadow-md shadow-indigo-600/20"
              >
                Close Q&A View
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
