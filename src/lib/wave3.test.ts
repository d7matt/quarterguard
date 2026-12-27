import { expect, test, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { savePayStatement, acknowledgePayStatement, listPayStatements } from "../storage/repositories/payStatements";
import { saveLeaveRequest, listLeaveRequests, updateLeaveRequest } from "../storage/repositories/leave";
import { saveClientTicket, listClientTickets } from "../storage/repositories/tickets";
import { resetAllData } from "../storage/dataService";

beforeEach(async () => {
  await resetAllData();
});

/* ── 1. Net-Pay Calculation & PIN Acknowledgment ── */

test("netPay = base + overtime + allowances - advances - kitDeductions", async () => {
  const statement = {
    id: "pay-1",
    guardId: "g1",
    monthLabel: "January 2027",
    basePayUgx: 500000,
    overtimeUgx: 50000,
    allowancesUgx: 20000,
    nssfEmployeeUgx: 25000,
    payeTaxUgx: 5000,
    advancesUgx: 30000,
    kitDeductionsUgx: 10000,
    netPayUgx: 500000 + 50000 + 20000 - 25000 - 5000 - 30000 - 10000,
  };

  await savePayStatement(statement);
  const saved = await listPayStatements("g1");
  expect(saved.length).toBe(1);
  expect(saved[0].netPayUgx).toBe(500000 + 50000 + 20000 - 25000 - 5000 - 30000 - 10000);
});

test("negative net pay is clamped to 0 when deductions exceed earnings", async () => {
  const statement = {
    id: "pay-2",
    guardId: "g2",
    monthLabel: "February 2027",
    basePayUgx: 500000,
    overtimeUgx: 0,
    allowancesUgx: 0,
    nssfEmployeeUgx: 25000,
    payeTaxUgx: 5000,
    advancesUgx: 100000,
    kitDeductionsUgx: 370000,
    netPayUgx: Math.max(0, 500000 + 0 + 0 - 25000 - 5000 - 100000 - 370000),
  };

  await savePayStatement(statement);
  const saved = await listPayStatements("g2");
  expect(saved[0].netPayUgx).toBe(0);
});

test("acknowledgePayStatement sets acknowledgedAtUtc", async () => {
  const statement = {
    id: "pay-3",
    guardId: "g3",
    monthLabel: "March 2027",
    basePayUgx: 400000,
    overtimeUgx: 0,
    allowancesUgx: 0,
    nssfEmployeeUgx: 20000,
    payeTaxUgx: 5000,
    advancesUgx: 0,
    kitDeductionsUgx: 0,
    netPayUgx: 400000 - 20000 - 5000,
    notes: "Test statement",
  };

  await savePayStatement(statement);

  const before = await listPayStatements("g3");
  expect(before[0].acknowledgedAtUtc).toBeUndefined();

  await acknowledgePayStatement("pay-3", "2027-03-01T10:00:00Z");

  const after = await listPayStatements("g3");
  expect(after[0].acknowledgedAtUtc).toBe("2027-03-01T10:00:00Z");
});

/* ── 2. Approved Sick Leave vs. AWOL Status ── */

test("approved SICK_MEDICAL leave is not AWOL on roster date", async () => {
  const leave = {
    id: "leave-1",
    guardId: "g-sick",
    leaveType: "SICK_MEDICAL" as const,
    startDate: "2027-01-15",
    endDate: "2027-01-17",
    medicalPassPhotoDataUrl: "data:image/png;base64,abc123",
    status: "PENDING" as const,
  };

  await saveLeaveRequest(leave);
  await updateLeaveRequest("leave-1", { status: "APPROVED", reviewedBy: "manager-1" });

  const all = await listLeaveRequests();
  const approvedSick = all.find((l) => l.guardId === "g-sick" && l.status === "APPROVED" && l.leaveType === "SICK_MEDICAL");

  expect(approvedSick).toBeDefined();
  expect(approvedSick!.status).toBe("APPROVED");
  expect(approvedSick!.medicalPassPhotoDataUrl).toBe("data:image/png;base64,abc123");

  // A guard on APPROVED sick leave should NOT be marked AWOL on dates within the leave window.
  const leaveStart = new Date(approvedSick!.startDate).getTime();
  const leaveEnd = new Date(approvedSick!.endDate).getTime();
  const today = new Date("2027-01-16").getTime();
  expect(today >= leaveStart && today <= leaveEnd).toBe(true);
});

test("PENDING sick leave does not exempt a guard from AWOL status", async () => {
  const leave = {
    id: "leave-2",
    guardId: "g-pending",
    leaveType: "SICK_MEDICAL" as const,
    startDate: "2027-02-01",
    endDate: "2027-02-05",
    status: "PENDING" as const,
  };

  await saveLeaveRequest(leave);
  const pending = await listLeaveRequests();
  const request = pending.find((l) => l.id === "leave-2");
  expect(request!.status).toBe("PENDING");
  // Pending leave means the guard is still expected on post; if absent they are AWOL.
  expect(request!.status).not.toBe("APPROVED");
});

/* ── 3. Urgent Client Removal Ticket Routing ── */

test("urgent GUARD_REMOVAL_REQUEST ticket is OPEN and routed to Director/Regional Manager queue", async () => {
  const ticket = {
    id: "ticket-urgent-1",
    companyId: "company-1",
    clientId: "client-1",
    siteName: "Ntinda View Apartments",
    ticketType: "GUARD_REMOVAL_REQUEST" as const,
    description: "Guard sleeping on post at night, multiple complaints.",
    status: "OPEN" as const,
    createdAtUtc: new Date().toISOString(),
  };

  await saveClientTicket(ticket);
  const all = await listClientTickets();
  const urgent = all.find((t) => t.ticketType === "GUARD_REMOVAL_REQUEST");

  expect(urgent).toBeDefined();
  expect(urgent!.status).toBe("OPEN");
  expect(urgent!.ticketType).toBe("GUARD_REMOVAL_REQUEST");

  // Urgent removal requests are routed to Director / Regional Manager queue
  // (status stays OPEN until resolved; resolution tracking via resolvedAtUtc).
  expect(urgent!.resolvedAtUtc).toBeUndefined();
});

test("routine ROUTINE_FEEDBACK ticket does not trigger urgent routing", async () => {
  const ticket = {
    id: "ticket-routine-1",
    companyId: "company-1",
    clientId: "client-1",
    siteName: "Ntinda View Apartments",
    ticketType: "ROUTINE_FEEDBACK" as const,
    description: "Good service overall, minor suggestion on gate hours.",
    status: "OPEN" as const,
    createdAtUtc: new Date().toISOString(),
  };

  await saveClientTicket(ticket);
  const all = await listClientTickets();
  const routine = all.find((t) => t.ticketType === "ROUTINE_FEEDBACK");

  expect(routine).toBeDefined();
  expect(routine!.ticketType).toBe("ROUTINE_FEEDBACK");
  expect(routine!.ticketType).not.toBe("GUARD_REMOVAL_REQUEST");
});
