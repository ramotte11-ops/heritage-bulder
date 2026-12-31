import * as actions from "./actions";
import type { PartnerActions } from "./PartnerViews";

/** Les actions réelles, réunies pour les pages gardées. */
export const partnerActions: PartnerActions = { ...actions };
export const pageNumber = (value: string | string[] | undefined): number => (typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1);
/** Le jour à Paris, « AAAA-MM-JJ ». */
export const parisToday = (): string => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
