import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Trash2, X, AlertTriangle } from 'lucide-react';
import { ForexBrokerAccount, ForexBrokerType, forexService } from '@/services/forexService';

interface ForexBrokerModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: ForexBrokerAccount[];
  onRefresh: () => void;
}

export const ForexBrokerModal: React.FC<ForexBrokerModalProps> = ({
  isOpen,
  onClose,
  accounts,
  onRefresh,
}) => {
  const [broker, setBroker] = useState<ForexBrokerType>('exness');
  const [environment, setEnvironment] = useState<'demo' | 'live'>('demo');
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen || typeof document === 'undefined') return null;

  const handleTest = async () => {
    setErrorMsg('');
    setTestResult(null);
    if (!accountId.trim() || !apiKey.trim()) {
      setErrorMsg('Please enter Account ID and API Key.');
      return;
    }
    if (broker === 'exness' && !privateKey.trim()) {
      setErrorMsg('Exness Trader API requires your Ed25519 Private Key.');
      return;
    }
    if (baseUrl.trim() && /\s/.test(baseUrl.trim())) {
      setErrorMsg('Invalid API Host URL: remove spaces (or leave empty to use the official Exness Gateway).');
      return;
    }

    setTesting(true);
    try {
      const res = await forexService.testBroker({
        broker,
        environment,
        account_id: accountId.trim(),
        api_key: apiKey.trim(),
        private_key: broker === 'exness' ? privateKey.trim() : undefined,
        base_url: baseUrl.trim() || undefined,
      });
      setTestResult(res);
      if (!res.ok) {
        setErrorMsg(res.error || 'Connection test failed.');
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!accountId.trim() || !apiKey.trim()) {
      setErrorMsg('Account ID and API Key are required.');
      return;
    }
    if (broker === 'exness' && !privateKey.trim()) {
      setErrorMsg('Exness Ed25519 Private Key is required.');
      return;
    }
    if (baseUrl.trim() && /\s/.test(baseUrl.trim())) {
      setErrorMsg('Invalid API Host URL: remove spaces (or leave empty to use the official Exness Gateway).');
      return;
    }

    setSaving(true);
    try {
      await forexService.saveBroker({
        name: name.trim() || `${broker.toUpperCase()} ${environment.toUpperCase()} (${accountId.slice(-4)})`,
        broker,
        environment,
        account_id: accountId.trim(),
        api_key: apiKey.trim(),
        private_key: broker === 'exness' ? privateKey.trim() : undefined,
        base_url: baseUrl.trim() || undefined,
        is_default: true,
      });
      setName('');
      setAccountId('');
      setApiKey('');
      setPrivateKey('');
      setBaseUrl('');
      setTestResult(null);
      onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Failed to save broker account.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await forexService.deleteBroker(id);
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSetDefault = async (id: number) => {
    try {
      await forexService.setDefaultBroker(id);
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[210000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#070b14] border border-[#D4AF37]/30 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-amber-400 via-[#D4AF37] to-emerald-400" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37]">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-black tracking-wide text-white uppercase">Forex Broker Vault</h2>
              <p className="text-[11px] text-slate-400">
                AES-256 encrypted multi-tenant keys · Exness Trader API (Ed25519) &amp; OANDA v20
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 custom-scrollbar">
          {/* Existing Connected Accounts */}
          {accounts.length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                Connected Broker Accounts ({accounts.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                      acc.is_default
                        ? 'bg-[#D4AF37]/10 border-[#D4AF37]/40'
                        : 'bg-white/[0.03] border-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white truncate">{acc.name}</span>
                        <span className="text-[9px] uppercase font-mono px-1.5 py-0.5 rounded bg-white/10 text-[#D4AF37]">
                          {acc.broker}
                        </span>
                        <span
                          className={`text-[9px] uppercase font-mono px-1.5 py-0.5 rounded ${
                            acc.environment === 'live'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-cyan-500/15 text-cyan-400'
                          }`}
                        >
                          {acc.environment}
                        </span>
                      </div>
                      <p className="text-[10px] font-mono text-slate-400 mt-1 truncate">
                        ID: {acc.account_id} · {acc.masked_api_key}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!acc.is_default && (
                        <button
                          type="button"
                          onClick={() => handleSetDefault(acc.id)}
                          className="text-[10px] px-2 py-1 rounded bg-white/5 hover:bg-[#D4AF37]/20 text-slate-300 hover:text-[#D4AF37] cursor-pointer"
                        >
                          Set Default
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(acc.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title="Disconnect broker"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Broker Selector */}
          <div className="grid grid-cols-2 gap-2">
            {(['exness', 'oanda'] as ForexBrokerType[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  setBroker(b);
                  setTestResult(null);
                  setErrorMsg('');
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  broker === b
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37]/60 text-white'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider">
                    {b === 'exness' ? 'Exness Trader API' : 'OANDA v20 API'}
                  </span>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      broker === b ? 'bg-[#D4AF37]' : 'bg-slate-600'
                    }`}
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  {b === 'exness'
                    ? 'Ed25519 Signed REST + WebSocket Ticks & HMR Events'
                    : 'Bearer Token REST + Real-time Streaming'}
                </p>
              </button>
            ))}
          </div>

          {broker === 'exness' && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <div>
                <strong>Exness Platform Account Only:</strong> Generate your API Key &amp; Ed25519 Private Key inside{' '}
                <em>Exness Personal Area → API Management</em> (not MT4/MT5 accounts). Enable{' '}
                <strong>Trade-only</strong> permissions and disable withdrawals.
              </div>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Environment</label>
                <div className="grid grid-cols-2 gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
                  {(['demo', 'live'] as const).map((env) => (
                    <button
                      key={env}
                      type="button"
                      onClick={() => setEnvironment(env)}
                      className={`py-1.5 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                        environment === env
                          ? env === 'live'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-cyan-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {env}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Connection Label</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={broker === 'exness' ? 'My Exness Raw Account' : 'My OANDA Practice'}
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:border-[#D4AF37] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Account ID ({broker === 'exness' ? 'Numeric ID' : 'OANDA Account ID'})
                </label>
                <input
                  type="text"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder={broker === 'exness' ? '152706877' : '101-001-XXXXXXX-001'}
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white focus:border-[#D4AF37] outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  {broker === 'exness' ? 'EXN-API-KEY' : 'API Access Token'}
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={broker === 'exness' ? 'exnsk-live-...' : 'Bearer token'}
                    className="w-full px-3 py-2 pr-9 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white focus:border-[#D4AF37] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {broker === 'exness' && (
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Ed25519 Private Key (PEM / Base64 / Hex)
                </label>
                <textarea
                  rows={3}
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  placeholder="-----BEGIN PRIVATE KEY----- ... or base64/hex Ed25519 private key"
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-[11px] font-mono text-white focus:border-[#D4AF37] outline-none resize-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                Gateway / Custom API Host URL (Optional)
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={
                  broker === 'exness'
                    ? 'https://api.exness-api.com (Gateway · auto-discovers Access Point)'
                    : 'Default fxpractice / fxtrade'
                }
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white focus:border-[#D4AF37] outline-none"
              />
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            {testResult?.ok && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Verified! Balance: <strong>{testResult.balance} {testResult.currency}</strong> · Lev 1:{testResult.leverage} · Status: {testResult.account_status}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Keys encrypted before DB write</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing}
                  className="px-4 py-2 rounded-xl border border-white/15 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Test Connection
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#D4AF37] to-amber-500 text-slate-950 text-xs font-black uppercase tracking-wider hover:brightness-110 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save Account
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
};
