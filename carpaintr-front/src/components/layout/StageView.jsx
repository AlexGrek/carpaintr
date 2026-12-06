import {
  useState,
  useEffect,
  Suspense,
  useMemo,
  useCallback,
} from "react";
import { Button, Loader } from "rsuite";
import { ChevronLeft } from "lucide-react";
import { useLocale } from "../../localization/LocaleContext";

// --- RSuite Color Palette (for inline styles) ---
// These CSS variables are available because we import the RSuite stylesheet.
const rsuiteColors = {
  primary: "var(--rs-primary-500)",
  primaryHover: "var(--rs-primary-600)",
  textPrimary: "var(--rs-text-primary)",
  textSecondary: "var(--rs-text-secondary)",
  textDisabled: "var(--rs-text-disabled)",
  bgActive: "var(--rs-bg-active)",
  border: "var(--rs-border-primary)",
  subtle: "var(--rs-btn-subtle-bg)",
};

// --- STYLES ---
export const styles = {
  stageViewContainer: {
    fontFamily: "sans-serif",
    width: "100%",
  },
  navBar: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    padding: "3px 0",
    marginBottom: "8px",
    borderBottom: `1px solid ${rsuiteColors.border}`,
    gap: "8px",
  },
  navButton: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  stageHeader: {
    // Same width as the stage content (sampleStage) so the header lines up with it.
    margin: "0 auto 8px",
    width: "100%",
    maxWidth: "500pt",
  },
  stageContent: {
    width: "100%",
    position: "relative",
    overflow: "hidden",
  },
  stageContentInner: {
    transition: "all 300ms cubic-bezier(0.4, 0, 0.2, 1)",
    willChange: "opacity, transform",
  },
  stageContentVisible: {
    opacity: 1,
    transform: "translateX(0) scale(1)",
  },
  stageContentHidden: {
    opacity: 0,
    transform: "translateX(-20px) scale(0.98)",
  },
  sampleStage: {
    // padding: '10px',
    textAlign: "center",
    // border: `1px dashed ${rsuiteColors.border}`,
    // borderRadius: '8px',
    margin: "0 auto",
    width: "100%",
    maxWidth: "500pt",
  },
  buttonGroup: {
    display: "flex",
    gap: "10px",
    justifyContent: "center",
    marginTop: "16px",
  },
};

/**
 * Utility functions for URL parameter management
 */
const getUrlParams = () => {
  return new URLSearchParams(window.location.search);
};

const updateUrlParam = (key, value) => {
  const url = new URL(window.location);
  if (value === null || value === undefined) {
    url.searchParams.delete(key);
  } else {
    url.searchParams.set(key, value);
  }
  window.history.pushState({}, "", url);
};

const replaceUrlParam = (key, value) => {
  const url = new URL(window.location);
  if (value === null || value === undefined) {
    url.searchParams.delete(key);
  } else {
    url.searchParams.set(key, value);
  }
  window.history.replaceState({}, "", url);
};

/**
 * StageView Component
 * * Manages a multi-stage process with a navigation bar and content switching.
 * @param {object} props
 * @param {Array<object>} props.stages - Configuration for each stage.
 * - name: {string} Unique identifier.
 * - title: {string} Display title.
 * - icon: {React.ElementType} Optional icon component.
 * - component: {React.ElementType} The component to render for the stage.
 * @param {number} [props.animationDelay=200] - The fade-out animation delay in ms.
 * @param {object} [props.initialState={}] - The initial shared state for all stages.
 * @param {Function} [props.stageHeader] - Optional render function
 *   `({ stageData, activeStageIndex, stageName }) => node`. Its result is shown between the
 *   navigation bar and the stage content on every stage except the first.
 */
function StageView({
  stages,
  initialState = {},
  animationDelay: _animationDelay = 300,
  onSave = null,
  value,
  onChange,
  onUndo,
  saveDocument,
  savePending = false,
  stageHeader = null,
}) {
  const [isFadingOut] = useState(false);
  const [localData, setStageDataState] = useState(initialState);
  const stageData = value ?? localData;
  const { str } = useLocale();

  // Get initial stage from URL or default to 0
  const getStageFromUrl = useCallback(() => {
    const params = getUrlParams();
    const stageParam = params.get("stage");

    if (stageParam) {
      // Try to find by name first
      const stageByName = stages.findIndex((s) => s.name === stageParam);
      if (stageByName !== -1) {
        return stageByName;
      }

      // Try to parse as index
      const stageIndex = parseInt(stageParam, 10);
      if (!isNaN(stageIndex) && stageIndex >= 0 && stageIndex < stages.length) {
        return stageIndex;
      }
    }

    return 0;
  }, [stages]);

  const [activeStageIndex, setActiveStageIndex] = useState(getStageFromUrl);
  const [previousStageIndex, setPreviousStageIndex] = useState(null);

  // Initialize state for each stage, enabling stages up to the current one
  const [stagesState, setStagesState] = useState(() =>
    stages.map((stage, index) => ({
      ...stage,
      enabled: index <= activeStageIndex,
    })),
  );

  // Preload next stage component to eliminate loading delays
  useEffect(() => {
    const nextStageIndex = activeStageIndex + 1;
    if (nextStageIndex >= stages.length) return;

    const nextStage = stages[nextStageIndex];
    const nextComponent = nextStage?.component;

    if (!nextComponent) return;

    // Wrap in try-catch to handle any synchronous errors
    try {
      // If the component is a lazy-loaded component (React.lazy result),
      // it has a _payload and _init function we can use to preload
      if (typeof nextComponent._init === 'function' && nextComponent._payload) {
        // Check if already loaded (status: 1 = resolved)
        if (nextComponent._payload._status !== 1) {
          // Trigger the lazy component's loader function
          nextComponent._init(nextComponent._payload).catch(() => {
            // Silently ignore preload errors - component will retry when actually needed
          });
        }
      } else if (typeof nextComponent.preload === 'function') {
        // Support custom preload function if defined
        nextComponent.preload();
      }
    } catch (error) {
      // Silently ignore any preload errors - component will load when needed
      console.debug('Preload attempt failed, component will load on demand:', error);
    }
  }, [activeStageIndex, stages]);

  /**
   * Updates the shared state. Merges new data with existing data.
   * @param {object} newData - The new data to merge into the state.
   */
  const handleSetStageData = useCallback((newData) => {
    if (onChange) { onChange(newData); return; }
    setStageDataState(prev => typeof newData === "function" ? newData(prev) : { ...prev, ...newData });
  }, [onChange]);
  useEffect(() => { if (onSave) onSave(stageData); }, [onSave, stageData]);

  const handleMoveToInternal = useCallback(
    (targetIndex, { skipUrlUpdate = false, isMovingForward = false } = {}) => {
      if (
        isFadingOut ||
        targetIndex === activeStageIndex ||
        targetIndex < 0 ||
        targetIndex >= stages.length
      ) {
        return;
      }

      // Check if target stage is enabled (allow moving to any previous stage or the next stage)
      if (
        !stagesState[targetIndex]?.enabled &&
        targetIndex > activeStageIndex + 1
      ) {
        return;
      }

      setPreviousStageIndex(activeStageIndex);
      setActiveStageIndex(targetIndex);

      // Enable stages up to the target if moving forward
      if (isMovingForward || targetIndex > activeStageIndex) {
        setStagesState((prev) => {
          const newState = [...prev];
          for (let i = 0; i <= targetIndex; i++) {
            if (newState[i]) {
              newState[i].enabled = true;
            }
          }
          return newState;
        });
      }

      // Update URL with stage name
      if (!skipUrlUpdate) {
        updateUrlParam("stage", stages[targetIndex].name);
      }
    },
    [activeStageIndex, isFadingOut, stages, stagesState],
  );

  // Effect to handle URL changes (including back/forward buttons)
  useEffect(() => {
    const handlePopState = () => {
      const newStageIndex = getStageFromUrl();
      if (newStageIndex !== activeStageIndex) {
        handleMoveToInternal(newStageIndex, { skipUrlUpdate: true });
      }
    };

    // Set initial URL if no stage parameter exists
    const params = getUrlParams();
    if (!params.has("stage")) {
      replaceUrlParam("stage", stages[0].name);
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [stages, activeStageIndex, getStageFromUrl, handleMoveToInternal]);

  const handleMoveTo = (targetIndex) => {
    if (!stagesState[targetIndex]?.enabled) {
      return;
    }
    handleMoveToInternal(targetIndex);
  };

  const handleMoveForward = () => {
    const nextIndex = activeStageIndex + 1;
    if (nextIndex < stages.length) {
      handleMoveToInternal(nextIndex, { isMovingForward: true });
    }
  };

  const handleMoveBack = () => {
    if (activeStageIndex > 0) {
      handleMoveToInternal(activeStageIndex - 1);
    }
  };

  const handleMoveToByNameOrIndex = (identifier) => {
    const targetIndex =
      typeof identifier === "number"
        ? identifier
        : stages.findIndex((s) => s.name === identifier);

    if (targetIndex !== -1) {
      handleMoveTo(targetIndex);
    }
  };

  const { component: ActiveComponent, ...activeStageProps } = useMemo(
    () => stages[activeStageIndex] || stages[0],
    [activeStageIndex, stages],
  );

  return (
    <div style={styles.stageViewContainer}>
      <nav style={styles.navBar}>
        <Button
          onClick={handleMoveBack}
          disabled={activeStageIndex === 0 || isFadingOut}
          appearance="subtle"
        >
          <ChevronLeft size={20} />
        </Button>

        {stagesState.map((stage, index) => {
          const isActive = index === activeStageIndex;
          const Icon = stage.icon;
          return (
            <Button
              key={stage.name}
              data-testid={`calc-stage-tab-${stage.name}`}
              onClick={() => handleMoveTo(index)}
              disabled={!stage.enabled || isFadingOut}
              appearance={isActive ? "primary" : "subtle"}
              style={styles.navButton}
            >
              {Icon ? <Icon size={20} /> : <span>{index + 1}</span>}
              {isActive && <span>{str(stage.title)}</span>}
            </Button>
          );
        })}
      </nav>

      {stageHeader && activeStageIndex > 0 && (
        <div style={styles.stageHeader} data-testid="calc-stage-header-container">
          {stageHeader({
            stageData,
            activeStageIndex,
            stageName: stages[activeStageIndex]?.name,
          })}
        </div>
      )}

      <main style={styles.stageContent}>
        <div
          style={{
            ...styles.stageContentInner,
            ...(isFadingOut
              ? styles.stageContentHidden
              : styles.stageContentVisible),
          }}
        >
          <Suspense
            fallback={
              <div>
                <Loader center></Loader>
              </div>
            }
          >
            <ActiveComponent
              {...activeStageProps}
              index={activeStageIndex}
              enabled={stagesState[activeStageIndex]?.enabled || false}
              fadeOutStarted={isFadingOut}
              previousStageIndex={previousStageIndex}
              previousStageName={
                previousStageIndex !== null
                  ? stages[previousStageIndex]?.name
                  : null
              }
              onMoveForward={handleMoveForward}
              onMoveBack={handleMoveBack}
              onMoveTo={handleMoveToByNameOrIndex}
              stageData={stageData}
              setStageData={handleSetStageData}
              onUndo={onUndo}
              saveDocument={saveDocument}
              savePending={savePending}
            />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

export default StageView;
