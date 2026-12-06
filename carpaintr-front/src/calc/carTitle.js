/**
 * Display title of a calculation's car: "make model", else the body type (calculations started
 * by car type have no make/model), else "Unknown". `str` is the localization function.
 */
export function carTitleOf(car, str) {
  return (
    [car?.make, car?.model].filter((value) => typeof value === "string" && value).join(" ") ||
    str(car?.bodyType ?? "") ||
    str("Unknown")
  );
}
