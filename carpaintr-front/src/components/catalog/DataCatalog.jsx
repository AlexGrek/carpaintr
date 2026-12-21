import FilesystemBrowser from "../editor/FilesystemBrowser";
import { userFilesystem } from "../editor/userFilesystem";

const DataCatalog = () => (
  <div data-testid="catalog-data-panel">
    <FilesystemBrowser filesystem={userFilesystem} />
  </div>
);

export default DataCatalog;
