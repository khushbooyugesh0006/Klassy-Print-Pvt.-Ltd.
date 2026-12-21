import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, MessageSquare, Phone, ShieldCheck, User, X } from 'lucide-react';
import { apiFetch, setCustomerCsrf } from '../api.ts';
import type { CustomerSession, IntegrationFlags } from '../types.ts';
import { KlassyLogo } from './KlassyLogo.tsx';

interface CustomerAuthModalProps {
  integrations: IntegrationFlags;
  initialTab?: 'login' | 'register' | 'forgot';
  onClose: () => void;
  onSuccess: (customer: CustomerSession) => void;
}

export const CustomerAuthModal: React.FC<CustomerAuthModalProps> = ({
  integrations,
  initialTab = 'login',
  onClose,
  onSuccess,
}) => {
  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>(initialTab);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [otpChannel, setOtpChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentMsg, setOtpSentMsg] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [error, setError] = useState('');

  const anyOtpConfigured = integrations.smsOtpConfigured || integrations.whatsappOtpConfigured;

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = setTimeout(() => setResendTimer((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendTimer]);

  const handleSendOtp = async (purpose: 'register' | 'reset_password') => {
    setError('');
    setOtpSentMsg('');
    setSendingOtp(true);
    try {
      const res = await apiFetch<{ sent: boolean; maskedMobile?: string; resendCooldownSec?: number }>(
        '/api/auth/otp/send',
        {
          method: 'POST',
          body: JSON.stringify({ mobile, purpose, channel: otpChannel }),
        }
      );
      if (res.sent) {
        setOtpSentMsg(`OTP sent via ${otpChannel.toUpperCase()} to ${res.maskedMobile}. Valid for 5 minutes.`);
        setResendTimer(res.resendCooldownSec || 60);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (tab === 'login') {
        const res = await apiFetch<{ customer: CustomerSession }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ mobile, password }),
        });
        setCustomerCsrf(res.customer.csrfToken);
        onSuccess(res.customer);
      } else if (tab === 'register') {
        const res = await apiFetch<{ customer: CustomerSession }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ fullName, mobile, password, otpCode }),
        });
        setCustomerCsrf(res.customer.csrfToken);
        onSuccess(res.customer);
      } else {
        await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ mobile, otpCode, newPassword: password }),
        });
        setTab('login');
        setOtpSentMsg('Password reset complete. Sign in with your new password.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Klassy Print Account"
    >
      <div className="w-full max-w-md bg-[#0D0E12] rounded-3xl shadow-2xl overflow-hidden border border-white/10">
        {/* Top Obsidian Studio Welcome Header matching Reference Screen #2 */}
        <div className="px-6 pt-6 pb-8 text-white relative">
          <div className="flex items-center justify-between">
            <KlassyLogo variant="light" size="sm" />
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 text-white hover:bg-red-600 transition-colors"
              aria-label="Close sign in dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-5 text-center space-y-1">
            <h2 className="font-display font-bold text-2xl tracking-tight">
              Welcome to Klassy <span className="text-red-500">Print</span>
            </h2>
            <p className="text-xs text-slate-300">
              Your Personalized Gift &amp; Photo Printing Studio
            </p>
          </div>
        </div>

        {/* Crisp Curved White Sheet overlapping Obsidian Header */}
        <div className="bg-white rounded-t-3xl p-6 space-y-5">
          {/* Screen #2 Action Mode Selector: Create Account (Crimson) & Sign In (Obsidian Outline) */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError('');
              }}
              className={`py-2.5 rounded-full text-xs font-bold transition-all ${
                tab === 'register'
                  ? 'bg-red-600 text-white shadow-sm'
                  : 'bg-[#F5F6F8] text-slate-700 hover:bg-slate-200'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError('');
              }}
              className={`py-2.5 rounded-full text-xs font-bold transition-all ${
                tab === 'login'
                  ? 'bg-[#0D0E12] text-white shadow-sm'
                  : 'border border-slate-300 text-slate-800 hover:border-slate-950'
              }`}
            >
              Sign In
            </button>
          </div>

          {/* Honest OTP Provider Status Banner */}
          {tab !== 'login' && !anyOtpConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">SMS / WhatsApp OTP provider not connected</p>
                <p className="text-amber-800 mt-0.5">
                  Configure Twilio SMS or WhatsApp Cloud API secrets on the server to require live OTP codes.
                  {tab === 'register'
                    ? ' You can still create your password-protected account now.'
                    : ' Password reset via OTP requires an active SMS/WhatsApp provider.'}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {otpSentMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{otpSentMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {tab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F5F6F8] text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number</label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F5F6F8] text-sm font-mono-tabular focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
                />
              </div>
            </div>

            {tab !== 'login' && anyOtpConfigured && (
              <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">OTP Verification Channel</span>
                  <div className="flex items-center gap-1.5">
                    {integrations.smsOtpConfigured && (
                      <button
                        type="button"
                        onClick={() => setOtpChannel('sms')}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold ${
                          otpChannel === 'sms' ? 'bg-[#0D0E12] text-white' : 'bg-white text-slate-600 border'
                        }`}
                      >
                        SMS
                      </button>
                    )}
                    {integrations.whatsappOtpConfigured && (
                      <button
                        type="button"
                        onClick={() => setOtpChannel('whatsapp')}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 ${
                          otpChannel === 'whatsapp' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 border'
                        }`}
                      >
                        <MessageSquare className="w-3 h-3" /> WhatsApp
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="6-digit OTP"
                    maxLength={6}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-tabular bg-white"
                  />
                  <button
                    type="button"
                    disabled={sendingOtp || resendTimer > 0 || !mobile}
                    onClick={() => handleSendOtp(tab === 'forgot' ? 'reset_password' : 'register')}
                    className="px-3 py-2 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 disabled:bg-slate-300 transition-colors whitespace-nowrap"
                  >
                    {resendTimer > 0 ? `Resend ${resendTimer}s` : sendingOtp ? 'Sending...' : 'Send OTP'}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tab === 'forgot' ? 'New Password' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F5F6F8] text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-60 transition-colors shadow-sm"
            >
              {loading
                ? 'Please wait...'
                : tab === 'login'
                ? 'Sign In'
                : tab === 'register'
                ? 'Create Account'
                : 'Reset Password'}
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            {tab === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setTab('forgot');
                  setError('');
                }}
                className="text-red-600 font-semibold hover:underline"
              >
                Forgot password?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError('');
                }}
                className="text-red-600 font-semibold hover:underline"
              >
                Back to Sign In
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
              Mobile privacy protected
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
