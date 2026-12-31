/**
 * AskariPulse domain types (SPEC.md section 5).
 */

export const DATA_SCHEMA_VERSION = 1;

export type GuardRole = "DIRECTOR" | "REGIONAL_MANAGER" | "MANAGER" | "SUPERVISOR" | "DUTY_OFFICER" | "ARMOURY" | "OPS_MANAGER" | "GUARD" | "CLIENT";

export type GuardSpecialization = 'UNARMED' | 'ARMED' | 'K9_HANDLER' | 'VIP_CPO' | 'ESCORT_CIT' | 'EVENT_STEWARD';

export type CareerRank = 'PROBATIONARY' | 'CERTIFIED_GUARD' | 'SENIOR_ARMED' | 'PATROL_SUPERVISOR';

export interface Region {
  id: string;
  companyId: string;
  name: string;
  regionalManagerName?: string;
  regionalManagerPhone?: string;
  updatedAt?: string;
}

export interface Zone {
  id: string;
  companyId: string;
  regionId: string;
  name: string;
  managerName?: string;
  managerPhone?: string;
  updatedAt?: string;
}

/** V4.6.1 3-number Command Center contact configuration on company settings. */
export interface CompanyCommandCenterSettings {
  dutyOfficerPhone?: string; // Command Center #1 (Primary Default)
  commandCenterPhone2?: string; // Command Center #2 (Backup)
  commandCenterPhone3?: string; // Command Center #3 (Backup)
}

export type CheckInStatus = "ALL_CLEAR" | "INCIDENT" | "RELIEF_LATE" | "EMERGENCY_SOS";

export type LocationMethod = "GPS" | "MANUAL";

export type CheckInSource = "QR" | "MANUAL_SITE" | "MANUAL_CODE" | "FALLBACK_PHONE";

export type PatrolEventSource = CheckInSource;

export type VerificationStatus = "VERIFIED" | "UNVERIFIED";

export type FraudFlag =
  | "GPS_MISSING"
  | "MANUAL_LOCATION"
  | "MOCK_LOCATION"
  | "POOR_GPS_ACCURACY"
  | "OUTSIDE_GEOFENCE"
  | "GEOFENCE_AMBIGUOUS"
  | "CLOCK_SKEW_DETECTED"
  | "OUT_OF_SEQUENCE_TIME"
  | "IMPOSSIBLE_TRAVEL"
  | "DUPLICATE_SCAN"
  | "CLOCK_UNCHECKED"
  | "DEVICE_REBOOTED"
  | "OUTSIDE_SHIFT"
  | "GUARD_NOT_CONFIRMED"
  | "GPS_MISMATCH"
  | "GPS_UNAVAILABLE"
  | "TIME_SKEW"
  | "DUPLICATE"
  | "UNKNOWN_SITE"
  | "UNKNOWN_GUARD"
  | "GUARD_SLEEPING"
  | "GUARD_ABSENT"
  | "IMPROPER_UNIFORM"
  | "AMMO_DISCREPANCY"
  | "WEAPON_SERIAL_MISMATCH"
  | "WEAPON_UNATTENDED"
  | "UNMANNED_POST_ALERT"
  | "INVALID_PIN"
  | "FALLBACK_PHONE_CALL";

export type PatrolEventKind = "SCAN" | "HANDOVER" | "DUTY_LOG" | "VOID" | "SOS";

export interface InspectionData {
  guardStatus?: 'PRESENT_ALERT' | 'SLEEPING_ON_POST' | 'ABSENT_POST' | 'IMPROPER_UNIFORM';
  uniformAndNameTagOk?: boolean;
  obSigned?: boolean;
  weaponChecked?: boolean;
  weaponSerialMatched?: boolean;
  countedRounds?: number;
  weaponCondition?: 'SECURE_ON_GUARD' | 'UNATTENDED' | 'DAMAGED';
  incomingGuardId?: string;
  outgoingGuardId?: string;
  photoEvidenceDataUrl?: string;
}

export interface Checkpoint {
  id: string;
  code: string;
  label: string;
  sequenceOrder: number;
}

export interface Site {
  id: string;
  name: string;
  clientName: string;
  clientId: string;
  regionId?: string;
  zoneId?: string;
  areaZone: string;
  checkInIntervalMinutes: number;
  gateCode: string;
  gateQrPayload: string;
  gateCodeHash?: string;  // V5.4.0: SHA-256(${site.id}:${cleanedCode}) for offline QR matching
  address?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
  revision: number;
  lat: number;
  lng: number;
  geofenceRadiusMeters: number;
  shiftStart: string;
  shiftEnd: string;
  expectedIntervalMinutes: number;
  postType?: 'UNARMED' | 'ARMED';
  requiredSpecialization?: GuardSpecialization;
  assignedWeaponSerial?: string;
  assignedRounds?: number;
  dayShiftStart?: string;
  nightShiftStart?: string;
  /** V4.9.2 Per-site evening parade cutoff time (HH:MM local, default "18:15"). */
  paradeCutoffLocal?: string;
  postOrders?: string;
  /** Optional ordered checkpoints for multi-checkpoint patrol routes (V4 Wave 1). */
  checkpoints?: Checkpoint[];
  /** When true, checkpoints must be scanned in sequenceOrder (V4 Wave 1). Defaults to false. */
  enforceOrder?: boolean;
  /** Auto-incremented post-orders version (V4 Wave 1). */
  postOrdersVersion?: number;
  /** V4.3.0 Contract margin / profitability fields (UGX / month). */
  monthlyRateUgx?: number;
  monthlyGuardWageCostUgx?: number;
  monthlyKitOverheadUgx?: number;
}

export interface Guard {
  id: string;
  name: string;
  badgeForceId: string;
  role: GuardRole;
  specialization?: GuardSpecialization;
  canPatrol?: boolean;
  regionId?: string;
  zoneId?: string;
  phone?: string;
  /** V4.9.2 Guard's personal / Mobile Money (MTN/Airtel) phone number. */
  personalPhone?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
  pinSalt: string;
  pinHash: string;
  pinFailedAttempts?: number;
  pinLockedUntil?: number | null;
  standbyAvailable?: boolean;
  nin?: string;
  policeVettingStatus?: 'VERIFIED' | 'PENDING' | 'EXPIRED';
  vettingExpiryDate?: string;
  nssfNumber?: string;
  trainingCompleted?: boolean;
  issuedKit?: string[];
  /** Offboarding / gear clearance (V4 Wave 1). */
  offboardedAt?: string;
  clearanceNotes?: string;
  /** V4.4.0 Career ladder rank & completed micro-drills count (synced via syncAll). */
  careerRank?: CareerRank;
  completedDrillsCount?: number;
  syncedAtUtc?: string | null;
}

export interface ClientContract {
  id: string;
  clientId: string;
  siteId: string;
  dailyPostValueUgx: number;
  active: boolean;
  renewalDate?: string;
}

export interface ClientInvoice {
  id: string;
  clientId: string;
  amountUgx: number;
  dueDate: string;
  status: 'PENDING' | 'PAID' | 'OVERDUE';
}

export interface PublishedClientEvent {
  id: string;
  clientId: string;
  siteId: string;
  timestampUtc: string;
  status: CheckInStatus;
  notes: string;
  category?: string; // For incidents
  inspectionSummary?: string; // Sanitized inspection info
  verificationStatus?: string;
  syncedAtUtc?: string | null;
}

export interface ClientNotification {
  id: string;
  clientId: string;
  title: string;
  message: string;
  createdAtUtc: string;
  status: 'UNREAD' | 'READ';
  acknowledgedAtUtc?: string;
  syncedAtUtc?: string | null;
}

export interface CompanySubscription {
  id: string;
  companyId: string;
  planName: string;
  status: 'ACTIVE' | 'GRACE_PERIOD' | 'RESTRICTED' | 'SUSPENDED' | 'EXPIRED';
  expiryDate: string;
  featuresEnabled: string[]; // e.g., ['CHECK_IN', 'INCIDENTS', 'SOS', 'SYNC']
  unpaidBalanceUgx?: number;
}

export interface DeviceMetadata {
  deviceId: string;
  installedAt: string;
  companyId: string;
  label: string;
  publicKeyB64: string;
  appVersion: string;
}

export interface PatrolEvent {
  schemaVersion: 1;
  eventId: string;
  kind: PatrolEventKind;
  voidsEventId: string | null;
  companyId: string;
  deviceId: string;
  sequenceNumber: number;
  prevEventHash: string;
  eventHash: string;
  siteId: string;
  siteRevision: number;
  scannedById: string;
  guardOnPostId: string | null;
  deviceTimestampUtc: string;
  gpsTimestampUtc: string | null;
  monotonicBootMs: number;
  bootCount: number;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  distanceFromSiteMeters: number | null;
  verificationStatus: VerificationStatus;
  fraudFlags: FraudFlag[];
  status: CheckInStatus;
  notes: string;
  inspection?: InspectionData;
  syncedAtUtc?: string;
}

export interface GpsLocation {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  capturedAt?: string;
}

export interface ManualLocation {
  label: string;
  note?: string;
}

export interface CheckInLog {
  id: string;
  siteId: string;
  guardId: string;
  timestampUtc: string;
  status: CheckInStatus;
  locationMethod: LocationMethod;
  gps?: GpsLocation;
  manualLocation?: ManualLocation;
  notes?: string;
  source: CheckInSource;
  kind?: PatrolEventKind;
  schemaVersion: number;
  createdAt: string;
  inspection?: InspectionData;
  verificationStatus?: VerificationStatus;
  fraudFlags?: FraudFlag[];

  // Hash chain fields
  sequenceNumber?: number;
  prevEventHash?: string;
  eventHash?: string;
  syncedAtUtc?: string | null;
  deviceUploadUtc?: string | null;
  // Durable store-and-forward sync metadata (Wave A).
  retryCount?: number;
  lastSyncError?: string | null;

  /** V5.4.0: gateCodeOrQr - scanned/entered gate code (cleared from localStorage once syncedAtUtc is stamped) */
  gateCodeOrQr?: string;
  /** V5.4.0: guardPin - guard's 4-digit PIN (cleared from localStorage once syncedAtUtc is stamped) */
  guardPin?: string;
}

export interface VisitorLog {
  id: string;
  siteId: string;
  visitorName: string;
  idNumberOrPlate: string;
  visitType: "VISITOR" | "DELIVERY" | "CONTRACTOR";
  hostUnitOrDept: string;
  hostPhoneMasked: string; // Masked resident phone (first 3 + **** + last 3), never raw
  timeInUtc: string;
  timeOutUtc?: string;
  approvedByHost: boolean;
  overstayFlagged?: boolean;
  updatedAt?: string;
  syncedAtUtc?: string | null;
}

/** Masks a resident phone for routine guard views: first 3 digits + **** + last 3 digits. */
export function maskHostPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 6) return digits;
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
}

/** Returns true when a visitor has been on site longer than 4 hours (overstay threshold). */
export function isVisitorOverstayed(visitor: VisitorLog, now: Date = new Date()): boolean {
  if (visitor.timeOutUtc) return false; // already signed out
  const timeIn = new Date(visitor.timeInUtc).getTime();
  if (Number.isNaN(timeIn)) return false;
  return (now.getTime() - timeIn) / (1000 * 60 * 60) > 4;
}

export interface AppMetaRecord {
  key: string;
  value: string;
  updatedAt: string;
}

export interface SiteInput {
  name: string;
  clientName: string;
  clientId: string;
  regionId?: string;
  zoneId?: string;
  areaZone: string;
  checkInIntervalMinutes: number;
  gateCode: string;
  gateQrPayload: string;
  gateCodeHash?: string;  // V5.4.0: SHA-256 hash for offline QR matching
  address?: string;
  notes?: string;
  active?: boolean;
  lat: number;
  lng: number;
  geofenceRadiusMeters?: number;
  shiftStart?: string;
  shiftEnd?: string;
  expectedIntervalMinutes?: number;
  postType?: 'UNARMED' | 'ARMED';
  requiredSpecialization?: GuardSpecialization;
  assignedWeaponSerial?: string;
  assignedRounds?: number;
  dayShiftStart?: string;
  nightShiftStart?: string;
  paradeCutoffLocal?: string;
  postOrders?: string;
  checkpoints?: Checkpoint[];
  enforceOrder?: boolean;
  postOrdersVersion?: number;
  monthlyRateUgx?: number;
  monthlyGuardWageCostUgx?: number;
  monthlyKitOverheadUgx?: number;
}

export interface GuardInput {
  name: string;
  badgeForceId: string;
  role: GuardRole;
  specialization?: GuardSpecialization;
  canPatrol?: boolean;
  regionId?: string;
  zoneId?: string;
  phone?: string;
  personalPhone?: string;
  active?: boolean;
  pin?: string;
  standbyAvailable?: boolean;
  nin?: string;
  policeVettingStatus?: 'VERIFIED' | 'PENDING' | 'EXPIRED';
  vettingExpiryDate?: string;
  nssfNumber?: string;
  trainingCompleted?: boolean;
  issuedKit?: string[];
}

export interface CheckInInput {
  siteId: string;
  guardId: string;
  timestampUtc: string;
  status: CheckInStatus;
  locationMethod: LocationMethod;
  gps?: GpsLocation;
  manualLocation?: ManualLocation;
  notes?: string;
  source: CheckInSource;
  inspection?: InspectionData;
  verificationStatus?: VerificationStatus;
  fraudFlags?: FraudFlag[];
  // Hash chain fields (optional; defaults applied in createCheckInLog)
  eventId?: string;
  kind?: PatrolEventKind;
  companyId?: string;
  deviceId?: string;
  voidsEventId?: string | null;
}

export type RosterStatus = 'SCHEDULED' | 'CLOCKED_IN' | 'LATE' | 'ABSENT' | 'REPLACED';
export type ShiftType = 'DAY' | 'NIGHT';

export interface RosterAssignment {
  id: string;
  siteId: string;
  shiftDate: string; // YYYY-MM-DD
  shiftType: ShiftType;
  assignedGuardId: string;
  standbyGuardId?: string;
  status: RosterStatus;
  clockInEventId?: string;
  clockInUtc?: string;
  minutesLate?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type IncidentCategory =
  | 'INTRUSION'
  | 'THEFT_ATTEMPT'
  | 'PROPERTY_DAMAGE'
  | 'GUARD_MISCONDUCT'
  | 'MEDICAL_EMERGENCY'
  | 'OTHER'
  | 'SUSPICIOUS_ACTIVITY'
  | 'BRIBE_OR_GIFT_REFUSAL';

export interface StructuredIncident {
  incidentId: string;
  siteId: string;
  occurredAtUtc: string;
  lat: number | null;
  lng: number | null;
  category: IncidentCategory;
  severity?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | string;
  summary: string;
  actionTaken: string;
  clientNotified: boolean;
  policeObRef?: string;
  photoDataUrl?: string;
  photoPath?: string;
  photoUrl?: string;
  tags?: string[];
  clientSafeSummary: string;
  patrolEventId?: string;
  reportedById?: string;
  companyId?: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt?: string;
  syncedAtUtc?: string | null;
  /** Optional 30-second internal voice note (data URL). Strictly internal — excluded from ClientReportDTO. */
  audioNoteDataUrl?: string;
}

export interface RosterInput {
  siteId: string;
  shiftDate: string;
  shiftType: ShiftType;
  assignedGuardId: string;
  standbyGuardId?: string;
  status?: RosterStatus;
}

export interface IncidentInput {
  siteId: string;
  occurredAtUtc: string;
  lat: number | null;
  lng: number | null;
  category: IncidentCategory;
  severity?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | string;
  summary: string;
  actionTaken: string;
  clientNotified: boolean;
  policeObRef?: string;
  photoDataUrl?: string;
  photoPath?: string;
  photoUrl?: string;
  tags?: string[];
  clientSafeSummary?: string;
  patrolEventId?: string;
  reportedById?: string;
  companyId?: string;
  audioNoteDataUrl?: string;
}

export type ArmouryLogStatus = 'ISSUED' | 'RETURNED' | 'OVERDUE' | 'DISCREPANCY';

export interface ArmouryLog {
  id: string;
  siteId: string;
  guardId: string;
  weaponSerial: string;
  roundsIssued: number;
  roundsReturned?: number;
  issuedAtUtc: string;
  returnedAtUtc?: string;
  status: ArmouryLogStatus;
  notes?: string;
  /** Photo of asset condition at issue/return time. */
  conditionPhotoDataUrl?: string;
  /** When true, the serial is locked — cannot be re-issued until cleared by a Director. */
  assetLocked?: boolean;
  /** Police/OB case reference when an asset is reported lost/stolen. */
  policeCaseRef?: string;
  /** When the record was synced to the cloud. */
  syncedAtUtc?: string | null;
}

export interface PayStatement {
  id: string;
  guardId: string;
  monthLabel: string; // e.g. "January 2027"
  basePayUgx: number;
  overtimeUgx: number;
  allowancesUgx: number;
  nssfEmployeeUgx: number; // 5% statutory employee NSSF contribution
  payeTaxUgx: number; // PAYE tax deduction
  advancesUgx: number;
  kitDeductionsUgx: number;
  netPayUgx: number;
  notes?: string;
  acknowledgedAtUtc?: string;
  updatedAt?: string;
  syncedAtUtc?: string | null;
}

export interface LeaveRequest {
  id: string;
  guardId: string;
  leaveType: 'SICK_MEDICAL' | 'ANNUAL' | 'COMPASSIONATE';
  startDate: string;
  endDate: string;
  medicalPassPhotoDataUrl?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  updatedAt?: string;
  syncedAtUtc?: string | null;
}

export interface ClientTicket {
  id: string;
  companyId: string;
  clientId: string;
  siteName: string;
  ticketType: 'ROUTINE_FEEDBACK' | 'GUARD_REMOVAL_REQUEST';
  description: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  createdAtUtc: string;
  resolvedAtUtc?: string;
  /** Set once Supabase confirms receipt; undefined means only in local IndexedDB. */
  syncedAtUtc?: string | null;
}

export interface ExtraGuardRequest {
  id: string;
  clientId: string;
  clientName?: string;
  siteId: string;
  siteName?: string;
  specialization: GuardSpecialization;
  numGuards: number;
  startDate: string;
  durationHours: number;
  estimatedCostUgx: number;
  status: 'PENDING' | 'APPROVED' | 'DISPATCHED' | 'REJECTED';
  createdAtUtc: string;
  syncedAtUtc?: string | null;
}

export interface GuardCommendation {
  id: string;
  clientId: string;
  guardId: string;
  rating: number;
  badgeTag: string;
  comment: string;
  createdAtUtc: string;
  syncedAtUtc?: string | null;
}

export type OccurrenceBookEntryType =
  | "CHECK_IN"
  | "INCIDENT"
  | "HANDOVER"
  | "PATROL_NOTE"
  | "VISITOR_NOTE"
  | "INSPECTION"
  | "RESCUE";

export interface OccurrenceBookEntry {
  id: string;
  siteId: string;
  /** Sequential daily OB number, e.g. OB-20261228-001 */
  obNumber: string;
  entryType: OccurrenceBookEntryType;
  recordedById: string;
  recordedByName: string;
  summary: string;
  entryHash: string;
  prevEntryHash: string;
  occurredAtUtc: string;
  syncedAtUtc?: string | null;
}

export interface OccurrenceBookInput {
  siteId: string;
  entryType: OccurrenceBookEntryType;
  recordedById: string;
  recordedByName: string;
  summary: string;
  occurredAtUtc?: string;
}

/** Securitas-style value-added facility care inspection checklist (V4.4.0). */
export interface FacilityCheck {
  id: string;
  siteId: string;
  siteName: string;
  clientId: string;
  checkedById: string;
  checkedByName: string;
  generatorFuelOk: boolean;
  perimeterLightsOk: boolean;
  fireExtinguisherOk: boolean;
  waterTankOk: boolean;
  gateLocksOk: boolean;
  maintenanceNote: string;
  publishedToClient: boolean;
  checkedAtUtc: string;
  syncedAtUtc?: string | null;
}

export interface FacilityCheckInput {
  siteId: string;
  siteName: string;
  clientId: string;
  checkedById: string;
  checkedByName: string;
  generatorFuelOk: boolean;
  perimeterLightsOk: boolean;
  fireExtinguisherOk: boolean;
  waterTankOk: boolean;
  gateLocksOk: boolean;
  maintenanceNote?: string;
  publishedToClient?: boolean;
  checkedAtUtc?: string;
}

/** V4.5.0 User membership shape with platform admin flag. */
export interface UserMembership {
  companyId: string;
  role: GuardRole;
  regionId: string | null;
  zoneId: string | null;
  clientId: string | null;
  canPatrol?: boolean;
  isPlatformAdmin?: boolean;
}

/** V4.5.0 QuarterGuard HQ Super Admin Console types. */
export type HqSubscriptionStatus = 'ACTIVE' | 'GRACE_PERIOD' | 'RESTRICTED' | 'SUSPENDED' | 'EXPIRED';

export type HqPlanCode = '14-NIGHT PILOT' | 'STARTER' | 'GROWTH' | 'ENTERPRISE';

export type HqPaymentMethod = 'MTN_MOMO' | 'AIRTEL_MONEY' | 'BANK_EFT' | 'CASH_RECEIPT';

export interface HqCompanyOverviewRow {
  companyId: string;
  companyName: string;
  dutyOfficerPhone: string | null;
  clientDeskPhone: string | null;
  planName: string;
  status: HqSubscriptionStatus;
  activePosts: number;
  postLimit: number;
  monthlyRatePerPostUgx: number;
  expiresAt: string | null;
  overdueDays: number;
  balanceUgx: number;
  patrols24h: number;
  incidents24h: number;
  sitesCount: number;
  createdAt?: string | null;
}

export interface SaasPayment {
  id: string;
  companyId: string;
  amountUgx: number;
  paymentMethod: HqPaymentMethod;
  referenceCode: string;
  daysExtended: number;
  recordedAtUtc: string;
  recordedBy?: string | null;
}

export interface PlatformAnnouncement {
  id: string;
  title: string;
  message: string;
  active: boolean;
  createdAtUtc: string;
}

/** V4.6.0 Rapid Response & Alarm Dispatch SLA Tracker types. */
export type RapidResponseTriggerSource =
  | 'ALARM_SIGNAL'
  | 'GUARD_SOS'
  | 'SOS_PANIC'
  | 'CLIENT_CALL'
  | 'SUPERVISOR_ESCALATION';

export type RapidResponseStatus =
  | 'ALARM_RECEIVED'
  | 'DISPATCHED'
  | 'ON_SCENE'
  | 'RESOLVED'
  | 'FALSE_ALARM';

export interface RapidResponseDispatch {
  id: string;
  companyId: string;
  regionId?: string;
  zoneId?: string;
  siteId?: string;
  siteName: string;
  clientId?: string;
  triggerSource: RapidResponseTriggerSource;
  vehicleCallsign: string;
  crewLeaderName: string;
  alarmReceivedUtc: string;
  dispatchedUtc?: string;
  arrivedOnSceneUtc?: string;
  resolvedUtc?: string;
  targetSlaMinutes: number;
  responseMinutes?: number;
  slaMet?: boolean;
  status: RapidResponseStatus;
  sceneOutcome?: string;
  publishedToClient: boolean;
  updatedAtUtc: string;
  syncedAtUtc?: string;
}

/** V4.6.0 K9 Dog Registry & Vet Clearance Gate types. */
export type K9VetClearanceStatus =
  | 'CLEARED'
  | 'DUE_SOON'
  | 'EXPIRED'
  | 'MEDICAL_HOLD';

export interface K9Unit {
  id: string;
  companyId: string;
  regionId?: string;
  zoneId?: string;
  dogCode: string;
  dogName: string;
  breed: string;
  assignedHandlerId?: string;
  assignedSiteId?: string;
  rabiesExpiryDate: string; // YYYY-MM-DD
  vetClearanceStatus: K9VetClearanceStatus;
  lastFedAtUtc?: string;
  kennelNotes?: string;
  isActive: boolean;
  updatedAtUtc: string;
  syncedAtUtc?: string;
}
