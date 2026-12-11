import { useEffect, useRef, useState } from "react";
import { isArray, isObjectLike } from "lodash";
import { authFetch } from "../utils/authFetch";
import { findCatalogKey } from "../utils/vehicleCatalog";

const EMPTY = {};

const fetchJsonOrNull = async (url) => {
  try {
    const response = await authFetch(url);
    return response.ok ? await response.json() : null;
  } catch (e) {
    console.error(e);
    return null; // autocomplete is optional — never block manual entry
  }
};

/**
 * Catalog data for autocompleting free-text make/model fields.
 * Loads the make list once; as soon as `makeText` matches a catalog make
 * (case-insensitively), loads that make's models. Models are cached per make
 * for the lifetime of the component.
 */
export default function useVehicleCatalog(makeText) {
  const [makes, setMakes] = useState([]);
  const [models, setModels] = useState({ make: null, data: {} });
  const modelCache = useRef(new Map());

  useEffect(() => {
    let cancelled = false;
    fetchJsonOrNull("/api/v1/user/carmakes").then((data) => {
      if (!cancelled && isArray(data)) setMakes(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const matchedMake = findCatalogKey(makeText, makes);

  useEffect(() => {
    if (!matchedMake) return;
    const cached = modelCache.current.get(matchedMake);
    if (cached) {
      setModels({ make: matchedMake, data: cached });
      return;
    }
    let cancelled = false;
    fetchJsonOrNull(`/api/v1/user/carmodels/${encodeURIComponent(matchedMake)}`).then(
      (data) => {
        if (cancelled || !isObjectLike(data)) return;
        modelCache.current.set(matchedMake, data);
        setModels({ make: matchedMake, data });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [matchedMake]);

  return {
    makes,
    matchedMake,
    // never offer models of a make that no longer matches the typed text
    models: matchedMake && models.make === matchedMake ? models.data : EMPTY,
  };
}
