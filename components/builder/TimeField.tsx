"use client";

import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import styles from "./TimeField.module.css";

/**
 * UX-F — an hour and its minutes, as two ordinary lists.
 *
 * Android draws the clock of `<input type="time">` itself, in a window no
 * page can size or style: with a large text setting, its « Définir » button
 * is cut. A list opens in the phone's plain picker, works from the keyboard,
 * and reads the same in every browser.
 *
 * The value stays what it was: `"HH:MM"` (24 h), or `""` when no hour is
 * chosen. The minutes start at 00, so a time is never left half-chosen.
 */
export function TimeField({ id, language, value, disabled, onChange }: {
  /** The hour's own id: the field's `<label>` names it. */
  id: string;
  language: Language;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [hour = "", minute = ""] = value === "" ? [] : value.split(":");
  return (
    <div className={styles.row}>
      <select
        id={id}
        className={styles.list}
        value={hour}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === "" ? "" : `${event.target.value}:${minute || "00"}`)}
      >
        <option value="">–</option>
        {HOURS.map((option) => (
          <option key={option} value={option}>
            {hourLabel(Number(option), language)}
          </option>
        ))}
      </select>
      <select
        id={`${id}-minutes`}
        aria-label={translate(language, "ceremony.minutesLabel")}
        className={styles.list}
        value={minute}
        disabled={disabled || hour === ""}
        onChange={(event) => onChange(`${hour}:${event.target.value}`)}
      >
        {hour === "" && <option value="">–</option>}
        {MINUTES.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

const twoDigits = (_: unknown, index: number) => String(index).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, twoDigits);
const MINUTES = Array.from({ length: 60 }, twoDigits);

/** As the tribute writes it (`formatCeremonyClock`): 14 h, 14, 2 PM. */
function hourLabel(hour: number, language: Language): string {
  if (language === "fr") return `${hour} h`;
  if (language === "es") return String(hour);
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour >= 12 ? "PM" : "AM"}`;
}
