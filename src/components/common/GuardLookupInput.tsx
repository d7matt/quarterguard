import { useEffect, useMemo, useRef, useState } from "react";
import type { Guard } from "../../types/domain";
import { listGuards } from "../../storage/repositories/guards";
import { getDatabase } from "../../storage/db";
import { listRosterAssignments } from "../../storage/repositories/roster";
import { formatKampalaDate } from "../../lib/time";
import { verifyGuardPin } from "../../lib/auth";
import {
  PIN_MAX_WRONG_ATTEMPTS,
  PIN_LOCKOUT_MS,
  formatLockoutDuration,
  getPinLockoutUntil,
  getPinWrongCount,
  setPinLockoutUntil as persistPinLockoutUntil,
  setPinWrongCount,
  recordFailedPinAttempt,
  clearPinAttempts,
} from "../../lib/pin";

export { PIN_MAX_WRONG_ATTEMPTS, PIN_LOCKOUT_MS };

export interface GuardLookupInputProps {
  /** Optional site to scope the lookup to (used for tonight's roster quick-select pill). */
  siteId?: string | null;
  /** If true, require a valid 4-digit PIN verified against pinSalt/pinHash before confirming. */
  requirePin?: boolean;
  /** When true (PIN already verified by parent), collapse the PIN form into a green "PIN Verified" badge. */
  verified?: boolean;
  /** Fired when a guard is selected (and PIN verified when requirePin is true). */
  onAuthenticate?: (guardId: string, guard: Guard) => void;
  /** Currently selected guard id (controlled). */
  value?: string | null;
  onChange?: (guardId: string | null, guard: Guard | null) => void;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
}

/** A mobile-friendly guard type-ahead input. Never renders a <select> of 1,000+ options.
 * Searches guards by Full Name or Force Number (case-insensitive substring match),
 * renders at most 8 matches. Shows tonight's rostered guard as a 1-tap quick pill when a site is active. */
export function GuardLookupInput({
  siteId,
  requirePin = false,
  verified = false,
  value: valueProp,
  onAuthenticate,
  onChange,
  placeholder = "Search guard by name or force number",
  label = "Guard",
  disabled = false,
  className = "",
}: GuardLookupInputProps) {
  const [guards, setGuards] = useState<Guard[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinLockedUntil, setPinLockedUntil] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(valueProp ?? null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const lastGuardKey = "askaripulse:lastGuardKey";

  useEffect(() => {
    setSelectedId(valueProp ?? null);
  }, [valueProp]);

  useEffect(() => {
    const load = () => {
      listGuards().then((g) => setGuards(g.filter((x) => x.active)));
    };
    load();
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("zamu:sync-complete", load);
      return () => window.removeEventListener("zamu:sync-complete", load);
    }
  }, []);

  // Initialize lockout state from persisted storage & Dexie guards without resetting failed attempts.
  useEffect(() => {
    if (!selectedId) {
      setPinLockedUntil(null);
      return;
    }
    let cancelled = false;
    const localUntil = getPinLockoutUntil(selectedId);
    const localAttempts = getPinWrongCount(selectedId);
    const g = guards.find((x) => x.id === selectedId);
    const dexieUntil = typeof g?.pinLockedUntil === "number" ? g.pinLockedUntil : 0;
    const dexieAttempts = typeof g?.pinFailedAttempts === "number" ? g.pinFailedAttempts : 0;

    if (dexieAttempts > localAttempts) {
      setPinWrongCount(selectedId, dexieAttempts);
    }
    const effectiveUntil = Math.max(localUntil, dexieUntil);
    if (effectiveUntil > localUntil && effectiveUntil > Date.now()) {
      persistPinLockoutUntil(selectedId, effectiveUntil);
    }

    if (!cancelled) {
      setPinLockedUntil(effectiveUntil > Date.now() ? effectiveUntil : null);
    }
    return () => {
      cancelled = true;
    };
  }, [selectedId, guards]);

  // Auto-clear lockout UI state when the lockout expires.
  useEffect(() => {
    if (!pinLockedUntil) return;
    const remaining = pinLockedUntil - Date.now();
    if (remaining <= 0) {
      setPinLockedUntil(null);
      return;
    }
    const timer = setTimeout(() => setPinLockedUntil(null), remaining);
    return () => clearTimeout(timer);
  }, [pinLockedUntil]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return guards
      .filter(
        (g) =>
          g.name.toLowerCase().includes(q) || g.badgeForceId.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [query, guards]);

  const [tonightGuard, setTonightGuard] = useState<Guard | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!siteId) {
        setTonightGuard(null);
        return;
      }
      try {
        const rosters = await listRosterAssignments();
        const today = formatKampalaDate();
        const roster = rosters.find(
          (r) => r.siteId === siteId && r.shiftDate === today && r.status !== "ABSENT"
        );
        if (roster && !cancelled) {
          const g = guards.find((x) => x.id === roster.assignedGuardId);
          setTonightGuard(g ?? null);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [siteId, guards]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setOpen(true);
    setPinError("");
    if (!selectedId) {
      setSelectedId(null);
      onChange?.(null, null);
    }
  };

  const handleSelect = (g: Guard | null) => {
    setQuery(g ? `${g.name} (${g.badgeForceId})` : "");
    setOpen(false);
    if (g) {
      setSelectedId(g.id);
      try {
        localStorage.setItem(lastGuardKey, g.id);
      } catch {}
      onChange?.(g.id, g);
    } else {
      setSelectedId(null);
      onChange?.(null, null);
    }
  };

  const handlePinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value.replace(/\D/g, "").slice(0, 4);
    setPin(v);
    setPinError("");
  };

  const handleConfirmPin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedId) {
      setPinError("Please select a guard first.");
      return;
    }
    const g = guards.find((x) => x.id === selectedId);
    if (!g) {
      setPinError("Guard not found.");
      return;
    }

    // Brute-force rate limiting: if locked out, reject until the lockout expires.
    const lockoutUntil = getPinLockoutUntil(selectedId);
    if (lockoutUntil > Date.now()) {
      const remainingSec = Math.ceil((lockoutUntil - Date.now()) / 1000);
      setPinError(`Too many wrong attempts. Try again in ${remainingSec}s.`);
      return;
    }

    if (requirePin) {
      const ok = await verifyGuardPin(g, pin);
      if (!ok) {
        const { wrongCount, lockedUntil, lockoutMs } = recordFailedPinAttempt(selectedId);
        // Persist failed attempts & lockout directly on Dexie guards row so switching guards or reloading never resets it.
        try {
          const db = await getDatabase();
          await db.guards.update(selectedId, {
            pinFailedAttempts: wrongCount,
            pinLockedUntil: lockedUntil ?? g.pinLockedUntil ?? null,
          });
        } catch {}
        if (lockedUntil) {
          setPinLockedUntil(lockedUntil);
          const durLabel = lockoutMs ? formatLockoutDuration(lockoutMs) : "5m";
          setPinError(`Too many wrong attempts (${wrongCount}). Locked out for ${durLabel}.`);
        } else {
          setPinError(`Invalid 4-digit PIN for this guard. (${wrongCount}/${PIN_MAX_WRONG_ATTEMPTS} wrong attempts)`);
        }
        return;
      }
      // Correct PIN ONLY: clear any prior wrong-attempt state for this guard in storage & Dexie.
      clearPinAttempts(selectedId);
      try {
        const db = await getDatabase();
        await db.guards.update(selectedId, {
          pinFailedAttempts: 0,
          pinLockedUntil: null,
        });
      } catch {}
    }
    setPinError("");
    setPinLockedUntil(null);
    onAuthenticate?.(selectedId, g);
    onChange?.(selectedId, g);
  };

  const selectedGuard = guards.find((g) => g.id === selectedId);

  const focusOutRef = useRef<NodeJS.Timeout | null>(null);
  const handleBlur = () => {
    focusOutRef.current = setTimeout(() => setOpen(false), 150);
  };
  const handleFocus = () => {
    if (focusOutRef.current) clearTimeout(focusOutRef.current);
    setOpen(true);
  };

  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor="guard-lookup-input" className="block text-slate-900 font-bold text-sm mb-1">{label}</label>
        <div className="relative">
          <input
            id="guard-lookup-input"
            ref={inputRef}
            type="search"
            role="combobox"
            aria-label={label}
            aria-expanded={open}
            aria-autocomplete="list"
            value={query}
            onChange={handleInputChange}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={disabled}
            placeholder={placeholder === "Search guard by name or force number" ? "Name or force #" : placeholder}
            autoCapitalize="words"
            spellCheck={false}
            autoComplete="off"
            className="w-full bg-white text-slate-900 border-2 border-slate-400 placeholder:text-slate-500 min-h-[48px] rounded-2xl px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed"
          />
        {selectedGuard && !disabled && !requirePin ? (
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="absolute right-2 top-2 h-6 w-6 rounded-full bg-slate-100 text-slate-600 text-xs flex items-center justify-center hover:bg-slate-200"
            title="Clear selection"
          >
            ✕
          </button>
        ) : null}
      </div>

      {/* 1-tap quick-select pill: tonight's rostered guard for this site */}
      {siteId && tonightGuard && !disabled && selectedId !== tonightGuard.id && (
        <button
          type="button"
          onClick={() => handleSelect(tonightGuard)}
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition"
        >
          <span>🌙</span>
          <span>Tonight: {tonightGuard.name} ({tonightGuard.badgeForceId})</span>
        </button>
      )}

      {/* Dropdown of at most 8 matches */}
      {open && matches.length > 0 && !disabled && query.trim().length > 0 ? (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          {matches.map((g) => {
            const isSelected = g.id === selectedId;
            return (
              <li
                key={g.id}
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelect(g)}
                className={`px-3 py-2 text-sm cursor-pointer ${isSelected ? "bg-emerald-50" : "hover:bg-slate-50"}`}
              >
                <div className="font-semibold text-navy-950">{g.name}</div>
                <div className="text-[10px] text-slate-500">Force #{g.badgeForceId}</div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* PIN verification (GuardPortal + PatrolCheckIn + ArmouryLedger) */}
      {requirePin && selectedGuard && !disabled ? (
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-xs text-slate-700">Verify PIN for {selectedGuard.name}</span>
          </div>
          {pinLockedUntil && pinLockedUntil > Date.now() ? (
            <p className="text-xs text-red-600 font-medium">
              Locked out — try again in {Math.ceil((pinLockedUntil - Date.now()) / 1000)}s
            </p>
          ) : null}
          {/* When the parent already verified the PIN, collapse the form into a clean green badge. */}
          {verified ? (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
              <span>✓</span> PIN Verified
            </div>
          ) : (
            <form onSubmit={handleConfirmPin} className="space-y-2">
              <input
                type="password"
                maxLength={4}
                aria-label={`4-digit PIN for ${selectedGuard.name}`}
                value={pin}
                onChange={handlePinChange}
                placeholder="••••"
                disabled={disabled}
                className="w-full min-h-[48px] rounded-xl border border-slate-300 px-3 py-3 text-center text-sm font-mono text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {pinError && <p className="text-sm text-red-700 font-medium">{pinError}</p>}
              <button
                type="submit"
                disabled={pin.length !== 4}
                className="w-full min-h-[48px] py-3 rounded-xl bg-navy-950 text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
              >
                Unlock {selectedGuard.name}
              </button>
            </form>
          )}
        </div>
      ) : null}

      {/* Confirmed selection chip */}
      {selectedGuard && !requirePin ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
          <span>🛡️</span>
          <span>{selectedGuard.name}</span>
          <span className="text-[10px] text-slate-600">Force #{selectedGuard.badgeForceId}</span>
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className="ml-1 h-5 w-5 rounded-full bg-slate-100 text-slate-600 text-[10px] flex items-center justify-center hover:bg-slate-200"
            title="Clear"
          >
            ✕
          </button>
        </div>
      ) : null}
    </div>
  );
}
