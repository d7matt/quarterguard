import { createId } from "./id";

const KEY = "zamu_device_id";

/**
 * A stable id for this installation. The database requires
 * (company_id, device_id, sequence_number) to be unique, so phones must not share one.
 */
export function getDeviceId(): string {
  if (typeof localStorage === "undefined") return "test-device";
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = createId();
    localStorage.setItem(KEY, id);
  }
  return id;
}
