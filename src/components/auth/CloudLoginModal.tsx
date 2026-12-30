import { useState } from "react";
import { signIn, signOutUser, getAuthContext, requestPasswordReset } from "../../lib/auth";
import { isCloudConfigured } from "../../lib/supabase";

export function CloudLoginModal({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const ctx = getAuthContext();

  async function handleSignIn(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await signIn(email.trim(), password);
      onClose();
    } catch (err) {
      setError((err as Error)?.message ?? "Sign in failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    setResetting(true);
    setError(null);
    setNotice(null);
    const res = await requestPasswordReset(email);
    setResetting(false);
    if (res.ok) {
      setNotice(res.message);
    } else {
      setError(res.message);
    }
  }

  async function handleSignOut() {
    await signOutUser();
    onClose();
  }

  if (!isCloudConfigured()) {
    return (
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-navy-950">Staff Sign In</h2>
          <p className="text-sm text-slate-600">
            Cloud is not configured on this device. Running in Offline Local Mode.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold text-navy-950 hover:bg-slate-200"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-xl font-bold text-navy-950">Staff Sign In</h2>
        <p className="text-sm text-slate-600">Sign in with your QuarterGuard Zamu account.</p>
      </div>

      {ctx ? (
        <div className="space-y-3">
          <p className="text-sm text-navy-950">
            Signed in as <span className="font-semibold">{ctx.email}</span>
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[48px] rounded-2xl bg-red-600 px-4 py-3 text-sm font-semibold text-white hover:bg-red-700"
          >
            Sign Out
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSignIn(e)} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="cloud-login-email" className="block text-sm font-semibold text-slate-700">
              Email address
            </label>
            <input
              id="cloud-login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.ug"
              className="w-full min-h-[48px] rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cloud-login-password" className="block text-sm font-semibold text-slate-700">
              Password
            </label>
            <div className="flex items-center gap-2">
              <input
                id="cloud-login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="min-w-0 flex-1 min-h-[48px] rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="shrink-0 min-h-[48px] min-w-[64px] rounded-2xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-navy-950 hover:bg-slate-100"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={resetting}
              onClick={() => void handleForgotPassword()}
              className="min-h-[48px] px-2 text-sm font-semibold text-emerald-700 hover:underline disabled:opacity-60"
            >
              {resetting ? "Sending reset link…" : "Forgot password?"}
            </button>
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-2xl bg-navy-950 px-4 py-3 text-sm font-semibold text-white hover:bg-navy-900 disabled:opacity-60"
          >
            {loading ? "Signing in…" : "Sign In"}
          </button>
        </form>
      )}

      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-[48px] rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold text-navy-950 hover:bg-slate-200"
      >
        Close
      </button>
    </div>
  );
}
