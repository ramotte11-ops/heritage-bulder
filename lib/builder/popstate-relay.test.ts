// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { guardPopstate, installPopstateRelay } from "./popstate-relay";

describe("popstate relay", () => {
  it("installed first, it is heard before the router's listener and can stop it; without a guard it does nothing", () => {
    installPopstateRelay();
    installPopstateRelay();
    const router = vi.fn();
    window.addEventListener("popstate", router);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router).toHaveBeenCalledTimes(1);

    const guard = vi.fn((event: PopStateEvent) => event.stopImmediatePropagation());
    const release = guardPopstate(guard);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(guard).toHaveBeenCalledTimes(1);
    expect(router).toHaveBeenCalledTimes(1);

    release();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router).toHaveBeenCalledTimes(2);
    window.removeEventListener("popstate", router);
  });
});
