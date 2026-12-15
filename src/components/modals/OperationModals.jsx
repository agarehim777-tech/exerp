import { CircleAlert, Trash2, X } from "lucide-react";

export function OperationDeleteModal({ title, description, warning, confirmDisabled = false, confirmLabel = "Sil", onClose, onConfirm }) {
  return (
    <div className="modal-shell" role="dialog" aria-modal="true">
      <div className="modal-card operation-delete-modal">
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            <p>{description}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Pəncərəni bağla">
            <X size={18} />
          </button>
        </div>
        <div className="operation-delete-warning">
          <CircleAlert size={18} />
          <span>{warning}</span>
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary-btn" onClick={onClose}>Ləğv et</button>
          <button type="button" className="secondary-btn danger-outline" disabled={confirmDisabled} onClick={onConfirm}>
            <Trash2 size={16} />
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
