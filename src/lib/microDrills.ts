import type { CareerRank, GuardCommendation } from "../types/domain";

export interface MicroDrillQuestion {
  question: string;
  options: [string, string, string];
  correctIndex: 0 | 1 | 2;
}

export interface MicroDrill {
  id: string;
  title: string;
  durationMinutes: number;
  category: string;
  summary: [string, string, string];
  questions: [MicroDrillQuestion, MicroDrillQuestion];
}

export interface CareerRankStep {
  rank: CareerRank;
  label: string;
  shortLabel: string;
  minDrills: number;
  minCommendations: number;
  description: string;
}

export interface EarnedBadge {
  id: string;
  label: string;
  icon: string;
  source: "DRILLS" | "COMMENDATIONS";
  description: string;
}

export const CAREER_LADDER: CareerRankStep[] = [
  {
    rank: "PROBATIONARY",
    label: "Probationary Guard",
    shortLabel: "Probationary",
    minDrills: 0,
    minCommendations: 0,
    description: "Initial post induction and supervised gate duties.",
  },
  {
    rank: "CERTIFIED_GUARD",
    label: "Certified Guard",
    shortLabel: "Certified",
    minDrills: 2,
    minCommendations: 0,
    description: "Completed core gate, vigilance, and conduct drills.",
  },
  {
    rank: "SENIOR_ARMED",
    label: "Senior Armed Guard",
    shortLabel: "Senior Armed",
    minDrills: 4,
    minCommendations: 1,
    description: "Proven discipline, safety drills, and positive client commendation.",
  },
  {
    rank: "PATROL_SUPERVISOR",
    label: "Patrol Supervisor",
    shortLabel: "Supervisor",
    minDrills: 6,
    minCommendations: 2,
    description: "Full drill mastery and strong client trust ready to lead posts.",
  },
];

export const MICRO_DRILLS: MicroDrill[] = [
  {
    id: "drill-gate-access",
    title: "Gate Access Control & Visitor Screening",
    durationMinutes: 5,
    category: "Access Control",
    summary: [
      "Verify every visitor's national ID or work pass and confirm their host by phone or intercom before opening the gate.",
      "Log full name, phone number, time in, plate number, and host name in the visitor book before issuing a pass.",
      "Inspect large bags and vehicle boots politely at the gate; never allow tailgating behind resident or staff cars.",
    ],
    questions: [
      {
        question: "A delivery rider says the host already expects them, but the host is not answering the phone. What should you do?",
        options: [
          "Keep the rider at the gate until the host or site manager confirms entry.",
          "Wave them in because they are wearing a courier uniform.",
          "Ask another visitor to vouch for the delivery rider.",
        ],
        correctIndex: 0,
      },
      {
        question: "Which details must be recorded before issuing a visitor pass?",
        options: [
          "Only the visitor's first name.",
          "Full name, ID/phone, time in, vehicle plate (if any), and host name.",
          "No log is needed if the visit is under 10 minutes.",
        ],
        correctIndex: 1,
      },
    ],
  },
  {
    id: "drill-night-vigilance",
    title: "Night Perimeter Vigilance",
    durationMinutes: 5,
    category: "Patrol Discipline",
    summary: [
      "Walk the perimeter at irregular intervals, checking fence lines, padlocks, parking corners, and blind spots with a torch.",
      "Stay alert during peak risk hours (02:00–05:00), answer awake checks on time, and avoid sitting in dark corners.",
      "Note broken bulbs, damaged wire, or open windows immediately in the Occurrence Book and report to the Duty Officer.",
    ],
    questions: [
      {
        question: "Why should night perimeter patrols follow slightly varied timing?",
        options: [
          "So intruders cannot predict when a corner of the fence is unwatched.",
          "To reduce the total number of scans recorded on the app.",
          "To avoid signing the Occurrence Book every hour.",
        ],
        correctIndex: 0,
      },
      {
        question: "You discover a faulty security light and a loose padlock at 02:30. What is the right action?",
        options: [
          "Wait until the morning handover to mention it.",
          "Leave the post unguarded to go buy a replacement bulb.",
          "Log it in the OB immediately, secure the gate, and notify the Duty Officer.",
        ],
        correctIndex: 2,
      },
    ],
  },
  {
    id: "drill-de-escalation",
    title: "De-Escalation & Refusing Bribes",
    durationMinutes: 5,
    category: "Ethics & Conduct",
    summary: [
      "Keep your voice calm, hands visible, and posture respectful when dealing with angry drivers or uncooperative visitors.",
      "State the site rule clearly without arguing, and call your supervisor or Duty Officer if tension rises.",
      "Firmly refuse cash, airtime, or favours offered to bypass screening or leave a gate unlogged, and report the attempt.",
    ],
    questions: [
      {
        question: "A visitor offers you UGX 20,000 to skip the boot check and ID log. What must you do?",
        options: [
          "Accept the money but watch them on the way out.",
          "Refuse politely, follow the full screening rule, and log/report the attempt.",
          "Skip the ID log only if they look like a regular client.",
        ],
        correctIndex: 1,
      },
      {
        question: "What is the best first response when a driver shouts at you at the barrier?",
        options: [
          "Shout back louder so they respect your uniform.",
          "Lock the barrier and walk away without speaking.",
          "Stay calm, speak respectfully, explain the site rule, and call a supervisor if needed.",
        ],
        correctIndex: 2,
      },
    ],
  },
  {
    id: "drill-fire-generator",
    title: "Fire Extinguisher & Generator Safety",
    durationMinutes: 5,
    category: "Safety & Hazards",
    summary: [
      "Use PASS for small fires: Pull the pin, Aim at the base of the fire, Squeeze the handle, Sweep side to side.",
      "Never use water on electrical panels or fuel/generator fires — use CO2 or dry powder extinguishers only.",
      "Keep generator rooms clear of jerrycans and rags, and check for fuel leaks, smoke, or abnormal overheating smells.",
    ],
    questions: [
      {
        question: "Which extinguisher should be used on a burning electrical distribution board?",
        options: [
          "A bucket of water from the tap.",
          "CO2 or dry powder extinguisher after cutting power if safe.",
          "Wet blankets soaked in soapy water.",
        ],
        correctIndex: 1,
      },
      {
        question: "Where should you aim the extinguisher nozzle when applying PASS?",
        options: [
          "At the base of the fire.",
          "At the top of the smoke plume.",
          "Straight up into the ceiling.",
        ],
        correctIndex: 0,
      },
    ],
  },
  {
    id: "drill-sos-police",
    title: "Emergency SOS & Police Handover",
    durationMinutes: 5,
    category: "Emergency Response",
    summary: [
      "Hold the SOS panic button for 3 seconds for life-safety threats so your Duty Officer receives your live GPS alert.",
      "Prioritise keeping clients, staff, and yourself safe; lock down access points and do not chase armed suspects off-site.",
      "Preserve the scene undisturbed and give arriving Uganda Police officers a clear timeline: time, suspect count, direction, and items affected.",
    ],
    questions: [
      {
        question: "How should you preserve an incident scene before Uganda Police arrive?",
        options: [
          "Clean up broken glass and move items to keep the gate neat.",
          "Allow curious bystanders to walk through and take photos.",
          "Restrict entry, do not touch evidence, and record exact times and witness names.",
        ],
        correctIndex: 2,
      },
      {
        question: "When should you trigger the app's SOS panic button?",
        options: [
          "Only when requesting next week's shift swap.",
          "During an active security threat, break-in, medical emergency, or life-safety danger.",
          "To test if the Duty Officer is awake every hour.",
        ],
        correctIndex: 1,
      },
    ],
  },
  {
    id: "drill-customer-care",
    title: "Customer Care at Corporate & Estate Gates",
    durationMinutes: 5,
    category: "Hospitality",
    summary: [
      "Greet residents, staff, and guests warmly by time of day while maintaining a crisp uniform, visible ID badge, and confident posture.",
      "Give clear directions to reception, parking bays, and drop-off points without abandoning gate control.",
      "Thank departing visitors and protect client privacy — never gossip about residents, staff schedules, or deliveries.",
    ],
    questions: [
      {
        question: "What makes a strong first impression at a corporate or residential estate gate?",
        options: [
          "Neat uniform, polite greeting, clear instructions, and attentive screening.",
          "Sitting silently behind the booth window until tapped on the glass.",
          "Checking your personal phone while visitors open the gate themselves.",
        ],
        correctIndex: 0,
      },
      {
        question: "A stranger asks what time the estate manager usually arrives home. What should you say?",
        options: [
          "Share their usual arrival time to seem helpful.",
          "Politely decline to share resident schedules and offer to take a message or call the host.",
          "Show them the visitor book from the previous week.",
        ],
        correctIndex: 1,
      },
    ],
  },
];

export function getCareerRankStep(rank?: CareerRank): CareerRankStep {
  return CAREER_LADDER.find((s) => s.rank === (rank ?? "PROBATIONARY")) ?? CAREER_LADDER[0];
}

export function getNextCareerRankStep(rank?: CareerRank): CareerRankStep | null {
  const idx = CAREER_LADDER.findIndex((s) => s.rank === (rank ?? "PROBATIONARY"));
  if (idx < 0 || idx >= CAREER_LADDER.length - 1) return null;
  return CAREER_LADDER[idx + 1];
}

/**
 * Computes the highest career rank a guard qualifies for based on real
 * completed micro-drills and synced client commendations.
 */
export function computeCareerRank(
  completedDrillsCount: number,
  commendationsCount: number,
  currentRank?: CareerRank
): CareerRank {
  let qualified: CareerRank = currentRank ?? "PROBATIONARY";
  const currentIdx = CAREER_LADDER.findIndex((s) => s.rank === qualified);
  let bestIdx = Math.max(0, currentIdx);

  for (let i = 0; i < CAREER_LADDER.length; i++) {
    const step = CAREER_LADDER[i];
    if (
      completedDrillsCount >= step.minDrills &&
      commendationsCount >= step.minCommendations &&
      i > bestIdx
    ) {
      bestIdx = i;
      qualified = step.rank;
    }
  }
  return qualified;
}

/**
 * Derives earned badges solely from real completed drills and real synced
 * client commendations.
 */
export function computeEarnedBadges(
  completedDrillsCount: number,
  commendations: GuardCommendation[]
): EarnedBadge[] {
  const badges: EarnedBadge[] = [];

  if (completedDrillsCount >= 1) {
    badges.push({
      id: "first-drill",
      label: "Drill Starter",
      icon: "🎯",
      source: "DRILLS",
      description: "Completed your first 5-minute security micro-drill.",
    });
  }
  if (completedDrillsCount >= 3) {
    badges.push({
      id: "sharp-sentinel",
      label: "Sharp Sentinel",
      icon: "🛡️",
      source: "DRILLS",
      description: "Completed 3 or more practical security micro-drills.",
    });
  }
  if (completedDrillsCount >= MICRO_DRILLS.length) {
    badges.push({
      id: "drill-master",
      label: "Drill Master",
      icon: "🏅",
      source: "DRILLS",
      description: `Completed all ${MICRO_DRILLS.length} core QuarterGuard micro-drills.`,
    });
  }

  const fiveStarCount = commendations.filter((c) => c.rating >= 5).length;
  if (commendations.length >= 1) {
    badges.push({
      id: "client-praised",
      label: "Client Praised",
      icon: "⭐",
      source: "COMMENDATIONS",
      description: `Earned ${commendations.length} synced client commendation${commendations.length === 1 ? "" : "s"}.`,
    });
  }
  if (fiveStarCount >= 2) {
    badges.push({
      id: "five-star-pro",
      label: "5-Star Professional",
      icon: "🌟",
      source: "COMMENDATIONS",
      description: `Received ${fiveStarCount} five-star ratings from clients.`,
    });
  }

  return badges;
}

export function evaluateMicroDrillAttempt(
  drill: MicroDrill,
  answers: number[]
): { passed: boolean; score: number; total: number } {
  const total = drill.questions.length;
  let score = 0;
  for (let i = 0; i < total; i++) {
    if (answers[i] === drill.questions[i].correctIndex) {
      score += 1;
    }
  }
  return {
    passed: score === total,
    score,
    total,
  };
}

const COMPLETED_DRILLS_STORAGE_PREFIX = "quarterguard.completedDrills.";

export function loadCompletedDrillIds(guardId: string): string[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(`${COMPLETED_DRILLS_STORAGE_PREFIX}${guardId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveCompletedDrillIds(guardId: string, drillIds: string[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const unique = Array.from(new Set(drillIds));
    window.localStorage.setItem(`${COMPLETED_DRILLS_STORAGE_PREFIX}${guardId}`, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}
