import { useState } from "react";
import PropTypes from "prop-types";
import { Button } from "rsuite";
import { Camera, Car } from "lucide-react";
import { registerTranslations, useLocale } from "../../localization/LocaleContext";
import { carTitleOf } from "../../calc/carTitle";
import { useCalcPhotos } from "./useCalcPhotos";
import PhotosModal from "./PhotosModal";

registerTranslations("ua", {
  "Open photos": "Відкрити фото",
});

/**
 * Header shown above every calculation tab except the first: the car (make, model, year) and a
 * camera button that opens the photo manager. Owns the photo state so the badge count and the
 * modal share it, and it survives switching between tabs.
 */
const CalcStageHeader = ({ stageData }) => {
  const { str } = useLocale();
  const [open, setOpen] = useState(false);
  const car = stageData?.car ?? {};
  const library = useCalcPhotos(stageData?.calculationId, car.storeFileName);
  const year = car.year ? String(car.year) : null;

  return (
    <>
      <div
        className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm"
        data-testid="calc-stage-header"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
          <Car size={20} />
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div
            className="truncate text-sm font-semibold text-slate-900 first-letter:uppercase"
            data-testid="calc-stage-header-title"
          >
            {carTitleOf(car, str)}
          </div>
          {year && (
            <span
              className="mt-0.5 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
              data-testid="calc-stage-header-year"
            >
              {year}
            </span>
          )}
        </div>
        <div className="relative shrink-0">
          <Button
            appearance="ghost"
            onClick={() => setOpen(true)}
            disabled={!stageData?.calculationId}
            aria-label={str("Open photos")}
            data-testid="calc-photos-button"
          >
            <Camera size={20} />
          </Button>
          {library.count > 0 && (
            <span
              className="pointer-events-none absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-[11px] font-semibold text-white"
              data-testid="calc-photos-count"
            >
              {library.count}
            </span>
          )}
        </div>
      </div>
      <PhotosModal open={open} onClose={() => setOpen(false)} library={library} />
    </>
  );
};

CalcStageHeader.propTypes = {
  stageData: PropTypes.shape({
    calculationId: PropTypes.string,
    car: PropTypes.shape({
      make: PropTypes.string,
      model: PropTypes.string,
      year: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      bodyType: PropTypes.string,
      storeFileName: PropTypes.string,
    }),
  }),
};

export default CalcStageHeader;
