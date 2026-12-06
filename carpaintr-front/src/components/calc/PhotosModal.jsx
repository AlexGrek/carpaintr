import { useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Loader, Message, Modal } from "rsuite";
import { useMediaQuery } from "react-responsive";
import { Camera, ChevronLeft, ChevronRight, Copy, ExternalLink, Trash2 } from "lucide-react";
import { registerTranslations, useLocale } from "../../localization/LocaleContext";
import { absolutePhotoUrl } from "../../utils/calcPhotos";

registerTranslations("ua", {
  "Photos": "Фото",
  "Add photos": "Додати фото",
  "No photos yet": "Фото ще немає",
  "Add photos of the car to this calculation.": "Додайте фото авто до цього розрахунку.",
  "Photo limit reached:": "Досягнуто ліміт фото:",
  "Could not upload:": "Не вдалося завантажити:",
  "Could not load photos": "Не вдалося завантажити фото",
  "Unsupported image": "Непідтримуване зображення",
  "Uploading photo...": "Завантаження фото...",
  "Delete photo": "Видалити фото",
  "Yes, delete": "Так, видалити",
  "Delete this photo? Its link will stop working.": "Видалити це фото? Посилання на нього перестане працювати.",
  "Copy link": "Копіювати посилання",
  "Link copied": "Посилання скопійовано",
  "Select the link and copy it manually": "Виділіть посилання та скопіюйте вручну",
  "Open full size": "Відкрити повнорозмірне",
  "Previous photo": "Попереднє фото",
  "Next photo": "Наступне фото",
  "Anyone with the link can view this photo.": "Будь-хто з посиланням може переглянути це фото.",
});

/**
 * Photo management for one calculation: thumbnail grid, add, and a single-photo viewer with the
 * shareable permalink and delete. Assigning a photo to a car part is not offered yet.
 *
 * `library` is the result of `useCalcPhotos`.
 */
const PhotosModal = ({ open, onClose, library }) => {
  const { str } = useLocale();
  const isMobile = useMediaQuery({ maxWidth: 767 });
  const fileInput = useRef(null);
  const [viewIndex, setViewIndex] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState(null);

  const { photos, count, max, loading, loadError, uploading, busy, full, add, remove } = library;
  const photo = viewIndex === null ? null : (photos[viewIndex] ?? null);

  const handleClose = () => {
    setViewIndex(null);
    setConfirmingDelete(false);
    setNotice(null);
    onClose();
  };

  const openPhoto = (index) => {
    setViewIndex(index);
    setConfirmingDelete(false);
    setCopied(false);
  };

  const handleFiles = async (event) => {
    const files = Array.from(event.target.files ?? []);
    // Reset so choosing the same file again still fires onChange.
    event.target.value = "";
    if (!files.length) return;
    setNotice(null);
    const { failed, skipped } = await add(files);
    const problems = [];
    if (failed.length) {
      const names = failed
        .map(({ name, message }) => `${name} (${message === "Unsupported image" ? str(message) : message})`)
        .join(", ");
      problems.push(`${str("Could not upload:")} ${names}`);
    }
    if (skipped) problems.push(`${str("Photo limit reached:")} ${max}`);
    if (problems.length) setNotice({ type: "warning", text: problems.join(" ") });
  };

  const handleDelete = async () => {
    if (!photo) return;
    setDeleting(true);
    try {
      await remove(photo.id);
      setViewIndex(null);
      setConfirmingDelete(false);
    } catch (error) {
      setNotice({ type: "error", text: error.message });
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async () => {
    if (!photo) return;
    try {
      await navigator.clipboard.writeText(absolutePhotoUrl(photo));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API needs a secure context; the link is also shown in a selectable field.
      setNotice({ type: "info", text: str("Select the link and copy it manually") });
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size={isMobile ? "full" : "md"}
      data-testid="calc-photos-modal"
    >
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <Camera size={20} />
            {str("Photos")}
            <span
              className="rounded-full bg-slate-100 px-2 py-0.5 text-sm font-medium text-slate-600"
              data-testid="calc-photos-counter"
            >
              {count} / {max}
            </span>
          </span>
        </Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {notice && (
          <Message
            type={notice.type}
            showIcon
            closable
            onClose={() => setNotice(null)}
            className="mb-3"
            data-testid="calc-photos-notice"
          >
            {notice.text}
          </Message>
        )}
        {loadError && (
          <Message type="error" showIcon className="mb-3" data-testid="calc-photos-load-error">
            {str("Could not load photos")}: {loadError}
          </Message>
        )}

        {photo ? (
          <div className="flex flex-col gap-3" data-testid="calc-photo-viewer">
            <img
              src={photo.url}
              alt={photo.fileName}
              data-testid="calc-photo-viewer-image"
              className="mx-auto max-h-[60vh] w-auto max-w-full rounded-lg object-contain"
            />
            <div className="flex items-center justify-between gap-2">
              <Button
                appearance="subtle"
                onClick={() => setViewIndex(null)}
                data-testid="calc-photo-back-button"
              >
                <span className="inline-flex items-center gap-1">
                  <ChevronLeft size={16} /> {str("Back")}
                </span>
              </Button>
              <div className="flex items-center gap-1">
                <Button
                  appearance="subtle"
                  size="sm"
                  disabled={viewIndex === 0}
                  onClick={() => openPhoto(viewIndex - 1)}
                  aria-label={str("Previous photo")}
                  data-testid="calc-photo-prev-button"
                >
                  <ChevronLeft size={16} />
                </Button>
                <span className="text-sm text-slate-500" data-testid="calc-photo-position">
                  {viewIndex + 1} / {photos.length}
                </span>
                <Button
                  appearance="subtle"
                  size="sm"
                  disabled={viewIndex >= photos.length - 1}
                  onClick={() => openPhoto(viewIndex + 1)}
                  aria-label={str("Next photo")}
                  data-testid="calc-photo-next-button"
                >
                  <ChevronRight size={16} />
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {/* Stacked on phones: side by side the link field would show ~10 characters. */}
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  readOnly
                  value={absolutePhotoUrl(photo)}
                  onFocus={(event) => event.target.select()}
                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-sm text-slate-700"
                  data-testid="calc-photo-link-input"
                />
                <Button onClick={handleCopy} data-testid="calc-photo-copy-link-button">
                  <span className="inline-flex items-center gap-1.5">
                    <Copy size={16} /> {copied ? str("Link copied") : str("Copy link")}
                  </span>
                </Button>
              </div>
              <p className="text-xs text-slate-500">{str("Anyone with the link can view this photo.")}</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <a
                href={photo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
                data-testid="calc-photo-open-link"
              >
                <ExternalLink size={14} /> {str("Open full size")}
              </a>
              {confirmingDelete ? (
                <div className="flex flex-wrap items-center gap-2" data-testid="calc-photo-delete-confirm">
                  <span className="text-sm text-slate-700">
                    {str("Delete this photo? Its link will stop working.")}
                  </span>
                  <Button
                    color="red"
                    appearance="primary"
                    size="sm"
                    loading={deleting}
                    onClick={handleDelete}
                    data-testid="calc-photo-delete-confirm-button"
                  >
                    {str("Yes, delete")}
                  </Button>
                  <Button
                    appearance="subtle"
                    size="sm"
                    disabled={deleting}
                    onClick={() => setConfirmingDelete(false)}
                    data-testid="calc-photo-delete-cancel-button"
                  >
                    {str("Cancel")}
                  </Button>
                </div>
              ) : (
                <Button
                  color="red"
                  appearance="ghost"
                  size="sm"
                  onClick={() => setConfirmingDelete(true)}
                  data-testid="calc-photo-delete-button"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Trash2 size={14} /> {str("Delete photo")}
                  </span>
                </Button>
              )}
            </div>
          </div>
        ) : loading ? (
          <Loader center size="md" data-testid="calc-photos-loading" />
        ) : photos.length === 0 && uploading.length === 0 ? (
          <div className="py-8 text-center text-slate-500" data-testid="calc-photos-empty">
            <Camera size={32} className="mx-auto mb-2 opacity-60" />
            <div className="font-medium">{str("No photos yet")}</div>
            <div className="text-sm">{str("Add photos of the car to this calculation.")}</div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-testid="calc-photos-grid">
            {photos.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openPhoto(index)}
                className="aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                data-testid={`calc-photo-tile-${item.id}`}
              >
                <img
                  src={item.url}
                  alt={item.fileName}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
            {uploading.map((name, index) => (
              <div
                key={`uploading-${index}-${name}`}
                className="relative flex aspect-square items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50"
                title={str("Uploading photo...")}
                data-testid="calc-photo-uploading-tile"
              >
                <Loader size="sm" />
              </div>
            ))}
          </div>
        )}
      </Modal.Body>

      <Modal.Footer>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFiles}
          data-testid="calc-photos-file-input"
        />
        {full && (
          <span className="mr-3 text-sm text-slate-500" data-testid="calc-photos-limit-note">
            {str("Photo limit reached:")} {max}
          </span>
        )}
        <Button
          appearance="primary"
          disabled={full || busy}
          loading={busy}
          onClick={() => fileInput.current?.click()}
          data-testid="calc-photos-add-button"
        >
          <span className="inline-flex items-center gap-1.5">
            <Camera size={16} /> {str("Add photos")}
          </span>
        </Button>
        <Button appearance="subtle" onClick={handleClose} data-testid="calc-photos-close-button">
          {str("Close")}
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

PhotosModal.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  library: PropTypes.shape({
    photos: PropTypes.arrayOf(PropTypes.object).isRequired,
    count: PropTypes.number.isRequired,
    max: PropTypes.number.isRequired,
    loading: PropTypes.bool.isRequired,
    loadError: PropTypes.string,
    uploading: PropTypes.arrayOf(PropTypes.string).isRequired,
    busy: PropTypes.bool.isRequired,
    full: PropTypes.bool.isRequired,
    add: PropTypes.func.isRequired,
    remove: PropTypes.func.isRequired,
  }).isRequired,
};

export default PhotosModal;
