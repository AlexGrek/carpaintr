// FilesystemBrowser.jsx
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Input,
  IconButton,
  InputGroup,
  Loader,
  Dropdown,
  Modal,
  Button,
} from "rsuite";
import {
  RefreshCw,
  Plus,
  ChevronLeft,
  X,
  History,
  FileUp,
  Table,
  Atom,
  FileHeart,
} from "lucide-react";
import styled, { keyframes, css } from "styled-components";
import { authFetch } from "../../utils/authFetch";
import DirectoryViewTable from "./DirectoryViewTable";
import FileEditor from "./FileEditor";
import CommitHistoryDrawer from "./CommitHistoryDrawer";
import { mergeFileTrees, ORIGIN_DEFAULT, ORIGIN_OVERRIDDEN } from "./mergeFileTrees";
import {
  useLocale,
  registerTranslations,
} from "../../localization/LocaleContext";

// Translations remain unchanged
registerTranslations("ua", {
  "Create functionality coming soon!": "На стадії розробки",
  "Upload File": "Завантажити файл",
  "Create Table": "Створити таблицю",
  "Create Data Source": "Створити джерело даних",
  Create: "Створити",
  Cancel: "Скасувати",
  "File Name": "Ім'я файлу",
  "Drop files here to upload": "Перетягніть файли сюди для завантаження",
  "File uploaded successfully": "Файл успішно завантажено",
  "Failed to upload file": "Не вдалося завантажити файл",
  "File created successfully": "Файл успішно створено",
  "Failed to create file": "Не вдалося створити файл",
  "Create Processor": "Створити процесор",
});

// Styled-components and keyframes remain unchanged
const slideInRight = keyframes`
  from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; }
`;
const slideOutLeft = keyframes`
  from { transform: translateX(0); opacity: 1; } to { transform: translateX(-100%); opacity: 0; }
`;
const slideInLeft = keyframes`
  from { transform: translateX(-100%); opacity: 0; } to { transform: translateX(0); opacity: 1; }
`;
const slideOutRight = keyframes`
  from { transform: translateX(0); opacity: 1; } to { transform: translateX(100%); opacity: 0; }
`;

const AnimationContainer = styled.div`
  position: absolute;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
  animation-duration: 0.3s;
  animation-fill-mode: forwards;
  animation-timing-function: ease-out;
  ${(props) =>
    props.$animateIn &&
    props.$direction === "right" &&
    css`
      animation-name: ${slideInRight};
    `}
  ${(props) =>
    !props.$animateIn &&
    props.$direction === "left" &&
    css`
      animation-name: ${slideOutLeft};
    `}
  ${(props) =>
    props.$animateIn &&
    props.$direction === "left" &&
    css`
      animation-name: ${slideInLeft};
    `}
  ${(props) =>
    !props.$animateIn &&
    props.$direction === "right" &&
    css`
      animation-name: ${slideOutRight};
    `}
  z-index: ${(props) => (props.$isNew ? 1 : 0)};
  display: flex;
  flex-direction: column;
`;

const UploaderContainer = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  border: 2px dashed #a0a0a0;
  border-radius: 8px;
  background-color: #f9f9f9;
  color: #a0a0a0;
  font-size: 1.2rem;
  transition: background-color 0.2s;
  ${(props) =>
    props.$isDragActive &&
    css`
      background-color: #e0e0e0;
      border-color: #606060;
    `}
`;

const toRows = (directory) =>
  (directory?.children ?? []).map((child) => {
    const isFile = "File" in child;
    const name = isFile ? child.File.name : child.Directory.name;
    return {
      name,
      label: name,
      isFile,
      value: isFile ? name : undefined,
      origin: child.origin,
    };
  });

const findDirectory = (tree, path) => {
  let directory = tree?.Directory;
  for (const part of path) {
    directory = directory?.children?.find(
      (c) => "Directory" in c && c.Directory.name === part,
    )?.Directory;
  }
  return directory;
};

const fetchTree = async (endpoint) => {
  const response = await authFetch(`/api/v1/${endpoint}`);
  if (!response.ok) throw new Error(response.statusText);
  return response.json();
};

// `filesystem` holds the editor endpoints. With `filesystem.defaults` set, the
// default files are merged under the writable ones into a single tree.
const FilesystemBrowser = ({ filesystem }) => {
  const { str } = useLocale();
  const [searchParams, setSearchParams] = useSearchParams();

  // Component state
  const [currentPath, setCurrentPath] = useState([]);
  const [directoryData, setDirectoryData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [viewingFile, setViewingFile] = useState(null);

  // UI/Animation state
  const [animationDirection, setAnimationDirection] = useState("none");
  const [prevDisplayedData, setPrevDisplayedData] = useState(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [showCommitsDrawer, setShowCommitsDrawer] = useState(false);

  // Upload/Create state
  const [isDragging, setIsDragging] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFileType, setNewFileType] = useState(null);
  const [newFileName, setNewFileName] = useState("");
  const fileInputRef = useRef(null);
  const initialPathApplied = useRef(false);
  const navigate = useNavigate();

  const currentDirectory = useMemo(
    () => findDirectory(directoryData, currentPath),
    [directoryData, currentPath],
  );
  const displayedData = useMemo(
    () => toRows(currentDirectory),
    [currentDirectory],
  );
  const openFile = displayedData.find((r) => r.isFile && r.name === viewingFile);
  const isDefaultFile = openFile?.origin === ORIGIN_DEFAULT;

  // --- DATA FETCHING AND STATE INITIALIZATION ---

  // Effect 2: Sync component state back to URL query parameters
  useEffect(() => {
    if (!initialPathApplied.current) {
      return;
    }
    const newParams = new URLSearchParams();
    const pathParts = [...currentPath];
    if (viewingFile) {
      pathParts.push(viewingFile);
    }

    if (pathParts.length > 0) {
      newParams.set("path", pathParts.join("/"));
    }

    // Update URL only if it has changed, preventing re-renders.
    if (searchParams.toString() !== newParams.toString()) {
      setSearchParams(newParams, { replace: true });
    }
  }, [currentPath, viewingFile, searchParams, setSearchParams]);

  const fetchData = useCallback(
    async (isRefresh = false) => {
      if (!isRefresh) setViewingFile(null);
      setLoading(true);
      setError(null);
      try {
        const { listEndpoint, defaults } = filesystem;
        const [own, base] = await Promise.all([
          fetchTree(listEndpoint),
          defaults ? fetchTree(defaults.listEndpoint) : null,
        ]);
        setDirectoryData(defaults ? mergeFileTrees(base, own) : own);
        initialPathApplied.current = false; // Allow path to be re-evaluated from URL
      } catch (err) {
        setError(
          "Failed to fetch data. Please check the network and endpoints.",
        );
        console.error(err);
      } finally {
        setLoading(false);
      }
    },
    [filesystem],
  );

  // Effect 3: Fetch data on mount
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Effect 4: Set the current path and viewing file from URL after data loads
  useEffect(() => {
    if (!directoryData || initialPathApplied.current) return;

    const pathFromUrl = searchParams.get("path");
    if (!pathFromUrl) {
      setCurrentPath([]);
      setViewingFile(null);
      initialPathApplied.current = true;
      return;
    }

    const segments = pathFromUrl.split("/").filter(Boolean);
    if (segments.length === 0) {
      initialPathApplied.current = true;
      return;
    }

    let currentLevel = directoryData.Directory;
    let pathIsValid = true;

    for (let i = 0; i < segments.length - 1; i++) {
      const nextDir = currentLevel.children?.find(
        (c) => "Directory" in c && c.Directory.name === segments[i],
      );
      if (nextDir) {
        currentLevel = nextDir.Directory;
      } else {
        pathIsValid = false;
        break;
      }
    }

    if (pathIsValid) {
      const lastSegment = segments.at(-1);
      const fileMatch = currentLevel.children?.find(
        (c) => "File" in c && c.File.name === lastSegment,
      );
      if (fileMatch) {
        setCurrentPath(segments.slice(0, -1));
        setViewingFile(lastSegment);
      } else {
        const dirMatch = currentLevel.children?.find(
          (c) => "Directory" in c && c.Directory.name === lastSegment,
        );
        if (dirMatch) {
          setCurrentPath(segments);
          setViewingFile(null);
        } else {
          setCurrentPath([]);
          setViewingFile(null);
        }
      }
    } else {
      setCurrentPath([]);
      setViewingFile(null);
    }
    initialPathApplied.current = true;
  }, [directoryData, searchParams]);

  const displayPath = directoryData
    ? `/${directoryData.Directory.name}/${currentPath.join("/")}`.replace(
        /\/\/+/g,
        "/",
      )
    : "/";
  const formattedDisplayPath =
    displayPath.length > 1 && displayPath.endsWith("/")
      ? displayPath.slice(0, -1)
      : displayPath;
  const fullFilePath = viewingFile
    ? [...currentPath, viewingFile].join("/")
    : currentPath.join("/");

  // --- UPLOAD AND FILE CREATION LOGIC (Unchanged) ---
  const handleFileUpload = async (files) => {
    if (!filesystem.uploadEndpoint) {
      setError(str("Upload endpoint not configured."));
      return;
    }
    setLoading(true);
    const uploadPath = currentPath.join("/");
    for (const file of files) {
      const formData = new FormData();
      formData.append("file", file);
      const filePath = uploadPath ? `${uploadPath}/${file.name}` : file.name;
      try {
        const response = await authFetch(
          `/api/v1/${filesystem.uploadEndpoint}/${encodeURIComponent(filePath)}`,
          { method: "POST", body: formData },
        );
        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || "Unknown upload error");
        }
      } catch (err) {
        setError(`${str("Failed to upload file")}: ${err.message}`);
      }
    }
    await fetchData(true);
    setLoading(false);
  };

  const handleCreateFile = async () => {
    if (!newFileName || !newFileType || !filesystem.uploadEndpoint)
      return;
    setLoading(true);
    setShowCreateModal(false);
    const extension = `.${newFileType}`;
    const fileNameWithExt = newFileName.endsWith(extension)
      ? newFileName
      : `${newFileName}${extension}`;
    const content = newFileType === "yaml" ? "" : '""\n';
    const file = new File([content], fileNameWithExt, {
      type: newFileType === "csv" ? "text/csv" : "application/x-yaml",
    });
    const uploadPath = currentPath.join("/");
    const filePath = uploadPath
      ? `${uploadPath}/${fileNameWithExt}`
      : fileNameWithExt;
    const formData = new FormData();
    formData.append("file", file);
    try {
      const response = await authFetch(
        `/api/v1/${filesystem.uploadEndpoint}/${encodeURIComponent(filePath)}`,
        { method: "POST", body: formData },
      );
      if (response.ok) {
        setNewFileName("");
        await fetchData(true);
      } else {
        const errorData = await response.json();
        throw new Error(errorData.error || "Unknown creation error");
      }
    } catch (err) {
      setError(`${str("Failed to create file")}: ${err.message}`);
    }
    setLoading(false);
  };

  const handleDragEnter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };
  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setTimeout(() => setIsDragging(false), 50);
  };
  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files?.length > 0) {
      handleFileUpload(e.dataTransfer.files);
      e.dataTransfer.clearData();
    }
  };
  // --- END UPLOAD LOGIC ---

  // --- NAVIGATION AND UI HANDLERS ---
  const handleDirectoryClick = (rowData) => {
    if (isAnimating) return;
    setPrevDisplayedData(displayedData);
    setAnimationDirection("right");
    setIsAnimating(true);
    setCurrentPath((prev) => [...prev, rowData.name]);
    setTimeout(() => {
      setIsAnimating(false);
      setAnimationDirection("none");
      setPrevDisplayedData(null);
    }, 300);
  };

  const handleFileClick = (fileName) => {
    if (isAnimating) return;
    setPrevDisplayedData(displayedData);
    setAnimationDirection("right");
    setIsAnimating(true);
    setViewingFile(fileName);
    setTimeout(() => {
      setIsAnimating(false);
      setAnimationDirection("none");
      setPrevDisplayedData(null);
    }, 300);
  };

  const handleFileEditorClose = () => {
    if (isAnimating) return;
    setAnimationDirection("left");
    setIsAnimating(true);
    setViewingFile(null);
    setTimeout(() => {
      setIsAnimating(false);
      setAnimationDirection("none");
    }, 300);
  };

  const handleBackOrCloseClick = () => {
    if (isAnimating) return;
    if (viewingFile) {
      handleFileEditorClose();
    } else if (currentPath.length > 0) {
      setPrevDisplayedData(displayedData);
      setAnimationDirection("left");
      setIsAnimating(true);
      setCurrentPath((prev) => prev.slice(0, prev.length - 1));
      setTimeout(() => {
        setIsAnimating(false);
        setAnimationDirection("none");
      }, 300);
    }
  };

  const handleSelect = (eventKey) => {
    if (eventKey === "upload") fileInputRef.current?.click();
    else if (eventKey === "create-table") {
      setNewFileType("csv");
      setShowCreateModal(true);
    } else if (eventKey === "create-datasource") {
      setNewFileType("yaml");
      setShowCreateModal(true);
    } else if (eventKey === "create-proc") {
      navigate("/app/create-proc");
    }
  };

  const renderMenu = () => (
    <>
      <Dropdown.Item eventKey="upload" icon={<FileUp size={16} />}>
        {str("Upload File")}
      </Dropdown.Item>
      <Dropdown.Item eventKey="create-table" icon={<Table size={16} />}>
        {str("Create Table")}
      </Dropdown.Item>
      <Dropdown.Item
        eventKey="create-datasource"
        icon={<FileHeart size={16} />}
      >
        {str("Create Data Source")}
      </Dropdown.Item>
      <Dropdown.Item eventKey="create-proc" icon={<Atom size={16} />}>
        {str("Create Processor")}
      </Dropdown.Item>
    </>
  );

  // --- RENDER ---
  return (
    <div onDragEnter={handleDragEnter}>
      <input
        type="file"
        multiple
        ref={fileInputRef}
        style={{ display: "none" }}
        onChange={(e) => handleFileUpload(e.target.files)}
      />

      {filesystem.historyEnabled && (
        <CommitHistoryDrawer
          show={showCommitsDrawer}
          onRevert={() => {
            // The open file may have changed or vanished with the revert.
            setViewingFile(null);
            fetchData(true);
          }}
          onClose={() => setShowCommitsDrawer(false)}
        />
      )}

      <Modal open={showCreateModal} onClose={() => setShowCreateModal(false)}>
        <Modal.Header>
          <Modal.Title>
            {str(newFileType === "csv" ? "Create Table" : "Create Data Source")}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <InputGroup>
            <Input
              placeholder={str("File Name")}
              value={newFileName}
              onChange={setNewFileName}
              onPressEnter={handleCreateFile}
            />
            <InputGroup.Addon>.{newFileType}</InputGroup.Addon>
          </InputGroup>
        </Modal.Body>
        <Modal.Footer>
          <Button onClick={handleCreateFile} appearance="primary">
            {str("Create")}
          </Button>
          <Button onClick={() => setShowCreateModal(false)} appearance="subtle">
            {str("Cancel")}
          </Button>
        </Modal.Footer>
      </Modal>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100vh",
          fontSize: "smaller",
          padding: 10,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 10,
            flexWrap: "nowrap",
          }}
        >
          <InputGroup
            inside
            style={{ flexGrow: 1, minWidth: 150, flexShrink: 1 }}
          >
            <InputGroup.Button
              onClick={handleBackOrCloseClick}
              disabled={!viewingFile && currentPath.length === 0}
            >
              {viewingFile ? <X /> : <ChevronLeft />}
            </InputGroup.Button>
            <Input value={formattedDisplayPath} readOnly />
          </InputGroup>
          <IconButton
            icon={<RefreshCw />}
            onClick={() => fetchData(true)}
            appearance="subtle"
            style={{ flexShrink: 0 }}
          />
          <Dropdown
            onSelect={handleSelect}
            renderToggle={(props, ref) => (
              <IconButton {...props} ref={ref} icon={<Plus />} />
            )}
            placement="bottomEnd"
            trigger={["click"]}
          >
            {renderMenu()}
          </Dropdown>
          {filesystem.historyEnabled && (
            <IconButton
              icon={<History />}
              onClick={() => setShowCommitsDrawer(true)}
              appearance="subtle"
              style={{ flexShrink: 0 }}
            />
          )}
        </div>

        {loading && <Loader center />}
        {error && <p style={{ color: "red" }}>Error: {error}</p>}

        <div
          style={{ position: "relative", flexGrow: 1, overflow: "hidden" }}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          {isDragging ? (
            <UploaderContainer $isDragActive={isDragging}>
              {str("Drop files here to upload")}
            </UploaderContainer>
          ) : (
            <>
              {prevDisplayedData && isAnimating && !viewingFile && (
                <AnimationContainer
                  $animateIn={false}
                  $direction={animationDirection === "right" ? "left" : "right"}
                  $isNew={false}
                >
                  <DirectoryViewTable
                    value={prevDisplayedData}
                    onFileClick={() => {}}
                    onDirectoryClick={() => {}}
                  />
                </AnimationContainer>
              )}
              {!viewingFile && directoryData && (
                <AnimationContainer
                  $animateIn={isAnimating}
                  $direction={animationDirection}
                  $isNew={true}
                >
                  <DirectoryViewTable
                    value={displayedData}
                    onFileClick={handleFileClick}
                    onDirectoryClick={handleDirectoryClick}
                  />
                </AnimationContainer>
              )}
              {openFile && (
                <AnimationContainer
                  $animateIn={viewingFile !== null && isAnimating}
                  $direction={animationDirection}
                  $isNew={true}
                >
                  <FileEditor
                    key={fullFilePath}
                    fileName={viewingFile}
                    filePath={fullFilePath}
                    isCommonFile={isDefaultFile}
                    isOverridden={openFile.origin === ORIGIN_OVERRIDDEN}
                    onClose={handleFileEditorClose}
                    onSaveSuccess={() => fetchData(true)}
                    onDeleteSuccess={() => fetchData(true)}
                    readEndpoint={
                      isDefaultFile
                        ? filesystem.defaults.readEndpoint
                        : filesystem.readEndpoint
                    }
                    uploadEndpoint={filesystem.uploadEndpoint}
                    deleteEndpoint={filesystem.deleteEndpoint}
                    // Server-side checks only work on the user's own copy.
                    validateEndpoint={
                      isDefaultFile ? null : filesystem.validateEndpoint
                    }
                    fixEndpoint={isDefaultFile ? null : filesystem.fixEndpoint}
                  />
                </AnimationContainer>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default FilesystemBrowser;
