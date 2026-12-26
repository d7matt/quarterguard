import { useState } from "react";
import { signIn, signOut, getAuthContext } from "../../lib/auth";
import { isCloudConfigured } from "../../lib/supabase";

export function CloudLoginModal({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ctx = getAuthContext();

  async function handleSignIn() {
    setLoading(true);
    setError(null);
    try {
      await signIn(email, password);
      onClose();
    } catch (e) {
      setError((e as Error)?.message ?? "Sign in failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    await signOut();
    onClose();
  }

  if (!isCloudConfigured()) {
    return (
      <div className="p-4">
        <p className="text-slate-600">Cloud not configured. Running in Offline Local Mode.</p>
        <button onClick={onClose} className="mt-2 px-3 py-1 bg-slate-200 rounded">Close</button>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-3">
      {ctx ? (
        <>
          <p className="text-sm">Signed in as {ctx.email}</p>
          <button onClick={handleSignOut} className="px-3 py-1 bg-red-500 text-white rounded">Sign out</button>
        </>
      ) : (
        <>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="border p-2 w-full rounded" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="border p-2 w-full rounded" />
          {error && <p className="text-red-600 text-sm">{error}</p>}
          <button disabled={loading} onClick={handleSignIn} className="px-3 py-1 bg-blue-600 text-white rounded">{loading ? "Signing in..." : "Sign in"}</button>
        </>
      )}
      <button onClick={onClose} className="px-3 py-1 bg-slate-200 rounded">Close</button>
    </div>
  );
}
