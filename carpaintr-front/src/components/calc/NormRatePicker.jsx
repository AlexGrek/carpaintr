import { useLocale, registerTranslations } from "../../localization/LocaleContext";
import { BASE_RATE_ID } from "../../calc/normRates";
import "./NormRatePicker.css";

registerTranslations("ua", {
  "Inherited rate": "Успадкована",
  "Base rate": "Базова",
});

// Native select keeps the long list inexpensive on phones and accessible.
// `compact` renders a chip-sized select without a visible label, for table
// captions and part headers.
export default function NormRatePicker({ rates, value, onChange, label, testId, compact = false }) {
  const { str } = useLocale();
  if (!rates) return null;
  const selected = value === BASE_RATE_ID || rates.additional.some((rate) => rate.id === value) ? value : "";
  const options = (
    <>
      <option value="">{str(compact ? "Inherited rate" : "Use inherited labor rate")}</option>
      <option value={BASE_RATE_ID}>{str(compact ? "Base rate" : "Base labor rate")} — {rates.base} {rates.currency}</option>
      {rates.additional.map((rate) => (
        <option key={rate.id} value={rate.id}>{rate.name} — {rate.amount} {rates.currency}</option>
      ))}
    </>
  );
  if (compact) {
    return (
      <select value={selected} onChange={(event) => onChange(event.target.value || null)}
        aria-label={str(label)} title={str(label)}
        className={`calc-rate-chip${selected ? " is-set" : ""}`}
        onClick={(event) => event.stopPropagation()}
        data-testid={testId}>
        {options}
      </select>
    );
  }
  return (
    <label className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <span>{str(label)}</span>
      <select value={selected} onChange={(event) => onChange(event.target.value || null)}
        className="max-w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
        data-testid={testId}>
        {options}
      </select>
    </label>
  );
}
