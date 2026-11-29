import { describe, expect, it } from "vitest";
import { notifTarget } from "./notifTarget";
describe("notifTarget", () => {
  it("يوجّه كل نوع لصفحته", () => {
    expect(notifTarget("new_order")).toBe("orders");
    expect(notifTarget("low_stock")).toBe("inventory");
    expect(notifTarget("out_stock")).toBe("inventory");
    expect(notifTarget("new_subscription")).toBe("subscription-requests");
  });
  it("نوع غير معروف أو فارغ يفتح مركز التنبيهات", () => {
    expect(notifTarget("whatever")).toBe("alerts"); expect(notifTarget(null)).toBe("alerts"); expect(notifTarget(undefined)).toBe("alerts"); expect(notifTarget("constructor")).toBe("alerts");
  });
});
