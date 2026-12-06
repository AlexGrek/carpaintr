import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_MAX_PHOTOS, deletePhoto, listPhotos, uploadPhoto } from "../../utils/calcPhotos";
import { prepareImage } from "../../utils/imageResize";

/**
 * Photos of one calculation, keyed by its `calculationId` (which exists from the moment the
 * calculation is created, so photos can be attached before the first save).
 *
 * `add(files)` processes files one at a time: resize in the browser, then upload. It resolves to
 * `{ added, failed: [{ name, message }], skipped }` so the caller can report what happened.
 */
export function useCalcPhotos(calculationId, storeFileName) {
  const [photos, setPhotos] = useState([]);
  const [max, setMax] = useState(DEFAULT_MAX_PHOTOS);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  // Names of files currently being resized/uploaded, shown as placeholder tiles.
  const [uploading, setUploading] = useState([]);

  // Latest values for use inside async loops without re-creating callbacks.
  const latest = useRef({ calculationId, storeFileName, count: 0, max });
  latest.current = { calculationId, storeFileName, count: photos.length, max };

  useEffect(() => {
    if (!calculationId) return undefined;
    let cancelled = false;
    setPhotos([]);
    setUploading([]);
    setLoadError(null);
    setLoading(true);
    listPhotos(calculationId)
      .then((result) => {
        if (cancelled) return;
        setPhotos(result.photos ?? []);
        setMax(result.max ?? DEFAULT_MAX_PHOTOS);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [calculationId]);

  const add = useCallback(async (files) => {
    const startedFor = latest.current.calculationId;
    const stillCurrent = () => latest.current.calculationId === startedFor;
    const outcome = { added: 0, failed: [], skipped: 0 };
    const queue = Array.from(files);
    let count = latest.current.count;

    for (const [index, file] of queue.entries()) {
      if (count >= latest.current.max) {
        outcome.skipped = queue.length - index;
        break;
      }
      setUploading((names) => [...names, file.name]);
      try {
        const { blob, fileName } = await prepareImage(file);
        const photo = await uploadPhoto(startedFor, blob, fileName, latest.current.storeFileName);
        count += 1;
        outcome.added += 1;
        if (stillCurrent()) setPhotos((current) => [...current, photo]);
      } catch (error) {
        // 409: the server's cap is reached (another tab/device): stop and count the rest as skipped.
        if (error.status === 409) {
          outcome.skipped = queue.length - index;
          break;
        }
        outcome.failed.push({ name: file.name, message: error.message });
      } finally {
        if (stillCurrent()) {
          setUploading((names) => {
            const position = names.indexOf(file.name);
            return position < 0 ? names : names.filter((_, i) => i !== position);
          });
        }
      }
    }
    return outcome;
  }, []);

  const remove = useCallback(async (photoId) => {
    const target = latest.current.calculationId;
    await deletePhoto(target, photoId);
    if (latest.current.calculationId === target) {
      setPhotos((current) => current.filter((photo) => photo.id !== photoId));
    }
  }, []);

  return {
    photos,
    count: photos.length,
    max,
    loading,
    loadError,
    uploading,
    busy: uploading.length > 0,
    full: photos.length >= max,
    add,
    remove,
  };
}
