/**
 * AskariPulse domain types (SPEC.md section 5).
 */

export const DATA_SCHEMA_VERSION = 1;

export type GuardRole = "DIRECTOR" | "REGIONAL_MANAGER" | "MANAGER" | "SUPERVISOR" | "DUTY_OFFICER" | "ARMOURY" | "OPS_MANAGER" | "GUARD" | "CLIENT";

export interface Region {
  id: string;
  companyId: string;
  name: string;
}

export interface Zone {
  id: string;
  companyId: string;
  regionId: string;
  name: string;
}

export type CheckInStatus = "ALL_CLEAR" | "INCIDENT" | "RELIEF_LATE";

export type LocationMethod = "GPS" | "MANUAL";

export type CheckInSource = "QR" | "MANUAL_SITE" | "MANUAL_CODE";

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
  | "INVALID_PIN";

export type PatrolEventKind = "SCAN" | "HANDOVER" | "DUTY_LOG" | "VOID";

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
  assignedWeaponSerial?: string;
  assignedRounds?: number;
  dayShiftStart?: string;
  nightShiftStart?: string;
  postOrders?: string;
}

export interface Guard {
  id: string;
  name: string;
  badgeForceId: string;
  role: GuardRole;
  canPatrol?: boolean;
  regionId?: string;
  zoneId?: string;
  phone?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
  pinSalt: string;
  pinHash: string;
  standbyAvailable?: boolean;
  nin?: string;
  policeVettingStatus?: 'VERIFIED' | 'PENDING' | 'EXPIRED';
  vettingExpiryDate?: string;
  nssfNumber?: string;
  issuedKit?: string[];
}

export interface ClientContract {
  id: string;
  clientId: string;
  siteId: string;
  dailyPostValueUgx: number;
  active: boolean;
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
}

export interface ClientNotification {
  id: string;
  clientId: string;
  title: string;
  message: string;
  createdAtUtc: string;
  status: 'UNREAD' | 'READ';
  acknowledgedAtUtc?: string;
}

export interface CompanySubscription {
  id: string;
  companyId: string;
  planName: string;
  status: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED';
  expiryDate: string;
  featuresEnabled: string[]; // e.g., ['CHECK_IN', 'INCIDENTS', 'SOS', 'SYNC']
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
  // Durable store-and-forward sync metadata (Wave A).
  retryCount?: number;
  lastSyncError?: string | null;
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
  assignedWeaponSerial?: string;
  assignedRounds?: number;
  dayShiftStart?: string;
  nightShiftStart?: string;
  postOrders?: string;
}

export interface GuardInput {
  name: string;
  badgeForceId: string;
  role: GuardRole;
  canPatrol?: boolean;
  regionId?: string;
  zoneId?: string;
  phone?: string;
  active?: boolean;
  pin?: string;
  standbyAvailable?: boolean;
  nin?: string;
  policeVettingStatus?: 'VERIFIED' | 'PENDING' | 'EXPIRED';
  vettingExpiryDate?: string;
  nssfNumber?: string;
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
  minutesLate?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type IncidentCategory = 'INTRUSION' | 'THEFT_ATTEMPT' | 'PROPERTY_DAMAGE' | 'GUARD_MISCONDUCT' | 'MEDICAL_EMERGENCY' | 'OTHER';

export interface StructuredIncident {
  incidentId: string;
  siteId: string;
  occurredAtUtc: string;
  lat: number;
  lng: number;
  category: IncidentCategory;
  summary: string;
  actionTaken: string;
  clientNotified: boolean;
  policeObRef?: string;
  photoDataUrl?: string;
  clientSafeSummary: string;
  patrolEventId?: string;
  schemaVersion: number;
  createdAt: string;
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
  lat: number;
  lng: number;
  category: IncidentCategory;
  summary: string;
  actionTaken: string;
  clientNotified: boolean;
  policeObRef?: string;
  photoDataUrl?: string;
  clientSafeSummary?: string;
  patrolEventId?: string;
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
}
