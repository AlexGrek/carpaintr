// The user's files layered over the read-only defaults. Every write goes to the
// user's copy: saving a default file creates an override, deleting an override
// brings the default back.
export const userFilesystem = {
  listEndpoint: "editor/list_user_files",
  readEndpoint: "editor/read_user_file",
  validateEndpoint: "editor/validate_user_file",
  fixEndpoint: "editor/fix_user_file",
  uploadEndpoint: "editor/upload_user_file",
  deleteEndpoint: "editor/delete_user_file",
  historyEnabled: true,
  defaults: {
    listEndpoint: "editor/list_common_files",
    readEndpoint: "editor/read_common_file",
  },
};
