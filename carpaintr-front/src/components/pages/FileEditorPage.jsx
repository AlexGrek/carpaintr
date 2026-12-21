import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import TopBarUser from "../layout/TopBarUser";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import FilesystemBrowser from "../editor/FilesystemBrowser";
import { userFilesystem } from "../editor/userFilesystem";
import { useActiveLicense } from "../../hooks/useActiveLicense";
import { redirectToLicenseStatus } from "../../utils/licenseRedirect";
import ComponentLoadingPage from "../layout/ComponentLoadingPage";

const FileEditorPage = () => {
  useDocumentTitle("Document title: Data Editor");
  const navigate = useNavigate();
  const { licenseStatus, loading } = useActiveLicense();

  useEffect(() => {
    if (!loading && licenseStatus && !licenseStatus.has_active_license) {
      redirectToLicenseStatus(navigate);
    }
  }, [loading, licenseStatus, navigate]);

  if (loading) return <ComponentLoadingPage />;
  if (!licenseStatus?.has_active_license) return null;

  return (
    <div data-testid="fileeditor-page">
      <TopBarUser />
      <div
        className="fade-in-simple"
        style={{ maxWidth: "800px", margin: "0 auto", padding: "1em" }}
      >
        <FilesystemBrowser filesystem={userFilesystem} />
      </div>
    </div>
  );
};

export default FileEditorPage;
