import { useEffect, useRef } from "react";

/** @param {{title:string,onClose:()=>void,busy?:boolean,className?:string,children:import("react").ReactNode}} props */
export function FormDialog({ title, onClose, busy, className = "", children }) {
  const ref = useRef(/** @type {HTMLDialogElement|null} */ (null));
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      className={("panel editor " + className).trimEnd()}
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
