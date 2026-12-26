import { useEffect, useMemo, useRef, useState } from "react";
import type { Guard } from "../../types/domain";
import { listGuards } from "../../storage/repositories/guards";
import { listRosterAssignments } from "../../storage/repositories/roster";
import { verifyGuardPin } from "../../lib/auth";

export interface GuardLookupInputProps {
  /** Optional site to scope the lookup to (used for tonight's roster quick-select pill). */
  siteId?: string | null;
  /** If true, require a valid 4-digit PIN verified against pinSalt/pinHash before confirming. */
  requirePin?: boolean;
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
  const [selectedId, setSelectedId] = useState<string | null>(valueProp ?? null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const lastGuardKey = "askaripulse:lastGuardKey";

  useEffect(() => {
    setSelectedId(valueProp ?? null);
  }, [valueProp]);

  useEffect(() => {
    listGuards().then((g) => setGuards(g.filter((x) => x.active)));
  }, []);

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
        const today = new Date().toISOString().slice(0, 10);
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
    if (requirePin) {
      const ok = await verifyGuardPin(g, pin);
      if (!ok) {
        setPinError("Invalid 4-digit PIN for this guard.");
        return;
      }
    }
    setPinError("");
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
      <label className="block text-xs font-semibold text-slate-700">{label}</label>
      <div className="relative">
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={query}
          onChange={handleInputChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder={placeholder}
          autoCapitalize="words"
          spellCheck={false}
          autoComplete="off"
          className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed"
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
          <form onSubmit={handleConfirmPin} className="space-y-2">
            <input
              type="password"
              maxLength={4}
              value={pin}
              onChange={handlePinChange}
              placeholder="••••"
              disabled={disabled}
              className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-center text-sm font-mono text-navy-900 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
            {pinError && <p className="text-xs text-red-600 font-medium">{pinError}</p>}
            <button
              type="submit"
              disabled={pin.length !== 4}
              className="w-full py-1.5 rounded-xl bg-navy-950 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
            >
              Unlock {selectedGuard.name}
            </button>
          </form>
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
