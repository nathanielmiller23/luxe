import { useEffect, useId, useRef, type ReactNode } from "react";

export interface DialogProps {
  readonly open: boolean;
  /** Called on Escape, on the close button, and after an action asks to close. */
  readonly onClose: () => void;
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
  /** Buttons, primary action first. */
  readonly actions?: ReactNode;
}

/**
 * A modal dialog on the native `<dialog>`: the browser traps focus, makes the page behind it
 * inert, and returns focus when it closes. Floating only because it must interrupt (§5.6); no
 * shadow or blur (§5.4–5.5).
 */
export function Dialog({ open, onClose, title, description, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      aria-describedby={description ? descriptionId : undefined}
      aria-labelledby={titleId}
      className="luxe-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      ref={ref}
    >
      <div className="luxe-dialog__header">
        <h2 id={titleId}>{title}</h2>
        <button className="luxe-dialog__close" onClick={onClose} type="button">
          Close
        </button>
      </div>
      {description ? (
        <p className="luxe-dialog__description" id={descriptionId}>
          {description}
        </p>
      ) : null}
      {children}
      {actions ? <div className="luxe-room-form__actions">{actions}</div> : null}
    </dialog>
  );
}
