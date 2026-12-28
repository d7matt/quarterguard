import { beforeEach, describe, expect, it } from "vitest";
import {
  appendCcLine,
  exceptionAlertText,
  getCommandCenterContacts,
  isUserCcOnAlert,
  resolveEscalationRouting,
  setCommandCenterPhones,
} from "./whatsapp";
import {
  companyCommandCenterFromRow,
  regionFromRow,
  regionToRow,
  zoneFromRow,
  zoneToRow,
} from "../storage/cloudMapping";
import type { Region, Zone } from "../types/domain";

describe("V4.6.1 3-Number Command Center + Division/Regional CC Routing", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const regions: Region[] = [
    {
      id: "reg-central",
      companyId: "comp-1",
      name: "Central Region",
      regionalManagerName: "Grace Namukasa",
      regionalManagerPhone: "+256701000222",
      updatedAt: "2026-12-28T08:00:00.000Z",
    },
  ];

  const zones: Zone[] = [
    {
      id: "zone-kampala-east",
      companyId: "comp-1",
      regionId: "reg-central",
      name: "Kampala East Division",
      managerName: "David Okello",
      managerPhone: "+256701000111",
      updatedAt: "2026-12-28T08:00:00.000Z",
    },
  ];

  it("stores up to 3 Command Center numbers with #1 as primary default", () => {
    const saved = setCommandCenterPhones({
      dutyOfficerPhone: "+256 700 111 111",
      commandCenterPhone2: "+256 700 222 222",
      commandCenterPhone3: "+256 700 333 333",
    });
    expect(saved).toBe(true);

    const contacts = getCommandCenterContacts();
    expect(contacts).toHaveLength(3);
    expect(contacts[0]).toMatchObject({ slot: 1, phone: "+256700111111", isPrimary: true });
    expect(contacts[1]).toMatchObject({ slot: 2, phone: "+256700222222", isPrimary: false });
    expect(contacts[2]).toMatchObject({ slot: 3, phone: "+256700333333", isPrimary: false });
  });

  it("routes by default to Command Center #1 and attaches Division + Regional Manager CC", () => {
    setCommandCenterPhones({
      dutyOfficerPhone: "+256700111111",
      commandCenterPhone2: "+256700222222",
      commandCenterPhone3: "+256700333333",
    });

    const plan = resolveEscalationRouting({
      site: { zoneId: "zone-kampala-east", regionId: "reg-central" },
      zones,
      regions,
    });

    expect(plan.primaryPhone).toBe("+256700111111");
    expect(plan.backups.map((b) => b.phone)).toEqual(["+256700222222", "+256700333333"]);
    expect(plan.ccRecipients).toHaveLength(2);
    expect(plan.ccLine).toContain("David Okello");
    expect(plan.ccLine).toContain("Grace Namukasa");
    expect(plan.ccLine).toContain("CC:");
  });

  it("derives the region from the zone when site.regionId is omitted", () => {
    const plan = resolveEscalationRouting({
      site: { zoneId: "zone-kampala-east" },
      zones,
      regions,
      fallbackPrimaryPhone: "+256700999999",
    });

    expect(plan.primaryPhone).toBe("+256700999999");
    expect(plan.ccRecipients.map((r) => r.role)).toEqual([
      "DIVISION_MANAGER",
      "REGIONAL_MANAGER",
    ]);
  });

  it("attaches CC line to critical exception and SOS alert text", () => {
    const ccLine = "CC: David Okello (District/Division Manager, +256701000111) & Grace Namukasa (Regional Manager, +256701000222)";
    const text = exceptionAlertText({
      brandName: "Zamu",
      siteName: "Ntinda Retail Park",
      category: "GUARD_ABSENT",
      occurredAtUtc: "2026-12-28T08:00:00.000Z",
      ccLine,
    });
    expect(text).toContain(ccLine);
    expect(appendCcLine("SOS Panic!", ccLine)).toBe(`SOS Panic!\n${ccLine}`);
  });

  it("computes CC visibility badges for Division and Regional Managers", () => {
    expect(
      isUserCcOnAlert("MANAGER", "zone-kampala-east", null, { zoneId: "zone-kampala-east", regionId: "reg-central" }),
    ).toEqual({ isCc: true, badge: "CC: Division Manager" });

    expect(
      isUserCcOnAlert("REGIONAL_MANAGER", null, "reg-central", { zoneId: "zone-kampala-east", regionId: "reg-central" }),
    ).toEqual({ isCc: true, badge: "CC: Regional Manager" });

    expect(
      isUserCcOnAlert("MANAGER", "zone-other", null, { zoneId: "zone-kampala-east", regionId: "reg-central" }),
    ).toEqual({ isCc: false, badge: "" });
  });

  it("maps Region, Zone, and Company Command Center cloud rows cleanly", () => {
    const regRow = regionToRow(regions[0], "comp-1");
    expect(regRow.regional_manager_name).toBe("Grace Namukasa");
    expect(regRow.regional_manager_phone).toBe("+256701000222");
    expect(regionFromRow(regRow)).toMatchObject({
      id: "reg-central",
      regionalManagerName: "Grace Namukasa",
      regionalManagerPhone: "+256701000222",
    });

    const zRow = zoneToRow(zones[0], "comp-1");
    expect(zRow.manager_name).toBe("David Okello");
    expect(zRow.manager_phone).toBe("+256701000111");
    expect(zoneFromRow(zRow)).toMatchObject({
      id: "zone-kampala-east",
      managerName: "David Okello",
      managerPhone: "+256701000111",
    });

    expect(
      companyCommandCenterFromRow({
        duty_officer_phone: "+256700111111",
        command_center_phone_2: "+256700222222",
        command_center_phone_3: "+256700333333",
      }),
    ).toEqual({
      dutyOfficerPhone: "+256700111111",
      commandCenterPhone2: "+256700222222",
      commandCenterPhone3: "+256700333333",
    });
  });
});
