import { Button, Modal } from "rsuite";
import Trans from "../../../localization/Trans";

const UnsavedChangesDialog = ({ open, onSave, onDiscard, onCancel }) => (
  <Modal open={open} onClose={onCancel} size="xs" data-testid="sheet-unsaved-dialog">
    <Modal.Header>
      <Modal.Title>
        <Trans>Unsaved changes</Trans>
      </Modal.Title>
    </Modal.Header>
    <Modal.Body>
      <Trans>You have unsaved changes. Save them before closing?</Trans>
    </Modal.Body>
    <Modal.Footer>
      <Button appearance="primary" onClick={onSave} data-testid="sheet-unsaved-save">
        <Trans>Save</Trans>
      </Button>
      <Button appearance="subtle" color="red" onClick={onDiscard} data-testid="sheet-unsaved-discard">
        <Trans>Discard</Trans>
      </Button>
      <Button appearance="subtle" onClick={onCancel} data-testid="sheet-unsaved-cancel">
        <Trans>Cancel</Trans>
      </Button>
    </Modal.Footer>
  </Modal>
);

export default UnsavedChangesDialog;
