import "./imei.css";
import { FormDialog } from "../components/FormDialog.jsx";

/** @param {Omit<Parameters<typeof FormDialog>[0], "className"> & {wide?:boolean}} props */
export function ImeiDialog({ wide, ...props }) {
  return (
    <FormDialog
      {...props}
      className={"imei-dialog" + (wide ? " imei-dialog-wide" : "")}
    />
  );
}
