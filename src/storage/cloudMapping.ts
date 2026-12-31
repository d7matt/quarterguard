/**
 * The only place that knows both the app's field names and the database's column names.
 * Fields with no database column stay on the phone: a download is merged over the
 * existing local record and never replaces it.
 */
import type {
  Site, Guard, RosterAssignment, StructuredIncident, ArmouryLog, PayStatement, LeaveRequest, ClientTicket, OccurrenceBookEntry, FacilityCheck, RapidResponseDispatch, K9Unit, Region, Zone, CompanyCommandCenterSettings, VisitorLog, CompanySubscription, ExtraGuardRequest,
} from "../types/domain";
import type { AuditEvent } from "../lib/audit";

type Row = Record<string, any>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuidOrNull = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v : null);

const opt = <T,>(v: T | null | undefined): T | undefined => v ?? undefined;

export const siteToRow = (s: Site, companyId: string): Row => ({
  id: s.id,
  company_id: companyId,
  region_id: uuidOrNull(s.regionId),
  zone_id: uuidOrNull(s.zoneId),
  client_id: uuidOrNull(s.clientId),
  name: s.name,
  client_name: s.clientName,
  area: s.areaZone ?? "",
  gate_code: s.gateCode,
  lat: s.lat ?? null,
  lng: s.lng ?? null,
  geofence_radius_meters: s.geofenceRadiusMeters ?? 75,
  expected_interval_minutes: s.expectedIntervalMinutes ?? s.checkInIntervalMinutes ?? 240,
  day_shift_start: s.dayShiftStart ?? "06:00",
  night_shift_start: s.nightShiftStart ?? "18:00",
  parade_cutoff_local: s.paradeCutoffLocal ?? "18:15",
  post_type: s.postType ?? "UNARMED",
  post_orders: s.postOrders ?? null,
  monthly_rate_ugx: s.monthlyRateUgx ?? null,
  monthly_guard_wage_cost_ugx: s.monthlyGuardWageCostUgx ?? null,
  monthly_kit_overhead_ugx: s.monthlyKitOverheadUgx ?? null,
  revision: s.revision ?? 1,
  is_active: s.active,
  updated_at: s.updatedAt,
});

export const siteFromRow = (r: Row, old?: Site): Site => ({
  ...old,
  id: r.id,
  regionId: opt(r.region_id),
  zoneId: opt(r.zone_id),
  clientId: r.client_id ?? old?.clientId ?? "",
  name: r.name,
  clientName: r.client_name,
  areaZone: r.area,
  gateCode: opt(r.gate_code) ?? old?.gateCode ?? "",
  gateQrPayload: r.gate_code ? `AP1|${r.gate_code}` : old?.gateQrPayload ?? "",
  gateCodeHash: r.gate_code_hash ?? old?.gateCodeHash ?? "",  // V5.4.0: SHA-256 hash for offline QR matching
  lat: r.lat,
  lng: r.lng,
  geofenceRadiusMeters: r.geofence_radius_meters,
  expectedIntervalMinutes: r.expected_interval_minutes,
  checkInIntervalMinutes: r.expected_interval_minutes,
  dayShiftStart: r.day_shift_start,
  nightShiftStart: r.night_shift_start,
  paradeCutoffLocal: opt(r.parade_cutoff_local) ?? old?.paradeCutoffLocal ?? "18:15",
  shiftStart: old?.shiftStart ?? r.night_shift_start,
  shiftEnd: old?.shiftEnd ?? r.day_shift_start,
  postType: r.post_type,
  postOrders: opt(r.post_orders),
  monthlyRateUgx: typeof r.monthly_rate_ugx === "number" ? r.monthly_rate_ugx : old?.monthlyRateUgx,
  monthlyGuardWageCostUgx:
    typeof r.monthly_guard_wage_cost_ugx === "number"
      ? r.monthly_guard_wage_cost_ugx
      : old?.monthlyGuardWageCostUgx,
  monthlyKitOverheadUgx:
    typeof r.monthly_kit_overhead_ugx === "number"
      ? r.monthly_kit_overhead_ugx
      : old?.monthlyKitOverheadUgx,
  revision: r.revision,
  active: r.is_active,
  createdAt: old?.createdAt ?? r.updated_at,
  updatedAt: r.updated_at,
  schemaVersion: old?.schemaVersion ?? 1,
});

export const guardToRow = (g: Guard, companyId: string): Row => {
  // Blocker #5: Always default careerRank to 'ASKARI' (never empty "") when
  // creating/upserting a guard, so the server never sees a NULL/empty career_rank.
  const careerRank = g.careerRank ?? "ASKARI";
  return {
    id: g.id,
    company_id: companyId,
    region_id: uuidOrNull(g.regionId),
    zone_id: uuidOrNull(g.zoneId),
    full_name: g.name,
    force_number: g.badgeForceId,
    role: g.role,
    specialization: g.specialization ?? null,
    career_rank: careerRank,
    police_vetting_status: g.policeVettingStatus ?? "PENDING",
    vetting_expiry_date: g.vettingExpiryDate || null,
    issued_kit: g.issuedKit ?? [],
    standby_available: g.standbyAvailable ?? false,
    personal_phone: g.personalPhone ?? null,
    is_active: g.active,
    updated_at: g.updatedAt,
  };
};

export const guardFromRow = (r: Row, old?: Guard): Guard => ({
  ...old,
  id: r.id,
  regionId: opt(r.region_id),
  zoneId: opt(r.zone_id),
  name: r.full_name,
  badgeForceId: r.force_number ?? "",
  role: r.role ?? old?.role ?? "GUARD",
  specialization: r.specialization ?? old?.specialization,
  // Never pull or store guard secrets (pin_salt, pin_hash, nin, nssf_number) from the server.
  pinSalt: old?.pinSalt ?? "",
  pinHash: old?.pinHash ?? "",
  nin: old?.nin,
  nssfNumber: old?.nssfNumber,
  policeVettingStatus: r.police_vetting_status,
  vettingExpiryDate: opt(r.vetting_expiry_date),
  trainingCompleted: typeof r.training_completed === "boolean" ? r.training_completed : old?.trainingCompleted ?? false,
  issuedKit: r.issued_kit ?? old?.issuedKit ?? [],
  standbyAvailable:
    typeof r.is_standby === "boolean"
      ? r.is_standby
      : typeof r.standby_available === "boolean"
        ? r.standby_available
        : old?.standbyAvailable ?? false,
  careerRank: r.career_rank ?? old?.careerRank ?? "ASKARI",
  completedDrillsCount:
    typeof r.completed_drills_count === "number"
      ? r.completed_drills_count
      : old?.completedDrillsCount ?? 0,
  personalPhone: opt(r.personal_phone) ?? old?.personalPhone,
  active: r.is_active,
  createdAt: old?.createdAt ?? r.updated_at,
  updatedAt: r.updated_at,
  schemaVersion: old?.schemaVersion ?? 1,
});

export const rosterToRow = (a: RosterAssignment, companyId: string): Row => ({
  id: a.id,
  company_id: companyId,
  site_id: a.siteId,
  guard_id: uuidOrNull(a.assignedGuardId),
  shift_date: a.shiftDate,
  shift_type: a.shiftType,
  status: a.status,
  updated_at: a.updatedAt ?? a.createdAt ?? new Date(0).toISOString(),
});

export const rosterFromRow = (r: Row, old?: RosterAssignment): RosterAssignment => ({
  ...old,
  id: r.id,
  siteId: r.site_id,
  assignedGuardId: r.guard_id,
  shiftDate: r.shift_date,
  shiftType: r.shift_type,
  status: r.status,
  updatedAt: r.updated_at,
});

export const incidentToRow = (i: StructuredIncident, companyId: string, userId: string): Row => ({
  id: i.incidentId,
  company_id: i.companyId ?? companyId,
  site_id: i.siteId,
  occurred_at_utc: i.occurredAtUtc,
  lat: i.lat ?? null,
  lng: i.lng ?? null,
  category: i.category,
  internal_notes: [
    i.tags && i.tags.length > 0 ? `[Tags: ${i.tags.join(", ")}]` : "",
    i.summary,
    i.actionTaken,
  ]
    .filter(Boolean)
    .join("\n\nAction taken: "),
  reported_by_id: i.reportedById ?? userId,
  severity: i.severity ?? "MEDIUM",
  // M3: Preserve any existing approved client-safe summary on re-upload.
  client_safe_summary: i.clientSafeSummary?.trim() ? i.clientSafeSummary : null,
  photo_url: i.photoPath ?? i.photoUrl ?? null,
  updated_at: i.updatedAt ?? i.createdAt ?? i.occurredAtUtc,
});

export const incidentFromRow = (r: Row, old?: StructuredIncident): StructuredIncident => {
  const [summary, actionTaken = ""] = String(r.internal_notes ?? "").split("\n\nAction taken: ");
  const remotePhoto = opt(r.photo_url);
  return {
    ...old,
    incidentId: r.id,
    siteId: r.site_id,
    occurredAtUtc: r.occurred_at_utc,
    lat: typeof r.lat === "number" ? r.lat : null,
    lng: typeof r.lng === "number" ? r.lng : null,
    category: r.category,
    severity: opt(r.severity),
    summary,
    actionTaken,
    photoDataUrl: old?.photoDataUrl,
    photoPath: remotePhoto ?? old?.photoPath,
    photoUrl: remotePhoto ?? old?.photoUrl,
    clientNotified: old?.clientNotified ?? false,
    clientSafeSummary: r.client_safe_summary ?? old?.clientSafeSummary ?? "",
    schemaVersion: 1,
    createdAt: r.occurred_at_utc,
    updatedAt: r.updated_at ?? r.occurred_at_utc,
  };
};

export const armouryToRow = (a: ArmouryLog, companyId: string): Row => ({
  id: a.id,
  company_id: companyId,
  site_id: a.siteId,
  guard_id: a.guardId,
  weapon_serial: a.weaponSerial,
  rounds_issued: a.roundsIssued,
  rounds_returned: a.roundsReturned ?? null,
  issued_at_utc: a.issuedAtUtc,
  returned_at_utc: a.returnedAtUtc ?? null,
  status: a.status,
  notes: a.notes ?? null,
  asset_locked: a.assetLocked ?? false,
  police_case_ref: a.policeCaseRef ?? null,
});

export const armouryFromRow = (r: Row, old?: ArmouryLog): ArmouryLog => ({
  ...old,
  id: r.id,
  siteId: r.site_id,
  guardId: r.guard_id,
  weaponSerial: r.weapon_serial,
  roundsIssued: r.rounds_issued,
  roundsReturned: opt(r.rounds_returned),
  issuedAtUtc: r.issued_at_utc,
  returnedAtUtc: opt(r.returned_at_utc),
  status: r.status,
  notes: opt(r.notes),
  assetLocked: r.asset_locked,
  policeCaseRef: opt(r.police_case_ref),
});

export const payToRow = (p: PayStatement, companyId: string): Row => ({
  id: p.id,
  company_id: companyId,
  guard_id: p.guardId,
  month_label: p.monthLabel,
  base_pay_ugx: p.basePayUgx,
  overtime_ugx: p.overtimeUgx,
  allowances_ugx: p.allowancesUgx,
  nssf_employee_ugx: p.nssfEmployeeUgx,
  paye_tax_ugx: p.payeTaxUgx,
  advances_ugx: p.advancesUgx,
  kit_deductions_ugx: p.kitDeductionsUgx,
  net_pay_ugx: p.netPayUgx,
  notes: p.notes ?? null,
  acknowledged_at_utc: p.acknowledgedAtUtc ?? null,
  ...(p.updatedAt ? { updated_at: p.updatedAt } : {}),
});

export const payFromRow = (r: Row, old?: PayStatement): PayStatement => ({
  ...old,
  id: r.id,
  guardId: r.guard_id,
  monthLabel: r.month_label,
  basePayUgx: r.base_pay_ugx,
  overtimeUgx: r.overtime_ugx,
  allowancesUgx: r.allowances_ugx,
  nssfEmployeeUgx: r.nssf_employee_ugx,
  payeTaxUgx: r.paye_tax_ugx,
  advancesUgx: r.advances_ugx,
  kitDeductionsUgx: r.kit_deductions_ugx,
  netPayUgx: r.net_pay_ugx,
  notes: opt(r.notes),
  acknowledgedAtUtc: opt(r.acknowledged_at_utc),
  updatedAt: opt(r.updated_at) ?? old?.updatedAt,
});

export const leaveToRow = (l: LeaveRequest, companyId: string): Row => ({
  id: l.id,
  company_id: companyId,
  guard_id: l.guardId,
  leave_type: l.leaveType,
  start_date: l.startDate,
  end_date: l.endDate,
  status: l.status,
  reviewed_by: l.reviewedBy ?? null,
});

export const leaveFromRow = (r: Row, old?: LeaveRequest): LeaveRequest => ({
  ...old,
  id: r.id,
  guardId: r.guard_id,
  leaveType: r.leave_type,
  startDate: r.start_date,
  endDate: r.end_date,
  status: r.status,
  reviewedBy: opt(r.reviewed_by),
});

export const ticketToRow = (t: ClientTicket, companyId: string): Row => ({
  id: t.id,
  company_id: companyId,
  client_id: t.clientId,
  site_name: t.siteName,
  ticket_type: t.ticketType,
  description: t.description,
  status: t.status,
  created_at_utc: t.createdAtUtc,
  resolved_at_utc: t.resolvedAtUtc ?? null,
});

export const ticketFromRow = (r: Row, syncedAtUtc: string): ClientTicket => ({
  id: r.id,
  companyId: r.company_id,
  clientId: r.client_id,
  siteName: r.site_name,
  ticketType: r.ticket_type,
  description: r.description,
  status: r.status,
  createdAtUtc: r.created_at_utc,
  resolvedAtUtc: opt(r.resolved_at_utc),
  syncedAtUtc,
});

export const obEntryToRow = (e: OccurrenceBookEntry, companyId: string): Row => ({
  id: e.id,
  company_id: companyId,
  site_id: e.siteId,
  ob_number: e.obNumber,
  entry_type: e.entryType,
  recorded_by_id: e.recordedById,
  recorded_by_name: e.recordedByName,
  summary: e.summary,
  entry_hash: e.entryHash,
  prev_entry_hash: e.prevEntryHash,
  occurred_at_utc: e.occurredAtUtc,
});

export const obEntryFromRow = (r: Row, syncedAtUtc: string): OccurrenceBookEntry => ({
  id: r.id,
  siteId: r.site_id,
  obNumber: r.ob_number,
  entryType: r.entry_type,
  recordedById: r.recorded_by_id,
  recordedByName: r.recorded_by_name,
  summary: r.summary,
  entryHash: r.entry_hash,
  prevEntryHash: r.prev_entry_hash,
  occurredAtUtc: r.occurred_at_utc,
  syncedAtUtc,
});

export const facilityCheckToRow = (c: FacilityCheck, companyId: string): Row => ({
  id: c.id,
  company_id: companyId,
  site_id: c.siteId,
  site_name: c.siteName,
  client_id: uuidOrNull(c.clientId),
  checked_by_id: c.checkedById,
  checked_by_name: c.checkedByName,
  generator_fuel_ok: c.generatorFuelOk,
  perimeter_lights_ok: c.perimeterLightsOk,
  fire_extinguisher_ok: c.fireExtinguisherOk,
  water_tank_ok: c.waterTankOk,
  gate_locks_ok: c.gateLocksOk,
  maintenance_note: c.maintenanceNote ?? "",
  published_to_client: c.publishedToClient,
  checked_at_utc: c.checkedAtUtc,
});

export const facilityCheckFromRow = (r: Row, syncedAtUtc: string): FacilityCheck => ({
  id: r.id,
  siteId: r.site_id,
  siteName: r.site_name ?? "",
  clientId: r.client_id ?? "",
  checkedById: r.checked_by_id ?? "",
  checkedByName: r.checked_by_name ?? "",
  generatorFuelOk: Boolean(r.generator_fuel_ok),
  perimeterLightsOk: Boolean(r.perimeter_lights_ok),
  fireExtinguisherOk: Boolean(r.fire_extinguisher_ok),
  waterTankOk: Boolean(r.water_tank_ok),
  gateLocksOk: Boolean(r.gate_locks_ok),
  maintenanceNote: r.maintenance_note ?? "",
  publishedToClient: Boolean(r.published_to_client),
  checkedAtUtc: r.checked_at_utc,
  syncedAtUtc,
});

export const toRemoteRapidResponse = (d: RapidResponseDispatch, companyId: string): Row => ({
  id: d.id,
  company_id: companyId,
  region_id: uuidOrNull(d.regionId),
  zone_id: uuidOrNull(d.zoneId),
  site_id: uuidOrNull(d.siteId),
  site_name: d.siteName,
  client_id: uuidOrNull(d.clientId),
  trigger_source: d.triggerSource,
  vehicle_callsign: d.vehicleCallsign,
  crew_leader_name: d.crewLeaderName,
  alarm_received_utc: d.alarmReceivedUtc,
  dispatched_utc: d.dispatchedUtc ?? null,
  arrived_on_scene_utc: d.arrivedOnSceneUtc ?? null,
  resolved_utc: d.resolvedUtc ?? null,
  target_sla_minutes: d.targetSlaMinutes,
  response_minutes: d.responseMinutes ?? null,
  sla_met: d.slaMet ?? null,
  status: d.status,
  scene_outcome: d.sceneOutcome ?? null,
  published_to_client: d.publishedToClient,
  updated_at_utc: d.updatedAtUtc,
});

export const fromRemoteRapidResponse = (r: Row, syncedAtUtc?: string): RapidResponseDispatch => ({
  id: r.id,
  companyId: r.company_id ?? "",
  regionId: opt(r.region_id),
  zoneId: opt(r.zone_id),
  siteId: opt(r.site_id),
  siteName: r.site_name ?? "",
  clientId: opt(r.client_id),
  triggerSource: r.trigger_source,
  vehicleCallsign: r.vehicle_callsign ?? "",
  crewLeaderName: r.crew_leader_name ?? "",
  alarmReceivedUtc: r.alarm_received_utc,
  dispatchedUtc: opt(r.dispatched_utc),
  arrivedOnSceneUtc: opt(r.arrived_on_scene_utc),
  resolvedUtc: opt(r.resolved_utc),
  targetSlaMinutes: typeof r.target_sla_minutes === "number" ? r.target_sla_minutes : 15,
  responseMinutes: typeof r.response_minutes === "number" ? r.response_minutes : undefined,
  slaMet: typeof r.sla_met === "boolean" ? r.sla_met : undefined,
  status: r.status,
  sceneOutcome: opt(r.scene_outcome),
  publishedToClient: Boolean(r.published_to_client),
  updatedAtUtc: r.updated_at_utc ?? r.alarm_received_utc,
  syncedAtUtc,
});

export const toRemoteK9Unit = (k: K9Unit, companyId: string): Row => ({
  id: k.id,
  company_id: companyId,
  region_id: uuidOrNull(k.regionId),
  zone_id: uuidOrNull(k.zoneId),
  dog_code: k.dogCode,
  dog_name: k.dogName,
  breed: k.breed,
  assigned_handler_id: uuidOrNull(k.assignedHandlerId),
  assigned_site_id: uuidOrNull(k.assignedSiteId),
  rabies_expiry_date: k.rabiesExpiryDate,
  vet_clearance_status: k.vetClearanceStatus,
  last_fed_at_utc: k.lastFedAtUtc ?? null,
  kennel_notes: k.kennelNotes ?? null,
  is_active: k.isActive,
  updated_at_utc: k.updatedAtUtc,
});

export const fromRemoteK9Unit = (r: Row, syncedAtUtc?: string): K9Unit => ({
  id: r.id,
  companyId: r.company_id ?? "",
  regionId: opt(r.region_id),
  zoneId: opt(r.zone_id),
  dogCode: r.dog_code ?? "",
  dogName: r.dog_name ?? "",
  breed: r.breed ?? "",
  assignedHandlerId: opt(r.assigned_handler_id),
  assignedSiteId: opt(r.assigned_site_id),
  rabiesExpiryDate: r.rabies_expiry_date ?? "",
  vetClearanceStatus: r.vet_clearance_status,
  lastFedAtUtc: opt(r.last_fed_at_utc),
  kennelNotes: opt(r.kennel_notes),
  isActive: Boolean(r.is_active),
  updatedAtUtc: r.updated_at_utc,
  syncedAtUtc,
});

export const regionToRow = (reg: Region, companyId: string): Row => ({
  id: reg.id,
  company_id: companyId,
  name: reg.name,
  regional_manager_name: reg.regionalManagerName ?? null,
  regional_manager_phone: reg.regionalManagerPhone ?? null,
  updated_at: reg.updatedAt ?? new Date(0).toISOString(),
});

export const regionFromRow = (r: Row, old?: Region): Region => ({
  ...old,
  id: r.id,
  companyId: r.company_id ?? old?.companyId ?? "",
  name: r.name ?? old?.name ?? "",
  regionalManagerName: opt(r.regional_manager_name) ?? old?.regionalManagerName,
  regionalManagerPhone: opt(r.regional_manager_phone) ?? old?.regionalManagerPhone,
  updatedAt: opt(r.updated_at) ?? old?.updatedAt,
});

export const zoneToRow = (z: Zone, companyId: string): Row => ({
  id: z.id,
  company_id: companyId,
  region_id: uuidOrNull(z.regionId) ?? z.regionId,
  name: z.name,
  manager_name: z.managerName ?? null,
  manager_phone: z.managerPhone ?? null,
  updated_at: z.updatedAt ?? new Date(0).toISOString(),
});

export const zoneFromRow = (r: Row, old?: Zone): Zone => ({
  ...old,
  id: r.id,
  companyId: r.company_id ?? old?.companyId ?? "",
  regionId: r.region_id ?? old?.regionId ?? "",
  name: r.name ?? old?.name ?? "",
  managerName: opt(r.manager_name) ?? old?.managerName,
  managerPhone: opt(r.manager_phone) ?? old?.managerPhone,
  updatedAt: opt(r.updated_at) ?? old?.updatedAt,
});

export const companyCommandCenterFromRow = (r: Row): CompanyCommandCenterSettings => ({
  dutyOfficerPhone: opt(r.duty_officer_phone),
  commandCenterPhone2: opt(r.command_center_phone_2),
  commandCenterPhone3: opt(r.command_center_phone_3),
});

export const visitorLogToRow = (v: VisitorLog, companyId: string, loggedById?: string | null): Row => ({
  id: v.id,
  company_id: companyId,
  site_id: v.siteId,
  visitor_name: v.visitorName,
  visitor_type: v.visitType,
  id_or_plate: v.idNumberOrPlate ?? null,
  host_unit: v.hostUnitOrDept ?? null,
  host_phone_masked: v.hostPhoneMasked ?? null,
  logged_by_id: uuidOrNull(loggedById) ?? (loggedById || ""),
  signed_in_utc: v.timeInUtc,
  signed_out_utc: v.timeOutUtc ?? null,
  updated_at: v.updatedAt ?? v.timeOutUtc ?? v.timeInUtc,
});

export const visitorLogFromRow = (r: Row, old?: VisitorLog): VisitorLog => ({
  ...old,
  id: r.id,
  siteId: r.site_id,
  visitorName: r.visitor_name ?? "",
  idNumberOrPlate: r.id_or_plate ?? old?.idNumberOrPlate ?? "",
  visitType: r.visitor_type ?? old?.visitType ?? "VISITOR",
  hostUnitOrDept: r.host_unit ?? old?.hostUnitOrDept ?? "",
  hostPhoneMasked: r.host_phone_masked ?? old?.hostPhoneMasked ?? "",
  timeInUtc: r.signed_in_utc,
  timeOutUtc: opt(r.signed_out_utc),
  approvedByHost: old?.approvedByHost ?? true,
  overstayFlagged: old?.overstayFlagged ?? false,
  updatedAt: opt(r.updated_at) ?? opt(r.signed_out_utc) ?? r.signed_in_utc,
});

export const visitorToRow = visitorLogToRow;
export const visitorFromRow = visitorLogFromRow;

export const auditLogToRow = (
  e: AuditEvent,
  companyId: string,
  actorCtx?: { actorId?: string | null; actorName?: string | null; actorRole?: string | null },
): Row => ({
  id: e.id,
  company_id: companyId,
  actor_id: actorCtx?.actorId ?? e.actor ?? null,
  actor_name: actorCtx?.actorName ?? e.actor ?? null,
  actor_role: actorCtx?.actorRole ?? null,
  action: e.type,
  target_id:
    typeof e.meta?.targetId === "string"
      ? e.meta.targetId
      : typeof e.meta?.guardId === "string"
        ? e.meta.guardId
        : typeof e.meta?.siteId === "string"
          ? e.meta.siteId
          : null,
  details: {
    ...(e.reason ? { reason: e.reason } : {}),
    ...(e.meta ?? {}),
  },
  occurred_at_utc: e.createdAt,
});

export const auditLogFromRow = (r: Row): AuditEvent => ({
  id: r.id,
  type: r.action ?? r.event_type ?? r.type ?? "UNKNOWN",
  actor: opt(r.actor_name ?? r.actor_id ?? r.actor),
  reason: opt(r.details?.reason ?? r.reason),
  meta: r.details ?? r.meta ?? undefined,
  createdAt: r.occurred_at_utc ?? r.created_at,
});

export const auditToRow = auditLogToRow;
export const auditFromRow = auditLogFromRow;

export const extraGuardRequestToRow = (
  e: ExtraGuardRequest,
  companyId: string,
  names?: { clientName?: string; siteName?: string },
): Row => ({
  id: e.id,
  company_id: companyId,
  client_id: e.clientId,
  client_name: e.clientName ?? names?.clientName ?? e.clientId,
  site_name: e.siteName ?? names?.siteName ?? e.siteId,
  specialization: e.specialization,
  num_guards: e.numGuards,
  start_date: e.startDate,
  start_datetime_utc: e.startDate.includes("T") ? e.startDate : `${e.startDate}T06:00:00Z`,
  duration_hours: e.durationHours,
  estimated_cost_ugx: e.estimatedCostUgx,
  status: e.status ?? "PENDING",
  created_at_utc: e.createdAtUtc,
});

export const extraGuardRequestFromRow = (r: Row, syncedAtUtc?: string): ExtraGuardRequest => ({
  id: r.id,
  clientId: r.client_id,
  clientName: opt(r.client_name),
  siteId: r.site_id ?? r.site_name ?? "",
  siteName: opt(r.site_name),
  specialization: r.specialization ?? "UNARMED",
  numGuards: r.num_guards ?? 1,
  startDate: r.start_date ?? (typeof r.start_datetime_utc === "string" ? r.start_datetime_utc.slice(0, 10) : ""),
  durationHours: r.duration_hours ?? 12,
  estimatedCostUgx: r.estimated_cost_ugx ?? 0,
  status: r.status ?? "PENDING",
  createdAtUtc: r.created_at_utc,
  syncedAtUtc,
});

export const k9UnitToRow = toRemoteK9Unit;
export const k9UnitFromRow = fromRemoteK9Unit;
export const rapidResponseToRow = toRemoteRapidResponse;
export const rapidResponseFromRow = fromRemoteRapidResponse;

export const eventToRow = (
  l: {
    id: string;
    siteId?: string | null;
    deviceId?: string;
    sequenceNumber?: number;
    prevEventHash?: string;
    eventHash?: string;
    kind?: string;
    guardId: string;
    timestampUtc: string;
    deviceUploadUtc?: string | null;
    gps?: { lat: number; lng: number; accuracyMeters?: number };
    verificationStatus?: string;
    fraudFlags?: string[];
    status: string;
    inspection?: unknown;
    notes?: string;
    source?: string;
    gateCodeOrQr?: string;
    guardPin?: string;
  },
  ctx: {
    companyId: string;
    regionId?: string | null;
    zoneId?: string | null;
    clientId?: string | null;
    deviceId: string;
  },
): Row => ({
  event_id: l.id,
  company_id: ctx.companyId,
  region_id: ctx.regionId ?? null,
  zone_id: ctx.zoneId ?? null,
  client_id: ctx.clientId ?? null,
  site_id: l.siteId && l.siteId.trim() ? l.siteId : null,
  device_id: l.deviceId && l.deviceId !== "dev-1" ? l.deviceId : ctx.deviceId,
  sequence_number: l.sequenceNumber ?? 0,
  prev_event_hash: l.prevEventHash ?? "",
  event_hash: l.eventHash ?? "",
  kind: l.kind ?? "SCAN",
  scanned_by_id: l.guardId,
  guard_on_post_id: uuidOrNull(l.guardId),
  device_timestamp_utc: l.timestampUtc,
  device_upload_utc: l.deviceUploadUtc ?? new Date().toISOString(),
  lat: l.gps?.lat ?? null,
  lng: l.gps?.lng ?? null,
  accuracy_meters: l.gps?.accuracyMeters ?? null,
  distance_from_site_meters: null,
  verification_status: l.verificationStatus ?? "UNVERIFIED",
  fraud_flags: l.fraudFlags ?? [],
  status: l.status,
  inspection: l.inspection ?? null,
  notes: l.notes ?? "",
  source: l.source ?? "MANUAL_SITE",
  gate_code_or_qr: l.gateCodeOrQr ?? "",
  guard_pin: l.guardPin ?? "",
  // Internal notes are never copied into the client summary.
  client_safe_summary: null,
});

export const eventFromRow = (row: Row, syncedAtUtc: string): Row => {
  const hasGps = row.lat != null && row.lng != null;
  const derivedSource = (row.fraud_flags ?? []).includes("FALLBACK_PHONE_CALL")
    ? "FALLBACK_PHONE"
    : (row.fraud_flags ?? []).includes("MANUAL_LOCATION")
      ? "MANUAL_SITE"
      : "QR";
  return {
    id: row.event_id,
    siteId: row.site_id,
    guardId: row.scanned_by_id,
    timestampUtc: row.device_timestamp_utc,
    status: row.status,
    locationMethod: hasGps ? "GPS" : "MANUAL",
    gps: hasGps
      ? {
          lat: row.lat,
          lng: row.lng,
          accuracyMeters: row.accuracy_meters ?? undefined,
          capturedAt: row.device_timestamp_utc,
        }
      : undefined,
    notes: row.notes ?? undefined,
    source: row.source ?? derivedSource,
    kind: row.kind,
    deviceId: row.device_id,
    schemaVersion: 1,
    createdAt: row.device_timestamp_utc,
    inspection: row.inspection ?? undefined,
    verificationStatus: row.verification_status,
    fraudFlags: row.fraud_flags ?? [],
    sequenceNumber: row.sequence_number,
    prevEventHash: row.prev_event_hash,
    eventHash: row.event_hash,
    syncedAtUtc,
    retryCount: 0,
    lastSyncError: null,
  };
};

export const subscriptionFromRow = (r: Row, fallbackCompanyId: string): CompanySubscription => ({
  id: r.id ?? fallbackCompanyId,
  companyId: r.company_id ?? fallbackCompanyId,
  planName: r.plan_name ?? "Standard",
  status: r.status ?? "ACTIVE",
  expiryDate: r.expiry_date ?? r.expires_at ?? new Date().toISOString(),
  featuresEnabled: Array.isArray(r.features_enabled)
    ? r.features_enabled
    : ["CHECK_IN", "INCIDENTS", "SOS", "SYNC"],
  unpaidBalanceUgx:
    typeof r.balance_ugx === "number"
      ? r.balance_ugx
      : typeof r.unpaid_balance_ugx === "number"
        ? r.unpaid_balance_ugx
        : undefined,
});
